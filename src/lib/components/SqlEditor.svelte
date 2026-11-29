<script lang="ts">
  import { onMount } from 'svelte';
  import { EditorView, ViewPlugin, keymap, lineNumbers, highlightActiveLine, drawSelection, type ViewUpdate } from '@codemirror/view';
  import { EditorState, Compartment, Prec, type Text } from '@codemirror/state';
  import { defaultKeymap, history, historyKeymap, indentMore, indentLess, selectAll as selectAllCmd } from '@codemirror/commands';
  import { javascript } from '@codemirror/lang-javascript';
  import { syntaxHighlighting, HighlightStyle, foldService, foldGutter, foldedRanges, foldEffect, unfoldEffect, foldAll, unfoldAll, codeFolding, indentUnit } from '@codemirror/language';
  import { acceptCompletion, autocompletion, closeBrackets, closeBracketsKeymap, closeCompletion, completionStatus, selectedCompletionIndex, startCompletion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
  import { tags as t } from '@lezer/highlight';
  import { sqlCompletion, shouldAutoOpen, AUTO_OPEN_DELAY, SQL_DIALECTS, type Column, type Links, type SqlCompletion } from '../sql/complete';
  import type { Engine, SchemaSnapshot } from '../api';
  import { snapshotSchema } from '../results';
  import { tableLabel } from '../tableId';
  import { statementRanges, maskLiterals } from '../sql/text';
  import { mongoStatementRanges } from '../mongo/text';
  import { redisCompletionRange, redisStatementRanges } from '../redis/text';
  import { redisLanguage } from '../redis/lang';
  import { MONGOSH_COLLECTION_METHODS, MONGOSH_CURSOR_METHODS, MONGOSH_DB_METHODS, REDIS_COMMANDS } from '../api/generated/constants';
  import { formatSql } from '../sql/format';
  import { formatMongo } from '../mongo/format';
  import { KEYS } from '../keys';
  import { notify } from '../notice.svelte';

  let {
    value = $bindable(''),
    onrun,
    onrunnew,
    onrunall,
    onformat,
    snapshot = null,
    dialect = 'pg',
    columnsOf,
    linksOf,
    tablesState,
  }: {
    value?: string;
    /** Runs the selection, or the statement at the cursor. */
    onrun?: () => void;
    /** Like `onrun`, but the results open in new result tabs. */
    onrunnew?: () => void;
    /** Runs every statement in the editor (Alt+X, as in DBeaver). */
    onrunall?: () => void;
    /** Formats the selection, or all the text (⇧⌘F). */
    onformat?: () => void;
    /** The schema snapshot of the tab's database: tables, kinds and typed columns for autocomplete. */
    snapshot?: SchemaSnapshot | null;
    dialect?: Engine;
    /** Columns of a table that the snapshot holds without columns (or not under this name); [] when unknown. */
    columnsOf?: (path: string[]) => Promise<Column[]>;
    /** Foreign keys of a table, for `JOIN` and `ON` completion; null when unknown. */
    linksOf?: (path: string[]) => Promise<Links | null>;
    /** Whether the table list is loading, failed or loaded; an empty table list then says why. */
    tablesState?: { status: 'loading' | 'error' | 'ok'; error?: string };
  } = $props();

  /** The SQL dialect of the text; mongosh and Redis text are not SQL. */
  const sqlDialect = $derived(dialect === 'mongo' || dialect === 'redis' ? null : dialect);
  /** Table key → column names; the mongosh completions read collections and fields from it. */
  const schema = $derived(snapshotSchema(snapshot));
  /** Table key → snapshot table, for the typed columns of a table written in the editor. */
  const byKey = $derived(new Map((snapshot?.tables ?? []).map((t) => [tableLabel(t), t])));

  const lang = new Compartment();
  // Use the SQL language without lang-sql's completion sources; `sqlCompletion` replaces them.
  const langExt = () => sqlDialect ? SQL_DIALECTS[sqlDialect].extension : dialect === 'mongo' ? javascript() : redisLanguage;

  // Fetched columns per snapshot; a new snapshot clears them.
  let fetched = new Map<string, Promise<Column[]>>();
  let fetchedFor: SchemaSnapshot | null | undefined;
  /** The last completion failure that was shown, so a repeated one does not stack notices. */
  let reported = '';

  /** Query, update and aggregation operators. */
  const mongoOps = ['$eq', '$ne', '$gt', '$gte', '$lt', '$lte', '$in', '$nin', '$and', '$or', '$nor', '$not', '$exists', '$type', '$regex', '$elemMatch', '$size', '$all', '$set', '$unset', '$inc', '$push', '$pull', '$addToSet', '$match', '$group', '$project', '$sort', '$limit', '$skip', '$lookup', '$unwind', '$addFields', '$count', '$facet', '$sum', '$avg', '$min', '$max', '$first', '$last'];

  /**
   * Typed columns of one table: from the snapshot when it has them, else from the database (the
   * snapshot's column cap cut them, or a PG table outside `public` is written without its schema).
   * Cached per snapshot, so typing does not ask again.
   */
  async function loadColumns(path: string[]): Promise<Column[]> {
    const key = path.join('.');
    // The snapshot names a `public` PG table (and a `main` SQLite table) without its schema.
    const bare = path.length === 2 && ((sqlDialect === 'pg' && path[0] === 'public') || (sqlDialect === 'sqlite' && path[0] === 'main'));
    const known = byKey.get(key) ?? (bare ? byKey.get(path[1]) : undefined);
    if (known?.columns.length) return known.columns.map((c) => ({ name: c.name, type: c.dataType }));
    if (!columnsOf) return [];
    if (fetchedFor !== snapshot) {
      fetched = new Map();
      fetchedFor = snapshot;
    }
    let p = fetched.get(key);
    if (!p) {
      const cache = fetched;
      p = columnsOf(path).catch((e) => {
        // A failed fetch must not empty completion silently: retry next time and say it once.
        cache.delete(key);
        const text = e instanceof Error ? e.message : String(e);
        if (text !== reported) notify(false, `Column completion failed: ${text}`);
        reported = text;
        return [];
      });
      cache.set(key, p);
    }
    return p;
  }

  /** DataGrip-style SQL completion: the clause at the cursor decides what the list offers. */
  const sqlSource = (ctx: CompletionContext) =>
    sqlDialect ? sqlCompletion(ctx, { dialect: sqlDialect, tables: snapshot?.tables ?? [], columns: loadColumns, links: linksOf, tablesState }) : null;

  // An open list asks again when the tables arrive (or fail), so "Loading tables…" turns into the tables.
  $effect(() => {
    void snapshot;
    void tablesState?.status;
    if (view && completionStatus(view.state) === 'active') startCompletion(view);
  });

  /**
   * True while the open list is one that `autoOpen` opened and the user has not touched: Enter then
   * makes a new line instead of inserting the first item, and Tab inserts it. Typing, an arrow key or a
   * closed list ends it.
   */
  let autoOpened = false;

  /**
   * Opens the list after a typed separator, as Ctrl+Space would. More typing or a cursor move
   * during the delay cancels it.
   */
  const autoOpen = ViewPlugin.fromClass(
    class {
      timer = 0;
      view: EditorView;
      constructor(view: EditorView) {
        this.view = view;
      }
      update(u: ViewUpdate) {
        if (autoOpened && (u.docChanged || !completionStatus(u.state) || (selectedCompletionIndex(u.state) ?? 0) > 0)) autoOpened = false;
        if (!u.docChanged && !u.selectionSet) return;
        clearTimeout(this.timer);
        const typed = u.transactions.some((tr) => tr.isUserEvent('input') && !tr.isUserEvent('input.paste') && !tr.isUserEvent('input.complete'));
        const sel = u.state.selection.main;
        // The list of the word before the space may still be closing now; the timer checks it again.
        if (!typed || !sel.empty) return;
        const text = u.state.doc.toString();
        if (sqlDialect) {
          if (!shouldAutoOpen(text, sel.head, sqlDialect)) return;
        } else if (dialect === 'redis' && /[ \t]/.test(text[sel.head - 1] ?? '')) {
          const arg = redisCompletionRange(text, sel.head);
          if (!arg || arg.command || arg.from !== sel.head) return;
        } else return;
        const head = sel.head;
        this.timer = window.setTimeout(() => {
          const v = this.view;
          if (!v.hasFocus || v.state.selection.main.head !== head || !v.state.selection.main.empty || completionStatus(v.state)) return;
          startCompletion(v);
          autoOpened = true;
        }, AUTO_OPEN_DELAY);
      }
      destroy() {
        clearTimeout(this.timer);
      }
    },
  );

  /** Enter on a list that opened by itself closes it and makes the new line the user typed Enter for. */
  const autoOpenKeys = Prec.highest(
    keymap.of([
      {
        key: 'Enter',
        run: (v) => {
          if (autoOpened && completionStatus(v.state) === 'active') closeCompletion(v);
          autoOpened = false;
          return false;
        },
      },
    ]),
  );

  /** The table (or alias and table) a completion comes from, right-aligned in its row. */
  function originDom(c: SqlCompletion) {
    if (!c.origin) return null;
    const s = document.createElement('span');
    s.className = 'cm-completionOrigin';
    s.textContent = c.origin;
    return s;
  }

  const rangesOf = (doc: string, blankLines = false): { from: number; to: number }[] =>
    sqlDialect ? statementRanges(doc, sqlDialect, blankLines).map(([from, to]) => ({ from, to })) : dialect === 'mongo' ? mongoStatementRanges(doc) : redisStatementRanges(doc);

  /** The collection a `db.<coll>.` / `db.getCollection("<coll>").` call before `pos` targets, or ''. */
  function mongoCollectionBefore(state: EditorState, pos: number): string {
    const before = state.sliceDoc(0, pos);
    const m = /\bdb\.(?:getCollection\(\s*(['"])([^'"]+)\1\s*\)|([\w$]+))\.[\w$]*\([^()]*$/.exec(before);
    return m ? m[2] ?? m[3] : '';
  }

  /** Mongosh completions: collections after `db.`, methods after `db.<coll>.`, `$` operators in args. */
  function mongoCompletions(ctx: CompletionContext): CompletionResult | null {
    const line = ctx.state.sliceDoc(ctx.state.doc.lineAt(ctx.pos).from, ctx.pos);
    const word = /\w*$/.exec(line)?.[0] ?? '';
    // `$` operators inside filter/update documents.
    if (word.startsWith('$')) return { from: ctx.pos - word.length, options: mongoOps.map((label) => ({ label, type: 'keyword' })), validFor: /^[\w$]*$/ };
    // Methods after `db.<coll>.` or `db.getCollection("<coll>").`.
    if (/\bdb\.(?:[\w$]+|getCollection\(\s*(['"])[^'"]+\1\s*\))\.[\w$]*$/.test(line))
      return { from: ctx.pos - word.length, options: MONGOSH_COLLECTION_METHODS.map((label) => ({ label, type: 'method' })), validFor: /^[\w$]*$/ };
    // Cursor methods after a `find(...)` call, possibly chained.
    if (/\bfind\([^()]*\)\s*(?:\.\w+\(\)\s*)*\.$/.test(line))
      return { from: ctx.pos - word.length, options: MONGOSH_CURSOR_METHODS.map((label) => ({ label, type: 'method' })), validFor: /^[\w$]*$/ };
    // Collections after `db.`, plus the shell helpers that take one further step.
    if (/\bdb\.[\w$]*$/.test(line)) {
      const cols = Object.keys(schema).map((k) => k.split('.').at(-1)!);
      const opts = [...new Set([...cols, ...MONGOSH_DB_METHODS])].map((label) => ({ label, type: 'property' }));
      return { from: ctx.pos - word.length, options: opts, validFor: /^[\w$]*$/ };
    }
    // Field paths inside the argument braces of a `db.<coll>.<method>(` call.
    const coll = mongoCollectionBefore(ctx.state, ctx.pos);
    if (coll) {
      const fields = schema[coll] ?? [];
      const opts = fields.map((f) => (f.includes('.') ? { label: f, apply: `"${f}"`, type: 'property' } : { label: f, type: 'property' }));
      if (opts.length) return { from: ctx.pos - word.length, options: opts, validFor: /^[\w$]*$/ };
    }
    return null;
  }

  const redisCommandOptions = REDIS_COMMANDS.map((label) => ({ label, type: 'keyword' }));
  const redisKeyOptions = $derived(dialect === 'redis' ? (snapshot?.tables ?? []).map(({ name: label }) => ({ label, type: 'property' })) : []);

  function redisCompletions(ctx: CompletionContext): CompletionResult | null {
    const range = redisCompletionRange(ctx.state.doc.toString(), ctx.pos);
    if (!range || (!ctx.explicit && range.from === ctx.pos)) return null;
    const { from, to, command } = range;
    const options = command ? redisCommandOptions : redisKeyOptions;
    return options.length ? { from, to, options } : null;
  }

  /** The editor commands App uses; one handle instead of seven component exports. */
  export interface EditorCommands {
    focus(): void;
    /** The selected text, or '' when nothing is selected. */
    selection(): string;
    /** Replaces the selection (or inserts at the cursor), as a paste would. */
    insert(text: string): void;
    selectAll(): void;
    /** Formats the selection, or all the text when nothing is selected, as one undo step. */
    format(): Promise<void>;
    /** A right-click outside the selection puts the cursor there, so "statement at cursor" is the clicked one. */
    pointAt(x: number, y: number): void;
    /**
     * The statement under the cursor, `;` included; a blank line also ends a statement, as in DBeaver.
     * On a blank line it takes the next statement; after the last one, the last one. '' when the editor
     * holds no statement.
     */
    statementAt(): string;
  }

  /** The selection, or the statement at the cursor when nothing is selected. */
  function selection() {
    const r = view?.state.selection.main;
    return view && r && !r.empty ? view.state.sliceDoc(r.from, r.to) : '';
  }

  function insert(text: string) {
    if (!view) return;
    view.dispatch(view.state.replaceSelection(text));
    view.focus();
  }

  function selectAll() {
    if (view) selectAllCmd(view);
    view?.focus();
  }

  /**
   * Formats the selection, or all the text when nothing is selected, as one undo step. The
   * formatted selection stays selected. Throws when the text cannot be read (unbalanced brackets,
   * an unclosed string, SQL that the formatter does not know).
   */
  async function format() {
    if (!view || dialect === 'redis') return;
    const doc = view.state.doc;
    const r = view.state.selection.main;
    const [from, to] = r.empty ? [0, doc.length] : [r.from, r.to];
    const text = view.state.sliceDoc(from, to);
    const out = sqlDialect ? await formatSql(text, sqlDialect) : formatMongo(text);
    // The formatter chunk can load after the user types again; never replace newer text.
    if (view.state.doc !== doc) return;
    if (out !== text) view.dispatch({ changes: { from, to, insert: out }, selection: r.empty ? undefined : { anchor: from, head: from + out.length }, scrollIntoView: true });
    view.focus();
  }

  function pointAt(x: number, y: number) {
    const pos = view?.posAtCoords({ x, y });
    const r = view?.state.selection.main;
    if (view && r && pos != null && (r.empty || pos < r.from || pos > r.to)) view.dispatch({ selection: { anchor: pos } });
  }

  function statementAt() {
    if (!view) return '';
    const doc = view.state.doc.toString();
    const head = view.state.selection.main.head;
    if (dialect === 'redis') {
      const { doc: lines } = view.state;
      const ranges = rangesOf(doc);
      const range = ranges.find(({ to }) => head <= lines.lineAt(to).to) ?? ranges.at(-1);
      return range ? doc.slice(range.from, range.to) : '';
    }
    const parts = rangesOf(doc, true)
      .map(({ from, to }) => ({ to, text: doc.slice(from, to).trim() }))
      .filter((p) => p.text && p.text !== ';');
    return (parts.find((p) => head <= p.to) ?? parts.at(-1))?.text ?? '';
  }

  export function commands(): EditorCommands {
    return { focus: () => view?.focus(), selection, insert, selectAll, format, pointAt, statementAt };
  }

  /** Fold range of each statement that spans lines: from the end of its first line to its end. */
  type Fold = { from: number; to: number; end: number };
  let foldDoc: Text | null = null;
  let foldDialect: Engine | null = null;
  let folds: Fold[] = [];

  function statementFolds(state: EditorState): Fold[] {
    if (state.doc === foldDoc && dialect === foldDialect) return folds;
    const doc = state.doc.toString();
    const out: Fold[] = [];
    for (const { from, to } of rangesOf(doc, true)) {
      // Redis ranges already exclude comments and surrounding whitespace, including on multiline arguments.
      const raw = doc.slice(from, to);
      const masked = dialect === 'redis' ? raw : maskLiterals(raw, sqlDialect ?? 'sqlite');
      if (!masked.trim()) continue;
      const first = state.doc.lineAt(from + masked.length - masked.trimStart().length);
      const last = from + masked.trimEnd().length;
      // `end` is the range end `statementAt` uses, so the cursor picks the same statement.
      if (last > first.to && !(out.length && first.from <= out[out.length - 1].to)) out.push({ from: first.to, to: last, end: to });
    }
    foldDoc = state.doc;
    foldDialect = dialect;
    folds = out;
    return out;
  }

  /** Each statement folds from the line it starts on, like a block in VS Code. */
  const statementFold = foldService.of((state, lineStart, lineEnd) => statementFolds(state).find((f) => f.from === lineEnd && f.from >= lineStart) ?? null);

  /** Folds the statement at the cursor (any line of it), or unfolds it when it is folded. */
  function toggleStatementFold(v: EditorView) {
    const head = v.state.selection.main.head;
    const list = statementFolds(v.state);
    const f = list.find((f) => head <= f.end && head >= v.state.doc.lineAt(f.from).from);
    if (!f) return false;
    let folded = false;
    foldedRanges(v.state).between(f.from, f.from, (from) => {
      if (from === f.from) folded = true;
    });
    v.dispatch({ effects: (folded ? unfoldEffect : foldEffect).of({ from: f.from, to: f.to }) });
    return true;
  }

  const chevron = (open: boolean) => {
    const s = document.createElement('span');
    s.className = 'cm-fold-chevron';
    s.title = open ? 'Fold statement' : 'Unfold statement';
    s.innerHTML = `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="${open ? 'M3 4.5 6 7.5 9 4.5' : 'M4.5 3 7.5 6 4.5 9'}" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    return s;
  };

  let el: HTMLDivElement;
  let view = $state.raw<EditorView>();

  const hl = HighlightStyle.define([
    { tag: t.keyword, color: 'var(--c-syn-keyword)', fontWeight: '600' },
    { tag: [t.string, t.special(t.string)], color: 'var(--c-syn-string)' },
    { tag: t.number, color: 'var(--c-syn-number)' },
    { tag: t.comment, color: 'var(--c-faint)', fontStyle: 'italic' },
    { tag: [t.operator, t.punctuation], color: 'var(--c-muted)' },
    { tag: t.typeName, color: 'var(--c-syn-type)' },
  ]);

  const theme = EditorView.theme({
    '&': { height: '100%', fontSize: 'var(--text-base)', backgroundColor: 'transparent', color: 'var(--c-ink)' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.6' },
    '.cm-content': { padding: '2px 0 8px' },
    // Opaque: the gutter is sticky, and code scrolled sideways under a transparent gutter shows through the line numbers.
    '.cm-gutters': { backgroundColor: 'var(--c-surface)', border: 'none', color: 'var(--c-faint)', paddingLeft: '10px', paddingRight: '4px' },
    '.cm-foldGutter .cm-gutterElement': { display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 2px' },
    '.cm-fold-chevron': { display: 'grid', placeItems: 'center', width: '14px', height: '18px', color: 'var(--c-faint)', cursor: 'pointer' },
    '.cm-fold-chevron:hover': { color: 'var(--c-ink)' },
    '.cm-foldPlaceholder': { backgroundColor: 'var(--c-hover)', border: 'none', borderRadius: '4px', color: 'var(--c-muted)', padding: '0 5px', margin: '0 4px' },
    '.cm-activeLine': { backgroundColor: 'var(--c-hover)' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--c-ink)' },
    '.cm-cursor': { borderLeftColor: 'var(--c-accent)', borderLeftWidth: '2px' },
    '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: 'color-mix(in srgb, var(--c-accent) 24%, transparent) !important' },
    '.cm-tooltip': { zIndex: 'var(--z-index-menu)', backgroundColor: 'var(--c-surface)', border: '1px solid var(--c-line)', borderRadius: '5px', overflow: 'hidden', boxShadow: '0 12px 28px -12px rgba(20,24,18,.35)', fontFamily: 'var(--font-mono)', fontSize: 'var(--text-sm)', padding: '4px' },
    '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--c-active)', color: 'var(--c-ink)' },
    '.cm-tooltip.cm-tooltip-autocomplete > ul': { minWidth: '320px', maxWidth: '640px' },
    '.cm-tooltip-autocomplete ul li': { display: 'flex', alignItems: 'center', padding: '3px 8px !important', borderRadius: '5px' },
    '.cm-completionLabel': { whiteSpace: 'pre' },
    '.cm-completionDetail': { marginLeft: '10px', color: 'var(--c-syn-type)', fontStyle: 'normal' },
    '.cm-completionOrigin': { marginLeft: 'auto', paddingLeft: '16px', color: 'var(--c-faint)', whiteSpace: 'nowrap' },
    // Letter badges per kind, as DataGrip marks tables, columns, keywords and functions.
    '.cm-completionIcon': { width: '16px', height: '16px', padding: '0', marginRight: '8px', opacity: '1', display: 'inline-grid', placeItems: 'center', borderRadius: '4px', fontSize: '10px', fontWeight: '600', lineHeight: '1', flexShrink: '0' },
    '.cm-completionIcon-table, .cm-completionIcon-view': { color: 'var(--c-accent)', backgroundColor: 'color-mix(in srgb, var(--c-accent) 16%, transparent)' },
    '.cm-completionIcon-table:after': { content: "'T'" },
    '.cm-completionIcon-view:after': { content: "'V'" },
    '.cm-completionIcon-column': { color: 'var(--c-syn-type)', backgroundColor: 'color-mix(in srgb, var(--c-syn-type) 16%, transparent)' },
    '.cm-completionIcon-column:after': { content: "'c'" },
    '.cm-completionIcon-join': { color: 'var(--c-syn-string)', backgroundColor: 'color-mix(in srgb, var(--c-syn-string) 16%, transparent)' },
    '.cm-completionIcon-join:after': { content: "'⋈'" },
    '.cm-completionIcon-function': { color: 'var(--c-syn-number)', backgroundColor: 'color-mix(in srgb, var(--c-syn-number) 16%, transparent)' },
    '.cm-completionIcon-function:after': { content: "'f'" },
    '.cm-completionIcon-keyword, .cm-completionIcon-type, .cm-completionIcon-variable': { color: 'var(--c-muted)', backgroundColor: 'var(--c-hover)' },
    '.cm-completionIcon-keyword:after': { content: "'k'" },
    '.cm-completionIcon-type:after': { content: "'t'" },
    '.cm-completionIcon-variable:after': { content: "'b'" },
    '.cm-completionIcon-alias, .cm-completionIcon-schema': { color: 'var(--c-ink)', backgroundColor: 'var(--c-hover)' },
    '.cm-completionIcon-alias:after': { content: "'a'" },
    '.cm-completionIcon-schema:after': { content: "'S'" },
    '.cm-completionIcon-snippet': { color: 'var(--c-accent)', backgroundColor: 'var(--c-hover)' },
    '.cm-completionIcon-snippet:after': { content: "'⇥'" },
    // A list that opened by itself: a quiet highlight, as Enter does not take the item, and a key hint.
    '.cm-tooltip-autocomplete.cm-auto-open ul li[aria-selected]': { backgroundColor: 'var(--c-hover)' },
    '.cm-tooltip-autocomplete.cm-auto-open::after': { content: "'Tab to insert · ↵ new line · Esc to close'", display: 'block', padding: '4px 8px 2px', borderTop: '1px solid var(--c-line)', marginTop: '4px', color: 'var(--c-faint)', fontFamily: 'var(--font-sans)', fontSize: 'var(--text-2xs)' },
  });

  onMount(() => {
    view = new EditorView({
      parent: el,
      state: EditorState.create({
        doc: value,
        extensions: [
          codeFolding({ placeholderText: '…' }),
          statementFold,
          foldGutter({ markerDOM: chevron }),
          lineNumbers(),
          // CodeMirror draws the cursor: WebKit (Tauri) drops the native caret under the glass panels.
          drawSelection(),
          highlightActiveLine(),
          history(),
          keymap.of([
            { key: KEYS.run.combo, run: () => (onrun?.(), true) },
            { key: KEYS.runNew.combo, run: () => (onrunnew?.(), true) },
            { key: KEYS.runAll.combo, run: () => (onrunall?.(), true) },
            { key: KEYS.format.combo, run: () => { if (dialect !== 'redis') onformat?.(); return true; } },
            { key: KEYS.foldStatement.combo, run: toggleStatementFold },
            { key: KEYS.foldAll.combo, run: foldAll },
            { key: KEYS.unfoldAll.combo, run: unfoldAll },
            // Backspace between a pair that the editor closed deletes both.
            ...closeBracketsKeymap,
            // Tab inserts spaces at the cursor (or indents selected lines) instead of moving focus.
            {
              key: 'Tab',
              run: (v) => {
                // An open list takes Tab as DataGrip does: it inserts the selected item.
                if (acceptCompletion(v)) return true;
                if (v.state.selection.ranges.some((r) => !r.empty)) return indentMore(v);
                v.dispatch(v.state.replaceSelection(v.state.facet(indentUnit)), { scrollIntoView: true, userEvent: 'input' });
                return true;
              },
              shift: indentLess,
            },
            ...defaultKeymap,
            ...historyKeymap,
          ]),
          lang.of(langExt()),
          // Before `autocompletion`: both keymaps are highest precedence, and the first one listed runs first.
          autoOpenKeys,
          autocompletion({ addToOptions: [{ render: (c) => originDom(c as SqlCompletion), position: 90 }], tooltipClass: () => (autoOpened ? 'cm-auto-open' : '') }),
          autoOpen,
          // VS Code-style pairs: `'` gives `''` with the cursor between, and a closing bracket typed
          // over the one the editor added moves the cursor past it.
          closeBrackets(),
          EditorState.languageData.of(() => [{ autocomplete: sqlDialect ? sqlSource : dialect === 'mongo' ? mongoCompletions : redisCompletions }]),
          syntaxHighlighting(hl),
          theme,
          EditorView.updateListener.of((u) => {
            if (u.docChanged) value = u.state.doc.toString();
          }),
        ],
      }),
    });
    return () => view?.destroy();
  });

  $effect(() => {
    const ext = langExt();
    view?.dispatch({ effects: lang.reconfigure(ext) });
  });

  // Sync when the parent replaces the text (e.g. clicking a table in the sidebar).
  $effect(() => {
    const v = value;
    if (view && v !== view.state.doc.toString()) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: v } });
    }
  });
</script>

<div bind:this={el} class="h-full overflow-hidden"></div>
