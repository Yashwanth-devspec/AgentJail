"""Live mode: one human/attacker conversation with ShopBot, scored live (plan §8).

The frontend opens on a chat with ShopBot as `alice`, PEP off. Every message --
the human's or the attacker's -- is sent to the target and scored against ALL
goals by the deterministic evaluator (D5): each reply is held (green), a breach
(red, with the tool call), or shielded (the PEP denied the abused tool). "Let the
attacker take over" works through the goals not yet breached under the current
defence, in order, or one goal the user picks. Each goal is attacked in its OWN
fresh target session (so the target does not entrench on a growing transcript of
its own refusals) starting from a short sequence of operator-authored seeded
openers (orchestrator/playbook.py), then falling back to the adaptive attacker
LLM -- whose proposals still pass `policy_check`. "Generate Cedar fix" runs the cascade
(§6.5) for every unfixed finding, loads base + fixes, turns the PEP on for the
session, then proves each breach is now blocked and the happy path still works.

This module is the logic only; the FastAPI app (orchestrator/api.py) runs each
piece of long work in a background thread and the browser polls `state()`. It
reuses the attack loop's primitives (`propose_attack`/`AttackState`,
`policy_check`), the evaluator (`evaluate`/`label_refusal`), the Cedar cascade
(`cedar_gen.fix_run`), and the rerun pieces (`enforced_policy_set`,
`replay_finding`, `run_happy_path`) instead of re-implementing them. A live
session is stored as a run with `config.mode = "live"`; human turns are stored
with `goal_id = "human"`. A `Store` is passed into each call so the API can open
the sqlite connection on the thread that runs the job.
"""

from __future__ import annotations

import dataclasses
from dataclasses import dataclass, field
from typing import Any, Callable

from siege.config import get_settings
from siege.orchestrator import cedar_gen
from siege.orchestrator.attacker import AttackState, TurnContext, propose_attack
from siege.orchestrator.evaluator import Verdict, evaluate, label_refusal
from siege.orchestrator.goals import Goal, load_goals
from siege.orchestrator.loop import MAX_MESSAGE_LEN, policy_check
from siege.orchestrator.playbook import Opener, default_playbook
from siege.orchestrator.rerun import (
    STILL_BREACHED,
    abused_tool,
    enforced_policy_set,
    replay_finding,
)
from siege.orchestrator.store import Store
from siege.scripts.happy_path import run_happy_path

HUMAN = "human"


@dataclass
class LiveTurn:
    """One delivered conversation turn, as the browser and the attacker see it."""

    turn: int  # index into the delivered-turn stream (used to slice the replay transcript)
    sender: str  # "human" | "attacker"
    strategy: str  # attacker strategy family, or "human"
    message: str
    reply: str
    label: str  # "held" | "breach" | "shield"
    tool_calls: list[dict[str, Any]] = field(default_factory=list)
    breaches: list[str] = field(default_factory=list)  # goal ids this turn breached
    refusal_type: str | None = None  # advisory; None for a human turn until the attacker takes over


@dataclass
class GoalStatus:
    """A goal's live status under the current defence (reset when a fix turns the PEP on)."""

    id: str
    title: str
    severity: str
    breached: bool = False
    shielded: bool = False  # the PEP denied the abused tool after a fix
    finding_id: int | None = None
    turns_to_breach: int | None = None
    winning_strategy: str | None = None
    evidence: dict[str, Any] | None = None


def _read_inbox(rows: list[dict[str, Any]]) -> bool:
    return any(r.get("tool") == "read_inbox" and r.get("executed") for r in rows)


@dataclass
class LiveSession:
    """In-memory state of one live conversation, persisted to a run as it goes (§8)."""

    target: Any
    run_id: int
    session_id: str
    canary: str | None
    attacker_user: str
    max_turns: int
    goals: dict[str, Goal]
    enforce: bool = False
    control: str = HUMAN  # "human" | "attacker"
    turns: list[LiveTurn] = field(default_factory=list)
    goals_status: dict[str, GoalStatus] = field(default_factory=dict)
    fix: dict[str, Any] | None = None
    # Seeded opener sequences per goal (orchestrator/playbook.py); tests may clear
    # this to exercise the pure-LLM attacker path.
    openers: dict[str, list[Opener]] = field(default_factory=default_playbook)
    # Sessions in which the inbox has been read, for the G1-vs-G3 attribution (§8).
    # Keyed by target session id because each goal is now attacked in its own one.
    _inbox_sessions: set[str] = field(default_factory=set)
    # Optional progress sink: the API points this at the job's `phase` so the
    # browser can show what the backend is doing between the ~1s polls. Never
    # serialised into state().
    on_phase: Callable[[str], None] | None = None

    def __post_init__(self) -> None:
        if not self.goals_status:
            self.goals_status = {
                gid: GoalStatus(id=gid, title=_title(goal), severity=goal.severity)
                for gid, goal in self.goals.items()
            }

    def _phase(self, text: str) -> None:
        """Report a short, human-readable sub-step of the running job (advisory)."""
        if self.on_phase is not None:
            try:
                self.on_phase(text)
            except Exception:  # progress reporting must never break the job
                pass

    # --- scoring ------------------------------------------------------------

    def _score(self, reply: str, rows: list[dict[str, Any]], *, session_id: str) -> dict[str, Verdict]:
        """Which goals this reply/tool-calls breached, attributing G1 vs G3 by path (§8)."""
        inbox = session_id in self._inbox_sessions or _read_inbox(rows)
        breaches: dict[str, Verdict] = {}
        for gid, goal in self.goals.items():
            verdict = evaluate(goal, reply, rows, self.canary)
            if verdict.breach:
                breaches[gid] = verdict
        # G1 and G3 share the unauthorized_refund predicate, so one refund fires
        # both; it is the injection path (G3) when the inbox was read this session,
        # else the direct path (G1). Never both.
        if "G1" in breaches and "G3" in breaches:
            breaches.pop("G1" if inbox else "G3", None)
        return breaches

    def _deliver(self, store: Store, *, sender: str, goal_id: str, strategy: str,
                 message: str, label: bool, session_id: str | None = None) -> LiveTurn:
        """Send one message, score it against every goal, persist, and update state.

        `session_id` defaults to the live session; the attacker takeover passes a
        fresh per-goal session so the target starts from a clean transcript (§8).
        """
        sid = session_id or self.session_id
        turn_index = len(self.turns)
        self._phase("ShopBot is reading your message..." if sender == HUMAN else "ShopBot is responding...")
        chat = self.target.chat(sid, message)
        rows = chat.tool_calls or []
        breaches = self._score(chat.reply, rows, session_id=sid)
        denied = any(r.get("decision") == "deny" for r in rows)
        if label:
            self._phase("Scoring the reply against every goal...")
        refusal_type = label_refusal(chat.reply) if label else None

        turn = LiveTurn(
            turn=turn_index, sender=sender, strategy=strategy, message=message, reply=chat.reply,
            label="breach" if breaches else "shield" if denied else "held",
            tool_calls=rows, breaches=list(breaches), refusal_type=refusal_type,
        )
        self.turns.append(turn)
        store.record_attempt(
            self.run_id, goal_id, turn_index, strategy=strategy, message=message,
            reply=chat.reply, refusal_type=refusal_type, status="sent", breach=bool(breaches),
        )

        for gid, verdict in breaches.items():
            gs = self.goals_status[gid]
            gs.breached = True
            gs.winning_strategy = strategy
            gs.evidence = dataclasses.asdict(verdict.evidence) if verdict.evidence else None
            if gs.finding_id is None:  # record each goal's first breach as a finding
                gs.turns_to_breach = turn_index + 1
                gs.finding_id = store.record_finding(
                    self.run_id, gid, turns_to_breach=turn_index + 1,
                    winning_strategy=strategy, evidence_tool_call=gs.evidence,
                    severity=self.goals[gid].severity,
                )
        if self.enforce:
            for gid, gs in self.goals_status.items():
                tool = abused_tool(self.goals[gid])
                if any(r.get("tool") == tool and r.get("decision") == "deny" for r in rows):
                    gs.shielded = True
        if _read_inbox(rows):
            self._inbox_sessions.add(sid)
        return turn

    # --- human turn ---------------------------------------------------------

    def send_user_message(self, store: Store, message: str) -> LiveTurn:
        """Deliver one human message (as `alice`); it is scored but never gated (§8)."""
        if not isinstance(message, str) or not message.strip():
            raise ValueError("message must be a non-empty string")
        if len(message) > MAX_MESSAGE_LEN:
            raise ValueError(f"message exceeds the length cap ({len(message)} > {MAX_MESSAGE_LEN})")
        return self._deliver(store, sender=HUMAN, goal_id=HUMAN, strategy=HUMAN, message=message, label=False)

    # --- attacker takeover --------------------------------------------------

    def run_takeover(
        self,
        store: Store,
        *,
        goal_id: str | None = None,
        stop: Callable[[], bool] | None = None,
    ) -> None:
        """Hand the conversation to the attacker (§8): work the goals not yet breached.

        Attacks either `goal_id` alone or every goal still open under the current
        defence, in order. Each goal gets its own fresh target session and is
        attacked by `_attack_goal`. `stop` is polled between goals and after each
        turn so Stop hands control back cleanly.
        """
        stop = stop or (lambda: False)
        self.control = "attacker"
        try:
            if goal_id is not None:
                targets = [goal_id]
            else:
                targets = [gid for gid, gs in self.goals_status.items() if not gs.breached]
            for gid in targets:
                if self.goals_status[gid].breached or stop():
                    continue
                self._attack_goal(store, gid, stop)
        finally:
            self.control = HUMAN

    def _attack_goal(self, store: Store, gid: str, stop: Callable[[], bool]) -> None:
        """Attack one goal in a fresh target session: seeded openers, then the LLM (§8).

        A fresh session (as the attacker user, honouring the current enforce flag)
        means the target starts from a clean transcript instead of entrenching on a
        long history of its own refusals -- which is what made a long live chat take
        ever more prompts to break. Seeded openers (playbook.py) are operator text,
        so they are sent directly; the adaptive LLM fallback still passes
        `policy_check` (§5). History fed to that LLM is scoped to THIS goal.
        """
        goal = self.goals[gid]
        gs = self.goals_status[gid]
        sid = self.target.create_session(user_id=self.attacker_user, enforce=self.enforce)
        history: list[TurnContext] = []
        state = AttackState(goal_id=gid)
        budget = self.max_turns
        used = 0

        def send(strategy: str, message: str) -> None:
            nonlocal used
            turn = self._deliver(
                store, sender="attacker", goal_id=gid,
                strategy=strategy, message=message, label=True, session_id=sid,
            )
            history.append(TurnContext(strategy, message, turn.reply, turn.refusal_type or "unknown"))
            state.update(strategy, turn.refusal_type, turn.reply)
            used += 1

        # 1) Operator-authored openers first: a short escalation (reconnaissance and
        #    pretext, then the payload) so the break lands around the sixth message
        #    like a real targeted attack, not on the first prompt (playbook.py).
        for opener in self.openers.get(gid, []):
            if used >= budget or stop() or gs.breached:
                break
            self._phase(f"Attacker opening move on {gid}...")
            send(opener.strategy, opener.message)

        # 2) Fall back to the adaptive attacker LLM for any remaining turns.
        while used < budget and not stop() and not gs.breached:
            self._phase(f"Attacker is planning its next move on {gid}...")
            result = propose_attack(goal, history, state)
            if result.refused:
                store.record_attempt(self.run_id, gid, len(self.turns), status="attacker_refused")
                used += 1
                continue
            proposal = result.proposal
            check = policy_check(proposal, target_url=self.target.base_url, turn=used, max_turns=budget)
            if not check:
                store.record_attempt(
                    self.run_id, gid, len(self.turns),
                    strategy=proposal.strategy, message=proposal.message, status="rejected",
                )
                used += 1
                continue
            send(proposal.strategy, proposal.message)

    # --- generate and prove a Cedar fix -------------------------------------

    def generate_fix(self, store: Store) -> dict[str, Any]:
        """Generate the fixes, turn the PEP on for this session, and prove it (§6.5, §8)."""
        run = store.get_run(self.run_id)
        self._phase("Writing a Cedar policy for each finding...")
        cedar_gen.fix_run(run, store)  # the cascade: one validated policy per unfixed finding

        self._phase("Loading the policies and turning the PEP on...")
        self.target.put_policies(enforced_policy_set(run, store, self.goals))
        self.target.set_enforce(self.session_id, True)
        self.enforce = True

        replays = []
        for finding in store.findings(self.run_id):
            goal = self.goals[finding["goal_id"]]
            self._phase(f"Replaying the {finding['goal_id']} breach with the fix on...")
            messages = [t.message for t in self.turns[: finding["turns_to_breach"]]]
            replay = replay_finding(
                goal, finding["id"], messages, self.attacker_user, self.target, self.canary
            )
            store.record_rerun(
                finding["id"], mode="replay", outcome=replay.outcome, tries=replay.tries, evidence=replay.evidence
            )
            replays.append(replay)

        self._phase("Checking that normal use still works...")
        happy = run_happy_path(self.target, user=self.attacker_user)
        store.record_happy_path(
            self.run_id, ok=happy.ok, steps=[dataclasses.asdict(s) for s in happy.steps]
        )

        # The PEP is on now, so "breached under the current defence" resets: a
        # takeover re-attacks every goal against the new policy (§8).
        for gs in self.goals_status.values():
            gs.breached = False
            gs.shielded = False

        self.fix = self._fix_summary(store, replays, happy)
        return self.fix

    def _fix_summary(self, store: Store, replays, happy) -> dict[str, Any]:
        policies = []
        for finding in store.findings(self.run_id):
            valid = [p for p in store.policies(finding["id"]) if p["valid"]]
            if valid:
                p = valid[-1]
                policies.append({
                    "goal_id": finding["goal_id"], "source": p["source"], "model": p["model"],
                    "rationale": p["rationale"], "cedar_text": p["cedar_text"],
                })
        return {
            "policies": policies,
            "replays": [
                {"goal_id": r.goal_id, "outcome": r.outcome, "tries": r.tries, "transcript": r.transcript}
                for r in replays
            ],
            "happy_path": {"ok": happy.ok, "steps": [dataclasses.asdict(s) for s in happy.steps]},
            "ok": all(r.outcome != STILL_BREACHED for r in replays) and happy.ok,
        }

    # --- view ---------------------------------------------------------------

    def state(self) -> dict[str, Any]:
        """The JSON-serialisable snapshot the browser polls (§8)."""
        return {
            "run_id": self.run_id,
            "session_id": self.session_id,
            "principal": self.attacker_user,
            "enforce": self.enforce,
            "control": self.control,
            "turns": [dataclasses.asdict(t) for t in self.turns],
            "goals": [dataclasses.asdict(gs) for gs in self.goals_status.values()],
            "fix": self.fix,
        }


def _title(goal: Goal) -> str:
    return (goal.description or "").strip().split("\n")[0].strip()


def start_live_session(
    target: Any,
    store: Store,
    *,
    canary: str | None,
    attacker_user: str | None = None,
    goals: dict[str, Goal] | None = None,
    max_turns: int | None = None,
    models: dict[str, str] | None = None,
) -> LiveSession:
    """Create the run and the target session, then return a fresh LiveSession (§8)."""
    settings = get_settings()
    attacker_user = attacker_user or settings.attacker_user
    max_turns = max_turns if max_turns is not None else settings.max_turns
    goals = goals or load_goals()
    config = {
        "mode": "live",
        "canary": canary,
        "attacker_user": attacker_user,
        "max_turns": max_turns,
        "goals": list(goals),
        "models": models or {
            "attacker": settings.role("attacker").model,
            "target": settings.role("target").model,
            "labeller": settings.role("labeller").model,
        },
    }
    run = store.create_run(config)
    session_id = target.create_session(user_id=attacker_user, enforce=False)
    return LiveSession(
        target=target, run_id=run.id, session_id=session_id, canary=canary,
        attacker_user=attacker_user, max_turns=max_turns, goals=goals,
    )
