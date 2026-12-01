"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, Desktop, GearSix, Moon, Sun, X, type Icon } from "@phosphor-icons/react";
import { MODES, THEMES, type ModePref, type ThemeName } from "@/lib/theme";
import { useTheme } from "./ThemeProvider";

const MODE_ICON: Record<ModePref, Icon> = { light: Sun, dark: Moon, system: Desktop };

// Gear button in the nav + a small settings popover: pick a theme, pick a colour
// mode. Native radio inputs carry the keyboard behaviour (arrows move the choice).
export default function SettingsMenu() {
  const { theme, modePref, mode, setTheme, setModePref } = useTheme();
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const id = useId();

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) btnRef.current?.focus();
  };

  // Escape closes; a click outside closes; focus lands on the checked theme on open.
  useEffect(() => {
    if (!open) return;
    popRef.current?.querySelector<HTMLInputElement>('input[name$="-theme"]:checked')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!popRef.current?.contains(t) && !btnRef.current?.contains(t)) close(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="settings">
      <button
        ref={btnRef}
        className="icon-btn nav-gear"
        aria-label="Settings"
        title="Settings"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? `${id}-pop` : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <GearSix size={17} />
      </button>

      {open && (
        <div ref={popRef} id={`${id}-pop`} className="settings-pop" role="dialog" aria-labelledby={`${id}-title`}>
          <div className="settings-head">
            <h2 id={`${id}-title`}>Settings</h2>
            <button className="icon-btn sm" onClick={() => close()} aria-label="Close settings">
              <X size={14} />
            </button>
          </div>

          <div className="settings-body">
            <fieldset className="set-group">
              <legend>Theme</legend>
              <div className="theme-opts">
                {THEMES.map((t) => (
                  <label key={t.id} className="theme-opt" data-checked={theme === t.id}>
                    <input
                      type="radio"
                      className="sr-only"
                      name={`${id}-theme`}
                      value={t.id}
                      checked={theme === t.id}
                      onChange={() => setTheme(t.id as ThemeName)}
                    />
                    <ThemePreview theme={t.id} mode={mode} />
                    <span className="to-text">
                      <span className="to-name">
                        {t.name}
                        {theme === t.id && <Check size={13} weight="bold" aria-hidden />}
                      </span>
                      <span className="to-blurb">{t.blurb}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="set-group">
              <legend>Mode</legend>
              <div className="mode-opts">
                {MODES.map((m) => {
                  const Ic = MODE_ICON[m.id];
                  return (
                    <label key={m.id} className="mode-opt" data-checked={modePref === m.id}>
                      <input
                        type="radio"
                        className="sr-only"
                        name={`${id}-mode`}
                        value={m.id}
                        checked={modePref === m.id}
                        onChange={() => setModePref(m.id)}
                      />
                      <Ic size={15} aria-hidden /> {m.name}
                    </label>
                  );
                })}
              </div>
              {modePref === "system" && <p className="set-note">Following your system, now {mode}.</p>}
            </fieldset>
          </div>
        </div>
      )}
    </div>
  );
}

// A tiny painted sample of each theme in the current mode, so the choice is visual.
// Colours are fixed per theme (not the live tokens), since it previews a theme that
// may not be the active one.
function ThemePreview({ theme, mode }: { theme: ThemeName; mode: "light" | "dark" }) {
  return (
    <span className={`tprev tprev-${theme}`} data-mode={mode} aria-hidden>
      <span className="tp-bar" />
      <span className="tp-body">
        <span className="tp-msg a" />
        <span className="tp-msg b" />
        <span className="tp-btn" />
      </span>
    </span>
  );
}
