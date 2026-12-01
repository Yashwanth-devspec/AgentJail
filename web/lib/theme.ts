// Theme + colour-mode preferences. Two independent choices, both stored per browser:
//   theme: "default" (the original Siege look) or "y2k" (a classic 2000-era desktop look)
//   mode:  "light" | "dark" | "system" (system follows prefers-color-scheme)
// They are applied as data-theme / data-mode on <html>; every colour lives in CSS
// tokens keyed off those two attributes (app/globals.css, app/theme-y2k.css).

export type ThemeName = "default" | "y2k";
export type ModePref = "light" | "dark" | "system";
export type Mode = "light" | "dark";

export const THEMES: { id: ThemeName; name: string; blurb: string }[] = [
  { id: "default", name: "Siege", blurb: "The original. Cool neutrals, one accent." },
  { id: "y2k", name: "Y2K", blurb: "Classic desktop windows, bevels, pixel type." },
];

export const MODES: { id: ModePref; name: string }[] = [
  { id: "light", name: "Light" },
  { id: "dark", name: "Dark" },
  { id: "system", name: "System" },
];

export const THEME_KEY = "siege.theme";
export const MODE_KEY = "siege.mode";
export const DEFAULT_THEME: ThemeName = "default";
export const DEFAULT_MODE: ModePref = "dark"; // the original UI was dark-only

// Browser-chrome colour (mobile address bar) for each combination.
export const THEME_COLOR: Record<ThemeName, Record<Mode, string>> = {
  default: { dark: "#07080b", light: "#f3f4f7" },
  y2k: { dark: "#26282e", light: "#d4d0c8" },
};

export const isTheme = (v: unknown): v is ThemeName => v === "default" || v === "y2k";
export const isModePref = (v: unknown): v is ModePref => v === "light" || v === "dark" || v === "system";

export function resolveMode(pref: ModePref): Mode {
  if (pref !== "system") return pref;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function applyTheme(theme: ThemeName, mode: Mode) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.mode = mode;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[theme][mode]);
}

// Storage can throw (private windows, blocked site data); the UI must still work.
export function readPrefs(): { theme: ThemeName; mode: ModePref } {
  let theme: ThemeName = DEFAULT_THEME;
  let mode: ModePref = DEFAULT_MODE;
  try {
    const t = localStorage.getItem(THEME_KEY);
    const m = localStorage.getItem(MODE_KEY);
    if (isTheme(t)) theme = t;
    if (isModePref(m)) mode = m;
  } catch {/* fall back to defaults */}
  return { theme, mode };
}

export function writePref(key: typeof THEME_KEY | typeof MODE_KEY, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {/* not persisted; the choice still applies for this visit */}
}

// Runs in <head> before first paint so a returning visitor never sees a flash of
// the wrong theme. Kept dependency-free and tiny; mirrors readPrefs + resolveMode.
export const PREPAINT_SCRIPT = `(function(){try{
var d=document.documentElement,t=localStorage.getItem("${THEME_KEY}"),m=localStorage.getItem("${MODE_KEY}");
if(t!=="default"&&t!=="y2k")t="${DEFAULT_THEME}";
if(m!=="light"&&m!=="dark"&&m!=="system")m="${DEFAULT_MODE}";
if(m==="system")m=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";
d.dataset.theme=t;d.dataset.mode=m;
var c=${JSON.stringify(THEME_COLOR)}[t][m],e=document.querySelector('meta[name="theme-color"]');if(e)e.setAttribute("content",c);
}catch(e){}})();`;
