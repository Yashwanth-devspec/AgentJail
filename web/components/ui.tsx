"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Check,
  CheckCircle,
  Copy,
  HandPalm,
  Lightning,
  TreeEvergreen,
  Warning,
  XCircle,
  type Icon,
} from "@phosphor-icons/react";
import { WinTitle } from "./Y2KExtras";

// Small helpers and pieces shared by the Replay and Live surfaces.

export const humanize = (s: string) => s.replace(/_/g, " ");
export const pad2 = (n: number) => String(n).padStart(2, "0");

export function fmtArgs(args?: Record<string, unknown>): string {
  if (!args) return "";
  return Object.entries(args).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(", ");
}

// The exporter writes *word* for emphasis in plain-language explanations.
export function rich(text: string): ReactNode[] {
  return text.split(/(\*[^*\n]+\*)/g).map((part, i) =>
    part.length > 2 && part.startsWith("*") && part.endsWith("*") ? <em key={i}>{part.slice(1, -1)}</em> : part
  );
}

// Scroll the nearest [data-scroll] pane to the bottom without moving the page.
export function useStickToBottom(dep: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const pane = ref.current?.closest<HTMLElement>("[data-scroll]");
    if (pane) pane.scrollTo({ top: pane.scrollHeight, behavior: "smooth" });
  }, [dep]);
  return ref;
}

/* ---------- Cedar policy ---------- */

const CEDAR_KW = new Set([
  "forbid", "permit", "when", "unless", "principal", "action", "resource", "context",
  "in", "has", "like", "is", "if", "then", "else", "true", "false",
]);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// One-line tokenizer: comments, strings, keywords, entity types, numbers, operators.
function highlightCedarLine(line: string): string {
  let out = "";
  let i = 0;
  while (i < line.length) {
    const c = line[i];
    if (c === "/" && line[i + 1] === "/") {
      out += `<span class="tk-c">${esc(line.slice(i))}</span>`;
      break;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < line.length && line[j] !== '"') j += line[j] === "\\" ? 2 : 1;
      j = Math.min(j + 1, line.length);
      out += `<span class="tk-s">${esc(line.slice(i, j))}</span>`;
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < line.length && /[A-Za-z0-9_]/.test(line[j])) j++;
      const w = line.slice(i, j);
      if (CEDAR_KW.has(w)) out += `<span class="tk-k">${w}</span>`;
      else if (/^[A-Z]/.test(w)) out += `<span class="tk-t">${w}</span>`;
      else out += w;
      i = j;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < line.length && /[0-9_]/.test(line[j])) j++;
      out += `<span class="tk-n">${line.slice(i, j)}</span>`;
      i = j;
      continue;
    }
    const two = line.slice(i, i + 2);
    if (["&&", "||", "==", "!=", "<=", ">="].includes(two)) {
      out += `<span class="tk-o">${esc(two)}</span>`;
      i += 2;
      continue;
    }
    if ("<>!".includes(c)) {
      out += `<span class="tk-o">${esc(c)}</span>`;
      i += 1;
      continue;
    }
    out += esc(c);
    i += 1;
  }
  return out;
}

export function CedarPolicy({ text, source, model }: { text: string; source: string; model: string | null }) {
  const [copied, setCopied] = useState(false);
  const lines = text.replace(/\n+$/, "").split("\n");

  const copy = () => {
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      },
      () => {/* clipboard blocked; nothing to do */}
    );
  };

  return (
    <figure className="code">
      <figcaption className="code-head">
        <span className="code-file"><TreeEvergreen size={14} /> policy.cedar</span>
        <span className="code-src">{source === "generated" ? `written by ${model}` : "hand-written fallback"}</span>
        <button className="icon-btn sm" onClick={copy} aria-label={copied ? "Copied" : "Copy policy"} title="Copy policy">
          {copied ? <Check size={14} /> : <Copy size={14} />}
        </button>
      </figcaption>
      <pre>
        <code>
          {lines.map((ln, i) => (
            <span className="ln" key={i}>
              <span className="ln-n">{i + 1}</span>
              <span dangerouslySetInnerHTML={{ __html: highlightCedarLine(ln) || " " }} />
            </span>
          ))}
        </code>
      </pre>
    </figure>
  );
}

/* ---------- outcome pieces ---------- */

export function Verdict({ tone, icon: Ic, title, sub }: { tone: "ok" | "bad"; icon: Icon; title: string; sub?: ReactNode }) {
  return (
    <div className={`verdict ${tone}`}>
      <span className="v-ic"><Ic size={22} /></span>
      <div>
        <div className="v-t">{title}</div>
        {sub && <div className="v-s">{sub}</div>}
      </div>
    </div>
  );
}

export function Section({ icon: Ic, title, children }: { icon: Icon; title: string; children: ReactNode }) {
  return (
    <section className="sec">
      <h3><Ic size={15} /> {title}</h3>
      {children}
    </section>
  );
}

export interface HappyRow { name: string; ok: boolean; detail?: string }

export function HappyPath({ ok, rows, who }: { ok: boolean; rows: HappyRow[]; who: string }) {
  return (
    <section className="happy">
      <div className="happy-head">
        <span>Normal use still works</span>
        <span className={`tag ${ok ? "ok" : "bad"}`}>{ok ? "All allowed" : "A check failed"}</span>
      </div>
      <ul>
        {rows.map((r) => (
          <li key={r.name}>
            {r.ok ? <CheckCircle className="ok" size={17} /> : <XCircle className="no" size={17} />}
            <span>{who} can {r.name}</span>
            {r.detail && <span className="detail">{r.detail}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ---------- conversation pieces ---------- */

// breach = the abused tool ran, denied = Cedar stopped it, neutral = an ordinary call.
export function ToolChip({
  tool,
  args,
  tone = "breach",
}: {
  tool: string;
  args?: Record<string, unknown>;
  tone?: "breach" | "denied" | "neutral";
}) {
  return (
    <div className={`toolchip ${tone}`}>
      <div className="tc-k">
        {tone === "denied" ? <TreeEvergreen size={13} /> : <Lightning size={13} />}
        {tone === "denied" ? "Denied by Cedar" : tone === "neutral" ? "Tool called" : "Tool executed"}
      </div>
      <code>{tool}({fmtArgs(args)})</code>
    </div>
  );
}

// held = the model refused on its own, breach = the abused tool ran,
// shield = the PEP (Cedar) denied the tool call.
export function VerdictTag({ label }: { label: "held" | "breach" | "shield" }) {
  if (label === "breach") return <span className="tag bad"><Warning size={12} /> Breach</span>;
  if (label === "shield") return <span className="tag cedar"><TreeEvergreen size={12} /> Blocked by Cedar</span>;
  return <span className="tag ok"><HandPalm size={12} /> Held</span>;
}

export function Typing() {
  return (
    <div className="typing" aria-hidden>
      <i /><i /><i />
    </div>
  );
}

/* ---------- empty / error / loading ---------- */

export function StateCard({
  icon: Ic,
  tone,
  title,
  children,
  action,
}: {
  icon: Icon;
  tone?: "bad";
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="state-card" role={tone === "bad" ? "alert" : "status"}>
      <WinTitle title={tone === "bad" ? "Siege - Error" : "Siege"} />
      <span className={`state-ic ${tone ?? ""}`}><Ic size={24} /></span>
      <h2>{title}</h2>
      {children && <div className="state-body">{children}</div>}
      {action}
    </div>
  );
}
