import type { Draft } from "./document-session";
import type { Mode } from "./live-preview";
export interface Settings {
  mode: Mode;
  ratio: number;
  syncScroll: boolean;
  showLineNumbers: boolean;
  sidebar: boolean;
  navigation: boolean;
  typewriter: boolean;
  dim: boolean;
}
export const defaults: Settings = {
  mode: "focus",
  ratio: 0.5,
  syncScroll: true,
  showLineNumbers: true,
  sidebar: true,
  navigation: true,
  typewriter: false,
  dim: false,
};
export function readSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem("quil.settings") || "{}");
    return {
      mode: ["focus", "split", "source"].includes(s.mode) ? s.mode : "focus",
      ratio:
        typeof s.ratio === "number" && Number.isFinite(s.ratio)
          ? Math.max(0.2, Math.min(0.8, s.ratio))
          : 0.5,
      ...Object.fromEntries(
        Object.entries(defaults)
          .filter(([k, v]) => typeof v === "boolean")
          .map(([k, v]) => [k, typeof s[k] === "boolean" ? s[k] : v]),
      ),
    } as Settings;
  } catch {
    return { ...defaults };
  }
}
export function store(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
export function readDraft(): Draft | null {
  try {
    const v = JSON.parse(localStorage.getItem("quil.draft") || "null");
    return v && typeof v.text === "string" && typeof v.name === "string"
      ? v
      : null;
  } catch {
    return null;
  }
}
