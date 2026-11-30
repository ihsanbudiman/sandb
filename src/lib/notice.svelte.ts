/** How long a notice shows. Keep these short: a toast is a transient confirmation, not a second status bar. */
const TOAST_MS = { ok: 3500, okWithAction: 6000, error: 8000 } as const;

/** An outcome that has no other place to show it (a count, an export, a save, an error). */
export interface Notice {
  id: number;
  ok: boolean;
  text: string;
  action?: { label: string; run: () => void };
}

const LIMIT = 3;
export const notice = $state({ list: [] as Notice[] });

let seq = 0;
const timers = new Map<number, ReturnType<typeof setTimeout>>();

export function notify(ok: boolean, text: string, action?: Notice['action']) {
  // A repeated outcome refreshes its toast instead of stacking copies of the same message.
  const existing = notice.list.find((n) => n.ok === ok && n.text === text && n.action?.label === action?.label);
  if (existing) {
    existing.action = action;
    clearTimeout(timers.get(existing.id));
    timers.set(existing.id, setTimeout(() => dismissNotice(existing.id), ok ? (action ? TOAST_MS.okWithAction : TOAST_MS.ok) : TOAST_MS.error));
    return;
  }
  if (notice.list.length === LIMIT) dismissNotice(notice.list[0].id);
  const id = ++seq;
  notice.list.push({ id, ok, text, action });
  timers.set(id, setTimeout(() => dismissNotice(id), ok ? (action ? TOAST_MS.okWithAction : TOAST_MS.ok) : TOAST_MS.error));
}

export function dismissNotice(id: number) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  const i = notice.list.findIndex((n) => n.id === id);
  if (i >= 0) notice.list.splice(i, 1);
}
