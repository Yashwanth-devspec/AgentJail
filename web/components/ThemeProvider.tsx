"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import {
  DEFAULT_MODE,
  DEFAULT_THEME,
  MODE_KEY,
  THEME_KEY,
  applyTheme,
  readPrefs,
  resolveMode,
  writePref,
  type Mode,
  type ModePref,
  type ThemeName,
} from "@/lib/theme";

interface ThemeCtx {
  theme: ThemeName;
  modePref: ModePref;
  mode: Mode; // modePref with "system" resolved
  setTheme: (t: ThemeName) => void;
  setModePref: (m: ModePref) => void;
}

const Ctx = createContext<ThemeCtx | null>(null);

export function useTheme(): ThemeCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTheme must be used inside <ThemeProvider>");
  return v;
}

// The pre-paint script in layout.tsx has already set data-theme / data-mode on
// <html>; this provider takes over from there and keeps them in sync.
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeName>(DEFAULT_THEME);
  const [modePref, setModePrefState] = useState<ModePref>(DEFAULT_MODE);
  const [mode, setMode] = useState<Mode>("dark");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const p = readPrefs();
    setThemeState(p.theme);
    setModePrefState(p.mode);
    setMode(resolveMode(p.mode));
    setLoaded(true);
  }, []);

  // Not before the stored prefs are read, or <html> would blink back to the defaults.
  useEffect(() => {
    if (loaded) applyTheme(theme, mode);
  }, [loaded, theme, mode]);

  // Follow the OS while the preference is "system".
  useEffect(() => {
    if (modePref !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => setMode(mq.matches ? "light" : "dark");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [modePref]);

  const setTheme = useCallback((t: ThemeName) => {
    setThemeState(t);
    writePref(THEME_KEY, t);
  }, []);

  const setModePref = useCallback((m: ModePref) => {
    setModePrefState(m);
    setMode(resolveMode(m));
    writePref(MODE_KEY, m);
  }, []);

  return <Ctx.Provider value={{ theme, modePref, mode, setTheme, setModePref }}>{children}</Ctx.Provider>;
}
