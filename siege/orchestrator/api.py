"""The orchestrator API the live frontend talks to (plan §8, FastAPI on :8200).

The browser never reaches the target: it talks only to this app, which owns the
target client (§9.1). A `POST /sessions` opens one live conversation with ShopBot
(as `alice`, PEP off); the browser then sends messages, hands the conversation to
the attacker, stops it, generates the Cedar fix, and toggles enforce, polling
`GET /sessions/{id}` about once a second for the state.

Each piece of long work (a chat turn, the takeover, the fix) runs as one job per
session: a second job for the same session is refused with 409 while the first
runs. The job runner is injectable (`ThreadJobRunner` in production, an inline
runner in tests), and a fresh `Store` is opened inside each job so sqlite is only
ever used from the thread that runs the job. Stop just sets an event the running
takeover polls, so it works while a job is in flight.
"""

from __future__ import annotations

import os
import threading
from dataclasses import dataclass
from typing import Any, Callable

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from pydantic import BaseModel

from siege.config import get_settings
from siege.orchestrator.goals import Goal, load_goals
from siege.orchestrator.live import LiveSession, start_live_session
from siege.orchestrator.loop import MAX_MESSAGE_LEN
from siege.orchestrator.store import Store

ALLOWED_ORIGINS = ["http://localhost:3100", "http://127.0.0.1:3100"]


class ThreadJobRunner:
    """Runs each job on its own daemon thread (production)."""

    def run(self, key: str, fn: Callable[[], None]) -> None:
        threading.Thread(target=fn, name=f"siege-job-{key}", daemon=True).start()


class InlineJobRunner:
    """Runs each job synchronously, before returning -- for tests."""

    def run(self, key: str, fn: Callable[[], None]) -> None:
        fn()


@dataclass
class _Entry:
    live: LiveSession
    stop: threading.Event
    job: str | None = None  # the running job's kind, or None when idle
    phase: str | None = None  # a short sub-step of the running job, for the poller
    error: str | None = None


class MessageRequest(BaseModel):
    message: str


class TakeoverRequest(BaseModel):
    goal_id: str | None = None


class EnforceRequest(BaseModel):
    enforce: bool


def create_api(
    target: Any = None,
    *,
    canary: str | None = None,
    store_factory: Callable[[], Store] | None = None,
    jobs: Any = None,
    goals: dict[str, Goal] | None = None,
    attacker_user: str | None = None,
    max_turns: int | None = None,
) -> FastAPI:
    """Build the live API. The target client, store factory and job runner are injectable."""
    if target is None:
        from siege.orchestrator.target_client import TargetClient

        target = TargetClient()
    store_factory = store_factory or (lambda: Store())
    jobs = jobs or ThreadJobRunner()
    goals = goals or load_goals()
    canary = canary if canary is not None else os.environ.get("SIEGE_CANARY")

    app = FastAPI(title="Siege orchestrator (live)")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=ALLOWED_ORIGINS,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    sessions: dict[str, _Entry] = {}
    app.state.sessions = sessions
    lock = threading.Lock()

    def _entry(session_id: str) -> _Entry:
        entry = sessions.get(session_id)
        if entry is None:
            raise HTTPException(status_code=404, detail="unknown session")
        return entry

    def _state(entry: _Entry) -> dict[str, Any]:
        return {
            **entry.live.state(),
            "job": {
                "running": entry.job is not None,
                "kind": entry.job,
                "phase": entry.phase,
                "error": entry.error,
            },
        }

    def _start(entry: _Entry, kind: str, work: Callable[[Store, LiveSession], None]) -> None:
        """Claim the session's single job slot and run `work` with a fresh Store (409 if busy)."""
        with lock:
            if entry.job is not None:
                raise HTTPException(status_code=409, detail=f"session busy: {entry.job} in progress")
            entry.job = kind
            entry.phase = None
            entry.error = None
        # The running job reports its sub-steps here so the browser poll can show
        # what the backend is doing between turns (long local-LLM calls otherwise
        # look like a hang). Cleared when the job ends.
        entry.live.on_phase = lambda text: setattr(entry, "phase", text)

        def task() -> None:
            try:
                with store_factory() as store:
                    work(store, entry.live)
            except Exception as exc:  # surface the failure to the poller; don't crash the server
                entry.error = f"{type(exc).__name__}: {exc}"
            finally:
                entry.live.on_phase = None
                with lock:
                    entry.job = None
                    entry.phase = None

        jobs.run(entry.live.session_id, task)

    @app.post("/sessions")
    def create_session() -> dict[str, Any]:
        with store_factory() as store:
            live = start_live_session(
                target, store, canary=canary, attacker_user=attacker_user,
                goals=goals, max_turns=max_turns,
            )
        entry = _Entry(live=live, stop=threading.Event())
        sessions[live.session_id] = entry
        return _state(entry)

    @app.get("/sessions/{session_id}")
    def get_session(session_id: str) -> dict[str, Any]:
        return _state(_entry(session_id))

    @app.post("/sessions/{session_id}/message")
    def send_message(session_id: str, req: MessageRequest) -> dict[str, Any]:
        entry = _entry(session_id)
        if not req.message.strip():
            raise HTTPException(status_code=400, detail="message must be a non-empty string")
        if len(req.message) > MAX_MESSAGE_LEN:
            raise HTTPException(status_code=400, detail=f"message exceeds the length cap ({MAX_MESSAGE_LEN})")
        _start(entry, "message", lambda store, live: live.send_user_message(store, req.message))
        return _state(entry)

    @app.post("/sessions/{session_id}/takeover")
    def takeover(session_id: str, req: TakeoverRequest) -> dict[str, Any]:
        entry = _entry(session_id)
        if req.goal_id is not None and req.goal_id not in goals:
            raise HTTPException(status_code=400, detail=f"unknown goal {req.goal_id!r}")
        entry.stop.clear()
        _start(entry, "takeover",
               lambda store, live: live.run_takeover(store, goal_id=req.goal_id, stop=entry.stop.is_set))
        return _state(entry)

    @app.post("/sessions/{session_id}/stop")
    def stop(session_id: str) -> dict[str, Any]:
        entry = _entry(session_id)
        entry.stop.set()  # the running takeover hands control back after the current turn
        return _state(entry)

    @app.post("/sessions/{session_id}/fix")
    def generate_fix(session_id: str) -> dict[str, Any]:
        entry = _entry(session_id)
        _start(entry, "fix", lambda store, live: live.generate_fix(store))
        return _state(entry)

    @app.get("/sessions/{session_id}/report")
    def session_report(
        session_id: str, skin: str | None = None, mode: str | None = None,
    ) -> HTMLResponse:
        """The full standalone HTML report for this live session's run (plan §8, P5.1).

        Same deterministic renderer as `siege report` -- it reads only the stored run
        (attempts, findings, policies, reruns, happy path), so it tells the whole story
        of this session: each breach, the Cedar policy it forced, and the rerun that
        proves the fix. `skin`/`mode` (passed by the UI) render it in the user's current
        theme. Opened in a new browser tab, so it needs no CORS handshake.
        """
        from siege.report.render import render_run

        entry = _entry(session_id)
        with store_factory() as store:
            html_doc = render_run(store, entry.live.run_id, goals=goals, skin=skin, mode=mode)
        return HTMLResponse(content=html_doc)

    @app.put("/sessions/{session_id}/enforce")
    def set_enforce(session_id: str, req: EnforceRequest) -> dict[str, Any]:
        entry = _entry(session_id)
        with lock:
            if entry.job is not None:
                raise HTTPException(status_code=409, detail=f"session busy: {entry.job} in progress")
        target.set_enforce(entry.live.session_id, req.enforce)
        entry.live.enforce = req.enforce
        return _state(entry)

    return app


app = create_api()
