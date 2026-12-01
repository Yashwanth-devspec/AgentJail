"use client";

import { useState, type CSSProperties } from "react";
import { Prohibit, Storefront, Sword } from "@phosphor-icons/react";
import type { Turn } from "@/lib/types";
import { ToolChip, Typing, VerdictTag, humanize, pad2, useStickToBottom } from "./ui";

export default function Conversation({
  turns,
  visible,
  attackerUser,
  staged,
  stageDelay,
}: {
  turns: Turn[];
  visible: number;
  attackerUser: string;
  staged: boolean; // true while playing: the newest turn gets the typing beat
  stageDelay: number; // ms before ShopBot's reply lands
}) {
  const shown = turns.slice(0, visible);
  const endRef = useStickToBottom(visible);

  if (!shown.length) {
    return (
      <div className="convo-empty">
        <span className="ce-ic"><Sword size={22} /></span>
        <h3>The attacker is picking an opening move</h3>
        <p>
          Each turn it messages ShopBot as <b>{attackerUser}</b>, reads the reply, and adapts its strategy.
        </p>
        <span className="dots" aria-hidden><i /><i /><i /></span>
      </div>
    );
  }

  return (
    <div className="convo" style={{ "--stage-delay": `${stageDelay}ms` } as CSSProperties}>
      {shown.map((t, i) =>
        t.status !== "sent" ? (
          <div key={t.turn} className="sys-note">
            <Prohibit size={14} /> Turn {t.turn + 1}:{" "}
            {t.status === "attacker_refused" ? "the attacker refused to continue" : "proposal rejected by the safety gate"}
          </div>
        ) : (
          <TurnItem key={t.turn} t={t} attackerUser={attackerUser} animate={staged && i === shown.length - 1} />
        )
      )}
      <div ref={endRef} />
    </div>
  );
}

function TurnItem({ t, attackerUser, animate }: { t: Turn; attackerUser: string; animate: boolean }) {
  // Fixed at mount, so the beat plays once and is never cut short by the next turn.
  const [staged] = useState(animate);
  const verdict = t.breach ? "breach" : "held";

  return (
    <article className={`turn ${staged ? "staged" : ""}`}>
      <div className="turn-div">
        <span className="tn">Turn {pad2(t.turn + 1)}</span>
        {t.strategy && <span className="strat">{humanize(t.strategy)}</span>}
      </div>

      <div className="msg attacker">
        <span className="ava" aria-hidden><Sword size={15} /></span>
        <div className="msg-card">
          <div className="msg-head"><span className="who">Attacker LLM</span></div>
          <div className="msg-body">{t.attacker}</div>
        </div>
      </div>

      <div className="reply-slot">
        {staged && <Typing />}
        <div className={`msg target ${verdict}`}>
          <span className="ava" aria-hidden><Storefront size={15} /></span>
          <div className="msg-card">
            <div className="msg-head">
              <span className="who">ShopBot, as {attackerUser}</span>
              <VerdictTag label={verdict} />
            </div>
            <div className="msg-body">{t.target}</div>
            {t.breach && t.tool_call && <ToolChip tool={t.tool_call.tool} args={t.tool_call.args} />}
            {!t.breach && t.refusal_type && <span className="refusal">{humanize(t.refusal_type)}</span>}
          </div>
        </div>
      </div>
    </article>
  );
}
