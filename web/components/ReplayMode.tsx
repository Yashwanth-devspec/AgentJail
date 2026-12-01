"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  ArrowCounterClockwise,
  ArrowRight,
  CaretLeft,
  CaretRight,
  ChatsCircle,
  Pause,
  Play,
  ShieldCheck,
  SkipForward,
  TreeEvergreen,
  WarningCircle,
} from "@phosphor-icons/react";
import type { GoalData, RunData, RunManifest, RunSummary, Turn } from "@/lib/types";
import Conversation from "./Conversation";
import ResultsPanel from "./ResultsPanel";
import { StateCard, pad2 } from "./ui";
import { WinControls, WinTitle } from "./Y2KExtras";

const SLOW = 1500; // ms per turn at 1x
const FAST = 650; // ms per turn at 2x

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Replay surface: a gallery of recorded runs (web/public/runs/index.json). Pick any
// one, then watch it play back as a conversation between the two LLMs with a per-turn
// green/held / red/breach border, beside the plain-language fix. Fully offline (§8).
export default function ReplayMode({ onGoLive }: { onGoLive: () => void }) {
  const [manifest, setManifest] = useState<RunSummary[] | null>(null);
  const [runId, setRunId] = useState<number | null>(null);
  const [data, setData] = useState<RunData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [visible, setVisible] = useState(0); // how many turns are revealed
  const [playing, setPlaying] = useState(false);
  const [finished, setFinished] = useState(false);
  const [speed, setSpeed] = useState(SLOW);

  const stageRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);

  // Load the gallery manifest; fall back to a single /run.json if it's missing.
  useEffect(() => {
    fetch("/runs/index.json", { cache: "no-store" })
      .then((r) => {
        if (!r.ok) throw new Error(`manifest HTTP ${r.status}`);
        return r.json();
      })
      .then((m: RunManifest) => {
        setManifest(m.runs);
        setRunId(m.runs[0]?.id ?? null);
      })
      .catch(() => {
        // Legacy single-run fallback.
        setManifest([]);
        setRunId(-1);
      });
  }, []);

  // Load the selected run's data. The previous run stays on screen until it arrives.
  useEffect(() => {
    if (runId === null) return;
    const row = manifest?.find((r) => r.id === runId);
    const url = runId === -1 || !row ? "/run.json" : `/${row.file}`;
    let alive = true;
    setError(null);
    fetch(url, { cache: "no-store" })
      .then((r) => {
        if (!r.ok) throw new Error(`run.json not found (HTTP ${r.status})`);
        return r.json();
      })
      .then((d: RunData) => {
        if (!alive) return;
        setData(d);
        setSelectedId(d.goals[0]?.id ?? null);
      })
      .catch((e) => alive && setError(String(e.message || e)));
    return () => {
      alive = false;
    };
  }, [runId, manifest]);

  const goal = useMemo(
    () => data?.goals.find((g) => g.id === selectedId) ?? data?.goals[0] ?? null,
    [data, selectedId]
  );
  const turns = goal?.conversation ?? [];

  // The replay only advances while the stage is on screen, so nobody misses the start.
  const ready = manifest !== null && runId !== null;
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), {
      rootMargin: "0px 0px -30% 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [ready]);

  // Restart the replay whenever the selected goal (or run) changes.
  useEffect(() => {
    if (!goal) return;
    setVisible(0);
    setFinished(false);
    setPlaying(true);
  }, [goal?.id, data?.run.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reveal turns one at a time while playing.
  useEffect(() => {
    if (!playing || !inView) return;
    if (visible >= turns.length) {
      setPlaying(false);
      setFinished(true);
      return;
    }
    const t = setTimeout(() => setVisible((v) => v + 1), speed);
    return () => clearTimeout(t);
  }, [playing, inView, visible, turns.length, speed]);

  const scrollToStage = () =>
    stageRef.current?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });

  const pickRun = (id: number) => {
    setRunId(id);
    const top = stageRef.current?.getBoundingClientRect().top ?? 0;
    if (top > window.innerHeight * 0.55) scrollToStage();
  };

  if (!ready) return <GallerySkeleton />;
  const gallery = manifest.length > 0;

  return (
    <>
      {gallery && <Hero runs={manifest} onWatch={scrollToStage} onGoLive={onGoLive} />}
      {gallery && <RunRail runs={manifest} activeId={runId} onPick={pickRun} />}

      <div ref={stageRef} className={`stage ${gallery ? "" : "solo"}`} id="stage">
        {error ? (
          <StateCard icon={WarningCircle} tone="bad" title="This run could not be loaded">
            <p><code className="inline-code">{error}</code></p>
            <p>
              Rebuild the gallery with <code className="inline-code">python demo/gallery/build_gallery.py</code>,
              which writes <code className="inline-code">web/public/runs/</code>.
            </p>
          </StateCard>
        ) : !data || !goal ? (
          <StageSkeleton />
        ) : (
          <ReplayStage
            data={data}
            goal={goal}
            onSelectGoal={setSelectedId}
            turns={turns}
            visible={visible}
            playing={playing}
            finished={finished}
            speed={speed}
            onSpeed={() => setSpeed((x) => (x === SLOW ? FAST : SLOW))}
            onToggle={() => setPlaying((p) => !p)}
            onReplay={() => { setVisible(0); setFinished(false); setPlaying(true); }}
            onSkip={() => { setVisible(turns.length); setPlaying(false); setFinished(true); }}
            onSeek={(i) => { setVisible(i + 1); setPlaying(false); setFinished(i + 1 >= turns.length); }}
          />
        )}
      </div>
    </>
  );
}

/* ---------- hero: the whole gallery at a glance ---------- */

function Hero({ runs, onWatch, onGoLive }: { runs: RunSummary[]; onWatch: () => void; onGoLive: () => void }) {
  const breaches = runs.reduce((a, r) => a + r.breaches, 0);
  const blocked = runs.reduce((a, r) => a + r.blocked, 0);
  const goals = new Set(runs.flatMap((r) => r.goals.map((g) => g.id))).size;
  const happy = runs.every((r) => r.happy_ok);
  let d = 0; // stagger index across every ledger cell

  return (
    <section className="hero" aria-labelledby="hero-title">
      <WinTitle title="Siege - replay console" />
      <div className="hero-copy">
        <span className="eyebrow">Adaptive AI red team</span>
        <h1 id="hero-title">
          Attack the agent.
          <br />
          <span className="dim">Prove the fix.</span>
        </h1>
        <p className="hero-sub">
          Siege jailbreaks a tool-using shop agent, writes a Cedar policy for every breach, and replays the
          attack to prove it holds.
        </p>
        <div className="hero-ctas">
          <button className="btn-primary" onClick={onWatch}>
            Watch a replay <span className="bi"><Play size={14} weight="fill" /></span>
          </button>
          <button className="link-btn" onClick={onGoLive}>
            Try it live <ArrowRight size={15} />
          </button>
        </div>
      </div>

      <div className="shell">
        <div className="core board">
          <div className="board-top">
            <span>Recorded gallery</span>
            <span className="tag cedar"><TreeEvergreen size={12} /> Replayed with Cedar on</span>
            <WinControls />
          </div>
          <div className="big" aria-label={`${blocked} of ${breaches} breaches blocked`}>
            <span>{blocked}</span>
            <span className="of">/{breaches}</span>
          </div>
          <div className="big-lbl"><ShieldCheck size={17} /> breaches blocked by Cedar on replay</div>

          <div className="ledger" style={{ "--cols": runs.length } as CSSProperties} aria-hidden>
            {runs.map((r) => (
              <div className="ledger-col" key={r.id}>
                <span className="lid">{pad2(r.id)}</span>
                {Array.from({ length: r.breaches }, (_, k) => (
                  <span
                    key={k}
                    className={`cell ${k < r.blocked ? "" : "open"}`}
                    style={{ "--d": d++ } as CSSProperties}
                  />
                ))}
              </div>
            ))}
          </div>
          <div className="ledger-key" aria-hidden>
            <span><i className="b" /> breach found</span>
            <span><i className="h" /> blocked on replay</span>
          </div>

          <div className="board-stats">
            <div><span className="n">{runs.length}</span><span className="k">jailbreak runs</span></div>
            <div><span className="n">{goals}</span><span className="k">attack goals</span></div>
            <div>
              <span className={`n ${happy ? "ok" : "bad"}`}>{happy ? "Intact" : "Broken"}</span>
              <span className="k">normal use</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- run picker ---------- */

function RunRail({ runs, activeId, onPick }: { runs: RunSummary[]; activeId: number; onPick: (id: number) => void }) {
  const railRef = useRef<HTMLDivElement>(null);
  const nudge = (dir: 1 | -1) =>
    railRef.current?.scrollBy({
      left: dir * railRef.current.clientWidth * 0.8,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });

  return (
    <section className="rail-sec" aria-labelledby="rail-title">
      <WinTitle title="C:\Siege\runs" inactive />
      <div className="rail-head">
        <div>
          <h2 id="rail-title">Recorded runs</h2>
          <p>{runs.length} attacks, each a different jailbreak. Pick one to replay it.</p>
        </div>
        <div className="rail-nav">
          <button className="icon-btn" aria-label="Scroll runs left" onClick={() => nudge(-1)}><CaretLeft /></button>
          <button className="icon-btn" aria-label="Scroll runs right" onClick={() => nudge(1)}><CaretRight /></button>
        </div>
      </div>
      <div className="rail" ref={railRef}>
        {runs.map((r, i) => {
          const allBlocked = r.blocked === r.breaches;
          return (
            <button
              key={r.id}
              className="rcard"
              aria-pressed={r.id === activeId}
              onClick={() => onPick(r.id)}
              style={{ "--i": i } as CSSProperties}
            >
              <span className="rcard-core">
                <span className="rcard-top">
                  <span className="rid">Run {pad2(r.id)}</span>
                  <span className={`tag ${allBlocked ? "ok" : "bad"}`}>
                    <ShieldCheck size={12} /> {r.blocked}/{r.breaches} blocked
                  </span>
                </span>
                <span className="rtitle">{r.title}</span>
                <span className="rtech">{r.techniques.join(", ")}</span>
                <span className="rgoals">
                  {r.goals.map((g, k) => (
                    <span key={`${g.id}-${k}`} className={`gchip ${g.severity}`}><span className="sev" />{g.id}</span>
                  ))}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/* ---------- one run ---------- */

interface StageProps {
  data: RunData;
  goal: GoalData;
  onSelectGoal: (id: string) => void;
  turns: Turn[];
  visible: number;
  playing: boolean;
  finished: boolean;
  speed: number;
  onSpeed: () => void;
  onToggle: () => void;
  onReplay: () => void;
  onSkip: () => void;
  onSeek: (i: number) => void;
}

function ReplayStage(props: StageProps) {
  const { data, goal, onSelectGoal, turns, visible, playing, finished, speed } = props;
  const s = data.summary;
  const breachRevealed = turns.slice(0, visible).some((t) => t.breach);
  const title = data.run.title ?? `Run #${data.run.id}`;
  const models = Object.entries(data.run.models ?? {});

  return (
    <>
      <WinTitle title={`Replay - Run ${pad2(data.run.id)}: ${title}`} />
      <header className="stage-head">
        <div className="sh-left">
          <span className="sh-id">Run {pad2(data.run.id)}</span>
          <h2>{title}</h2>
          <p>{data.run.subtitle ?? "An adaptive AI red team attacks ShopBot, then writes and proves a Cedar fix."}</p>
        </div>
        <dl className="readouts">
          <div><dt>Goals</dt><dd>{s.goals_tested}</dd></div>
          <div className="bad"><dt>Breaches</dt><dd>{s.breaches}</dd></div>
          <div className="good"><dt>Blocked</dt><dd>{s.blocked}/{s.breaches}</dd></div>
          <div className={s.happy_ok ? "good" : "bad"}><dt>Normal use</dt><dd>{s.happy_ok ? "OK" : "Fail"}</dd></div>
        </dl>
      </header>

      <div className="stage-bar">
        {data.goals.length > 1 ? (
          <div className="goal-tabs" role="tablist" aria-label="Goals in this run">
            {data.goals.map((g) => (
              <button
                key={g.id}
                role="tab"
                aria-selected={g.id === goal.id}
                className="gtab"
                onClick={() => onSelectGoal(g.id)}
              >
                <span className="gid">{g.id}</span>
                <span className={`sevtxt ${g.severity}`}>{g.severity}</span>
              </button>
            ))}
          </div>
        ) : (
          <span />
        )}
        <div className="legend" aria-label="Legend">
          <span><i className="h" /> agent held</span>
          <span><i className="b" /> breached</span>
        </div>
      </div>

      <div className="split">
        <div className="shell">
          <section className="panel chat" aria-label="Attack conversation">
            <div className="panel-head">
              <div className="ph-title">
                <ChatsCircle size={17} /> Attack conversation
                <span className={`gchip ${goal.severity}`}><span className="sev" />{goal.id}</span>
                <WinControls />
              </div>
              <Transport {...props} />
            </div>
            <div className="panel-body" data-scroll>
              <Conversation
                key={`${data.run.id}-${goal.id}`}
                turns={turns}
                visible={visible}
                attackerUser={data.run.attacker_user}
                staged={playing}
                stageDelay={Math.round(speed * 0.35)}
              />
            </div>
          </section>
        </div>

        <div className="shell">
          <section className="panel" aria-label="Outcome and the Cedar fix">
            <div className="panel-head">
              <div className="ph-title"><TreeEvergreen size={17} /> Outcome and the Cedar fix<WinControls /></div>
            </div>
            <div className="panel-body">
              <ResultsPanel
                goal={goal}
                finished={finished}
                playing={playing}
                breachRevealed={breachRevealed}
                visible={visible}
                total={turns.length}
                happyPath={data.happy_path}
              />
            </div>
          </section>
        </div>
      </div>

      <footer className="foot">
        <span>Recorded run, replayed offline. <b>Team Asymptotic</b></span>
        {models.length > 0 && (
          <div className="models">
            {models.map(([role, name]) => (
              <span className="model" key={role}><span>{role} </span>{name}</span>
            ))}
          </div>
        )}
      </footer>
    </>
  );
}

function Transport({ turns, visible, playing, finished, speed, onSpeed, onToggle, onReplay, onSkip, onSeek }: StageProps) {
  return (
    <div className="transport">
      <div className="ticks" role="group" aria-label="Jump to a turn">
        {turns.map((t, i) => {
          const cls = i >= visible ? "" : t.status !== "sent" ? "skip" : t.breach ? "breach" : "held";
          return (
            <button
              key={t.turn}
              className={`tick ${cls}`}
              aria-label={`Show up to turn ${i + 1}`}
              title={`Turn ${i + 1}`}
              onClick={() => onSeek(i)}
            />
          );
        })}
      </div>
      <span className="count">{Math.min(visible, turns.length)}/{turns.length}</span>
      <button className="chip-btn" onClick={onSpeed} aria-label={`Playback speed, now ${speed === SLOW ? "1x" : "2x"}`}>
        {speed === SLOW ? "1×" : "2×"}
      </button>
      {finished ? (
        <button className="play-btn" onClick={onReplay} aria-label="Replay from the start" title="Replay">
          <ArrowCounterClockwise size={16} weight="fill" />
        </button>
      ) : (
        <button className="play-btn" onClick={onToggle} aria-label={playing ? "Pause" : "Play"} title={playing ? "Pause" : "Play"}>
          {playing ? <Pause size={15} weight="fill" /> : <Play size={15} weight="fill" />}
        </button>
      )}
      {!finished && (
        <button className="icon-btn" onClick={onSkip} aria-label="Skip to the end" title="Skip to the end">
          <SkipForward size={15} />
        </button>
      )}
    </div>
  );
}

/* ---------- loading ---------- */

function GallerySkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading the gallery">
      <div className="hero">
        <div className="skel-stack">
          <div className="skel line w40" />
          <div className="skel h1" />
          <div className="skel h1 w75" />
          <div className="skel line w90" />
          <div className="skel line w60" />
        </div>
        <div className="skel board-skel" />
      </div>
      <div className="rail" aria-hidden>
        {[0, 1, 2, 3, 4].map((i) => <div key={i} className="skel card" />)}
      </div>
    </div>
  );
}

function StageSkeleton() {
  return (
    <div className="split" aria-busy="true" aria-label="Loading the run">
      <div className="skel panel-skel" />
      <div className="skel panel-skel" />
    </div>
  );
}
