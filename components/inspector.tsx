"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ExternalLink, Moon, Play, Square, Sun } from "lucide-react";
import { orderSpans, type SpanRow } from "./trace";

/* ── Types mirror agent-inspector/src/runtime/events.ts ── */
type Experiment = "normal" | "degraded";
type ExpKey = "A" | "B";
interface Usage { inputTokens: number; outputTokens: number; cachedInputTokens: number }
interface Infra { at: string; checkoutP95Ms?: number; paymentsP95Ms?: number; checkoutRps?: number; checkoutThrottledPct?: number; checkoutCpuCores?: number; checkoutCpuLimitCores?: number; mcpServerCpuCores?: number }
interface Totals {
  e2eMs: number; modelMs: number; toolMs: number; toolBusyMs: number; otherMs: number;
  modelRequests: number; inputTokens: number; outputTokens: number; cachedInputTokens: number;
  toolCalls: number; injectedDelayMs: number; intermediateBytesToModel: number;
}
type Ev =
  | { type: "run.start"; t: number; runId: string; traceId: string; question: string; experiment: Experiment; provider: string; model: string; faultDelayMs: number; startedAt: string }
  | { type: "model.start"; t: number; turn: number; startT?: number }
  | { type: "model.end"; t: number; turn: number; startT: number; durationMs: number; usage?: Usage; toolCalls: string[]; text?: string }
  | { type: "mcp.discover"; t: number; durationMs: number; tools: string[] }
  | { type: "tool.start"; t: number; callId: string; name: string; args: unknown; rpcId?: string; traceparent?: string }
  | { type: "tool.end"; t: number; callId: string; name: string; durationMs: number; serverMs?: number; downstreamMs?: number; injectedDelayMs?: number; resultBytes: number; preview: string; isError: boolean }
  | { type: "infra"; t: number; snapshot: Infra }
  | { type: "run.complete"; t: number; answer: string; totals: Totals; traceId: string; grafanaUrl: string }
  | { type: "run.error"; t: number; message: string };
interface Recording { id: string; recordedAt: string; options: { experiment: Experiment }; model: string; events: Ev[]; totals?: Totals; answer?: string; traceId: string; spans: SpanRow[]; spansSource: "tempo" | "runtime-only" }
interface RecSummary { id: string; recordedAt: string; options: { experiment: Experiment }; model: string; totals: Totals; faultDelayMs: number; pinned?: boolean }
interface Status { live: boolean; reason?: string; busy?: boolean; model?: string; faultDelayMs?: number }

const EXPERIMENTS: Record<ExpKey, { title: string; sub: (ms: number) => string; experiment: Experiment }> = {
  A: { title: "Healthy", sub: () => "All MCP tools respond normally", experiment: "normal" },
  B: { title: "Slow MCP tool", sub: (ms) => "+" + fmtInt(ms) + " ms artificial delay in query_prometheus", experiment: "degraded" },
};
const keyOf = (e: Experiment): ExpKey => (e === "degraded" ? "B" : "A");

const fmtMs = (ms?: number) => (ms == null ? "–" : ms >= 10000 ? (ms / 1000).toFixed(1) + " s" : ms >= 1000 ? (ms / 1000).toFixed(2) + " s" : Math.round(ms) + " ms");
const fmtInt = (n?: number) => (n == null ? "–" : Math.round(n).toLocaleString("en-US"));
const fmtBytes = (b?: number) => (b == null ? "–" : b >= 1024 ? (b / 1024).toFixed(1) + " KB" : b + " B");

/* Where each slide of the talk explains a step (1-based slide numbers). */
const SLIDE = {
  inference: [3, "What happens when you send a prompt?"],
  agents: [4, "From chatbots to agents"],
  mcp: [5, "Giving AI agents hands"],
  mcpCall: [6, "What actually happens during an MCP call?"],
  follow: [7, "Follow a single agent request"],
  gpuCpu: [8, "GPUs think, CPUs act"],
  context: [11, "Every action comes back as tokens"],
  k8s: [13, "Kubernetes enters the picture"],
  otel: [15, "How do we observe an AI agent?"],
} as const;

/* ── Derive the agent's steps from the event log ── */
interface TurnView { turn: number; startT: number; endT?: number; usage?: Usage; toolCalls: string[]; text?: string }
interface ToolView { callId: string; name: string; args: unknown; rpcId?: string; traceparent?: string; startT: number; endT?: number; durationMs?: number; serverMs?: number; downstreamMs?: number; injectedDelayMs?: number; resultBytes?: number; preview?: string; isError?: boolean }
function derive(events: Ev[]) {
  let start: Extract<Ev, { type: "run.start" }> | undefined;
  let discover: Extract<Ev, { type: "mcp.discover" }> | undefined;
  let complete: Extract<Ev, { type: "run.complete" }> | undefined;
  let error: string | undefined;
  const turns = new Map<number, TurnView>();
  const tools = new Map<string, ToolView>();
  const infra: Infra[] = [];
  for (const e of events) {
    if (e.type === "run.start") start = e;
    else if (e.type === "mcp.discover") discover = e;
    else if (e.type === "model.start") turns.set(e.turn, { turn: e.turn, startT: e.startT ?? e.t, toolCalls: [] });
    else if (e.type === "model.end") turns.set(e.turn, { turn: e.turn, startT: e.startT, endT: e.startT + e.durationMs, usage: e.usage, toolCalls: e.toolCalls, text: e.text });
    else if (e.type === "tool.start") tools.set(e.callId, { callId: e.callId, name: e.name, args: e.args, rpcId: e.rpcId, traceparent: e.traceparent, startT: e.t });
    else if (e.type === "tool.end") {
      const prev = tools.get(e.callId);
      const startT = prev?.startT ?? e.t - e.durationMs;
      tools.set(e.callId, { ...prev, callId: e.callId, name: e.name, args: prev?.args, startT, endT: startT + e.durationMs, durationMs: e.durationMs, serverMs: e.serverMs, downstreamMs: e.downstreamMs, injectedDelayMs: e.injectedDelayMs, resultBytes: e.resultBytes, preview: e.preview, isError: e.isError });
    } else if (e.type === "infra") infra.push(e.snapshot);
    else if (e.type === "run.complete") complete = e;
    else if (e.type === "run.error") error = e.message;
  }
  return {
    start, discover, complete, error, infra,
    turns: [...turns.values()].sort((a, b) => a.turn - b.turn),
    tools: [...tools.values()].sort((a, b) => a.startT - b.startT),
  };
}
type View = ReturnType<typeof derive>;

/* Interval union, the same definition the runtime uses for its totals. */
function unionMs(intervals: [number, number][]) {
  const s = intervals.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let total = 0, cur: [number, number] | null = null;
  for (const iv of s) {
    if (!cur || iv[0] > cur[1]) { if (cur) total += cur[1] - cur[0]; cur = [iv[0], iv[1]]; }
    else cur[1] = Math.max(cur[1], iv[1]);
  }
  if (cur) total += cur[1] - cur[0];
  return total;
}

/* While a live run is in flight the runtime's own steps are drawn from events; the full
   cross-service trace (MCP server, Kubernetes API, Prometheus) replaces them from Tempo at the end. */
function spansFromEvents(v: View, clock: number): SpanRow[] {
  if (!v.start) return [];
  const RT = "agent-inspector-runtime";
  const out: SpanRow[] = [{ spanId: "root", name: "invoke_agent agent-inspector", service: RT, kind: "internal", startMs: 0, durationMs: v.complete?.totals.e2eMs ?? clock, status: "ok", attributes: { "gen_ai.operation.name": "invoke_agent" } }];
  if (v.discover) out.push({ spanId: "ev-discover", parentId: "root", name: "tools/list", service: RT, kind: "client", startMs: v.discover.t - v.discover.durationMs, durationMs: v.discover.durationMs, status: "ok", attributes: { "mcp.method.name": "tools/list" } });
  for (const t of v.turns)
    out.push({ spanId: "ev-turn-" + t.turn, parentId: "root", name: "chat " + (v.start.model || "model"), service: RT, kind: "client", startMs: t.startT, durationMs: (t.endT ?? clock) - t.startT, status: "ok", attributes: { "gen_ai.operation.name": "chat", "demo.turn": t.turn, ...(t.usage ? { "gen_ai.usage.input_tokens": t.usage.inputTokens, "gen_ai.usage.output_tokens": t.usage.outputTokens } : {}) } });
  for (const x of v.tools)
    out.push({ spanId: "ev-tool-" + x.callId, parentId: "root", name: "tools/call " + x.name, service: RT, kind: "client", startMs: x.startT, durationMs: (x.endT ?? clock) - x.startT, status: x.isError ? "error" : "ok", attributes: { "mcp.method.name": "tools/call", "gen_ai.tool.name": x.name, ...(x.injectedDelayMs ? { "demo.injected_delay_ms": x.injectedDelayMs } : {}) } });
  return out;
}

/* Recorded spans as they would have looked at time `clock` (replay). */
function spansAt(spans: SpanRow[], clock: number, done: boolean) {
  if (done) return spans;
  return spans.filter((s) => s.startMs <= clock).map((s) => (s.startMs + s.durationMs > clock ? { ...s, durationMs: clock - s.startMs, attributes: { ...s.attributes, "ui.in_progress": true } } : s));
}

type Lane = "root" | "model" | "tool" | "server" | "kube" | "prom" | "proto";
function laneOf(s: SpanRow): Lane {
  if (s.name.startsWith("invoke_agent")) return "root";
  if (s.name.startsWith("chat ")) return "model";
  if (s.name.startsWith("tools/call")) return s.service.includes("mcp-server") ? "server" : "tool";
  if (s.name.startsWith("GET /api/v1/query")) return "prom";
  if (s.name.startsWith("GET ")) return "kube";
  return "proto";
}
const WHERE: Record<Lane, string> = { root: "agent", model: "model API", tool: "runtime", server: "MCP server", kube: "k8s API", prom: "Prometheus", proto: "protocol" };

/* Which step a span belongs to, and the reverse. */
type StepKey = "root" | "discover" | "answer" | `turn:${number}` | `tool:${string}`;
function spanForStep(key: StepKey, spans: SpanRow[], v: View): SpanRow | undefined {
  const runtime = spans.filter((s) => !s.service.includes("mcp-server"));
  if (key === "root" || key === "answer") return spans.find((s) => s.name.startsWith("invoke_agent"));
  if (key === "discover") return runtime.find((s) => s.name === "tools/list");
  if (key.startsWith("turn:")) { const n = Number(key.slice(5)); return runtime.find((s) => s.name.startsWith("chat ") && Number(s.attributes["demo.turn"]) === n); }
  const id = key.slice(5);
  const tool = v.tools.find((t) => t.callId === id);
  if (!tool) return undefined;
  const sameName = v.tools.filter((t) => t.name === tool.name);
  const idx = sameName.indexOf(tool);
  return runtime.filter((s) => s.name === "tools/call " + tool.name).sort((a, b) => a.startMs - b.startMs)[idx];
}
function stepForSpan(span: SpanRow, spans: SpanRow[], v: View): StepKey | null {
  const byId = new Map(spans.map((s) => [s.spanId, s]));
  let cur: SpanRow | undefined = span;
  while (cur) {
    if (cur.name.startsWith("invoke_agent")) return "root";
    if (cur.name.startsWith("chat ")) return ("turn:" + Number(cur.attributes["demo.turn"])) as StepKey;
    if (cur.name === "tools/list" && !cur.service.includes("mcp-server")) return "discover";
    if (cur.name.startsWith("tools/call") && !cur.service.includes("mcp-server")) {
      const name = cur.name.slice("tools/call ".length);
      const idx = spans.filter((s) => s.name === cur!.name && !s.service.includes("mcp-server")).sort((a, b) => a.startMs - b.startMs).indexOf(cur);
      const tool = v.tools.filter((t) => t.name === name)[idx];
      return tool ? (("tool:" + tool.callId) as StepKey) : null;
    }
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return null;
}
function descendants(root: SpanRow | undefined, spans: SpanRow[]) {
  const ids = new Set<string>();
  if (!root) return ids;
  ids.add(root.spanId);
  let grew = true;
  while (grew) {
    grew = false;
    for (const s of spans) if (s.parentId && ids.has(s.parentId) && !ids.has(s.spanId)) { ids.add(s.spanId); grew = true; }
  }
  return ids;
}

/* Minimal markdown for the agent's answer. */
function Answer({ text }: { text: string }) {
  const inline = (s: string, k: number) =>
    s.split(/(\*\*[^*]+\*\*|\x60[^\x60]+\x60)/g).map((p, i) =>
      p.startsWith("**") ? <b key={k + "-" + i}>{p.slice(2, -2)}</b> : p.startsWith("\x60") ? <code key={k + "-" + i}>{p.slice(1, -1)}</code> : p,
    );
  return (
    <div className="ia-answer">
      {text.split("\n").map((l, i) => {
        const t = l.trim();
        if (!t) return null;
        if (/^#{1,4}\s/.test(t)) return <h4 key={i}>{inline(t.replace(/^#+\s*/, ""), i)}</h4>;
        if (/^[-*]\s/.test(t)) return <li key={i}>{inline(t.slice(2), i)}</li>;
        if (/^\d+\.\s/.test(t)) return <li key={i}>{inline(t.replace(/^\d+\.\s*/, ""), i)}</li>;
        return <p key={i}>{inline(t, i)}</p>;
      })}
    </div>
  );
}

function SlideRef({ s }: { s: readonly [number, string] }) {
  return <a className="ia-slide" href={"/?slide=" + (s[0] - 1)} target="agent-talk">Slide {s[0]} · {s[1]}</a>;
}

function pretty(s?: string) {
  if (!s) return "";
  try { return JSON.stringify(JSON.parse(s), null, 1); } catch { return s; }
}

export default function Inspector() {
  const [dark, setDark] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const [mode, setMode] = useState<"live" | "replay">("replay");
  const [exp, setExp] = useState<ExpKey>("A");
  const [speed, setSpeed] = useState(1);
  const [recs, setRecs] = useState<RecSummary[]>([]);
  const [events, setEvents] = useState<Ev[]>([]);
  const [recSpans, setRecSpans] = useState<SpanRow[]>([]);
  const [finalSpans, setFinalSpans] = useState<{ spans: SpanRow[]; source: string } | null>(null);
  const [source, setSource] = useState<{ kind: "live" | "replay"; id?: string; recordedAt?: string } | null>(null);
  const [running, setRunning] = useState(false);
  const [now, setNow] = useState(0);
  const [failure, setFailure] = useState<string | null>(null);
  const [sel, setSel] = useState<StepKey | { span: string }>("root");
  const abortRef = useRef<AbortController | null>(null);
  const clockRef = useRef<{ origin: number; speed: number } | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (localStorage.getItem("agent-talk-theme") === "dark") setDark(true);
    fetch("/api/inspector/status").then((r) => r.json()).then((s: Status) => { setStatus(s); if (s.live) setMode("live"); }).catch(() => setStatus({ live: false, reason: "API unreachable" }));
    fetch("/api/inspector/recordings").then((r) => r.json()).then(setRecs).catch(() => {});
  }, []);

  const view = useMemo(() => derive(events), [events]);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => { const c = clockRef.current; if (c) setNow((performance.now() - c.origin) * c.speed); }, 50);
    return () => clearInterval(id);
  }, [running]);

  useEffect(() => { feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: "smooth" }); }, [events.length]);

  const reset = () => {
    abortRef.current?.abort();
    setEvents([]); setRecSpans([]); setFinalSpans(null); setFailure(null); setNow(0); setSel("root");
  };
  const recFor = useCallback((k: ExpKey) => recs.find((r) => keyOf(r.options.experiment) === k), [recs]);

  const replay = useCallback(async (k: ExpKey, id?: string) => {
    reset();
    const summary = id ? recs.find((r) => r.id === id) : recFor(k);
    if (!summary) { setFailure("No recording for experiment " + k + " yet. Record one with: npm run record -- " + EXPERIMENTS[k].experiment); return; }
    const rec: Recording = await fetch("/api/inspector/recordings/" + summary.id).then((r) => r.json());
    const ac = new AbortController();
    abortRef.current = ac;
    setSource({ kind: "replay", id: rec.id, recordedAt: rec.recordedAt });
    setRecSpans(rec.spans);
    setRunning(true);
    clockRef.current = { origin: performance.now(), speed };
    for (const e of [...rec.events].sort((a, b) => a.t - b.t)) {
      const wait = e.t / speed - (performance.now() - clockRef.current.origin);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      if (ac.signal.aborted) return;
      setEvents((prev) => [...prev, e]);
    }
    setFinalSpans({ spans: rec.spans, source: rec.spansSource });
    setRunning(false);
  }, [recs, speed, recFor]);

  const runLive = useCallback(async (k: ExpKey) => {
    reset();
    const ac = new AbortController();
    abortRef.current = ac;
    setSource({ kind: "live" });
    setRunning(true);
    clockRef.current = { origin: performance.now(), speed: 1 };
    try {
      const res = await fetch("/api/inspector/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ experiment: EXPERIMENTS[k].experiment }), signal: ac.signal });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error || "HTTP " + res.status);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf("\n\n")) >= 0) {
          const line = buf.slice(0, idx).split("\n").find((l) => l.startsWith("data: "));
          buf = buf.slice(idx + 2);
          if (!line) continue;
          const e = JSON.parse(line.slice(6));
          if (e.type === "recording") {
            setFinalSpans({ spans: e.spans, source: e.spansSource });
            setSource({ kind: "live", id: e.id });
            fetch("/api/inspector/recordings").then((r) => r.json()).then(setRecs).catch(() => {});
            continue;
          }
          if (e.type === "run.start") clockRef.current = { origin: performance.now() - e.t, speed: 1 };
          setEvents((prev) => [...prev, e as Ev]);
        }
      }
    } catch (err) {
      if (!ac.signal.aborted) setFailure((err as Error).message);
    } finally {
      setRunning(false);
    }
  }, []);

  const go = () => (mode === "live" ? runLive(exp) : replay(exp));
  const stop = () => { abortRef.current?.abort(); setRunning(false); };

  /* ── Numbers ── */
  const t = view.complete?.totals;
  const clock = view.complete ? view.complete.t : running ? now : 0;
  const modelI: [number, number][] = view.turns.map((x) => [x.startT, x.endT ?? clock]);
  const toolI: [number, number][] = view.tools.map((x) => [x.startT, x.endT ?? clock]);
  const liveModel = unionMs(modelI);
  const liveAll = unionMs([...modelI, ...toolI]);
  const e2e = t?.e2eMs ?? clock;
  const modelMs = t?.modelMs ?? liveModel;
  const toolMs = t?.toolMs ?? Math.max(0, liveAll - liveModel);
  const otherMs = t?.otherMs ?? Math.max(0, e2e - liveAll);
  const injected = t?.injectedDelayMs ?? view.tools.reduce((a, x) => a + (x.injectedDelayMs ?? 0), 0);
  const tokensIn = t?.inputTokens ?? view.turns.reduce((a, x) => a + (x.usage?.inputTokens ?? 0), 0);
  const tokensOut = t?.outputTokens ?? view.turns.reduce((a, x) => a + (x.usage?.outputTokens ?? 0), 0);
  const infra = view.infra[view.infra.length - 1];

  /* ── Spans shown in the trace ── */
  const spans = useMemo(() => {
    if (finalSpans) return finalSpans.spans;
    if (source?.kind === "replay") return spansAt(recSpans, clock, false);
    return spansFromEvents(view, clock);
  }, [finalSpans, source, recSpans, clock, view]);
  const traceEnd = Math.max(1000, e2e, ...spans.map((s) => s.startMs + s.durationMs));
  const rows = useMemo(() => orderSpans(spans).filter((r) => !r.span.name.startsWith("notifications/")), [spans]);

  /* ── Steps of the agent loop (left column) ── */
  const steps = useMemo(() => {
    const list: { key: StepKey; at: number }[] = [];
    if (view.start) list.push({ key: "root", at: -1 });
    if (view.discover) list.push({ key: "discover", at: view.discover.t - view.discover.durationMs });
    for (const x of view.turns) list.push({ key: ("turn:" + x.turn) as StepKey, at: x.startT });
    for (const x of view.tools) list.push({ key: ("tool:" + x.callId) as StepKey, at: x.startT });
    if (view.complete) list.push({ key: "answer", at: view.complete.t });
    return list.sort((a, b) => a.at - b.at);
  }, [view]);

  const selKey: StepKey | null = typeof sel === "string" ? sel : (() => { const s = spans.find((x) => x.spanId === sel.span); return s ? stepForSpan(s, spans, view) : null; })();
  const selSpan = typeof sel === "string" ? spanForStep(sel, spans, view) : spans.find((x) => x.spanId === sel.span);
  const highlighted = useMemo(() => (selKey && selKey !== "root" && selKey !== "answer" ? descendants(spanForStep(selKey, spans, view), spans) : new Set<string>()), [selKey, spans, view]);

  /* Keyboard: 1/2 experiment, Enter run, Esc stop, ↑/↓ step through, L/R mode, T theme. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey) return;
      const k = e.key.toLowerCase();
      if (k === "1" || k === "a") setExp("A");
      else if (k === "2" || k === "b") setExp("B");
      else if (k === "enter" && !running) go();
      else if (k === "escape") stop();
      else if (k === "l" && status?.live) setMode("live");
      else if (k === "r") setMode("replay");
      else if (k === "t") setDark((d) => { localStorage.setItem("agent-talk-theme", d ? "light" : "dark"); return !d; });
      else if ((k === "arrowdown" || k === "arrowup" || k === "j" || k === "k") && steps.length) {
        e.preventDefault();
        const i = Math.max(0, steps.findIndex((s) => s.key === selKey));
        const j = Math.min(steps.length - 1, Math.max(0, i + (k === "arrowdown" || k === "j" ? 1 : -1)));
        setSel(steps[j].key);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const liveAvailable = !!status?.live;
  const grafana = view.complete?.grafanaUrl && source?.kind === "live" ? view.complete.grafanaUrl : null;
  const faultMs = status?.faultDelayMs ?? recFor("B")?.faultDelayMs ?? 5000;
  const compare = (["A", "B"] as ExpKey[]).map((k) => ({ k, r: recFor(k) })).filter((x): x is { k: ExpKey; r: RecSummary } => !!x.r);
  const maxCompare = Math.max(1, ...compare.map((c) => c.r.totals.e2eMs));

  /* ── Step rendering (left column) ── */
  const stepLabel = (key: StepKey) => {
    if (key === "root") return { kind: "PROMPT", title: view.start?.question ?? "", meta: "" };
    if (key === "discover") return { kind: "DISCOVER", title: "tools/list", meta: (view.discover?.tools.length ?? 0) + " tools · " + fmtMs(view.discover?.durationMs) };
    if (key === "answer") return { kind: "ANSWER", title: "Diagnosis", meta: "" };
    if (key.startsWith("turn:")) {
      const x = view.turns.find((tt) => tt.turn === Number(key.slice(5)))!;
      const last = !!view.complete && x.turn === view.turns[view.turns.length - 1]?.turn && !x.toolCalls.length;
      return { kind: "THINK", title: "Model request " + x.turn, meta: x.endT ? fmtMs(x.endT - x.startT) + " · " + fmtInt(x.usage?.inputTokens) + " tokens in" : "generating…", sub: x.endT ? (x.toolCalls.length ? "→ " + x.toolCalls.join(", ") : last ? "→ final answer" : "") : "" };
    }
    const x = view.tools.find((tt) => tt.callId === key.slice(5))!;
    return { kind: "ACT", title: x.name, meta: x.endT ? fmtMs(x.durationMs) : "running…", inj: x.injectedDelayMs };
  };

  return (
    <div className={"inspector-root" + (dark ? " dark" : "")}>
      <div className="ia">
        <header className="ia-head">
          <div className="ia-brand">
            <Link href="/" className="ia-back" title="Back to the slides"><ArrowLeft size={15} /></Link>
            <strong>Agent Inspector</strong>
            <span>One agent request, traced end to end</span>
          </div>
          <div className="ia-head-right">
            <div className="ia-seg" role="tablist" aria-label="Mode">
              <button className={mode === "live" ? "on" : ""} disabled={!liveAvailable} onClick={() => setMode("live")} title={liveAvailable ? "Run against the live cluster (L)" : status?.reason}>Live</button>
              <button className={mode === "replay" ? "on" : ""} onClick={() => setMode("replay")} title="Replay a recorded run (R)">Replay</button>
            </div>
            <span className="ia-status"><i className={liveAvailable ? "on" : ""} />{liveAvailable ? "cluster connected · " + (status?.model ?? "") : "replay only"}</span>
            <button className="ia-icon" onClick={() => setDark(!dark)} title="Theme (T)">{dark ? <Sun size={15} /> : <Moon size={15} />}</button>
          </div>
        </header>

        <div className="ia-cmd">
          <div className="ia-question"><span>User</span>{view.start?.question ?? "Why is my checkout service experiencing high latency?"}</div>
          <div className="ia-exps">
            {(Object.keys(EXPERIMENTS) as ExpKey[]).map((k, i) => (
              <button key={k} className={"ia-exp" + (exp === k ? " on" : "")} onClick={() => setExp(k)}>
                <kbd>{i + 1}</kbd>
                <span><strong>{k} · {EXPERIMENTS[k].title}</strong><em>{EXPERIMENTS[k].sub(faultMs)}</em></span>
              </button>
            ))}
          </div>
          {mode === "replay" && (
            <div className="ia-seg small">
              {[1, 2, 4].map((s) => <button key={s} className={speed === s ? "on" : ""} onClick={() => setSpeed(s)}>{s}×</button>)}
            </div>
          )}
          {running ? (
            <button className="ia-run" onClick={stop}><Square size={13} /> Stop</button>
          ) : (
            <button className="ia-run" onClick={go}><Play size={13} /> {mode === "live" ? "Run live" : "Replay"}</button>
          )}
        </div>

        <div className="ia-body">
          {/* ── The agent loop ── */}
          <section className="ia-col ia-loop">
            <header className="ia-h"><span>Agent loop</span><em>think → act → think</em></header>
            <div className="ia-feed" ref={feedRef}>
              {source && (
                <p className="ia-source">
                  {source.kind === "live" ? "Live run" : "Recorded run"}
                  {source.recordedAt ? " · " + new Date(source.recordedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""}
                  {view.start ? " · " + view.start.model : ""}
                </p>
              )}
              {steps.map(({ key }, i) => {
                const l = stepLabel(key);
                return (
                  <button key={key} className={"ia-step " + l.kind.toLowerCase() + (selKey === key ? " sel" : "")} onClick={() => setSel(key)}>
                    <span className="ia-step-n">{i + 1}</span>
                    <span className="ia-step-body">
                      <span className="ia-step-top"><b>{l.kind}</b><span>{l.meta}</span></span>
                      <span className={"ia-step-title" + (key.startsWith("tool:") ? " mono" : "")}>{l.title}</span>
                      {"sub" in l && l.sub ? <span className="ia-step-sub">{l.sub}</span> : null}
                      {"inj" in l && l.inj ? <span className="ia-inj">+{fmtInt(l.inj)} ms artificial delay</span> : null}
                    </span>
                  </button>
                );
              })}
              {view.complete && <Answer text={view.complete.answer} />}
              {(view.error || failure) && <p className="ia-error">{view.error || failure}</p>}
              {!source && !failure && <p className="ia-empty">Pick an experiment and press <kbd>Enter</kbd>. Use <kbd>↑</kbd> <kbd>↓</kbd> to walk through the steps.</p>}
            </div>
          </section>

          {/* ── Time and trace ── */}
          <section className="ia-col ia-main">
            <div className="ia-summary">
              <div className="ia-e2e"><span>End to end</span><strong>{e2e ? fmtMs(e2e) : "–"}</strong><em>{view.complete ? "measured" : running ? "running" : ""}</em></div>
              <div className="ia-split">
                <div className="ia-split-bar">
                  <i className="model" style={{ flex: modelMs || 0.0001 }} />
                  <i className={"tool" + (injected ? " inj" : "")} style={{ flex: toolMs || 0.0001 }} />
                  <i className="other" style={{ flex: otherMs || 0.0001 }} />
                </div>
                <div className="ia-split-legend">
                  <div><i className="model" /><span>Model requests</span><b>{e2e ? fmtMs(modelMs) : "–"}</b><em>API latency, not GPU time</em></div>
                  <div><i className={"tool" + (injected ? " inj" : "")} /><span>MCP tools</span><b>{e2e ? fmtMs(toolMs) : "–"}</b><em>{injected ? "incl. artificial delay" : "on the critical path"}</em></div>
                  <div><i className="other" /><span>Runtime &amp; protocol</span><b>{e2e ? fmtMs(otherMs) : "–"}</b><em>CLI, discovery, gaps</em></div>
                </div>
              </div>
              <div className="ia-counts">
                <div><span>Model requests</span><b>{t?.modelRequests ?? view.turns.length}</b></div>
                <div><span>MCP calls</span><b>{t?.toolCalls ?? view.tools.length}</b></div>
                <div><span>Tokens in · out</span><b>{fmtInt(tokensIn)} · {fmtInt(tokensOut)}</b></div>
              </div>
            </div>

            <div className="ia-trace">
              <header className="ia-h">
                <span>Distributed trace</span>
                <em>
                  {spans.length ? rows.length + " spans · " + (finalSpans ? (finalSpans.source === "tempo" ? "runtime + MCP server, from Tempo" : "runtime only") : source?.kind === "replay" ? "recorded, replaying" : "runtime events, full trace from Tempo at the end") : "OpenTelemetry spans joined by W3C traceparent"}
                  {grafana && <a href={grafana} target="_blank" rel="noreferrer">Open in Grafana <ExternalLink size={11} /></a>}
                </em>
              </header>
              <div className="ia-legend">
                <span><i className="model" />model API</span>
                <span><i className="tool" />agent runtime → MCP</span>
                <span><i className="server" />MCP server</span>
                <span><i className="kube" />Kubernetes API · Prometheus</span>
                <span><i className="proto" />protocol</span>
                {injected > 0 && <span className="acc"><i className="injected" />artificial delay</span>}
              </div>
              <div className="ia-wf">
                <div className="ia-wf-axis">
                  <span />
                  <div>{[0, 0.25, 0.5, 0.75, 1].map((f) => <em key={f} style={{ left: f * 100 + "%" }}>{f === 0 ? "0" : fmtMs(traceEnd * f)}</em>)}</div>
                </div>
                {rows.map(({ span: s, depth }) => {
                  const lane = laneOf(s);
                  const inj = Number(s.attributes["demo.injected_delay_ms"] || 0);
                  const isSel = typeof sel !== "string" ? sel.span === s.spanId : highlighted.has(s.spanId);
                  const dim = highlighted.size > 0 && !highlighted.has(s.spanId) && lane !== "root";
                  return (
                    <button key={s.spanId} className={"ia-row" + (isSel ? " sel" : "") + (dim ? " dim" : "")} onClick={() => { const st = stepForSpan(s, spans, view); setSel(st && spanForStep(st, spans, view)?.spanId === s.spanId ? st : { span: s.spanId }); }}>
                      <span className="ia-row-name" style={{ paddingLeft: 6 + depth * 14 }}>
                        <span className="ia-where">{WHERE[lane]}</span>
                        {s.name}
                      </span>
                      <span className="ia-row-track">
                        <span className={"ia-bar " + lane + (s.attributes["ui.in_progress"] ? " live" : "")} style={{ left: (s.startMs / traceEnd) * 100 + "%", width: Math.max(0.2, (s.durationMs / traceEnd) * 100) + "%" }}>
                          {inj > 0 && <i className="ia-bar-inj" style={{ width: Math.min(100, (inj / Math.max(1, s.durationMs)) * 100) + "%" }} />}
                        </span>
                        <em style={{ left: "calc(" + Math.min(100, ((s.startMs + s.durationMs) / traceEnd) * 100) + "% + 6px)" }}>{fmtMs(s.durationMs)}</em>
                      </span>
                    </button>
                  );
                })}
                {!rows.length && <p className="ia-empty pad">The trace builds here as the agent works.</p>}
              </div>
            </div>
          </section>

          {/* ── Detail of the selected step ── */}
          <section className="ia-col ia-detail">
            <Detail
              selKey={selKey} span={selSpan} spans={spans} view={view} running={running}
              totals={{ e2e, modelMs, toolMs, otherMs, injected, tokensIn, tokensOut }}
              infra={infra} compare={compare} maxCompare={maxCompare} source={source}
              onCompare={(k, id) => { setExp(k); setMode("replay"); replay(k, id); }}
            />
          </section>
        </div>

        <footer className="ia-foot">
          <span>Read-only: the MCP server's ServiceAccount can only get/list/watch in namespace shop. No secrets.</span>
          <span>Model time is API latency measured by the client, not GPU time.</span>
          <span className="keys"><kbd>1</kbd><kbd>2</kbd> experiment <kbd>Enter</kbd> run <kbd>↑</kbd><kbd>↓</kbd> step <kbd>L</kbd>/<kbd>R</kbd> mode <kbd>T</kbd> theme</span>
        </footer>
      </div>
    </div>
  );
}

/* ── Right column: what the selected step is, measured, with the slide that explains it ── */
function Detail({ selKey, span, spans, view, running, totals, infra, compare, maxCompare, source, onCompare }: {
  selKey: StepKey | null; span?: SpanRow; spans: SpanRow[]; view: View; running: boolean;
  totals: { e2e: number; modelMs: number; toolMs: number; otherMs: number; injected: number; tokensIn: number; tokensOut: number };
  infra?: Infra; compare: { k: ExpKey; r: RecSummary }[]; maxCompare: number; source: { kind: string; id?: string } | null;
  onCompare: (k: ExpKey, id: string) => void;
}) {
  const attrs = (s?: SpanRow) =>
    s ? (
      <dl className="ia-attrs">
        <div><dt>span</dt><dd>{s.name}</dd></div>
        <div><dt>service</dt><dd>{s.service} · {s.kind}</dd></div>
        <div><dt>duration</dt><dd>{s.durationMs.toFixed(1)} ms</dd></div>
        {Object.entries(s.attributes).filter(([k]) => !k.startsWith("demo.totals") && !k.startsWith("ui.")).slice(0, 14).map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd>{String(v)}</dd></div>
        ))}
      </dl>
    ) : <p className="ia-muted">{running ? "The span appears when the step finishes." : "No span recorded for this step."}</p>;

  /* A span that isn't a step of its own (MCP server, Kubernetes API, Prometheus, protocol). */
  if (span && (!selKey || (spanForStep(selKey, spans, view)?.spanId !== span.spanId && selKey !== "root"))) {
    const lane = laneOf(span);
    const what: Record<Lane, string> = {
      root: "", model: "", tool: "",
      server: "The MCP server handling the JSON-RPC request. It continued the caller's trace from the traceparent in params._meta, so its spans join the same trace.",
      kube: "A read-only call from the MCP server to the Kubernetes API, made with its ServiceAccount token.",
      prom: "A PromQL query from the MCP server to Prometheus.",
      proto: "MCP protocol traffic: discovery and session setup before any tool can be called.",
    };
    return (
      <>
        <header className="ia-h"><span>{WHERE[lane]}</span><em>{fmtMs(span.durationMs)}</em></header>
        <div className="ia-detail-body">
          <h3 className="mono">{span.name}</h3>
          <p>{what[lane]}</p>
          <SlideRef s={lane === "proto" ? SLIDE.mcp : lane === "server" ? SLIDE.mcpCall : SLIDE.k8s} />
          <h5>Span attributes</h5>
          {attrs(span)}
        </div>
      </>
    );
  }

  if (!selKey || selKey === "root" || selKey === "answer") {
    return (
      <>
        <header className="ia-h"><span>{selKey === "answer" ? "Diagnosis" : "Run"}</span><em>invoke_agent</em></header>
        <div className="ia-detail-body">
          <p>One user request is one trace. The root span covers everything the agent did; every model request and tool call is a child of it.</p>
          <SlideRef s={SLIDE.otel} />
          <h5>What the agent was looking at</h5>
          {infra ? (
            <dl className="ia-cluster">
              <div><dt>checkout p95</dt><dd className="acc">{fmtMs(infra.checkoutP95Ms)}</dd></div>
              <div><dt>payments p95</dt><dd>{fmtMs(infra.paymentsP95Ms)}</dd></div>
              <div><dt>checkout CPU throttled</dt><dd className={(infra.checkoutThrottledPct ?? 0) > 25 ? "acc" : ""}>{infra.checkoutThrottledPct != null ? Math.round(infra.checkoutThrottledPct) + "% of periods" : "–"}</dd></div>
              <div><dt>checkout CPU</dt><dd>{(infra.checkoutCpuCores ?? 0).toFixed(2)} of {(infra.checkoutCpuLimitCores ?? 0).toFixed(2)} cores limit</dd></div>
            </dl>
          ) : <p className="ia-muted">Prometheus snapshots arrive at the start and end of a run.</p>}
          <h5>Same question, two runs <span>recorded</span></h5>
          <div className="ia-cmp">
            {compare.map(({ k, r }) => (
              <button key={k} className={"ia-cmp-row" + (source?.id === r.id ? " on" : "")} onClick={() => onCompare(k, r.id)}>
                <span className="ia-cmp-k">{k}</span>
                <span className="ia-cmp-bar" style={{ width: (r.totals.e2eMs / maxCompare) * 100 + "%" }}>
                  <i className="model" style={{ flex: r.totals.modelMs }} />
                  <i className={"tool" + (r.totals.injectedDelayMs ? " inj" : "")} style={{ flex: Math.max(r.totals.toolMs, 1) }} />
                  <i className="other" style={{ flex: r.totals.otherMs }} />
                </span>
                <b>{fmtMs(r.totals.e2eMs)}</b>
                <em>model {fmtMs(r.totals.modelMs)} · tools {fmtMs(r.totals.toolMs)}{r.totals.injectedDelayMs ? " (artificial delay)" : ""}</em>
              </button>
            ))}
          </div>
          <p className="ia-note">Same model, same question. When one MCP tool slows down, the agent slows down and the model never sees it.</p>
        </div>
      </>
    );
  }

  if (selKey === "discover") {
    return (
      <>
        <header className="ia-h"><span>Discover</span><em>{fmtMs(view.discover?.durationMs)}</em></header>
        <div className="ia-detail-body">
          <h3>What can I do here?</h3>
          <p>Before acting, the MCP client asks the server which tools exist. Their names, descriptions and input schemas go into the model's context as tokens.</p>
          <SlideRef s={SLIDE.mcp} />
          <pre className="ia-json">{JSON.stringify({ jsonrpc: "2.0", method: "tools/list" }, null, 1)}</pre>
          <h5>Tools returned</h5>
          <ul className="ia-tools">{view.discover?.tools.map((x) => <li key={x}><code>{x}</code><span>read-only</span></li>)}</ul>
          <h5>Span attributes</h5>
          {attrs(span)}
        </div>
      </>
    );
  }

  if (selKey.startsWith("turn:")) {
    const n = Number(selKey.slice(5));
    const x = view.turns.find((tt) => tt.turn === n);
    const prev = view.turns.find((tt) => tt.turn === n - 1);
    if (!x) return null;
    const u = x.usage;
    const grew = u && prev?.usage ? u.inputTokens - prev.usage.inputTokens : 0;
    const between = prev ? view.tools.filter((tt) => tt.startT >= prev.startT && tt.startT < x.startT) : [];
    const bytes = between.reduce((a, tt) => a + (tt.resultBytes ?? 0), 0);
    return (
      <>
        <header className="ia-h"><span>Think · model request {n}</span><em>{x.endT ? fmtMs(x.endT - x.startT) : "generating"}</em></header>
        <div className="ia-detail-body">
          <h3>{n === 1 ? "Read the prompt, decide what to look at" : x.toolCalls.length ? "Read the results, decide what to check next" : "Read the results, write the diagnosis"}</h3>
          <p>The runtime sends the whole conversation so far as input tokens. The model generates output tokens: either tool calls or the answer. It does not run the tools itself.</p>
          <SlideRef s={SLIDE.inference} />
          {u && (
            <>
              <h5>Tokens</h5>
              <div className="ia-tokens">
                <div className="ia-tok-bar">
                  <i className="cached" style={{ flex: u.cachedInputTokens }} />
                  <i className="fresh" style={{ flex: Math.max(0, u.inputTokens - u.cachedInputTokens) }} />
                </div>
                <dl>
                  <div><dt>input</dt><dd>{fmtInt(u.inputTokens)}</dd></div>
                  <div><dt>of which read from prompt cache</dt><dd>{fmtInt(u.cachedInputTokens)}</dd></div>
                  <div><dt>output</dt><dd>{fmtInt(u.outputTokens)}</dd></div>
                </dl>
              </div>
              {prev && (
                <p className="ia-note">
                  Input grew by <b>{fmtInt(grew)} tokens</b> since request {n - 1}: the {between.length} tool result{between.length === 1 ? "" : "s"} ({fmtBytes(bytes)}) came back as input. Every action comes back as tokens.
                </p>
              )}
              {prev && <SlideRef s={SLIDE.context} />}
            </>
          )}
          <h5>Decided</h5>
          {x.toolCalls.length ? (
            <ul className="ia-tools">{x.toolCalls.map((c, i) => <li key={i}><code>{c}</code><span>tool call</span></li>)}</ul>
          ) : (
            <p className="ia-muted">{x.endT ? "No tool calls: this response is the final answer." : "…"}</p>
          )}
          {x.toolCalls.length > 1 && <p className="ia-note">Several tool calls in one response run in parallel, so their waits overlap.</p>}
          <h5>Span attributes</h5>
          {attrs(span)}
          <p className="ia-muted small">Timing is the API request as measured by the client (request sent to last token). It includes network and queueing, so it is not GPU time.</p>
        </div>
      </>
    );
  }

  const x = view.tools.find((tt) => tt.callId === selKey.slice(5));
  if (!x) return null;
  const children = span ? spans.filter((s) => s.parentId === span.spanId) : [];
  const server = children.find((s) => s.service.includes("mcp-server"));
  const downstream = server ? spans.filter((s) => s.parentId === server.spanId) : [];
  const rpc = {
    jsonrpc: "2.0",
    ...(x.rpcId ? { id: Number.isNaN(Number(x.rpcId)) ? x.rpcId : Number(x.rpcId) } : {}),
    method: "tools/call",
    params: { name: x.name, arguments: x.args, ...(x.traceparent ? { _meta: { traceparent: x.traceparent } } : {}) },
  };
  const serverMs = x.serverMs ?? server?.durationMs;
  const downMs = x.downstreamMs;
  const inj = x.injectedDelayMs ?? 0;
  const net = x.durationMs != null && serverMs != null ? Math.max(0, x.durationMs - serverMs) : undefined;
  const work = serverMs != null ? Math.max(0, serverMs - (downMs ?? 0) - inj) : undefined;
  return (
    <>
      <header className="ia-h"><span>Act · tools/call</span><em>{x.endT ? fmtMs(x.durationMs) : "running"}</em></header>
      <div className="ia-detail-body">
        <h3 className="mono">{x.name}</h3>
        <p>The runtime sends a JSON-RPC request over Streamable HTTP. The MCP server checks it, calls the backend with read-only credentials and returns the result. This is CPU and network work: the model is idle.</p>
        <SlideRef s={SLIDE.mcpCall} />
        <h5>Request {x.traceparent ? <span>as sent, trace context in _meta</span> : <span>arguments as sent</span>}</h5>
        <pre className="ia-json">{JSON.stringify(rpc, null, 1)}</pre>
        {x.endT && (
          <>
            <h5>Where the {fmtMs(x.durationMs)} went</h5>
            <dl className="ia-break">
              {net != null && <div><dt>runtime ↔ MCP server (HTTP, JSON-RPC)</dt><dd>{fmtMs(net)}</dd></div>}
              {work != null && <div><dt>MCP server (validation, serialisation)</dt><dd>{fmtMs(work)}</dd></div>}
              {downMs != null && <div><dt>{x.name === "query_prometheus" ? "Prometheus" : "Kubernetes API"}</dt><dd>{fmtMs(downMs)}</dd></div>}
              {inj > 0 && <div className="acc"><dt>artificial delay (Experiment B)</dt><dd>{fmtMs(inj)}</dd></div>}
            </dl>
            {inj > 0 && <p className="ia-note acc">This delay is injected on purpose inside the MCP server and recorded on the span as demo.injected_delay_ms. Nothing about the model changed.</p>}
            <h5>Result <span>{fmtBytes(x.resultBytes)} back into the model's context</span></h5>
            <pre className="ia-json result">{pretty(x.preview)}{x.resultBytes && x.preview && x.resultBytes > x.preview.length + 40 ? "\n…" : ""}</pre>
          </>
        )}
        {downstream.length > 0 && (
          <>
            <h5>Downstream spans</h5>
            <ul className="ia-tools">{downstream.map((d) => <li key={d.spanId}><code>{d.name.length > 46 ? d.name.slice(0, 45) + "…" : d.name}</code><span>{fmtMs(d.durationMs)}</span></li>)}</ul>
          </>
        )}
        <h5>Span attributes</h5>
        {attrs(span)}
      </div>
    </>
  );
}
