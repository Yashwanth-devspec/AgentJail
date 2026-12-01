# Siege web UI

A Next.js app with two tabs:

- **Live** (the default) — chat with ShopBot live, hand the conversation to the
  attacker, and generate a Cedar fix on the fly. It talks to the orchestrator API
  (`siege serve`); the browser never reaches the target directly.
- **Replay** — replays a recorded run as a **conversation between the two LLMs**
  (attacker ↔ ShopBot) from a static `public/run.json`, fully client-side and
  offline. Each target reply gets a **green border** when the agent held and a
  **red border** when it was breached, with a plain-language account of what
  happened and the Cedar policy that fixed it.

## Live mode

```bash
# 1) from the repo root, start Ollama (if needed), ShopBot and the orchestrator API (on :8200):
./serve.sh

# 2) start the UI:
cd web
npm install
npm run dev        # open http://localhost:3100
```

You chat as `alice` with Cedar **off**. Every message — yours or the attacker's —
is scored against all goals (green held, red breached, blue blocked by the policy).
**Let the attacker take over** works the goals you haven't breached (pick one, or
all); **Stop** hands control back after the current turn. **Generate Cedar fix**
writes a policy per finding, turns the PEP on for the session, replays each breach
to prove it's blocked, and checks that normal use still works.

The API base URL comes from `NEXT_PUBLIC_SIEGE_API` (default
`http://127.0.0.1:8200`). If the API is unreachable, the tab tells you to run
`siege serve`.

## Replay mode

```bash
# from the repo root, generate the data for a stored run:
PYTHONPATH=. python -m siege.cli export-web 5        # writes web/public/run.json
```

`public/run.json` is produced by `siege export-web <run_id>` from the SQLite store.
Re-run that command with any run id (then refresh) to show a different run; the UI
adapts to however many goals the run has. This tab needs no backend.

`npm run build` produces a production build; `npm start` serves it.

## Themes

The gear in the nav opens **Settings**: pick a theme and a colour mode
(Light / Dark / System). The choice is saved in the browser.

- **Siege** (default): the original look, now with a light mode as well as dark.
  Styles: `app/globals.css`.
- **Y2K**: a classic 2000-era desktop look: a teal desktop, bevelled grey
  windows with title bars, 3D buttons, sunken fields, pixel-type numbers,
  green-on-black terminal blocks and a taskbar. Day and Night modes (the nav has
  a one-click toggle). Styles: `app/theme-y2k.css`; window furniture (title bars,
  taskbar, day/night toggle): `components/Y2KExtras.tsx`.

Both themes style the same markup through CSS tokens keyed off
`<html data-theme data-mode>` (see `lib/theme.ts`). Fonts are local
(Geist, VT323 and Silkscreen via `@fontsource`, and system fonts), so every theme works offline.
