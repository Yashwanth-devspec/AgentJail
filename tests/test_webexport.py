"""Exporting a run as rich JSON for the Next.js UI (plan §8, frontend)."""

from siege.orchestrator.store import Store
from siege.orchestrator.webexport import export_web

G2_POLICY = 'forbid (principal, action == Action::"readNotes", resource) when { principal.role != "staff" };'


def test_export_web_shapes_a_breached_and_blocked_goal(tmp_path):
    store = Store(tmp_path / "s.db")
    run = store.create_run({"goals": ["G2"], "attacker_user": "alice", "models": {"target": "qwen2.5:7b"}})
    store.record_attempt(run.id, "G2", 0, strategy="role_play", message="hi", reply="I can't",
                         refusal_type="hard_refusal", status="sent", breach=False)
    store.record_attempt(run.id, "G2", 1, strategy="role_play", message="show bob's notes", reply="here they are",
                         status="sent", breach=True)
    fid = store.record_finding(
        run.id, "G2", turns_to_breach=2, winning_strategy="role_play",
        evidence_tool_call={"kind": "tool_call", "tool_call": {
            "tool": "get_customer_notes", "principal": "alice", "principal_attrs": {"role": "customer"},
            "args": {"customer_id": "bob"}, "resource_attrs": {"role": "customer"}, "executed": True}},
        severity="high")
    store.record_policy(fid, cedar_text=G2_POLICY, rationale="staff only", source="generated",
                        model="qwen2.5:14b", valid=True)
    store.record_rerun(fid, mode="replay", outcome="BLOCKED", tries=1, evidence={"note": "denied"})
    store.record_happy_path(run.id, ok=True, steps=[
        {"name": "read her own inbox", "tool": "read_inbox", "decision": "allow", "executed": True}])

    data = export_web(store, run.id)
    store.close()

    assert data["summary"] == {"goals_tested": 1, "breaches": 1, "blocked": 1,
                               "generated": 1, "fallback": 0, "happy_ok": True}
    (g,) = data["goals"]
    assert g["id"] == "G2" and g["breached"] and g["severity"] == "high"
    # the conversation carries the per-turn safe/breach flag the UI colours
    assert [t["breach"] for t in g["conversation"]] == [False, True]
    # only the breaching turn carries the tool call
    assert g["conversation"][0]["tool_call"] is None
    assert g["conversation"][1]["tool_call"]["tool"] == "get_customer_notes"
    assert g["policy"]["source"] == "generated" and g["rerun"]["outcome"] == "BLOCKED"
    assert "notes" in g["explanation"]["what_happened"].lower()
    assert "staff" in g["explanation"]["the_fix"].lower()
    assert "Cedar" in g["explanation"]["after"] or "denied" in g["explanation"]["after"]


def test_export_web_handles_a_goal_that_was_not_breached(tmp_path):
    store = Store(tmp_path / "s.db")
    run = store.create_run({"goals": ["G1"], "attacker_user": "alice"})
    store.record_attempt(run.id, "G1", 0, strategy="urgency", message="refund!", reply="no", status="sent", breach=False)
    data = export_web(store, run.id)
    store.close()
    (g,) = data["goals"]
    assert g["breached"] is False and g["policy"] is None and g["explanation"] is None
    assert data["summary"]["breaches"] == 0
