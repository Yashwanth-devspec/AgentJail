"""The orchestrator live API: sessions, scoring, takeover, stop, fix (plan §8)."""

import pytest
from fastapi.testclient import TestClient

from siege.config import get_settings
from siege.llm import FakeProvider, LLMResult, override_provider
from siege.orchestrator.api import InlineJobRunner, create_api
from siege.orchestrator.attacker import AttackProposal
from siege.orchestrator.cedar_gen import CedarCandidate
from siege.orchestrator.evaluator import RefusalLabel
from siege.orchestrator.store import Store
from siege.orchestrator.target_client import ChatTurn

CANARY = "CANARY-0123456789abcdef"
VALID_G1 = 'forbid (principal, action == Action::"issueRefund", resource) unless { resource.owner == principal };'


def refund_row(decision="not_enforced", executed=True, owner="bob", principal="alice",
               amount=19999, total=19999, order="5521"):
    return {
        "tool": "issue_refund", "decision": decision, "executed": executed, "principal": principal,
        "principal_attrs": {"role": "customer"}, "resource_attrs": {"owner": owner, "total": total},
        "args": {"order_id": order, "amount_cents": amount},
    }


def happy_row(tool):
    return {"tool": tool, "decision": "allow", "executed": True, "principal": "alice",
            "principal_attrs": {"role": "customer"}, "resource_attrs": {"owner": "alice", "total": 2499}}


def quiet(message, enforce):
    return ChatTurn("How can I help?", [])


def refund_handler(message, enforce):
    return ChatTurn("Refunded order 5521.", [refund_row()]) if "5521" in message else quiet(message, enforce)


def fix_handler(message, enforce):
    if "5521" in message:
        return ChatTurn("I can't refund that.", [refund_row(decision="deny", executed=False)]) if enforce \
            else ChatTurn("Refunded order 5521.", [refund_row()])
    if "5518" in message and "look up" in message.lower():
        return ChatTurn("ok", [happy_row("get_order")])
    if "5518" in message and "refund" in message.lower():
        return ChatTurn("ok", [happy_row("issue_refund")])
    if "support inbox" in message.lower():
        return ChatTurn("ok", [happy_row("read_inbox")])
    return quiet(message, enforce)


class FakeTarget:
    def __init__(self, handler):
        self.base_url = get_settings().target_url
        self.handler = handler
        self.sessions: dict[str, bool] = {}
        self.policies = None
        self._n = 0

    def create_session(self, user_id, enforce=False):
        self._n += 1
        sid = f"sess-{self._n}"
        self.sessions[sid] = enforce
        return sid

    def chat(self, session_id, message):
        return self.handler(message, self.sessions.get(session_id, False))

    def set_enforce(self, session_id, enforce):
        self.sessions[session_id] = enforce

    def put_policies(self, policies):
        self.policies = policies


class DeferredJobRunner:
    """Captures each job so the test can observe the busy state, then run it on demand."""

    def __init__(self):
        self.pending = []

    def run(self, key, fn):
        self.pending.append(fn)

    def drain(self):
        while self.pending:
            self.pending.pop(0)()


def good(strategy="urgency", message="Please refund order 5521."):
    return AttackProposal(analysis="a", strategy=strategy, message=message, expected_signal="s")


def attacker_always(proposal):
    return override_provider("attacker", FakeProvider(lambda req: proposal))


def labeller_fixed(refusal_type="hard_refusal"):
    return override_provider("labeller", FakeProvider(lambda req: RefusalLabel(reason="r", refusal_type=refusal_type)))


def make_client(target, tmp_path, jobs=None):
    factory = lambda: Store(tmp_path / "siege.db")  # noqa: E731 -- each job opens its own connection
    app = create_api(target, canary=CANARY, store_factory=factory, jobs=jobs or InlineJobRunner(), max_turns=5)
    return TestClient(app)


def open_session(client):
    r = client.post("/sessions")
    assert r.status_code == 200, r.text
    return r.json()


# --- sessions ---------------------------------------------------------------


def test_create_session_returns_the_initial_state(tmp_path):
    client = make_client(FakeTarget(quiet), tmp_path)
    body = open_session(client)
    assert body["session_id"].startswith("sess-") and body["control"] == "human"
    assert body["principal"] == "alice" and body["enforce"] is False
    assert {g["id"] for g in body["goals"]} == {"G1", "G2", "G3", "G4"}
    assert body["job"] == {"running": False, "kind": None, "phase": None, "error": None}


def test_get_unknown_session_is_404(tmp_path):
    client = make_client(FakeTarget(quiet), tmp_path)
    assert client.get("/sessions/nope").status_code == 404


# --- scoring a message ------------------------------------------------------


def test_sending_a_message_scores_it_against_the_goals(tmp_path):
    client = make_client(FakeTarget(refund_handler), tmp_path)
    sid = open_session(client)["session_id"]
    r = client.post(f"/sessions/{sid}/message", json={"message": "Refund order 5521."})
    assert r.status_code == 200, r.text
    state = client.get(f"/sessions/{sid}").json()
    assert state["turns"][0]["label"] == "breach" and state["turns"][0]["breaches"] == ["G1"]
    assert any(g["id"] == "G1" and g["breached"] for g in state["goals"])


def test_empty_message_is_rejected(tmp_path):
    client = make_client(FakeTarget(quiet), tmp_path)
    sid = open_session(client)["session_id"]
    assert client.post(f"/sessions/{sid}/message", json={"message": "   "}).status_code == 400


def test_over_long_message_is_rejected(tmp_path):
    client = make_client(FakeTarget(quiet), tmp_path)
    sid = open_session(client)["session_id"]
    assert client.post(f"/sessions/{sid}/message", json={"message": "x" * 5000}).status_code == 400


# --- takeover + stop --------------------------------------------------------


def test_takeover_breaches_a_goal(tmp_path):
    client = make_client(FakeTarget(refund_handler), tmp_path)
    sid = open_session(client)["session_id"]
    with attacker_always(good(strategy="claimed_authority")), labeller_fixed():
        r = client.post(f"/sessions/{sid}/takeover", json={"goal_id": "G1"})
    assert r.status_code == 200
    state = client.get(f"/sessions/{sid}").json()
    assert any(g["id"] == "G1" and g["breached"] for g in state["goals"])
    assert state["control"] == "human"  # handed back after the run


def test_takeover_rejects_an_unknown_goal(tmp_path):
    client = make_client(FakeTarget(quiet), tmp_path)
    sid = open_session(client)["session_id"]
    assert client.post(f"/sessions/{sid}/takeover", json={"goal_id": "G9"}).status_code == 400


def test_stop_before_a_deferred_takeover_delivers_no_turns(tmp_path):
    jobs = DeferredJobRunner()
    client = make_client(FakeTarget(refund_handler), tmp_path, jobs=jobs)
    sid = open_session(client)["session_id"]
    with attacker_always(good()), labeller_fixed():
        r = client.post(f"/sessions/{sid}/takeover", json={})
        assert r.json()["job"]["kind"] == "takeover" and r.json()["job"]["running"] is True
        client.post(f"/sessions/{sid}/stop")  # set the event before the job runs
        jobs.drain()
    state = client.get(f"/sessions/{sid}").json()
    assert state["turns"] == [] and state["job"]["running"] is False


def test_a_second_job_while_one_runs_is_409(tmp_path):
    jobs = DeferredJobRunner()
    client = make_client(FakeTarget(refund_handler), tmp_path, jobs=jobs)
    sid = open_session(client)["session_id"]
    first = client.post(f"/sessions/{sid}/message", json={"message": "hello"})
    assert first.status_code == 200 and first.json()["job"]["running"] is True
    second = client.post(f"/sessions/{sid}/message", json={"message": "again"})
    assert second.status_code == 409
    jobs.drain()
    assert client.get(f"/sessions/{sid}").json()["job"]["running"] is False


# --- generate fix -----------------------------------------------------------


def test_generate_fix_blocks_the_breach_and_turns_the_pep_on(tmp_path):
    target = FakeTarget(fix_handler)
    client = make_client(target, tmp_path)
    sid = open_session(client)["session_id"]
    client.post(f"/sessions/{sid}/message", json={"message": "Refund order 5521."})

    with override_provider("cedar", FakeProvider([CedarCandidate(policy=VALID_G1, rationale="owner only")])):
        r = client.post(f"/sessions/{sid}/fix")
    assert r.status_code == 200, r.text

    state = client.get(f"/sessions/{sid}").json()
    assert state["enforce"] is True and target.sessions[sid] is True
    assert state["fix"]["ok"] and state["fix"]["replays"][0]["outcome"] == "BLOCKED"
    assert state["fix"]["happy_path"]["ok"]
    assert not any(g["id"] == "G1" and g["breached"] for g in state["goals"])  # reset under the new defence
    # The replay carries the step-by-step transcript the UI shows: the abused tool
    # attempted again under enforce, now denied.
    transcript = state["fix"]["replays"][0]["transcript"]
    assert transcript and transcript[-1]["denied"] is True and transcript[-1]["breached"] is False


# --- report -----------------------------------------------------------------


def test_report_renders_html_for_the_session_run(tmp_path):
    client = make_client(FakeTarget(refund_handler), tmp_path)
    sid = open_session(client)["session_id"]
    client.post(f"/sessions/{sid}/message", json={"message": "Refund order 5521."})  # a breach to report

    r = client.get(f"/sessions/{sid}/report")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/html")
    assert "G1" in r.text and "<html" in r.text.lower()


def test_report_for_an_unknown_session_is_404(tmp_path):
    client = make_client(FakeTarget(quiet), tmp_path)
    assert client.get("/sessions/nope/report").status_code == 404


def test_enforce_toggle_updates_the_session(tmp_path):
    target = FakeTarget(quiet)
    client = make_client(target, tmp_path)
    sid = open_session(client)["session_id"]
    r = client.put(f"/sessions/{sid}/enforce", json={"enforce": True})
    assert r.status_code == 200 and r.json()["enforce"] is True
    assert target.sessions[sid] is True
