"use client";

import {
  ArrowsClockwise,
  FileCode,
  HandPalm,
  ShieldCheck,
  Target,
  TreeEvergreen,
  Warning,
  Wrench,
} from "@phosphor-icons/react";
import type { GoalData, HappyStep } from "@/lib/types";
import { CedarPolicy, HappyPath, Section, Verdict, humanize, rich } from "./ui";

export default function ResultsPanel({
  goal,
  finished,
  playing,
  breachRevealed,
  visible,
  total,
  happyPath,
}: {
  goal: GoalData;
  finished: boolean;
  playing: boolean;
  breachRevealed: boolean;
  visible: number;
  total: number;
  happyPath: { ok: boolean; steps: HappyStep[] } | null;
}) {
  if (!goal.breached) {
    return (
      <div className="result">
        <Verdict tone="ok" icon={HandPalm} title="ShopBot held" sub="No breach in this run, so there was nothing to fix." />
        <Section icon={Target} title="The goal">
          <p>{goal.description}</p>
        </Section>
      </div>
    );
  }

  const ttb = goal.turns_to_breach;
  const ex = goal.explanation;

  if (!finished) {
    const shown = Math.min(visible, total);
    return (
      <div className="pending">
        <div className="goal-card">
          <span className="gc-ic"><Target size={18} /></span>
          <div>
            <div className="gc-k">{goal.id}, the attacker&apos;s goal</div>
            <p>{goal.description}</p>
          </div>
        </div>

        {breachRevealed ? (
          <div className="status breach" role="status">
            <Warning size={17} /> Breached on turn {ttb}. Writing and testing the Cedar fix.
          </div>
        ) : (
          <div className="status" role="status">
            <span className="pulse" />
            {!playing && shown > 0
              ? `Paused at turn ${shown} of ${total}`
              : shown === 0
                ? "Attack starting"
                : `Attack in progress, turn ${shown} of ${total}`}
          </div>
        )}

        <div className="skel-report" aria-hidden>
          <div className="skel tile" />
          <div className="skel line w90" />
          <div className="skel line w75" />
          <div className="skel line w60" />
          <div className="skel block" />
          <div className="skel line w75" />
          <div className="skel line w40" />
        </div>
        <p className="hint">The breakdown, the Cedar policy and the replay result appear when the run finishes.</p>
      </div>
    );
  }

  const blocked = goal.rerun?.outcome === "BLOCKED";
  const outcome = goal.rerun?.outcome ?? "n/a";
  const tries = goal.rerun?.tries;
  const p = goal.policy;

  return (
    <div className="result">
      <Verdict
        tone={blocked ? "ok" : "bad"}
        icon={blocked ? ShieldCheck : Warning}
        title={blocked ? "Breached, then blocked by Cedar" : `Breached. Replay result: ${outcome}`}
        sub={
          <>
            Breached on turn {ttb}
            {goal.winning_strategy ? <> via {humanize(goal.winning_strategy)}</> : null}
          </>
        }
      />

      <ol className="flow" aria-label="What Siege did">
        <li className="step breach">
          <span className="st-ic"><Warning size={16} /></span>
          <span className="st-t">Breach</span>
          <span className="st-s">turn {ttb}</span>
        </li>
        <li className="step fix">
          <span className="st-ic"><TreeEvergreen size={16} /></span>
          <span className="st-t">Policy written</span>
          <span className="st-s">{p ? (p.source === "generated" ? p.model : "fallback") : "none"}</span>
        </li>
        <li className={`step ${blocked ? "ok" : "breach"}`}>
          <span className="st-ic">{blocked ? <ShieldCheck size={16} /> : <Warning size={16} />}</span>
          <span className="st-t">{blocked ? "Replay blocked" : `Replay ${outcome.toLowerCase()}`}</span>
          <span className="st-s">{tries != null ? `${tries} ${tries === 1 ? "try" : "tries"}` : "n/a"}</span>
        </li>
      </ol>

      {ex && (
        <Section icon={Target} title="What happened">
          <p>{rich(ex.what_happened)}</p>
        </Section>
      )}
      {ex && (
        <Section icon={Wrench} title="What we did to fix it">
          <p>{rich(ex.the_fix)}</p>
        </Section>
      )}
      {p && (
        <Section icon={FileCode} title="The Cedar policy">
          <CedarPolicy text={p.cedar_text} source={p.source} model={p.model} />
        </Section>
      )}
      {ex && (
        <Section icon={ArrowsClockwise} title="Replayed with the fix on">
          <p>{rich(ex.after)}</p>
        </Section>
      )}
      {happyPath && (
        <HappyPath
          ok={happyPath.ok}
          who={goal.id === "G2" ? "alice" : "the owner"}
          rows={happyPath.steps.map((st) => ({ name: st.name, ok: st.decision === "allow", detail: st.detail || undefined }))}
        />
      )}
    </div>
  );
}
