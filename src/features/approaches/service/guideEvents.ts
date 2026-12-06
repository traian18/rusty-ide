// Tells the Guides page that guides changed elsewhere (a skill converted, a new guide made), and
// which one to show.

type Listener = (selectId?: string) => void;
const listeners = new Set<Listener>();

export function notifyGuidesChanged(selectId?: string): void {
  for (const listener of listeners) listener(selectId);
}

export function onGuidesChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
