"use client";

import { useEffect, useState } from "react";
import { CastleTurret, Minus, Moon, Square, Sun, X } from "@phosphor-icons/react";
import { API_BASE } from "@/lib/live";
import { useTheme } from "./ThemeProvider";

// Window furniture for the Y2K (classic desktop) theme. Everything here carries
// .y2k-only and is hidden by CSS in other themes, so it is always mounted and a
// theme switch never shifts the layout late. Purely decorative pieces are aria-hidden.

/* ---------- title bars ---------- */

// The minimise / maximise / close boxes. Decoration only: not focusable, not clickable.
export function WinControls() {
  return (
    <span className="win-ctrls y2k-only" aria-hidden>
      <span className="win-ctrl"><Minus size={9} weight="bold" /></span>
      <span className="win-ctrl"><Square size={9} weight="bold" /></span>
      <span className="win-ctrl close"><X size={9} weight="bold" /></span>
    </span>
  );
}

// A window title bar for a whole section. The section's own heading stays the
// accessible name, so the bar is hidden from assistive tech.
export function WinTitle({ title, inactive = false }: { title: string; inactive?: boolean }) {
  return (
    <div className={`win-title y2k-only ${inactive ? "inactive" : ""}`} aria-hidden>
      <span className="win-title-text">
        <CastleTurret size={14} weight="fill" />
        {title}
      </span>
      <WinControls />
    </div>
  );
}

/* ---------- nav: one-click day / night ---------- */

export function ModeToggle() {
  const { mode, setModePref } = useTheme();
  const night = mode === "dark";
  return (
    <button
      className="mode-toggle y2k-only"
      onClick={() => setModePref(night ? "light" : "dark")}
      aria-label={night ? "Switch to day mode" : "Switch to night mode"}
    >
      {night ? <Sun size={15} weight="bold" /> : <Moon size={15} weight="bold" />}
      <span>{night ? "Day" : "Night"}</span>
    </button>
  );
}

/* ---------- taskbar ---------- */

export function Taskbar({ view }: { view: "replay" | "live" }) {
  const [time, setTime] = useState<string | null>(null); // client-only, avoids a hydration mismatch

  useEffect(() => {
    const fmt = () => new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    setTime(fmt());
    const t = setInterval(() => setTime(fmt()), 15_000);
    return () => clearInterval(t);
  }, []);

  return (
    <footer className="taskbar y2k-only">
      <div className="taskbar-in">
        <button
          className="tb-start"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="Back to top"
        >
          <CastleTurret size={16} weight="fill" /> Siege
        </button>
        <span className="tb-msg">Every breach becomes a Cedar policy, then gets replayed to prove the fix holds.</span>
        <span className="tb-tray">
          <span className="tb-view">{view === "replay" ? "replay / offline" : `live / ${API_BASE.replace(/^https?:\/\//, "")}`}</span>
          <span className="tb-clock" suppressHydrationWarning>{time ?? "--:--"}</span>
        </span>
      </div>
    </footer>
  );
}
