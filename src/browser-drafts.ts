import type { Draft } from "./document-session";
import { readDraft, store } from "./storage";

const legacyKey = "quil.draft";
const draftPrefix = "quil.draft.";
const currentKey = "quil.current-draft";
const handoffKey = "quil.reload-draft";

export interface BrowserDraft extends Draft {
  id: string;
  updatedAt: number;
  mixedSource?: string;
}

export function newBrowserDraftId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (value) =>
    value.toString(16).padStart(8, "0"),
  ).join("");
}

function readBrowserDraft(id: string): BrowserDraft | undefined {
  if (id === legacyKey) {
    const draft = readDraft();
    if (draft) return { ...draft, id, updatedAt: 0 };
    return;
  }
  try {
    const draft = JSON.parse(localStorage.getItem(draftPrefix + id) ?? "null");
    if (typeof draft?.text === "string" && typeof draft.name === "string")
      return { ...draft, id };
  } catch {
    // Another draft can still be recovered if this key is unreadable.
  }
}

export function browserDrafts() {
  const drafts: BrowserDraft[] = [];
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (!key?.startsWith(draftPrefix)) continue;
      const draft = readBrowserDraft(key.slice(draftPrefix.length));
      if (draft) drafts.push(draft);
    }
  } catch {
    // Private or restricted browsing can deny access to localStorage.
  }
  const legacy = readBrowserDraft(legacyKey);
  if (legacy) drafts.push(legacy);
  return drafts.sort((a, b) => b.updatedAt - a.updatedAt);
}

// New tabs may inherit the opener's sessionStorage. Only a departing writer
// can hand off its ID, and only to the very next reload of this tab.
export function handoffBrowserDraft(id: string) {
  try {
    if (sessionStorage.getItem(currentKey) === id)
      sessionStorage.setItem(handoffKey, id);
  } catch {}
}

export function initialBrowserDraft() {
  let id: string | null = null;
  let writer: string | null = null;
  try {
    id = sessionStorage.getItem(currentKey);
    const handoff = sessionStorage.getItem(handoffKey);
    sessionStorage.removeItem(handoffKey);
    const navigation = performance.getEntriesByType("navigation")[0] as
      PerformanceNavigationTiming | undefined;
    if (navigation?.type === "reload") writer = handoff;
  } catch {}
  // An empty selection means the user explicitly closed the document.
  const draft =
    id === null ? browserDrafts()[0] : id ? readBrowserDraft(id) : undefined;
  rememberBrowserDraft(draft?.id ?? "");
  const writerId =
    draft && draft.id !== legacyKey && draft.id === writer
      ? draft.id
      : newBrowserDraftId();
  return { draft, writerId };
}

export function rememberBrowserDraft(id: string) {
  try {
    sessionStorage.setItem(currentKey, id);
  } catch {}
}

export function writeBrowserDraft(draft: BrowserDraft) {
  if (!store(draftPrefix + draft.id, draft)) return false;
  rememberBrowserDraft(draft.id);
  return true;
}
