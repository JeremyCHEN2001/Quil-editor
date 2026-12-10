import type { Draft } from "./document-session";
import type { Mode } from "./live-preview";
export const themeOptions = [
  { id: "light", label: "浅色" },
  { id: "night", label: "黑夜" },
  { id: "forest", label: "丛林" },
  { id: "glass", label: "玻璃" },
] as const;
type Theme = (typeof themeOptions)[number]["id"];

export interface Settings {
  mode: Mode;
  theme: Theme;
  ratio: number;
  syncScroll: boolean;
  showLineNumbers: boolean;
  sidebar: boolean;
  outlineSidebar: boolean;
  navigation: boolean;
  typewriter: boolean;
  dim: boolean;
}
export const defaults: Settings = {
  mode: "focus",
  theme: "light",
  ratio: 0.5,
  syncScroll: true,
  showLineNumbers: true,
  sidebar: true,
  outlineSidebar: false,
  navigation: true,
  typewriter: false,
  dim: false,
};
export function readSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem("quil.settings") || "{}");
    return {
      theme:
        themeOptions.find(({ id }) => id === s.theme)?.id ?? defaults.theme,
      mode: ["focus", "split", "source"].includes(s.mode) ? s.mode : "focus",
      ratio:
        typeof s.ratio === "number" && Number.isFinite(s.ratio)
          ? Math.max(0.2, Math.min(0.8, s.ratio))
          : 0.5,
      ...Object.fromEntries(
        Object.entries(defaults)
          .filter(([, v]) => typeof v === "boolean")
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
