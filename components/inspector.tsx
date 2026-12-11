"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, Bot, CircleDot, Cpu, ExternalLink, Gauge, History, Moon, Play, Radio, Square, Sun, User, Wrench } from "lucide-react";
import { TraceWaterfall, type SpanRow } from "./trace";

/* ── Types mirror agent-inspector/src/runtime/events.ts ── */
type Experiment = "normal" | "degraded";
type ExpKey = "A" | "B" | "C";
interface Usage { inputTokens: number; outputTokens: number; cachedInputTokens: number }
interface Infra {
  at: string;
  checkoutP95Ms?: number;
  paymentsP95Ms?: number;
  checkoutRps?: number;
  checkoutThrottledPct?: number;
  checkoutCpuCores?: number;
  checkoutCpuLimitCores?: number;
  mcpServerCpuCores?: number;
}
interface Totals {
  e2eMs: number; modelMs: number; toolMs: number; toolBusyMs: number; otherMs: number;
  modelRequests: number; inputTokens: number; outputTokens: number; cachedInputTokens: number;
  toolCalls: number; injectedDelayMs: number; intermediateBytesToModel: number;
}
type Ev =
  | { type: "run.start"; t: number; runId: string; traceId: string; question: string; experiment: Experiment; codeMode: boolean; provider: string; model: string; faultDelayMs: number; startedAt: string }
  | { type: "model.start"; t: number; turn: number; startT?: number }
  | { type: "model.end"; t: number; turn: number; startT: number; durationMs: number; usage?: Usage; toolCalls: string[]; text?: string }
  | { type: "mcp.discover"; t: number; durationMs: number; tools: string[] }
  | { type: "tool.start"; t: number; callId: string; name: string; args: unknown }
  | { type: "tool.end"; t: number; callId: string; name: string; durationMs: number; serverMs?: number; downstreamMs?: number; injectedDelayMs?: number; resultBytes: number; preview: string; isError: boolean }
  | { type: "infra"; t: number; snapshot: Infra }
  | { type: "run.complete"; t: number; answer: string; totals: Totals; traceId: string; grafanaUrl: string }
  | { type: "run.error"; t: number; message: string };
interface Recording { id: string; recordedAt: string; options: { experiment: Experiment; codeMode: boolean; question: string }; model: string; provider: string; events: Ev[]; totals?: Totals; answer?: string; traceId: string; spans: SpanRow[]; spansSource: "tempo" | "runtime-only"; notes: string[] }
interface RecSummary { id: string; recordedAt: string; options: { experiment: Experiment; codeMode: boolean }; model: string; totals: Totals; faultDelayMs: number; spansSource: string }
interface Status { live: boolean; reason?: string; busy?: boolean; provider?: string; model?: string; grafanaUrl?: string; faultDelayMs?: number; backends?: Record<string, boolean> }

const EXPERIMENTS: Record<ExpKey, { title: string; sub: string; experiment: Experiment; codeMode: boolean }> = {
  A: { title: "Normal", sub: "All MCP tools healthy", experiment: "normal", codeMode: false },
  B: { title: "Degraded MCP", sub: "Artificial delay on query_prometheus", experiment: "degraded", codeMode: false },
  C: { title: "Code Mode", sub: "One script runs next to the tools", experiment: "normal", codeMode: true },
};
const keyOf = (o: { experiment: Experiment; codeMode: boolean }): ExpKey => (o.codeMode ? "C" : o.experiment === "degraded" ? "B" : "A");

const fmtMs = (ms?: number) => (ms == null ? "–" : ms >= 10000 ? (ms / 1000).toFixed(1) + " s" : ms >= 1000 ? (ms / 1000).toFixed(2) + " s" : Math.round(ms) + " ms");
const fmtInt = (n?: number) => (n == null ? "–" : Math.round(n).toLocaleString("en-US"));
const fmtBytes = (b: number) => (b >= 1024 ? (b / 1024).toFixed(1) + " KB" : b + " B");

/* ── Derive everything the UI shows from the event list ── */
interface TurnView { turn: number; startT: number; endT?: number; usage?: Usage; toolCalls: string[]; text?: string }
interface ToolView { callId: string; name: string; args: unknown; startT: number; endT?: number; durationMs?: number; serverMs?: number; downstreamMs?: number; injectedDelayMs?: number; resultBytes?: number; preview?: string; isError?: boolean }
function derive(events: Ev[]) {
  let start: Extract<Ev, { type: "run.start" }> | undefined;
  let discover: Extract<Ev, { type: "mcp.discover" }> | undefined;
  let complete: Extract<Ev, { type: "run.complete" }> | undefined;
  let error: string | undefined;
  const turns = new Map<number, TurnView>();
  const tools = new Map<string, ToolView>();
  const infra: Infra[] = [];
  for (const e of events) {
    switch (e.type) {
      case "run.start": start = e; break;
      case "mcp.discover": discover = e; break;
      case "model.start": turns.set(e.turn, { turn: e.turn, startT: e.startT ?? e.t, toolCalls: [] }); break;
      case "model.end": turns.set(e.turn, { turn: e.turn, startT: e.startT, endT: e.startT + e.durationMs, usage: e.usage, toolCalls: e.toolCalls, text: e.text }); break;
      case "tool.start": tools.set(e.callId, { callId: e.callId, name: e.name, args: e.args, startT: e.t }); break;
      case "tool.end": {
        const prev = tools.get(e.callId);
        const startT = prev?.startT ?? e.t - e.durationMs;
        tools.set(e.callId, { ...prev, callId: e.callId, name: e.name, args: prev?.args, startT, endT: startT + e.durationMs, durationMs: e.durationMs, serverMs: e.serverMs, downstreamMs: e.downstreamMs, injectedDelayMs: e.injectedDelayMs, resultBytes: e.resultBytes, preview: e.preview, isError: e.isError });
        break;
      }
      case "infra": infra.push(e.snapshot); break;
      case "run.complete": complete = e; break;
      case "run.error": error = e.message; break;
    }
  }
  const turnList = [...turns.values()].sort((a, b) => a.turn - b.turn);
  const toolList = [...tools.values()].sort((a, b) => a.startT - b.startT);
  const usage = turnList.reduce((acc, t) => ({ inputTokens: acc.inputTokens + (t.usage?.inputTokens ?? 0), outputTokens: acc.outputTokens + (t.usage?.outputTokens ?? 0) }), { inputTokens: 0, outputTokens: 0 });
  return { start, discover, complete, error, turns: turnList, tools: toolList, infra, usage };
}

/* Interval union, same definition the runtime uses for its totals. */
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

function shortArgs(args: unknown) {
  if (args == null) return "";
  if (typeof args === "object" && args && "script" in args) return "script · " + String((args as { script: string }).script).split("\n").length + " lines";
  const s = JSON.stringify(args);
  return s.length > 90 ? s.slice(0, 88) + "…" : s;
}

/* Minimal markdown for the agent's answer: headings, bold, inline code, bullets. */
function Answer({ text }: { text: string }) {
  const inline = (s: string, k: number) =>
    s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) =>
      p.startsWith("**") ? <b key={k + "-" + i}>{p.slice(2, -2)}</b> : p.startsWith("`") ? <code key={k + "-" + i}>{p.slice(1, -1)}</code> : p,
    );
  const lines = text.split("\n");
  return (
    <div className="ins-answer">
      {lines.map((l, i) => {
        const t = l.trim();
        if (!t) return null;
        if (/^#{1,4}\s/.test(t)) return <h4 key={i}>{inline(t.replace(/^#+\s*/, ""), i)}</h4>;
        if (/^[-*]\s/.test(t)) return <li key={i}>{inline(t.slice(2), i)}</li>;
        if (/^\d+\.\s/.test(t)) return <li key={i} className="num">{inline(t.replace(/^\d+\.\s*/, ""), i)}</li>;
        return <p key={i}>{inline(t, i)}</p>;
      })}
    </div>
  );
}

export default function Inspector() {
  const [dark, setDark] = useState(true);
  const [status, setStatus] = useState<Status | null>(null);
  const [mode, setMode] = useState<"live" | "replay">("replay");
  const [exp, setExp] = useState<ExpKey>("A");
  const [speed, setSpeed] = useState(1);
  const [recs, setRecs] = useState<RecSummary[]>([]);
  const [events, setEvents] = useState<Ev[]>([]);
  const [spans, setSpans] = useState<SpanRow[]>([]);
  const [spansSource, setSpansSource] = useState<string>("");
  const [source, setSource] = useState<{ kind: "live" | "replay"; id?: string; recordedAt?: string } | null>(null);
  const [running, setRunning] = useState(false);
  const [now, setNow] = useState(0);
  const [failure, setFailure] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const clockRef = useRef<{ origin: number; speed: number } | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);

  /* Load status and the recording list once. */
  useEffect(() => {
    const t = localStorage.getItem("agent-talk-theme");
    if (t === "light") setDark(false);
    fetch("/api/inspector/status").then((r) => r.json()).then((s: Status) => { setStatus(s); if (s.live) setMode("live"); }).catch(() => setStatus({ live: false, reason: "API unreachable" }));
    fetch("/api/inspector/recordings").then((r) => r.json()).then(setRecs).catch(() => {});
  }, []);

  const view = useMemo(() => derive(events), [events]);

  /* Clock for the live timeline while a run is in flight. */
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      const c = clockRef.current;
      if (c) setNow((performance.now() - c.origin) * c.speed);
    }, 50);
    return () => clearInterval(id);
  }, [running]);

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: "smooth" });
  }, [events.length]);

  const reset = () => {
    abortRef.current?.abort();
    setEvents([]); setSpans([]); setSpansSource(""); setFailure(null); setNow(0);
  };

  const latestRec = useCallback((k: ExpKey) => recs.find((r) => keyOf(r.options) === k), [recs]);

  const replay = useCallback(async (k: ExpKey, id?: string) => {
    reset();
    const summary = id ? recs.find((r) => r.id === id) : latestRec(k);
    if (!summary) { setFailure("No recording for experiment " + k + " yet. Record one with: npm run record -- " + (k === "C" ? "code" : k === "B" ? "degraded" : "normal")); return; }
    const rec: Recording = await fetch("/api/inspector/recordings/" + summary.id).then((r) => r.json());
    const ac = new AbortController();
    abortRef.current = ac;
    setSource({ kind: "replay", id: rec.id, recordedAt: rec.recordedAt });
    setRunning(true);
    clockRef.current = { origin: performance.now(), speed };
    const evs = [...rec.events].sort((a, b) => a.t - b.t);
    for (const e of evs) {
      const wait = e.t / speed - (performance.now() - clockRef.current.origin);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      if (ac.signal.aborted) return;
      setEvents((prev) => [...prev, e]);
    }
    setSpans(rec.spans); setSpansSource(rec.spansSource);
    setRunning(false);
  }, [recs, speed, latestRec]);

  const runLive = useCallback(async (k: ExpKey) => {
    reset();
    const ac = new AbortController();
    abortRef.current = ac;
    setSource({ kind: "live" });
    setRunning(true);
    clockRef.current = { origin: performance.now(), speed: 1 };
    try {
      const res = await fetch("/api/inspector/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ experiment: EXPERIMENTS[k].experiment, codeMode: EXPERIMENTS[k].codeMode }),
        signal: ac.signal,
      });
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
          const chunk = buf.slice(0, idx); buf = buf.slice(idx + 2);
          const line = chunk.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          const e = JSON.parse(line.slice(6));
          if (e.type === "recording") {
            setSpans(e.spans); setSpansSource(e.spansSource);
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

  /* Keyboard: 1/2/3 pick experiment, Enter runs, L/R switch mode, T theme. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey) return;
      const k = e.key.toLowerCase();
      if (k === "1" || k === "a") setExp("A");
      else if (k === "2" || k === "b") setExp("B");
      else if (k === "3" || k === "c") setExp("C");
      else if (k === "enter" && !running) go();
      else if (k === "escape") stop();
      else if (k === "l" && status?.live) setMode("live");
      else if (k === "r") setMode("replay");
      else if (k === "t") setDark((d) => !d);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /* Numbers: final totals once complete, otherwise computed from what has arrived. */
  const t = view.complete?.totals;
  const clock = view.complete ? view.complete.t : running ? now : 0;
  const modelIntervals: [number, number][] = view.turns.map((x) => [x.startT, x.endT ?? clock]);
  const toolIntervals: [number, number][] = view.tools.map((x) => [x.startT, x.endT ?? clock]);
  const liveModel = unionMs(modelIntervals);
  const liveAll = unionMs([...modelIntervals, ...toolIntervals]);
  const e2e = t?.e2eMs ?? clock;
  const modelMs = t?.modelMs ?? liveModel;
  const toolMs = t?.toolMs ?? Math.max(0, liveAll - liveModel);
  const otherMs = t?.otherMs ?? Math.max(0, e2e - liveAll);
  const injected = t?.injectedDelayMs ?? view.tools.reduce((a, x) => a + (x.injectedDelayMs ?? 0), 0);
  const infraNow = view.infra[view.infra.length - 1];
  const infraBefore = view.infra[0];
  const span = Math.max(e2e, 1000);
  const degraded = view.start?.experiment === "degraded";

  /* Lay tool calls into non-overlapping rows for the timeline. */
  const toolRows = useMemo(() => {
    const rows: number[] = [];
    return view.tools.map((x) => {
      const end = x.endT ?? Number.MAX_SAFE_INTEGER;
      let r = rows.findIndex((free) => free <= x.startT);
      if (r < 0) { r = rows.length; rows.push(0); }
      rows[r] = end;
      return { tool: x, row: r };
    });
  }, [view.tools]);
  const rowCount = Math.max(1, ...toolRows.map((r) => r.row + 1));

  const compare = (["A", "B", "C"] as ExpKey[]).map((k) => ({ k, r: latestRec(k) })).filter((x) => x.r) as { k: ExpKey; r: RecSummary }[];
  const maxCompare = Math.max(1, ...compare.map((c) => c.r.totals.e2eMs));
  const liveAvailable = !!status?.live;
  const grafana = view.complete?.grafanaUrl && source?.kind === "live" ? view.complete.grafanaUrl : null;

  return (
    <div className={"inspector-root" + (dark ? " dark" : "")}>
      <div className="ins">
        <header className="ins-head">
          <div className="ins-brand">
            <Link href="/" className="ins-back" title="Back to the slides"><ArrowLeft size={16} /></Link>
            <strong>Agent Inspector</strong>
            <span>What a single agent request really does</span>
          </div>
          <div className="ins-head-right">
            <div className="ins-seg" role="tablist" aria-label="Mode">
              <button className={mode === "live" ? "on" : ""} disabled={!liveAvailable} onClick={() => setMode("live")} title={liveAvailable ? "Run against the live cluster" : status?.reason}>
                <Radio size={14} /> Live
              </button>
              <button className={mode === "replay" ? "on" : ""} onClick={() => setMode("replay")}>
                <History size={14} /> Replay
              </button>
            </div>
            <span className={"ins-badge " + (liveAvailable ? "ok" : "off")}>
              <CircleDot size={12} /> {liveAvailable ? "cluster connected · " + (status?.model ?? "") : "replay only"}
            </span>
            <button className="ins-icon" onClick={() => setDark(!dark)} title="Theme (T)">{dark ? <Sun size={16} /> : <Moon size={16} />}</button>
          </div>
        </header>

        <div className="ins-body">
          {/* ── Chat panel ── */}
          <section className="ins-chat">
            <div className="ins-exps">
              {(Object.keys(EXPERIMENTS) as ExpKey[]).map((k, i) => (
                <button key={k} className={"ins-exp" + (exp === k ? " on" : "")} onClick={() => setExp(k)}>
                  <b>{k}</b>
                  <span>
                    <strong>{EXPERIMENTS[k].title}</strong>
                    <em>{k === "B" ? "+" + fmtInt(status?.faultDelayMs ?? latestRec("B")?.faultDelayMs ?? 5000) + " ms artificial delay on query_prometheus" : EXPERIMENTS[k].sub}</em>
                  </span>
                  <kbd>{i + 1}</kbd>
                </button>
              ))}
            </div>
            <div className="ins-run-row">
              {running ? (
                <button className="ins-run stop" onClick={stop}><Square size={15} /> Stop</button>
              ) : (
                <button className="ins-run" onClick={go}><Play size={15} /> {mode === "live" ? "Run live" : "Replay recording"}</button>
              )}
              {mode === "replay" && (
                <div className="ins-seg small">
                  {[1, 2, 4].map((s) => (
                    <button key={s} className={speed === s ? "on" : ""} onClick={() => setSpeed(s)}>{s}×</button>
                  ))}
                </div>
              )}
            </div>
            {mode === "replay" && <p className="ins-hint">Replays a genuine recorded run at its measured timing. {status && !status.live ? status.reason : ""}</p>}

            <div className="ins-feed" ref={feedRef}>
              <div className="msg user"><User size={15} /><p>{view.start?.question ?? "Why is my checkout service experiencing high latency?"}</p></div>
              {source && (
                <div className={"ins-source " + source.kind}>
                  {source.kind === "live" ? "LIVE run" : "RECORDED run"}
                  {source.recordedAt ? " · " + new Date(source.recordedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""}
                  {view.start ? " · " + view.start.model + (view.start.codeMode ? " · Code Mode" : "") : ""}
                </div>
              )}
              {view.discover && (
                <div className="msg sys"><Wrench size={14} /><p>tools/list → {view.discover.tools.length} tools in {fmtMs(view.discover.durationMs)} <span>{view.discover.tools.join(" · ")}</span></p></div>
              )}
              {[...view.turns.map((x) => ({ at: x.startT, kind: "turn" as const, x })), ...view.tools.map((x) => ({ at: x.startT, kind: "tool" as const, x }))]
                .sort((a, b) => a.at - b.at)
                .map((item) =>
                  item.kind === "turn" ? (
                    <div key={"t" + item.x.turn} className={"msg model" + (item.x.endT ? "" : " pending")}>
                      <Bot size={15} />
                      <div>
                        <header>Model request {item.x.turn} {item.x.endT ? <span>{fmtMs(item.x.endT - item.x.startT)} · {fmtInt(item.x.usage?.inputTokens)} in / {fmtInt(item.x.usage?.outputTokens)} out</span> : <span className="dots">thinking</span>}</header>
                        {item.x.toolCalls?.length ? <p className="calls">→ {item.x.toolCalls.join(", ")}</p> : null}
                      </div>
                    </div>
                  ) : (
                    <div key={item.x.callId} className={"msg tool" + (item.x.endT ? "" : " pending") + (item.x.isError ? " err" : "")}>
                      <Wrench size={14} />
                      <div>
                        <header>
                          <code>{item.x.name}</code>
                          {item.x.endT ? <span>{fmtMs(item.x.durationMs)}</span> : <span className="dots">running</span>}
                          {item.x.injectedDelayMs ? <i className="inj">+{fmtInt(item.x.injectedDelayMs)} ms injected</i> : null}
                        </header>
                        <p className="args">{shortArgs(item.x.args)}</p>
                      </div>
                    </div>
                  ),
                )}
              {view.complete && (
                <div className="msg answer">
                  <Bot size={15} />
                  <Answer text={view.complete.answer} />
                </div>
              )}
              {(view.error || failure) && (
                <div className="msg err-msg"><AlertTriangle size={15} /><p>{view.error || failure}</p></div>
              )}
              {!source && !failure && <p className="ins-empty">Pick an experiment and press <kbd>Enter</kbd>.</p>}
            </div>
          </section>

          {/* ── Dashboard ── */}
          <section className="ins-dash">
            <div className="ins-kpis">
              <div className="kpi big"><span>End-to-end</span><strong>{e2e ? fmtMs(e2e) : "–"}</strong><em>{view.complete ? "measured" : running ? "running…" : ""}</em></div>
              <div className="kpi gpu"><span>Model requests</span><strong>{e2e ? fmtMs(modelMs) : "–"}</strong><em>API latency, not GPU time</em></div>
              <div className="kpi cpu"><span>MCP tools (not overlapped)</span><strong>{e2e ? fmtMs(toolMs) : "–"}</strong><em>{t ? "tools busy " + fmtMs(t.toolBusyMs) : "wall time waiting on tools"}</em></div>
              <div className="kpi net"><span>Runtime &amp; protocol</span><strong>{e2e ? fmtMs(otherMs) : "–"}</strong><em>CLI, discovery, gaps</em></div>
              <div className="kpi"><span>Requests · calls</span><strong>{t?.modelRequests ?? view.turns.length} · {t?.toolCalls ?? view.tools.length}</strong><em>model · MCP</em></div>
              <div className="kpi"><span>Input tokens</span><strong>{fmtInt(t?.inputTokens ?? view.usage.inputTokens)}</strong><em>{t ? fmtInt(t.cachedInputTokens) + " from cache" : "summed over requests"}</em></div>
              <div className={"kpi" + (injected ? " bad" : "")}><span>Injected delay (sum)</span><strong>{injected ? fmtMs(injected) : "0"}</strong><em>{injected ? "ARTIFICIAL · calls overlap" : "none"}</em></div>
            </div>

            <div className="ins-card ins-timeline">
              <header><span>Execution timeline</span><em>{source?.kind === "replay" ? "recorded timing" + (speed > 1 ? " · " + speed + "× speed" : "") : source ? "live" : ""}</em></header>
              <div className="tl-grid">
                <div className="tl-label gpu">Model</div>
                <div className="tl-lane">
                  {view.turns.map((x) => (
                    <div key={x.turn} className={"tl-bar gpu" + (x.endT ? "" : " live")} style={{ left: (x.startT / span) * 100 + "%", width: (((x.endT ?? clock) - x.startT) / span) * 100 + "%" }}>
                      <span>#{x.turn}</span>
                    </div>
                  ))}
                </div>
                {Array.from({ length: rowCount }).map((_, r) => (
                  <div className="tl-row" key={r}>
                    <div className="tl-label cpu">{r === 0 ? "MCP tools" : ""}</div>
                    <div className="tl-lane">
                      {toolRows.filter((x) => x.row === r).map(({ tool: x }) => {
                        const w = (((x.endT ?? clock) - x.startT) / span) * 100;
                        const inj = x.injectedDelayMs && x.durationMs ? Math.min(1, x.injectedDelayMs / x.durationMs) : 0;
                        return (
                          <div key={x.callId} className={"tl-bar cpu" + (x.endT ? "" : " live")} style={{ left: (x.startT / span) * 100 + "%", width: w + "%" }} title={x.name + " · " + fmtMs(x.durationMs)}>
                            {inj > 0 && <i className="tl-inj" style={{ width: inj * 100 + "%" }} />}
                            <span>{x.name}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <div className="tl-label" />
                <div className="tl-axis">
                  <span>0</span>
                  <span>{fmtMs(span / 2)}</span>
                  <span>{fmtMs(span)}</span>
                  {running && <i className="tl-now" style={{ left: Math.min(100, (clock / span) * 100) + "%" }} />}
                </div>
              </div>
              {e2e > 0 && (
                <div className="tl-split">
                  <i className="gpu" style={{ flex: modelMs }} />
                  <i className="cpu" style={{ flex: toolMs }} />
                  <i className="net" style={{ flex: otherMs }} />
                </div>
              )}
              {degraded && <p className="ins-warn"><AlertTriangle size={13} /><span>Experiment B adds an artificial delay inside the MCP server's query_prometheus handler. It is recorded on the span as <code>demo.injected_delay_ms</code>. Parallel calls overlap, so the agent pays it less than once per call.</span></p>}
            </div>

            <div className="ins-grid2">
              <div className="ins-card">
                <header><span>MCP tool calls</span><em>runtime → MCP server → downstream</em></header>
                <table className="ins-table">
                  <thead><tr><th>Tool</th><th>Total</th><th>Server</th><th>Downstream</th><th>Result</th></tr></thead>
                  <tbody>
                    {view.tools.length === 0 && <tr><td colSpan={5} className="muted">No calls yet</td></tr>}
                    {view.tools.map((x) => (
                      <tr key={x.callId} className={x.injectedDelayMs ? "inj" : ""}>
                        <td><code>{x.name}</code></td>
                        <td>{fmtMs(x.durationMs)}</td>
                        <td>{fmtMs(x.serverMs)}{x.injectedDelayMs ? <i> incl. {fmtInt(x.injectedDelayMs)} injected</i> : null}</td>
                        <td>{fmtMs(x.downstreamMs)}</td>
                        <td>{x.resultBytes != null ? fmtBytes(x.resultBytes) : "–"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="ins-card">
                <header><span>Infrastructure</span><em>{infraNow ? "Prometheus · " + (source?.kind === "live" ? "live" : "recorded") : ""}</em></header>
                {infraNow ? (
                  <div className="infra">
                    <div><span>checkout p95</span><strong className="bad">{fmtMs(infraNow.checkoutP95Ms)}</strong></div>
                    <div><span>payments p95</span><strong>{fmtMs(infraNow.paymentsP95Ms)}</strong></div>
                    <div><span>checkout CFS throttling</span><strong className={(infraNow.checkoutThrottledPct ?? 0) > 25 ? "bad" : ""}>{infraNow.checkoutThrottledPct != null ? Math.round(infraNow.checkoutThrottledPct) + "%" : "–"}</strong></div>
                    <div><span>checkout requests/s</span><strong>{infraNow.checkoutRps?.toFixed(1) ?? "–"}</strong></div>
                    <div className="wide">
                      <span>checkout CPU vs limit</span>
                      <div className="cpu-meter">
                        <i style={{ width: Math.min(100, ((infraNow.checkoutCpuCores ?? 0) / (infraNow.checkoutCpuLimitCores || 1)) * 100) + "%" }} />
                      </div>
                      <em>{(infraNow.checkoutCpuCores ?? 0).toFixed(2)} of {(infraNow.checkoutCpuLimitCores ?? 0).toFixed(2)} cores (all replicas)</em>
                    </div>
                    <div className="wide"><span>MCP server CPU</span><em>{((infraNow.mcpServerCpuCores ?? 0) * 1000).toFixed(0)} millicores {infraBefore && infraBefore !== infraNow ? "· before run " + ((infraBefore.mcpServerCpuCores ?? 0) * 1000).toFixed(0) + "m" : ""}</em></div>
                  </div>
                ) : (
                  <p className="muted pad">Snapshots arrive at the start and end of a run.</p>
                )}
              </div>
            </div>

            <div className="ins-grid2 wide-left">
              <div className="ins-card">
                <header>
                  <span>Distributed trace</span>
                  <em>
                    {spans.length ? spans.length + " spans · " + (spansSource === "tempo" ? "from Tempo" : "runtime only") : running ? "arrives when the run completes" : ""}
                    {grafana && (
                      <a href={grafana} target="_blank" rel="noreferrer"> Open in Grafana <ExternalLink size={11} /></a>
                    )}
                  </em>
                </header>
                {spans.length ? <TraceWaterfall spans={spans} compact maxRows={22} /> : <p className="muted pad">OpenTelemetry spans from the runtime and the MCP server, joined by W3C traceparent.</p>}
              </div>
              <div className="ins-card">
                <header><span>A vs B vs C</span><em>latest recorded runs</em></header>
                <div className="cmp">
                  {compare.map(({ k, r }) => (
                    <button key={k} className={"cmp-row" + (source?.id === r.id ? " on" : "")} onClick={() => { setExp(k); setMode("replay"); replay(k, r.id); }}>
                      <span className="cmp-k">{k}</span>
                      <div className="cmp-bar" style={{ width: (r.totals.e2eMs / maxCompare) * 100 + "%" }}>
                        <i className="gpu" style={{ flex: r.totals.modelMs }} />
                        <i className="cpu" style={{ flex: r.totals.toolMs }} />
                        <i className="net" style={{ flex: r.totals.otherMs }} />
                      </div>
                      <b>{fmtMs(r.totals.e2eMs)}</b>
                      <em>{r.totals.modelRequests} model · {r.totals.toolCalls} MCP · {fmtInt(r.totals.inputTokens)} tokens{r.totals.injectedDelayMs ? " · " + fmtMs(r.totals.injectedDelayMs) + " injected" : ""}</em>
                    </button>
                  ))}
                  {compare.length === 0 && <p className="muted">No recordings yet.</p>}
                  <div className="cmp-legend"><span><i className="gpu" />model</span><span><i className="cpu" />tools</span><span><i className="net" />runtime</span></div>
                </div>
              </div>
            </div>
          </section>
        </div>
        <footer className="ins-foot">
          <span><Gauge size={12} /> Read-only: the agent's MCP server has get/list/watch RBAC in namespace shop only, no secrets.</span>
          <span><Cpu size={12} /> Model time is measured API latency from the client, not GPU time.</span>
          <span><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> experiment · <kbd>Enter</kbd> run · <kbd>Esc</kbd> stop · <kbd>L</kbd>/<kbd>R</kbd> mode · <kbd>T</kbd> theme</span>
        </footer>
      </div>
    </div>
  );
}
