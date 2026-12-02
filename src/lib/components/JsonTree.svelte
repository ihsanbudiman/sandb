<script lang="ts">
  import { ChevronDown, ChevronRight, Copy, LoaderCircle, Pencil, Trash2 } from '@lucide/svelte';
  import { copyValue, ejsonText, ejsonWrapper, isCutOff } from '../results';

  /** The page's documents as relaxed Extended JSON, one entry each; `more`/`onloadmore` are the run's Load more. `name` labels a lone value shown instead of documents. */
  let {
    documents,
    name,
    more = false,
    loading = false,
    onloadmore,
    editable = false,
    onedit,
    ondelete,
    isdeleted,
    oncopydocument,
    oncopyvalue,
    pendingedit,
  }: { documents: unknown[]; name?: string; more?: boolean; loading?: boolean; onloadmore?: () => void; editable?: boolean; onedit?: (index: number, path: string) => void; ondelete?: (index: number) => void; isdeleted?: (index: number) => boolean; oncopydocument?: (index: number) => void; oncopyvalue?: (index: number, path: string) => void; pendingedit?: (index: number, path: string) => string | undefined } = $props();

  // Open nodes by path (`0.address.city`): a path enters the map only when the user expands it, so a
  // collapsed subtree costs nothing — no child is built or rendered until then.
  let open = $state<Record<string, boolean>>({});
  // Long strings collapse to a cut preview until clicked.
  let full = $state<Record<string, boolean>>({});
  // Render the first screenful first. A sentinel adds batches while scrolling, so a 200-document
  // page does not pay the DOM cost of documents the user has not reached yet.
  let shownCount = $state(25);
  let sentinel = $state<HTMLDivElement>();
  let priorDocuments: unknown[] | undefined;
  $effect(() => {
    if (documents !== priorDocuments) {
      const append = !!priorDocuments?.length && documents.length > priorDocuments.length && documents[0] === priorDocuments[0] && documents[priorDocuments.length - 1] === priorDocuments[priorDocuments.length - 1];
      priorDocuments = documents;
      if (!append) shownCount = 25;
    }
  });
  $effect(() => {
    if (!sentinel) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) shownCount = Math.min(documents.length, shownCount + 25);
    });
    observer.observe(sentinel);
    return () => observer.disconnect();
  });
  const visibleDocuments = $derived(documents.slice(0, shownCount));

  // The first document starts open like a Compass sample. Other documents show a scalar preview
  // collapsed; rendering every top-level field of a 200-document page costs hundreds of milliseconds.
  const isOpen = (path: string) => open[path] ?? path === '0';
  const toggle = (path: string) => (open[path] = !isOpen(path));

  // Arrays, plain objects and documents have children; EJSON wrappers and scalars are leaves.
  const isBranch = (v: unknown) =>
    (Array.isArray(v) && v.length > 0) ||
    (v !== null && typeof v === 'object' && !Array.isArray(v) && !ejsonWrapper(v) && Object.keys(v).length > 0);

  /** Children of an open branch, built only while it is open. */
  const kidsOf = (v: unknown, path: string): { path: string; label: string; value: unknown }[] =>
    Array.isArray(v)
      ? v.map((x, i) => ({ path: `${path}.${encodeURIComponent(String(i))}`, label: String(i), value: x }))
      : Object.entries(v as Record<string, unknown>).map(([k, x]) => ({ path: `${path}.${encodeURIComponent(k)}`, label: k, value: x }));

  /** Preview of a collapsed document: its _id in mongosh style, cut short. */
  const idOf = (doc: unknown) => {
    const id = doc !== null && typeof doc === 'object' && !Array.isArray(doc) ? (doc as Record<string, unknown>)._id : undefined;
    const text = id === undefined ? 'no _id' : ejsonText(id);
    return text.length > 48 ? text.slice(0, 47) + '…' : text;
  };

  const copyNode = (v: unknown) => navigator.clipboard?.writeText(copyValue(v)).catch(() => {});
  // Path segments are URI-encoded so a literal dot inside a Mongo key stays distinct from a nested path separator.
  const pathParts = (path: string) => path.split('.').map(decodeURIComponent);
  const fieldParts = (path: string) => pathParts(path).slice(1);
  const fieldPath = (path: string) => fieldParts(path).join('.');
  const docIndex = (path: string) => Number(pathParts(path)[0]);
  const dottedField = (path: string) => fieldParts(path).some((part) => part.includes('.'));
  const hasCutOff = (v: unknown): boolean => {
    if (typeof v === 'string') return isCutOff(v);
    if (Array.isArray(v)) return v.some(hasCutOff);
    return v !== null && typeof v === 'object' && Object.values(v).some(hasCutOff);
  };
  const copyAt = (path: string, value: unknown, doc: boolean) => {
    if (doc && oncopydocument) return oncopydocument(docIndex(path));
    if (!dottedField(path) && oncopyvalue) return oncopyvalue(docIndex(path), fieldPath(path));
    copyNode(value);
  };
  const uncopyable = (path: string, value: unknown, doc: boolean) => !doc && dottedField(path) && hasCutOff(value);

  const NUMERIC = new Set(['$numberLong', '$numberDecimal', '$numberInt', '$numberDouble']);
  /** Syntax color of a value, in the editor's palette. For a wrapper (`ObjectId("…")`) it is the color of its argument. */
  const tone = (v: unknown) => {
    if (v === null) return 'italic text-faint';
    if (typeof v === 'string') return 'tok-str';
    if (typeof v === 'number') return 'tok-num';
    if (typeof v === 'boolean') return 'tok-kw';
    const w = ejsonWrapper(v);
    if (w) return NUMERIC.has(w[0]) ? 'tok-num' : 'tok-str';
    return 'text-faint';
  };
  /** `Name(args)` parts of a wrapper's mongosh text, so the name and the argument take different colors. */
  const callOf = (v: unknown, text: string) => (ejsonWrapper(v) ? /^(\w+)\((.*)\)$/s.exec(text) : null);
  /** Size of a branch: `3 items` or `4 fields`. */
  const sizeOf = (v: unknown) => {
    const n = Array.isArray(v) ? v.length : Object.keys(v as object).length;
    return Array.isArray(v) ? `${n} item${n === 1 ? '' : 's'}` : `${n} field${n === 1 ? '' : 's'}`;
  };
  const idValue = (doc: unknown) =>
    doc !== null && typeof doc === 'object' && !Array.isArray(doc) ? (doc as Record<string, unknown>)._id : undefined;

  /** Scalar fields shown in a collapsed document row, after `_id`. Branches stay behind expansion. */
  const previewOf = (doc: unknown) =>
    doc !== null && typeof doc === 'object' && !Array.isArray(doc)
      ? Object.entries(doc as Record<string, unknown>).filter(([k, v]) => k !== '_id' && !isBranch(v)).slice(0, 3)
      : [];
</script>

<div class="min-w-0 p-2 font-mono text-sm leading-5 select-text">
  {#if documents.length}
    {#each visibleDocuments as doc, i (i)}
      <article class="mb-1.5 rounded-lg border border-line/80 bg-panel px-1.5 py-1 shadow-sm [content-visibility:auto] [contain-intrinsic-size:auto_42px] last:mb-0 {isdeleted?.(i) ? 'opacity-55 grayscale' : ''}" title={isdeleted?.(i) ? 'Marked for deletion' : undefined}>
        {@render node(String(i), name ?? String(i), doc, 0, name ? '' : idOf(doc))}
      </article>
    {/each}
  {:else}
    <div class="text-muted">No documents</div>
  {/if}
  {#if shownCount < documents.length}
    <div bind:this={sentinel} class="flex h-8 items-center justify-center text-xs text-faint" aria-hidden="true">Loading documents…</div>
  {/if}
  {#if more && onloadmore}
    <div class="pt-1 pl-0.5">
      <button class="btn btn-sm btn-ghost" disabled={loading} onclick={() => onloadmore?.()}>
        {#if loading}<LoaderCircle size={12} class="motion-safe:animate-spin" /> Loading more…{:else}<ChevronDown size={12} /> Load more{/if}
      </button>
    </div>
  {/if}
</div>

{#snippet val(v: unknown, text: string)}
  {@const call = callOf(v, text)}
  {#if call}<span class="tok-type">{call[1]}</span><span class="text-faint">(</span><span class={tone(v)}>{call[2]}</span><span class="text-faint">)</span>{:else}<span class={tone(v)}>{text}</span>{/if}
{/snippet}

{#snippet node(path: string, label: string, value: unknown, depth: number, hint: string)}
  {@const doc = depth === 0 && !name}
  <div class="group/n flex items-start gap-0.5 rounded px-0.5 hover:bg-hover">
    {#if isBranch(value)}
      <button
        class="focus-ring flex size-5 shrink-0 items-center justify-center rounded text-faint hover:bg-active hover:text-ink"
        aria-expanded={isOpen(path)}
        aria-label={isOpen(path) ? `Collapse ${label}` : `Expand ${label}`}
        onclick={() => toggle(path)}
      >
        {#if isOpen(path)}<ChevronDown size={13} />{:else}<ChevronRight size={13} />{/if}
      </button>
      <button class="focus-ring flex min-w-0 flex-1 items-baseline gap-2 truncate rounded text-left" onclick={() => toggle(path)}>
        <span class="shrink-0 {doc ? 'min-w-[2ch] text-faint tabular-nums' : 'font-medium text-ink'}">{label}</span>
        {#if doc && hint && !isOpen(path)}
          <span class="flex min-w-0 items-baseline gap-2 truncate">
            <span class="shrink-0"><span class="mr-1 text-faint">_id:</span>{@render val(idValue(value), hint)}</span>
            {#each previewOf(value) as [k, v] (k)}
              <span class="shrink-0"><span class="mr-1 text-faint">{k}:</span>{@render val(v, ejsonText(v))}</span>
            {/each}
          </span>
        {/if}
        <span class="shrink-0 rounded bg-sunken px-1.5 text-2xs leading-4 text-faint shadow-[inset_0_0_0_1px_var(--c-line)]">{sizeOf(value)}</span>
      </button>
    {:else}
      <span class="w-5 shrink-0"></span>
      <span class="shrink-0 font-medium text-ink">{label}<span class="text-faint">:</span></span>
      {@const pending = depth > 0 ? pendingedit?.(docIndex(path), fieldPath(path)) : undefined}
      {#if pending !== undefined}
        <span class="ml-1.5 min-w-0 flex-1 break-all rounded bg-warn-soft px-1 -mx-1" title="Pending edit">{pending}</span>
      {:else if typeof value === 'string' && value.length > 80}
        <button
          class="focus-ring tok-str ml-1.5 min-w-0 flex-1 cursor-pointer rounded text-left break-all whitespace-pre-wrap hover:underline"
          title={full[path] ? undefined : 'Show full value'}
          onclick={() => (full[path] = !full[path])}
        >{full[path] ? JSON.stringify(value) : JSON.stringify(value).slice(0, 81) + '…'}</button>
      {:else}
        <span class="ml-1.5 min-w-0 flex-1 break-all">{@render val(value, ejsonText(value))}</span>
      {/if}
    {/if}
    {#if editable && onedit && depth > 0 && !isBranch(value)}
      <button
        class="focus-ring shrink-0 rounded p-0.5 text-faint opacity-0 group-hover/n:opacity-100 focus-visible:opacity-100 hover:bg-active hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-faint"
        disabled={dottedField(path)}
        title={dottedField(path) ? 'Editing field names containing dots is not supported' : `Edit ${label}`}
        aria-label={`Edit ${label}`}
        onclick={() => onedit(docIndex(path), fieldPath(path))}
      ><Pencil size={12} /></button>
    {/if}
    {#if editable && ondelete && doc}
      <button
        class="focus-ring shrink-0 rounded p-0.5 text-faint opacity-0 group-hover/n:opacity-100 focus-visible:opacity-100 hover:bg-active hover:text-danger"
        title="Delete document"
        aria-label="Delete document"
        onclick={() => ondelete(docIndex(path))}
      ><Trash2 size={12} /></button>
    {/if}
    <button
      class="focus-ring shrink-0 rounded p-0.5 text-faint opacity-0 group-hover/n:opacity-100 focus-visible:opacity-100 hover:bg-active hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-faint"
      disabled={uncopyable(path, value, doc)}
      title={uncopyable(path, value, doc) ? 'Copying truncated values inside dotted field names is not supported' : doc ? 'Copy document' : 'Copy value'}
      aria-label={doc ? 'Copy document' : `Copy value of ${label}`}
      onclick={() => copyAt(path, value, doc)}
    ><Copy size={12} /></button>
  </div>
  {#if isOpen(path) && isBranch(value)}
    <div class="ml-3 border-l border-line pl-1.5">
      {#each kidsOf(value, path) as k (k.path)}
        {@render node(k.path, k.label, k.value, depth + 1, '')}
      {/each}
    </div>
  {/if}
{/snippet}
