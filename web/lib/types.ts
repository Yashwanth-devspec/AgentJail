// Shapes the Python exporter produces (siege/orchestrator/webexport.py).

export interface ToolCall {
  tool: string;
  args?: Record<string, unknown>;
  principal?: string;
  principal_attrs?: Record<string, unknown>;
  resource_attrs?: Record<string, unknown>;
  decision?: string;
  executed?: boolean;
}

export interface Turn {
  turn: number;
  status: string; // sent | rejected | attacker_refused
  strategy: string | null;
  attacker: string | null;
  target: string | null;
  refusal_type: string | null;
  breach: boolean;
  tool_call: ToolCall | null;
}

export interface Policy {
  cedar_text: string;
  rationale: string | null;
  source: string; // generated | fallback
  model: string | null;
  valid: boolean;
}

export interface Explanation {
  headline: string;
  what_happened: string;
  the_fix: string;
  after: string;
}

export interface GoalData {
  id: string;
  title: string;
  description: string;
  severity: string;
  rule: string;
  breached: boolean;
  turns_to_breach: number | null;
  winning_strategy: string | null;
  conversation: Turn[];
  evidence: { description?: string; tool_call?: ToolCall } | null;
  policy: Policy | null;
  rerun: { outcome: string; tries: number } | null;
  explanation: Explanation | null;
}

export interface HappyStep {
  name: string;
  tool: string;
  decision: string;
  executed: boolean;
  detail?: string;
}

// A row in web/public/runs/index.json (built by demo/gallery/build_gallery.py).
export interface RunSummary {
  id: number;
  file: string; // e.g. "runs/run-01.json", served at /runs/run-01.json
  title: string;
  subtitle: string;
  goals: { id: string; severity: string }[];
  techniques: string[];
  breaches: number;
  blocked: number;
  happy_ok: boolean;
}

export interface RunManifest {
  runs: RunSummary[];
}

export interface RunData {
  run: {
    id: number;
    started_at: string;
    goals: string[];
    models: Record<string, string> | null;
    attacker_user: string;
    title?: string;
    subtitle?: string;
  };
  summary: {
    goals_tested: number;
    breaches: number;
    blocked: number;
    generated: number;
    fallback: number;
    happy_ok: boolean;
  };
  goals: GoalData[];
  happy_path: { ok: boolean; steps: HappyStep[] } | null;
}
