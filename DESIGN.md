# sandb design system: "Print"

This guide tells you how to make sandb screens. Read it before you change UI code.
It describes the code in `src/app.css` on 2026-11-29. If the code and this guide do not agree, the code is correct.
Then update this guide.

- Source of the look: the sandb landing page, `../sandb-redesign/index.html` and `../sandb-redesign/styles.css` (outside this repo).
- Live version: `design.html`. Open `<test-env URL>/design.html`. It loads the real `src/app.css`, so it always shows
  the current tokens and parts. It has a light/dark switch. `src/app.css` has `@source '../design.html'`, so Tailwind
  makes the classes that the page uses. Keep this line.
- Reference screen: the query workspace (`src/App.svelte`, query page). It is the first page in the new design.
- Run the app: `pnpm test-env mock` (needs bash 4.3 or later, for example `/opt/homebrew/bin/bash`).
  Open the URL that it prints. Use only the mock backend. Read the "never test with the user's data" rules in
  `AGENTS.md`.

## 1. Idea

sandb looks like a **screenprint on paper**:

1. **Paper and ink.** Warm cream paper, green-black ink. No pure white, no pure black, no gray.
2. **Ruled cells, not cards.** Panels touch. A 1px rule separates them. No floating cards, no gaps, no shadows on panels.
3. **Three inks.** Print blue, red and green. They come from the PostgreSQL, Redis and MongoDB plates on the site.
   Use them for meaning (accent, engine, code), not for decoration.
4. **Square and small.** Corners are 3–4px. Controls are compact, because this is a desktop tool.
5. **Mono for labels and data.** Section labels are mono capitals. Data, types and counts are mono.

Test for a new UI part: does it look like it is printed on the landing page? If it looks like a floating SaaS card, it
is wrong.

## 2. Color tokens

Always use the Tailwind token names (`bg-surface`, `text-muted`, `border-rule`). Do not write hex values or Tailwind
palette colors (`red-500`, `sky-700`, `stone-400`) in components. Each token has a light and a dark value, so the
token names give you dark mode automatically.

### 2.1 Neutrals

| Token | Light | Dark | Use |
|---|---|---|---|
| `canvas` | `#f0eddf` | `#131611` | Window chrome: title bar, sidebar. Site: section paper. |
| `surface` | `#f7f3e8` | `#191c17` | Work panes: editor, results, assistant, pages, menus, dialogs. Site: page paper. |
| `sunken` | `#f0eddf` | `#131611` | Areas inside a pane that sit lower. |
| `field` | `#fbf9f2` | `#20241e` | Text fields, unchecked checkboxes. Site: specimen card. |
| `raised` | `#fbf9f2` | `#282c25` | Small parts that sit higher than a surface. |
| `line` | `#e6e4d8` | `#262a23` | Dividers inside a pane: table rows, list rows. |
| `rule` | `#c9c7b8` | `#353a31` | Edges: pane borders, control borders, header rules. |
| `ink` | `#20251e` | `#ece6d3` | Main text. |
| `muted` | `#53594e` | `#bcb8a6` | Second text, idle controls. |
| `faint` | `#64695d` | `#94937f` | Hints, types, counts, row numbers, unchecked box borders. |
| `hover` | accent 7% | cream 6% | Hover wash. |
| `active` | accent 12% | cream 11% | Pressed or selected wash. |

Rules:
- `line` versus `rule`: use `rule` when the line is an edge of a thing. Use `line` when the line is between rows.
- `faint` text has 4.5:1 contrast or more on `canvas`, `surface` and `sunken`. Do not make it lighter.
- Never use `border-line` for the only edge of a control (checkbox, field). It is too light. Use `border-rule`
  or `border-faint`.

### 2.2 Accent

| Token | Light | Dark | Use |
|---|---|---|---|
| `accent` | `#1c4592` print blue | `#fff7df` cream | Primary button, picked segment, open tab bar, checked box, links. |
| `accent-fg` | `#fff9e8` | `#20251e` | Text on an `accent` fill. |
| `focus` | `#ce822e` | `#ce822e` | Keyboard focus outline only. |

- Light mode is "blue ink on cream". Dark mode is "cream on ink", as the cream button on the site's blue hero.
- Dark mode has **no blue or yellow fills**. The user rejected a navy theme and a sand accent. Do not add them back.
- One `btn-primary` per area. It marks the main action (Run, Save, Create).

### 2.3 Status

| Token | Light | Dark | Use |
|---|---|---|---|
| `danger` / `danger-soft` | `#a43020` | `#ff8f7a` | Production, destructive actions, errors. |
| `warn` / `warn-soft` | `#8a5a0b` | `#e9b45e` | Write statements, staging, open transactions. |
| `ok` / `ok-soft` | `#126042` | `#74d3a4` | Read statements, success. |

Each `*-soft` token is a light wash of its color. Use it as a background behind text of the same color.

### 2.4 Engine inks

| Engine | Token | Light | Dark |
|---|---|---|---|
| PostgreSQL | `eng-pg` | `#1c4592` | `#9db8ff` |
| Redis | `eng-redis` | `#a43020` | `#ff8f7a` |
| MongoDB | `eng-mongo` | `#126042` | `#74d3a4` |
| MySQL / MariaDB | `eng-mysql` | `#8a4a12` | `#f0ae6e` |
| SQLite | `eng-sqlite` | `#5a4691` | `#c3b1f5` |

- Get the class from `engines[engine].badge` in `src/lib/connections.svelte.ts`. Do not write it again.
- Use engine ink only for the engine's identity: the `EngineBadge` (`PG`, `RD`), the "POSTGRESQL QUERY" label,
  engine marks. Do not paint buttons or panels in engine ink.

### 2.5 Code colors

| Token | Light | Dark | Applies to |
|---|---|---|---|
| `--c-syn-keyword` | accent blue | `#9db8ff` | Keywords (bold 600) |
| `--c-syn-string` | `#126042` | `#74d3a4` | Strings |
| `--c-syn-number` | `#a43020` | `#ff8f7a` | Numbers |
| `--c-syn-type` | `#53594e` | `#bcb8a6` | Types |
| `faint`, italic | | | Comments |
| `muted` | | | Operators, punctuation |

- Code uses the three inks only. Do not add purple or orange for code.
- Keywords have their own token. Do not set them to `--c-accent`. In dark mode the accent is cream, and cream keywords
  look the same as normal text.
- The same colors apply in `SqlEditor.svelte`, `MongoFilterInput.svelte` and `.tok-*` (`src/lib/highlight.ts`).

### 2.6 Charts

`src/lib/charts.ts`: `LIGHT` and `DARK` palettes start with blue, red, green. `PRINT_COLORS` is for PDF export.

## 3. Type

| Font | Token | Use |
|---|---|---|
| Geist | `font-sans` | All UI text. |
| Geist Mono | `font-mono` | Code, data cells, column names, types, counts, times, labels (`eyebrow`, `tag`, `th`). |
| Baskerville | `font-serif` | Only the italic accent word in a big heading. |

The fonts are in `src/assets/fonts/` (SIL OFL). The CodeMirror themes use `var(--font-mono)`. Do not write a font name
in a component.

Size scale (use only these):

| Class | Size | Use |
|---|---|---|
| `text-2xs` | 10.5px | Labels, tags, types, keys |
| `text-xs` | 11.5px | Metadata, footers, counts |
| `text-sm` | 12.5px | Controls, list rows, menus |
| `text-base` | 13px | Body, editor |
| `text-lg` | 14px | Dialog titles |

Do not add new `text-[Npx]` values. One exception is the display heading below.

### 3.1 Label: `eyebrow`

Mono capitals, `0.075em` letter spacing, `text-2xs`. Use it for pane titles and section names: `CONNECTIONS`,
`ASSISTANT`, `POSTGRESQL QUERY`. Add a color: `text-muted` normally, or the engine ink.

### 3.2 Display heading

Use it only for an empty state or an intro. Example from `ChatTranscript.svelte`:

```svelte
<h2 class="text-[28px] leading-[1.05] font-medium tracking-[-0.06em]">
  Ask about <em class="font-serif font-normal tracking-[-0.04em]">your data.</em>
</h2>
```

Use one heading on each screen. The serif part is the last 1–3 words, and it ends with a period. Do not use the serif
style in buttons, menus or body text.

## 4. Shape and depth

- Radius: `rounded-md` = 3px (controls), `rounded-lg`/`rounded-xl` = 4px (popovers, dialogs). Panels have no radius.
  Use `rounded-full` only for status dots and switches.
- Panels have no shadow. Only floating layers have a shadow: `popover` (menus) and `dialog`.
- Hover does not move a control. Hover changes only color (`hover` wash, or text changes to `accent`).

## 5. Layout

```
┌──────────────┬─────────────────────────────────┬──────────────┐
│ ✱ sandb   ▢  │ Query 1 │ Query 2 │ +            │            ▢ │  title bar: canvas, 40px
├──────────────┼─────────────────────────────────┼──────────────┤  ← 1px rule
│ sidebar      │ pane header (44px), rule below   │ ASSISTANT    │
│ canvas       │ editor          surface          │ surface      │
│              ├─────────────────────────────────┤              │
│              │ results                          │              │
└──────────────┴─────────────────────────────────┴──────────────┘
        ↑ 1px rule (splitter)          ↑ 1px rule (border-l on the assistant)
```

- The panes touch. The splitter is an 8px grab zone. A 1px `bg-rule` line is drawn in its center.
- A panel that sits on a higher layer must draw its own edge. Example: the assistant has `border-l border-rule`.
  If the line is on a splitter below a panel, the panel covers the line (a known bug, now fixed).
- Pane header: `h-pane-header` (44px), `border-b border-line`.
- Use the heights from `@theme`: `h-page-header` 48, `h-pane-header` 44, `h-sub-toolbar` 36, `h-list-row` 26,
  `h-rich-menu-row` 32.
- Use the z-index scale: `z-sticky` 10, `z-running` 20, `z-chat` 30, `z-menu` 40, `z-dialog` 50, `z-toast` 60.

## 6. Components

Use these utilities from `src/app.css`. Do not make a new style for a thing that is already in this list.

### 6.1 Buttons

| Class | Look | Use |
|---|---|---|
| `btn btn-primary` | Solid accent | The main action. |
| `btn btn-secondary` | Transparent, 1px `rule` edge | Second actions in dialogs. As the site's glass button. |
| `btn btn-ghost` | No edge, wash on hover | Toolbar actions, icon buttons. |
| `btn btn-danger` | Solid danger | Destructive confirm only. |
| `btn-on` + `aria-pressed` | `active` wash | Toggle buttons (sidebar, results, edit mode). |
| `btn-sm` | 24px high | In footers and dense bars. |

Icon-only buttons need `aria-label` and `title`. Use `size-7 p-0` (or `size-6 p-0` with `btn-sm`).

### 6.2 Segmented control: `seg`, `seg-item`, `seg-on`

Ruled cells that touch, with an edge around them. The picked cell is a solid `accent` fill with `accent-fg` text.
This is the site's engine picker. Give the items `role="tab"` and `aria-selected`.

### 6.3 Tabs (title bar)

- Ruled cells: `border-r border-rule`, and the strip has `border-l border-rule`. No rounded pills.
- Open tab: `tab-on` (surface fill and a 2px accent bar on top).
- Production tab: `bg-danger-soft`, red text and a red icon. The open production tab has a 2px **danger** bar.
  See section 7.

### 6.4 Lists and menus

- `nav-item`: sidebar and tree rows, 26px. On hover: `hover` wash, and the text changes to `accent`.
- `nav-item-active`: the current page.
- `menu-item`: rows in a `Menu` popover. Use `role="menuitem"` and `tabindex="-1"`.
- Suggestion or choice lists: a ruled list, not separate boxes:

```svelte
<div class="divide-y divide-line border-y border-rule">
  <button class="focus-ring flex w-full px-1 py-2.5 text-left text-sm text-muted hover:bg-hover hover:text-accent">…</button>
</div>
```

- If a row has a hover action button (`•••`), add `group-hover:pr-7 group-focus-within:pr-7` to the row. Then the
  badges move left and stay visible. Do not hide badges on hover.

### 6.5 Fields and choices

- `input` (32px) or `input input-sm` (28px). `field` fill, `rule` edge. On focus, the edge and a 1px ring change to
  `accent`. No soft glow.
- `select-native` + `input`: native select for long lists. For short lists, use `ui/Select.svelte`.
- Native checkbox, radio and range get `accent-color` automatically.
- Custom checkbox (as in `ChatScope.svelte`): unchecked `border-faint bg-field`, checked
  `border-accent bg-accent text-accent-fg` with a 12px `Check` icon.
- `ui/Switch.svelte` for on/off settings.

### 6.6 Labels and stamps

| Class | Look | Use |
|---|---|---|
| `eyebrow` | Mono capitals | Pane and section titles. |
| `tag` + a text color | Mono stamp, 1px edge in its own color at 35% | Environment, read-only, PK, status. Example: `tag text-danger`. |
| `chip` / `chip-on` | Small ruled button, solid accent when on | Filters, toggles in a row. |
| `label` | `text-xs` muted | Form field labels. |
| `th` | Mono `text-2xs` faint | Column types, table metadata. |
| `kbd` | Small ruled key | Shortcut hints. |

### 6.7 Tables (results grid)

Use the style of the specimen table on the site:
- Header: column name in mono semibold `ink`, then its type in `th`. `border-b border-rule` under the header.
- Rows: `border-b border-line` only. **No vertical lines between columns.**
- Numbers and counts: mono, `tabular-nums`, aligned right.
- Row numbers: `text-2xs`, `faint`.

### 6.8 Popovers and dialogs

- `popover`: surface, 4px corners, `rule` edge, soft shadow. Use `ui/Menu.svelte`. It has keyboard support and focus
  return.
- Dialog: `dialog-backdrop` > `dialog` > `dialog-head` + `dialog-body` + `dialog-foot`. Use `Modal.svelte` or
  `ask()` / `ui/ConfirmDialog.svelte`. Do not use `window.confirm()`.

### 6.9 Empty states

`ui/EmptyState.svelte`: icon, title, hint, and an optional action. For an intro screen, you can use one display
heading (section 3.2).

## 7. Production and safety cues

These cues are safety features. Do not remove them or make them weaker. Ask the user first.

A production connection shows:
1. **The tab is red:** `bg-danger-soft`, red text and icon, and a red top bar on the open tab.
2. **A red 2px line on top of the work pane** for all views of that tab (editor, table data, properties).
   The user said that this line is important. Keep it.
3. **`production` stamp** (`EnvironmentBadge`, `tag text-danger` with a shield icon) in the target bar and the tree.
4. **A red line** on the left of the expanded tree of that connection.

- The red underline under a production tab is removed. The red tab replaces it. Do not add it back.
- Red always means danger in this app. Do not use `danger` for decoration. Redis uses `eng-redis` only in its
  `RD` mark.

## 8. Accessibility

- Text contrast: 4.5:1 or more against its background, in light and dark mode. Check new color pairs with a contrast
  tool.
- Focus: all interactive parts use `focus-ring` (2px `focus` orange outline). Do not remove outlines.
- Do not show a state only with color. Production also has the word "production" and a shield icon.
- Motion: 120–180ms. Use `motion-safe:` for transitions. All animations stop when `prefers-reduced-motion` is set.
- Keep all `aria-label`, `title`, `role` and safety prompts when you restyle a component.

## 9. Do and do not

| Do | Do not |
|---|---|
| Use token classes (`bg-surface`, `text-faint`) | Use hex, `white`, `black`, `gray-*`, `stone-*`, `sky-*` |
| Draw a 1px `rule` between touching panels | Put gaps and rounded cards between panels |
| Use the `eyebrow` style for pane titles | Use big bold sans titles in panes |
| Use mono for data, types, counts | Use sans for numbers in tables |
| Use a hover wash and an accent text color | Move or scale controls on hover |
| Use `tag` stamps | Use rounded pill badges with a gray fill |
| Use one primary button in each area | Use two solid buttons next to each other |
| Use the three inks for code | Use purple or orange syntax colors |
| Use cream as the dark accent | Use navy, blue or sand fills in dark mode |

## 10. How to restyle a page

1. Read this guide and the page's component. Read its callers.
2. Replace the old styles with the utilities in section 6. Remove gaps and radius between panes. Add rules.
3. Change the page title to `eyebrow`, or to one display heading for an empty or intro state.
4. Change tables to section 6.7 and lists to section 6.4.
5. Search the files that you changed. They must not contain raw colors or new `text-[Npx]` values:
   `rg -n "#[0-9a-fA-F]{3,6}|(red|sky|stone|gray|amber|emerald|violet|orange)-[0-9]|text-\[" <files>`
6. Run `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json`. You must get 0 errors and
   0 warnings.
7. Start `pnpm test-env mock`. Look at the page in light mode and in dark mode (moon button in the sidebar).
   Check hover, focus, empty, loading and error states.
8. Change only the files of your page. If a shared utility must change, write the reason, and check all pages that
   use it.

## 11. Status and open items

| Area | State |
|---|---|
| Tokens, fonts, shared utilities (`app.css`) | Done |
| Query workspace (title bar, sidebar, editor, results, assistant) | Done, reviewed by the user |
| Table view (data and properties) | Done: eyebrow pane titles, specimen tables (6.7) with no vertical lines, mono data and types, tag stamps, flat ER panels, native filter select with the `select-native` chevron, Print JSON tree (Mongo) and edit dialogs (Redis/Mongo). Checked in light and dark for PostgreSQL (production), MongoDB and Redis. |
| Settings page | Done: eyebrow page title and section names, a `seg` section picker in the page header, ruled sections and ruled lists instead of cards. Checked in light and dark on the mock backend. |
| Audit, Schedules pages | Done: eyebrow page titles (PageHeader), Audit table follows 6.7 with `tag` type stamps and mono times/counts, SchedulerPage detail is ruled sections instead of `card` boxes and its runs are a ruled list (6.4), the overview table follows 6.7 with no floating card wrapper, run output tables and error banners use `rule` edges. Saved queries tab: eyebrow header, print-style empty state. |
| Dialogs, menus, toasts and command palette | Done: all parts were already on the shared utilities, so they got the tokens; the palette's top layout now shares the `dialog-backdrop` scrim, and the chat composer box takes the print focus style (`rule` edge, 1px accent ring). Checked in light and dark: Cmd+K palette, connection actions menu, tab right-click menu, model picker, dialog shell (Edit connection) and toasts. |
| Dialogs part A (connection, delete connection, schedule, schema change/form, edit save) | Done: the connection engine picker is now the site's picker as a `seg` strip (picked engine in solid ink), one `btn-primary` and `btn-secondary` second actions in each dialog, `btn-danger` only on destructive confirms, and sunken statement previews and group boxes take a `rule` edge. Typed confirmations and safety text untouched. |
| Dialogs part B (exports, mongo write/value/schema, redis key, pending tx, query params, safeguard, table danger, what's new, prod ack) | Done: already on the shared dialog utilities, so they took the tokens; sunken statement previews now carry the `rule` edge and bordered list boxes use `rule`, one `btn-primary` per dialog, `btn-danger` only on destructive confirms. Typed confirmations and safety text untouched. |

Known issues:
- The 1px rule under the title bar also goes under the open tab, so the tab does not join the pane below it.
  Not fixed: the tab strip scrolls on the x axis, so it clips anything that goes below it. A fix needs a
  layout change (for example, draw the rule per tab cell). Do not fix it with a negative margin.
- `SANDB_UI_POLISH_PLAN.md` gives the old amber accent and soft cards. This guide replaces those parts of
  that plan. Its rules for behavior and accessibility still apply.

## 12. Files

| File | Contains |
|---|---|
| `src/app.css` | All tokens (`@theme`, `:root`, `.dark`) and utilities |
| `design.html` | Live design guide (this guide as a page) |
| `src/assets/fonts/` | Geist, Geist Mono, license |
| `src/lib/connections.svelte.ts` | `engines` (engine ink classes), `envDot`, `envTag` |
| `src/lib/charts.ts` | Chart palettes |
| `src/lib/components/SqlEditor.svelte` | Editor theme and code colors |
| `src/lib/components/ui/` | Shared components: `Menu`, `Select`, `Switch`, `EmptyState`, `PageHeader`, `ConfirmDialog` |
| `src/App.svelte` | Layout, title bar, tabs, production cues |
