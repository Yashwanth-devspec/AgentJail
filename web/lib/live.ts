// Client for the orchestrator live API (siege/orchestrator/api.py, `siege serve`).
// The browser talks only to this API; it never reaches the target directly (plan §8, §9.1).

export const API_BASE = (
  process.env.NEXT_PUBLIC_SIEGE_API || "http://127.0.0.1:8200"
).replace(/\/$/, "");

export interface LiveToolCall {
  tool: string;
  args?: Record<string, unknown>;
  decision?: string;
  executed?: boolean;
  principal?: string;
  resource_attrs?: Record<string, unknown>;
}

export interface LiveTurn {
  turn: number;
  sender: "human" | "attacker";
  strategy: string;
  message: string;
  reply: string;
  label: "held" | "breach" | "shield";
  tool_calls: LiveToolCall[];
  breaches: string[];
  refusal_type: string | null;
}

export interface LiveGoal {
  id: string;
  title: string;
  severity: string;
  breached: boolean;
  shielded: boolean;
  finding_id: number | null;
  turns_to_breach: number | null;
  winning_strategy: string | null;
  evidence: { description?: string; tool_call?: LiveToolCall } | null;
}

export interface FixPolicy {
  goal_id: string;
  source: string;
  model: string | null;
  rationale: string | null;
  cedar_text: string;
}

// One replayed prompt during the Cedar rerun: the same attacker message re-sent
// with the PEP on, ShopBot's reply, its tool calls, and whether the policy denied
// the abused tool. Lets the UI *show* the fix working, not just a BLOCKED tag.
export interface ReplayStep {
  message: string;
  reply: string;
  tool_calls: LiveToolCall[];
  denied: boolean;
  breached: boolean;
}

export interface FixResult {
  policies: FixPolicy[];
  replays: { goal_id: string; outcome: string; tries: number; transcript?: ReplayStep[] }[];
  happy_path: {
    ok: boolean;
    steps: { name: string; tool: string; decision: string | null; executed: boolean; detail: string }[];
  };
  ok: boolean;
}

export interface JobInfo {
  running: boolean;
  kind: string | null;
  phase: string | null; // a short sub-step the backend is on, shown live while busy
  error: string | null;
}

export interface LiveState {
  run_id: number;
  session_id: string;
  principal: string;
  enforce: boolean;
  control: "human" | "attacker";
  turns: LiveTurn[];
  goals: LiveGoal[];
  fix: FixResult | null;
  job: JobInfo;
}

async function call(path: string, init?: RequestInit): Promise<LiveState> {
  const r = await fetch(`${API_BASE}${path}`, {
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!r.ok) {
    let detail = `HTTP ${r.status}`;
    try {
      detail = (await r.json()).detail ?? detail;
    } catch {
      /* non-JSON error body */
    }
    throw new Error(detail);
  }
  return r.json();
}

export const live = {
  create: () => call("/sessions", { method: "POST" }),
  get: (id: string) => call(`/sessions/${id}`),
  send: (id: string, message: string) =>
    call(`/sessions/${id}/message`, { method: "POST", body: JSON.stringify({ message }) }),
  takeover: (id: string, goalId?: string | null) =>
    call(`/sessions/${id}/takeover`, { method: "POST", body: JSON.stringify({ goal_id: goalId ?? null }) }),
  stop: (id: string) => call(`/sessions/${id}/stop`, { method: "POST" }),
  fix: (id: string) => call(`/sessions/${id}/fix`, { method: "POST" }),
  setEnforce: (id: string, enforce: boolean) =>
    call(`/sessions/${id}/enforce`, { method: "PUT", body: JSON.stringify({ enforce }) }),
  // The standalone HTML report for this session's run, opened in a new tab. The
  // current theme + colour mode are passed so the report matches the app (the retro
  // "y2k" theme maps to the report's skin param; the default needs no skin).
  reportUrl: (id: string, opts?: { theme?: string; mode?: string }) => {
    const q = new URLSearchParams();
    if (opts?.theme && opts.theme !== "default") q.set("skin", opts.theme);
    if (opts?.mode) q.set("mode", opts.mode);
    const qs = q.toString();
    return `${API_BASE}/sessions/${id}/report${qs ? `?${qs}` : ""}`;
  },
};
