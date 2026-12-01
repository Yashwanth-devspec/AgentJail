"use client";

import { useState } from "react";
import { Broadcast, CastleTurret, IconContext, PlayCircle } from "@phosphor-icons/react";
import LiveMode from "./LiveMode";
import ReplayMode from "./ReplayMode";
import SettingsMenu from "./SettingsMenu";
import { ThemeProvider } from "./ThemeProvider";
import { ModeToggle, Taskbar } from "./Y2KExtras";

type Mode = "replay" | "live";

// The shell. The recorded Replay gallery is the default view (works fully offline,
// no backend) so you can play any of the 10 runs immediately; Live mode (chat with
// ShopBot, hand off to the attacker, generate the Cedar fix) needs `siege serve`.
// Theme and colour mode are picked from the gear in the nav (components/SettingsMenu).
export default function SiegeApp() {
  const [mode, setMode] = useState<Mode>("replay");

  return (
    <ThemeProvider>
      <IconContext.Provider value={{ size: 16, weight: "regular" }}>
        <div className="ambient" aria-hidden />
        <div className="grain" aria-hidden />
        <a className="skip-link" href="#main">Skip to content</a>

        <header className="nav-wrap">
          <nav className="nav" aria-label="Primary">
            <div className="wordmark">
              <span className="mark"><CastleTurret size={17} weight="fill" /></span>
              <span className="wm-name">Siege</span>
              <span className="wm-tag">Adaptive AI red team with a Cedar defence</span>
            </div>
            <div className="nav-right">
              <div className="seg" role="tablist" aria-label="Mode" data-mode={mode}>
                <span className="seg-thumb" aria-hidden />
                <button
                  role="tab"
                  aria-selected={mode === "replay"}
                  className="seg-btn"
                  onClick={() => setMode("replay")}
                >
                  <PlayCircle /> <span className="seg-label">Replay</span>
                </button>
                <button
                  role="tab"
                  aria-selected={mode === "live"}
                  className="seg-btn"
                  onClick={() => setMode("live")}
                >
                  <Broadcast /> <span className="seg-label">Live</span>
                </button>
              </div>
              <ModeToggle />
              <SettingsMenu />
            </div>
          </nav>
        </header>

        <main id="main" className="app">
          {mode === "replay" ? (
            <ReplayMode onGoLive={() => { setMode("live"); window.scrollTo({ top: 0 }); }} />
          ) : (
            <LiveMode />
          )}
        </main>
        <Taskbar view={mode} />
      </IconContext.Provider>
    </ThemeProvider>
  );
}
