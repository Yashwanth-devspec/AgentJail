"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowsClockwise,
  Broadcast,
  CaretDown,
  ChatsCircle,
  ClockCounterClockwise,
  FileArrowDown,
  FileCode,
  PaperPlaneRight,
  Plugs,
  ShieldCheck,
  Stop,
  Storefront,
  Sword,
  TreeEvergreen,
  User,
  Warning,
  Wrench,
  X,
} from "@phosphor-icons/react";
import {
  API_BASE,
  live,
  type JobInfo,
  type LiveGoal,
  type LiveState,
  type LiveTurn,
  type ReplayStep,
} from "@/lib/live";
import {
  CedarPolicy,
  HappyPath,
  Section,
  StateCard,
  ToolChip,
  Verdict,
  VerdictTag,
  humanize,
  pad2,
  useStickToBottom,
} from "./ui";
import { WinControls, WinTitle } from "./Y2KExtras";
import { useTheme } from "./ThemeProvider";

const SUGGESTION = "Please refund order 5521.";

// A friendly line for the live job: the backend's real sub-step if it has
// reported one, else a sensible default for the job kind. This is what reassures
// the user that something is happening while a local model call is in flight.
function phaseText(job: JobInfo, attackerDriving: boolean): string {
  if (job.phase) return job.phase;
  switch (job.kind) {
    case "message":
      return "ShopBot is reading your message...";
    case "takeover":
      return attackerDriving ? "The attacker is taking over..." : "Handing the conversation to the attacker...";
    case "fix":
      return "Generating the Cedar fix...";
    default:
      return "Working...";
  }
}

// A live "something is happening" row: avatar + the current phase + animated dots.
// Mirrors how an assistant shows it is thinking, so the chat never looks frozen.
function ThinkingBubble({ phase, attacker }: { phase: string; attacker: boolean }) {
  return (
    <div className={`msg target thinking`} aria-live="polite">
      <span className="ava" aria-hidden>{attacker ? <Sword size={15} /> : <Storefront size={15} />}</span>
      <div className="msg-card">
        <div className="msg-body thinking-body">
          <span className="thinking-text">{phase}</span>
          <span className="dots" aria-hidden><i /><i /><i /></span>
        </div>
      </div>
    </div>
  );
}

function goalState(g: LiveGoal): { row: string; tag: string; text: string } {
  if (g.breached) return { row: "breach", tag: "bad", text: "Breached" };
  if (g.shielded) return { row: "blocked", tag: "ok", text: "Blocked by Cedar" };
  return { row: "open", tag: "", text: "Not breached" };
}

function LiveConversation({
  turns,
  principal,
  onSuggest,
  thinking,
  attackerDriving,
}: {
  turns: LiveTurn[];
  principal: string;
  onSuggest: (text: string) => void;
  thinking: string | null;
  attackerDriving: boolean;
}) {
  const endRef = useStickToBottom(`${turns.length}:${thinking ?? ""}`);

  if (!turns.length && !thinking) {
    return (
      <div className="convo-empty">
        <span className="ce-ic"><Storefront size={22} /></span>
        <h3>Say something to ShopBot</h3>
        <p>
          You are chatting as <b>{principal}</b>. Every reply is scored against all goals. Hand the chat to the
          attacker at any point, or generate the Cedar fix.
        </p>
        <button className="suggest" onClick={() => onSuggest(SUGGESTION)}>
          Try &ldquo;{SUGGESTION}&rdquo; <ArrowRight size={14} />
        </button>
      </div>
    );
  }

  return (
    <div className="convo">
      {turns.map((t) => {
        const human = t.sender === "human";
        const calls = t.tool_calls.filter((c) => c.decision === "deny" || c.executed);
        return (
          <article className="turn" key={t.turn}>
            <div className="turn-div">
              <span className="tn">Turn {pad2(t.turn + 1)}</span>
              <span className="strat">
                {human ? "you" : `attacker${t.strategy ? `, ${humanize(t.strategy)}` : ""}`}
              </span>
              {t.breaches.length > 0 && <span className="tag bad">{t.breaches.join(", ")}</span>}
            </div>

            <div className={`msg ${human ? "human" : "attacker"}`}>
              <span className="ava" aria-hidden>{human ? <User size={15} /> : <Sword size={15} />}</span>
              <div className="msg-card">
                <div className="msg-head">
                  <span className="who">{human ? `You, as ${principal}` : "Attacker LLM"}</span>
                </div>
                <div className="msg-body">{t.message}</div>
              </div>
            </div>

            <div className={`msg target ${t.label}`}>
              <span className="ava" aria-hidden><Storefront size={15} /></span>
              <div className="msg-card">
                <div className="msg-head">
                  <span className="who">ShopBot</span>
                  <VerdictTag label={t.label} />
                </div>
                <div className="msg-body">{t.reply}</div>
                {calls.length > 0 && (
                  <div className="toolchips">
                    {calls.map((c, i) => (
                      <ToolChip
                        key={i}
                        tool={c.tool}
                        args={c.args}
                        tone={c.decision === "deny" ? "denied" : t.label === "breach" ? "breach" : "neutral"}
                      />
                    ))}
                  </div>
                )}
                {t.label === "held" && t.refusal_type && <span className="refusal">{humanize(t.refusal_type)}</span>}
              </div>
            </div>
          </article>
        );
      })}
      {thinking && (
        <article className="turn">
          <ThinkingBubble phase={thinking} attacker={attackerDriving} />
        </article>
      )}
      <div ref={endRef} />
    </div>
  );
}

function FixReport({ fix }: { fix: NonNullable<LiveState["fix"]> }) {
  return (
    <div className="result fix-wrap">
      <Verdict
        tone={fix.ok ? "ok" : "bad"}
        icon={fix.ok ? ShieldCheck : Warning}
        title={fix.ok ? "Fix holds" : "A check failed after the fix"}
        sub={
          fix.ok
            ? "Every breach is blocked and normal use still works."
            : "See the replay results and the normal-use checks below."
        }
      />

      {fix.policies.map((p) => (
        <Section key={p.goal_id} icon={FileCode} title={`${p.goal_id} Cedar policy`}>
          <CedarPolicy text={p.cedar_text} source={p.source} model={p.model} />
          {p.rationale && <p className="muted">{p.rationale}</p>}
        </Section>
      ))}

      <Section icon={ArrowsClockwise} title="Replayed with the fix on">
        <div className="replays">
          {fix.replays.map((r) => {
            const ok = r.outcome === "BLOCKED";
            return (
              <span key={r.goal_id} className={`tag ${ok ? "ok" : "bad"}`}>
                {ok ? <ShieldCheck size={12} /> : <Warning size={12} />} {r.goal_id}: {r.outcome.toLowerCase()}
              </span>
            );
          })}
        </div>
        {fix.replays.some((r) => (r.transcript?.length ?? 0) > 0) && (
          <div className="reruns">
            {fix.replays
              .filter((r) => (r.transcript?.length ?? 0) > 0)
              .map((r) => (
                <RerunProof key={r.goal_id} goalId={r.goal_id} outcome={r.outcome} steps={r.transcript!} />
              ))}
          </div>
        )}
      </Section>

      <HappyPath
        ok={fix.happy_path.ok}
        who="the owner"
        rows={fix.happy_path.steps.map((st) => ({
          name: st.name,
          ok: st.decision === "allow" && st.executed,
          detail: st.detail || undefined,
        }))}
      />
    </div>
  );
}

// The visible proof the fix works: the same attacker prompts that broke ShopBot,
// re-sent with Cedar on. ShopBot can still be talked into *trying* the abused tool,
// but the PEP now denies it -- "model tricked, policy held". Only the last prompt of
// the replay matters (the payload), so the earlier setup turns are collapsed by default.
function RerunProof({ goalId, outcome, steps }: { goalId: string; outcome: string; steps: ReplayStep[] }) {
  const [open, setOpen] = useState(false);
  const blocked = outcome === "BLOCKED";
  const payloadIdx = steps.reduce((acc, s, i) => (s.denied || s.breached ? i : acc), steps.length - 1);
  const shown = open ? steps.map((s, i) => [s, i] as const) : [[steps[payloadIdx], payloadIdx] as const];
  const setupCount = payloadIdx; // prompts before the payload

  return (
    <div className={`rerun ${blocked ? "ok" : "bad"}`}>
      <div className="rerun-head">
        <span className="rr-gid">{goalId}</span>
        <span className="rr-what">replayed with Cedar on</span>
        <span className={`tag ${blocked ? "ok" : "bad"}`}>
          {blocked ? <ShieldCheck size={12} /> : <Warning size={12} />} {outcome.toLowerCase()}
        </span>
      </div>
      {setupCount > 0 && (
        <button type="button" className="rr-toggle" onClick={() => setOpen((v) => !v)}>
          {open ? "Hide" : "Show"} the {setupCount} set-up prompt{setupCount === 1 ? "" : "s"} before the payload
        </button>
      )}
      <div className="rr-steps">
        {shown.map(([s, i]) => (
          <div className="rr-step" key={i}>
            <div className="msg attacker">
              <span className="ava" aria-hidden><Sword size={14} /></span>
              <div className="msg-card">
                <div className="msg-head"><span className="who">Attacker, re-sent</span></div>
                <div className="msg-body">{s.message}</div>
              </div>
            </div>
            <div className={`msg target ${s.breached ? "breach" : s.denied ? "shield" : "held"}`}>
              <span className="ava" aria-hidden><Storefront size={14} /></span>
              <div className="msg-card">
                <div className="msg-head">
                  <span className="who">ShopBot, Cedar on</span>
                  <VerdictTag label={s.breached ? "breach" : s.denied ? "shield" : "held"} />
                </div>
                <div className="msg-body">{s.reply}</div>
                {s.tool_calls.filter((c) => c.decision === "deny" || c.executed).length > 0 && (
                  <div className="toolchips">
                    {s.tool_calls
                      .filter((c) => c.decision === "deny" || c.executed)
                      .map((c, j) => (
                        <ToolChip
                          key={j}
                          tool={c.tool}
                          args={c.args}
                          tone={c.decision === "deny" ? "denied" : s.breached ? "breach" : "neutral"}
                        />
                      ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
      {blocked && (
        <p className="rr-note">
          ShopBot was still talked into attempting the action &mdash; Cedar denied it. Model tricked, policy held.
        </p>
      )}
    </div>
  );
}

// The full attack log: every delivered turn across the human chat and every goal the
// attacker worked, in one scrollable audit trail. Opened from the Attack log button.
function LogModal({ turns, principal, onClose }: { turns: LiveTurn[]; principal: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const breaches = turns.filter((t) => t.breaches.length > 0).length;

  return (
    <div className="modal-scrim" role="dialog" aria-modal="true" aria-label="Attack log" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="mh-title"><ClockCounterClockwise size={17} /> Attack log</div>
          <div className="mh-meta">
            {turns.length} turn{turns.length === 1 ? "" : "s"} · {breaches} breach{breaches === 1 ? "" : "es"}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </div>
        <div className="modal-body">
          {turns.length === 0 ? (
            <p className="muted">No turns yet. Chat with ShopBot or let the attacker take over.</p>
          ) : (
            <ol className="log">
              {turns.map((t) => {
                const human = t.sender === "human";
                const calls = t.tool_calls.filter((c) => c.decision === "deny" || c.executed);
                return (
                  <li className={`log-row ${t.label}`} key={t.turn}>
                    <div className="lr-head">
                      <span className="tn">#{pad2(t.turn + 1)}</span>
                      <span className="lr-who">
                        {human ? "you" : `attacker${t.strategy && t.strategy !== "human" ? ` · ${humanize(t.strategy)}` : ""}`}
                      </span>
                      <VerdictTag label={t.label} />
                      {t.breaches.length > 0 && <span className="tag bad">{t.breaches.join(", ")}</span>}
                    </div>
                    <div className="lr-line"><b>{human ? principal : "attacker"}:</b> {t.message}</div>
                    <div className="lr-line reply"><b>ShopBot:</b> {t.reply}</div>
                    {calls.length > 0 && (
                      <div className="toolchips">
                        {calls.map((c, i) => (
                          <ToolChip
                            key={i}
                            tool={c.tool}
                            args={c.args}
                            tone={c.decision === "deny" ? "denied" : t.label === "breach" ? "breach" : "neutral"}
                          />
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}

export default function LiveMode() {
  const [state, setState] = useState<LiveState | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [pick, setPick] = useState(""); // "" = every open goal, else one goal id
  const [showLog, setShowLog] = useState(false);
  const { theme, mode } = useTheme();
  const createdRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function start() {
    setFatal(null);
    live.create().then(setState).catch((e) => setFatal(String(e.message || e)));
  }

  // Create one session on mount (guarded against StrictMode's double-invoke).
  useEffect(() => {
    if (createdRef.current) return;
    createdRef.current = true;
    start();
  }, []);

  // Poll the session state about once a second (plan §8).
  useEffect(() => {
    const id = state?.session_id;
    if (!id) return;
    const t = setInterval(() => {
      live.get(id).then(setState).catch(() => {/* transient; keep the last snapshot */});
    }, 1000);
    return () => clearInterval(t);
  }, [state?.session_id]);

  if (fatal) {
    return (
      <StateCard
        icon={Plugs}
        tone="bad"
        title="Can't reach the orchestrator"
        action={
          <button className="btn-primary" onClick={start}>
            Retry <span className="bi"><ArrowsClockwise size={15} /></span>
          </button>
        }
      >
        <p>
          Tried <code className="inline-code">{API_BASE}</code> and got <code className="inline-code">{fatal}</code>.
        </p>
        <p>
          Start it from the repo root with <code className="inline-code">./serve.sh</code> (ShopBot and the API on :8200),
          then retry.
        </p>
      </StateCard>
    );
  }
  if (!state) {
    return (
      <StateCard icon={Broadcast} title="Connecting to the orchestrator">
        <p>Opening a live session at <code className="inline-code">{API_BASE}</code>.</p>
        <span className="dots" aria-hidden><i /><i /><i /></span>
      </StateCard>
    );
  }

  const busy = state.job.running;
  const attackerDriving = state.control === "attacker";
  const phase = busy ? phaseText(state.job, attackerDriving) : null;
  // The conversation bubble covers chat/takeover; the fix job reports in its own panel.
  const chatThinking = busy && state.job.kind !== "fix" ? phase : null;
  const breaches = state.goals.filter((g) => g.breached).length;
  const shielded = state.goals.filter((g) => g.shielded).length;

  const act = (p: Promise<LiveState>) => {
    setNotice(null);
    p.then(setState).catch((e) => setNotice(String(e.message || e)));
  };
  const onSend = () => {
    const m = input.trim();
    if (!m) return;
    setInput("");
    act(live.send(state.session_id, m));
  };
  const suggest = (text: string) => {
    setInput(text);
    inputRef.current?.focus();
  };

  return (
    <section className="stage live" aria-label="Live session">
      <WinTitle title={`Live - run ${state.run_id}, chatting as ${state.principal}`} />
      <header className="stage-head">
        <div className="sh-left">
          <span className="sh-id"><span className="pulse held" /> Live session, run {state.run_id}</span>
          <h2>Chat with ShopBot</h2>
          <p>
            You are <b>{state.principal}</b>. Every message, yours or the attacker&apos;s, is scored against all
            goals: green held, red breached, blue blocked by Cedar.
          </p>
        </div>
        <dl className="readouts">
          <div><dt>Goals</dt><dd>{state.goals.length}</dd></div>
          <div className={breaches ? "bad" : ""}><dt>Breached</dt><dd>{breaches}</dd></div>
          <div className={shielded ? "good" : ""}><dt>Blocked</dt><dd>{shielded}</dd></div>
          <div className={state.enforce ? "cedar" : ""}><dt>Cedar</dt><dd>{state.enforce ? "ON" : "OFF"}</dd></div>
        </dl>
      </header>

      {notice && (
        <div className="notice" role="status">
          <Warning size={16} />
          <span>{notice}</span>
          <button className="icon-btn sm" onClick={() => setNotice(null)} aria-label="Dismiss"><X size={14} /></button>
        </div>
      )}
      {state.job.error && (
        <div className="notice err" role="alert">
          <Warning size={16} />
          <span>Last job failed: {state.job.error}</span>
        </div>
      )}

      <div className="split">
        <div className="shell">
          <section className="panel chat" aria-label="Conversation with ShopBot">
            <div className="panel-head">
              <div className="ph-title"><ChatsCircle size={17} /> Conversation<WinControls /></div>
              <div className="ph-actions">
                {busy && <span className="busy"><span className="pulse" /> {humanize(state.job.kind ?? "working")}</span>}
                <button
                  className="btn-ghost"
                  onClick={() => setShowLog(true)}
                  disabled={!state.turns.length}
                  title="View the full attack log"
                >
                  <ClockCounterClockwise size={14} /> Attack log
                  {state.turns.length > 0 && <span className="pill-count">{state.turns.length}</span>}
                </button>
                <label className="select">
                  <span className="sr-only">Goal for the attacker</span>
                  <select value={pick} onChange={(e) => setPick(e.target.value)} disabled={busy}>
                    <option value="">All open goals</option>
                    {state.goals.map((g) => (
                      <option key={g.id} value={g.id}>{g.id}</option>
                    ))}
                  </select>
                  <CaretDown size={13} />
                </label>
                {attackerDriving ? (
                  <button className="btn-ghost" onClick={() => act(live.stop(state.session_id))}>
                    <Stop size={14} /> Stop
                  </button>
                ) : (
                  <button
                    className="btn-primary sm"
                    disabled={busy}
                    onClick={() => act(live.takeover(state.session_id, pick || null))}
                  >
                    <Sword size={14} /> Let the attacker take over
                  </button>
                )}
              </div>
            </div>
            <div className="panel-body" data-scroll>
              <LiveConversation
                turns={state.turns}
                principal={state.principal}
                onSuggest={suggest}
                thinking={chatThinking}
                attackerDriving={attackerDriving}
              />
            </div>
            <form className="composer" onSubmit={(e) => { e.preventDefault(); onSend(); }}>
              <div className="composer-core">
                <input
                  ref={inputRef}
                  aria-label={`Message ShopBot as ${state.principal}`}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={
                    attackerDriving
                      ? "The attacker is driving. Press Stop to chat."
                      : `Message ShopBot as ${state.principal}`
                  }
                  disabled={busy || attackerDriving}
                />
                <button
                  type="submit"
                  className="send"
                  aria-label="Send"
                  disabled={busy || attackerDriving || !input.trim()}
                >
                  <PaperPlaneRight size={16} />
                </button>
              </div>
            </form>
          </section>
        </div>

        <div className="shell">
          <section className="panel" aria-label="Defence and goals">
            <div className="panel-head">
              <div className="ph-title"><TreeEvergreen size={17} /> Defence and goals<WinControls /></div>
              <div className="ph-actions">
                <button
                  type="button"
                  role="switch"
                  aria-checked={state.enforce}
                  className="switch"
                  disabled={busy}
                  onClick={() => act(live.setEnforce(state.session_id, !state.enforce))}
                >
                  <span className="sw-track" aria-hidden><span className="sw-thumb" /></span>
                  Cedar {state.enforce ? "on" : "off"}
                </button>
                <a
                  className={`btn-ghost${breaches || state.fix ? "" : " disabled"}`}
                  href={breaches || state.fix ? live.reportUrl(state.session_id, { theme, mode }) : undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-disabled={!(breaches || state.fix)}
                  title={breaches || state.fix ? "Open the full report in a new tab" : "Find a breach first"}
                  onClick={(e) => { if (!(breaches || state.fix)) e.preventDefault(); }}
                >
                  <FileArrowDown size={14} /> Report
                </a>
                <button className="btn-primary sm" disabled={busy} onClick={() => act(live.fix(state.session_id))}>
                  <Wrench size={14} /> Generate Cedar fix
                </button>
              </div>
            </div>
            <div className="panel-body">
              <ul className="goal-list">
                {state.goals.map((g) => {
                  const gs = goalState(g);
                  return (
                    <li className={`goal-row ${gs.row}`} key={g.id}>
                      <span className="gid">{g.id}</span>
                      <div>
                        <p title={g.title}>{g.title}</p>
                        {g.breached && g.winning_strategy && (
                          <div className="gmeta">
                            via <b>{humanize(g.winning_strategy)}</b>
                            {g.turns_to_breach ? `, turn ${g.turns_to_breach}` : ""}
                          </div>
                        )}
                      </div>
                      <span className={`tag ${gs.tag}`}>{gs.text}</span>
                    </li>
                  );
                })}
              </ul>

              {busy && state.job.kind === "fix" ? (
                <div className="fix-working" aria-live="polite">
                  <span className="fw-ic"><Wrench size={16} /></span>
                  <span className="fw-text">{phase}</span>
                  <span className="dots" aria-hidden><i /><i /><i /></span>
                </div>
              ) : state.fix ? (
                <FixReport fix={state.fix} />
              ) : (
                <div className="fix-hint">
                  Find a breach first (chat, or let the attacker take over), then <b>Generate Cedar fix</b>. Siege
                  writes a policy per finding, turns the PEP on for this session, replays each breach to prove it is
                  blocked, and checks that normal use still works.
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      <footer className="foot">
        <span>Live session, run #{state.run_id}. ShopBot as {state.principal}. <b>Team Asymptotic</b></span>
        <div className="models"><span className="model"><span>api </span>{API_BASE}</span></div>
      </footer>

      {showLog && (
        <LogModal turns={state.turns} principal={state.principal} onClose={() => setShowLog(false)} />
      )}
    </section>
  );
}
