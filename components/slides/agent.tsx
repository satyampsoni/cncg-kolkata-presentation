"use client";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Play, RotateCcw } from "lucide-react";
import { fmtInt, fmtMs, useTimeline } from "./hooks";
import { RUNNING_QUESTION } from "../../lib/slides";
import demoData from "../../lib/demo-data.json";

/* Slide 7: think / act alternation */
const followSteps = [
  { lane: "act", title: "Discover tools", detail: "tools/list → 5 read-only tools" },
  { lane: "think", title: "Plan", detail: "Request 1 → 5 tool calls at once" },
  { lane: "act", title: "Inspect workloads", detail: "list_deployments · list_pods" },
  { lane: "act", title: "Query Prometheus", detail: "p95 latency · CPU throttling · event loop" },
  { lane: "think", title: "Correlate", detail: "Request 2: throttled ~100% at a 100m limit" },
  { lane: "think", title: "Diagnose", detail: "CPU limit starves checkout" },
];
export function FollowSlide() {
  const [phase, restart] = useTimeline([400, ...followSteps.map((_, i) => 1100 + i * 800)]);
  return (
    <>
      <motion.div className="question-bubble" initial={{ opacity: 0, y: 10 }} animate={{ opacity: phase >= 1 ? 1 : 0, y: 0 }}>
        <span>User</span>
        {RUNNING_QUESTION}
      </motion.div>
      <div className="swim">
        <div className="swim-label think">Think<small>model inference</small></div>
        <div className="swim-label act">Act<small>tools and systems</small></div>
        <div className="swim-track">
          <svg className="swim-path" viewBox="0 0 1180 260" preserveAspectRatio="none" aria-hidden="true">
            <motion.polyline
              points={followSteps.map((s, i) => `${80 + i * 170},${s.lane === "think" ? 60 : 200}`).join(" ")}
              initial={{ pathLength: 0 }}
              animate={{ pathLength: Math.max(0, phase - 1) / followSteps.length }}
              transition={{ duration: 0.6 }}
            />
          </svg>
          {followSteps.map((s, i) => (
            <motion.div
              key={i}
              className={"swim-step " + s.lane}
              style={{ left: `${((80 + i * 170) / 1180) * 100}%`, top: s.lane === "think" ? "4%" : "58%" }}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: phase >= i + 2 ? 1 : 0, scale: phase >= i + 2 ? 1 : 0.9 }}
              transition={{ duration: 0.35 }}
            >
              <b>{i + 1}</b>
              <strong>{s.title}</strong>
              <span>{s.detail}</span>
            </motion.div>
          ))}
        </div>
      </div>
      <motion.div className="diagnosis-pill" animate={{ opacity: phase >= followSteps.length + 1 ? 1 : 0 }}>
        <Check size={20} /> Diagnosis: checkout is CPU-throttled by its 100m limit, while payments is healthy
      </motion.div>
      <div className="play-row">
        <button className="subtle-button" onClick={restart}>
          <Play size={17} /> Play again
        </button>
        <span>We keep this exact question for the rest of the talk and the live demo.</span>
      </div>
    </>
  );
}

/* Slide 8: GPUs think, CPUs act. Illustrative timeline. */
type Kind = "gpu" | "cpu" | "ext" | "net";
const segs: { kind: Kind; ms: number; label: string }[] = [
  { kind: "cpu", ms: 150, label: "Agent runtime: build prompt" },
  { kind: "net", ms: 60, label: "Network to inference" },
  { kind: "gpu", ms: 1500, label: "Inference: plan and pick tools" },
  { kind: "net", ms: 40, label: "Network to MCP server" },
  { kind: "cpu", ms: 80, label: "MCP server: validate, handler" },
  { kind: "ext", ms: 350, label: "Kubernetes API" },
  { kind: "cpu", ms: 60, label: "Serialize result" },
  { kind: "net", ms: 40, label: "Network back" },
  { kind: "cpu", ms: 80, label: "MCP server: PromQL tool" },
  { kind: "ext", ms: 900, label: "Prometheus query" },
  { kind: "cpu", ms: 120, label: "Parse and trim series" },
  { kind: "net", ms: 40, label: "Network back" },
  { kind: "ext", ms: 600, label: "Log store" },
  { kind: "net", ms: 60, label: "Network to inference" },
  { kind: "gpu", ms: 2200, label: "Inference: correlate and answer" },
  { kind: "cpu", ms: 120, label: "Runtime: render answer" },
];
const kindLabel: Record<Kind, string> = { gpu: "GPU · model inference", cpu: "CPU · runtime and tools", ext: "External · databases and APIs", net: "Network I/O" };
export function GpuCpuSlide() {
  const [view, setView] = useState<"phase" | "resource">("resource");
  const [hover, setHover] = useState<number | null>(null);
  const [phase, restart] = useTimeline([200, 2200]);
  const total = segs.reduce((s, x) => s + x.ms, 0);
  let acc = 0;
  const placed = segs.map((s) => {
    const p = { ...s, start: acc };
    acc += s.ms;
    return p;
  });
  const share = (k: Kind) => Math.round((segs.filter((s) => s.kind === k).reduce((a, s) => a + s.ms, 0) / total) * 100);
  const rows: Kind[] = ["gpu", "cpu", "ext", "net"];
  return (
    <>
      <p className="lede">The agent alternates between kinds of compute. The model is not running most of the time</p>
      <div className="seg-toggle">
        <button className={view === "resource" ? "on" : ""} onClick={() => setView("resource")}>By resource</button>
        <button className={view === "phase" ? "on" : ""} onClick={() => setView("phase")}>As one timeline</button>
      </div>
      <div className={"res-timeline " + view}>
        {(view === "resource" ? rows : (["all"] as const)).map((row) => (
          <div key={row} className="res-row">
            <span className="res-label">{row === "all" ? "One agent request" : kindLabel[row]}</span>
            <div className="res-track">
              {placed.map((s, i) =>
                row === "all" || s.kind === row ? (
                  <motion.span
                    key={i}
                    className={"seg " + s.kind + (hover === i ? " hover" : "")}
                    style={{ left: (s.start / total) * 100 + "%", width: (s.ms / total) * 100 + "%" }}
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: phase >= 1 ? 1 : 0 }}
                    transition={{ duration: 0.35, delay: (s.start / total) * 1.6 }}
                    onMouseEnter={() => setHover(i)}
                    onMouseLeave={() => setHover(null)}
                  />
                ) : null,
              )}
              {row === "gpu" && (
                <motion.em className="idle-note" animate={{ opacity: phase >= 2 ? 1 : 0 }} style={{ left: (placed[3].start / total) * 100 + "%", width: ((placed[13].start + placed[13].ms - placed[3].start) / total) * 100 + "%" }}>
                  GPU has nothing to do for this agent
                </motion.em>
              )}
            </div>
          </div>
        ))}
        <div className="res-axis">
          <span>0 s</span>
          <span>{(total / 1000).toFixed(1)} s</span>
        </div>
      </div>
      <div className="seg-hover">{hover !== null ? `${segs[hover].label} · ${fmtMs(segs[hover].ms)}` : "Hover over a segment"}</div>
      <div className="res-shares">
        {rows.map((k) => (
          <div key={k}>
            <i className={"swatch " + k} />
            <strong>{share(k)}%</strong>
            <span>{kindLabel[k]}</span>
          </div>
        ))}
      </div>
      <div className="simplification">
        <p>
          <b>A simplification:</b> tokenizers and schedulers run on CPUs, and tools can use GPUs. Still, the shape is real: <i>heterogeneous computing</i>, where one workload moves between hardware built for different jobs.
        </p>
        <strong>Are we optimizing the entire agent, or just the GPU?</strong>
      </div>
      <div className="play-row">
        <button className="subtle-button" onClick={restart}>
          <Play size={17} /> Play again
        </button>
        <span>Illustrative proportions, not measurements. Measured ones come in the demo.</span>
      </div>
    </>
  );
}

/* Slide 9: latency simulator */
const defaults = { inference: 800, tool: 400, cpu: 150, network: 50, calls: 4 };
type Sim = typeof defaults;
const sliders: { key: keyof Sim; label: string; min: number; max: number; step: number; unit: string }[] = [
  { key: "inference", label: "Model inference latency", min: 100, max: 4000, step: 50, unit: "ms per call" },
  { key: "tool", label: "MCP tool execution latency", min: 0, max: 4000, step: 50, unit: "ms per call" },
  { key: "cpu", label: "CPU execution time", min: 0, max: 1500, step: 25, unit: "ms per call" },
  { key: "network", label: "Network latency", min: 0, max: 500, step: 10, unit: "ms per hop" },
  { key: "calls", label: "Sequential tool calls", min: 1, max: 12, step: 1, unit: "calls" },
];
export function SimulatorSlide() {
  const [v, setV] = useState<Sim>(defaults);
  const r = useMemo(() => {
    const modelCalls = v.calls + 1;
    const parts = {
      inference: modelCalls * v.inference,
      tool: v.calls * v.tool,
      cpu: v.calls * v.cpu,
      network: (modelCalls + v.calls * 2) * v.network,
    };
    const total = parts.inference + parts.tool + parts.cpu + parts.network;
    const timeline: { kind: string; ms: number }[] = [];
    for (let i = 0; i < modelCalls; i++) {
      timeline.push({ kind: "net", ms: v.network }, { kind: "gpu", ms: v.inference });
      if (i < v.calls) timeline.push({ kind: "net", ms: v.network }, { kind: "cpu", ms: v.cpu }, { kind: "tool", ms: v.tool }, { kind: "net", ms: v.network });
    }
    return { parts, total, timeline, modelCalls };
  }, [v]);
  const pct = (n: number) => (r.total ? (n / r.total) * 100 : 0);
  return (
    <>
      <div className="sim-layout">
        <div className="sim-sliders">
          {sliders.map((s) => (
            <label key={s.key} className={"sim-slider " + s.key}>
              <span>
                {s.label}
                <b>
                  {fmtInt(v[s.key])} <small>{s.unit}</small>
                </b>
              </span>
              <input type="range" min={s.min} max={s.max} step={s.step} value={v[s.key]} onChange={(e) => setV({ ...v, [s.key]: Number(e.target.value) })} />
            </label>
          ))}
          <div className="sim-presets">
            <button className="subtle-button" onClick={() => setV({ ...v, tool: 2500 })}>Slow MCP (2.5 s)</button>
            <button className="subtle-button" onClick={() => setV({ ...v, inference: 400 })}>2× faster model</button>
            <button className="subtle-button" onClick={() => setV(defaults)}>
              <RotateCcw size={15} /> Reset
            </button>
          </div>
        </div>
        <div className="sim-out">
          <div className="sim-total">
            <span>End-to-end task duration</span>
            <motion.strong key={Math.round(r.total / 100)} initial={{ opacity: 0.4 }} animate={{ opacity: 1 }}>
              {(r.total / 1000).toFixed(2)} s
            </motion.strong>
            <em>
              {r.modelCalls} model calls · {v.calls} tool calls
            </em>
          </div>
          <div className="sim-bar">
            {(["inference", "tool", "cpu", "network"] as const).map((k) => (
              <motion.span key={k} className={"part " + k} animate={{ width: pct(r.parts[k]) + "%" }} transition={{ duration: 0.3 }}>
                {pct(r.parts[k]) > 9 ? Math.round(pct(r.parts[k])) + "%" : ""}
              </motion.span>
            ))}
          </div>
          <div className="sim-legend">
            {(
              [
                ["inference", "Model inference"],
                ["tool", "MCP tools"],
                ["cpu", "CPU execution"],
                ["network", "Network"],
              ] as const
            ).map(([k, l]) => (
              <div key={k}>
                <i className={"swatch " + k} />
                {l}
                <b>{fmtMs(r.parts[k])}</b>
              </div>
            ))}
          </div>
          <span className="sim-sub">Execution timeline (sequential)</span>
          <div className="sim-timeline">
            {r.timeline.map((s, i) => (
              <motion.span key={i} className={"tl " + s.kind} layout animate={{ flexGrow: Math.max(s.ms, 1) }} transition={{ duration: 0.3 }} />
            ))}
          </div>
        </div>
      </div>
      <p className="footnote sim-note">
        <b>Illustrative simulation inputs, not measured benchmarks.</b> total = (calls + 1) × inference + calls × (tool + CPU) + network hops. Sequential calls only; real prompts also grow every turn.
      </p>
    </>
  );
}

/* Slide 10: Amdahl quiz */
const amdahlOptions = ["2× faster: 5 s", "About 1.7× faster: 6 s", "About 11% faster: 9 s", "No faster: 10 s"];
export function AmdahlSlide() {
  const [picked, setPicked] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [phase, , setPhase] = useTimeline([600, 1500, 2600, 3600], false);
  const reveal = () => {
    setRevealed(true);
    setPhase(0);
    [600, 1500, 2600, 3600].forEach((t, i) => setTimeout(() => setPhase(i + 1), t));
  };
  useKeys(amdahlOptions.length, setPicked, reveal);
  const infW = phase >= 1 ? 10 : 20;
  return (
    <div className="quiz amdahl">
      <p className="lede">
        Our agent takes <b>10 s</b>. Model inference is <b>2 s</b> of that. A new GPU makes inference <b>twice as fast</b>. How much faster is the agent?
      </p>
      <div className="amdahl-bars">
        <div className="amdahl-row">
          <span>Today</span>
          <div className="amdahl-track">
            <i className="inf" style={{ width: "20%" }}>2 s inference</i>
            <i className="rest" style={{ width: "80%" }}>8 s tools, CPU, network</i>
          </div>
          <b>10 s</b>
        </div>
        <AnimatePresence>
          {revealed && (
            <motion.div className="amdahl-row" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
              <span>2× GPU</span>
              <div className="amdahl-track">
                <motion.i className="inf" initial={{ width: "20%" }} animate={{ width: infW + "%" }} transition={{ duration: 0.8 }}>
                  1 s
                </motion.i>
                <i className="rest" style={{ width: "80%" }}>8 s unchanged</i>
              </div>
              <motion.b animate={{ opacity: phase >= 2 ? 1 : 0 }}>9 s</motion.b>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {!revealed ? (
        <>
          <div className="quiz-options">
            {amdahlOptions.map((o, i) => (
              <button key={o} className={"quiz-option" + (picked === i ? " picked" : "")} onClick={() => setPicked(i)}>
                <span>{"ABCD"[i]}</span>
                <strong>{o}</strong>
                {picked === i && <em>The room says</em>}
              </button>
            ))}
          </div>
          <div className="quiz-ask">
            <button className="primary-button" onClick={reveal}>
              Reveal the answer
            </button>
            <span>Take a show of hands, click the room’s pick, then reveal · keys 1–4 and Enter</span>
          </div>
        </>
      ) : (
        <div className="amdahl-reveal">
          <motion.div className="calc" animate={{ opacity: phase >= 2 ? 1 : 0 }}>
            <span>10 s ÷ 9 s =</span>
            <strong>1.11×</strong>
            <em>{picked === 2 ? "The room got it." : picked === null ? "" : "Not quite: the answer is C."}</em>
          </motion.div>
          <motion.div className="calc limit" animate={{ opacity: phase >= 3 ? 1 : 0 }}>
            <span>Even infinitely fast inference:</span>
            <strong>8 s · 1.25× at most</strong>
          </motion.div>
          <motion.p className="amdahl-law" animate={{ opacity: phase >= 4 ? 1 : 0 }}>
            <b>Amdahl’s Law (1967).</b> The speedup from improving one part is limited by the time spent in everything else. Optimize the part that dominates.
          </motion.p>
        </div>
      )}
    </div>
  );
}

function useKeys(n: number, pick: (i: number) => void, reveal: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).matches("input,textarea")) return;
      const k = Number(e.key);
      if (k >= 1 && k <= n) pick(k - 1);
      if (e.key === "Enter") reveal();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);
}

/* Slide 11: every action comes back as tokens (measured, recorded run A) */
type Turn = { turn: number; durationMs: number; usage?: { inputTokens: number; outputTokens: number; cachedInputTokens: number } };
type ToolSummary = { name: string; durationMs: number; resultBytes?: number };
export function ContextSlide() {
  const run = (demoData.runs as unknown as Record<string, { recordedAt: string; model: string; modelTurns: Turn[]; toolCalls: ToolSummary[] } | undefined>).normal;
  const [k, setK] = useState(0);
  const turns = run?.modelTurns ?? [];
  const t1 = turns[0]?.usage, t2 = turns[1]?.usage;
  if (!run || !t1 || !t2) return <p className="lede">No recorded run yet. Run npm run record.</p>;
  const tools = run.toolCalls;
  const bytes = tools.reduce((a, x) => a + (x.resultBytes ?? 0), 0);
  const grew = t2.inputTokens - t1.inputTokens;
  const max = t2.inputTokens;
  const day = new Date(run.recordedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const bar = (w: number, d: number) => ({ initial: { width: 0 }, animate: { width: (w / max) * 100 + "%" }, transition: { duration: 0.7, delay: d } });
  return (
    <div className="ctx" key={k}>
      <p className="lede">The model never runs a tool. It asks for one, and the result comes back as more input.</p>
      <div className="ctx-loop">
        <motion.div className="ctx-step think" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
          <span>Model request 1</span>
          <b>{fmtInt(t1.inputTokens)} tokens in</b>
          <em>{fmtInt(t1.outputTokens)} out: “call {tools.length} tools”</em>
        </motion.div>
        <motion.i className="ctx-arrow" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }} />
        <motion.div className="ctx-step act" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }}>
          <span>{tools.length} MCP tool calls</span>
          <b>{(bytes / 1024).toFixed(1)} KB of results</b>
          <em>{Array.from(new Set(tools.map((x) => x.name))).join(", ")}</em>
        </motion.div>
        <motion.i className="ctx-arrow" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.8 }} />
        <motion.div className="ctx-step think" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.9 }}>
          <span>Model request 2</span>
          <b>{fmtInt(t2.inputTokens)} tokens in</b>
          <em>{fmtInt(t2.outputTokens)} out: the diagnosis</em>
        </motion.div>
      </div>
      <div className="ctx-bars">
        <span className="panel-label">What the model had to read, per request</span>
        <div className="ctx-row">
          <label>Request 1</label>
          <div className="ctx-track">
            <motion.i className="prefix" {...bar(t1.inputTokens, 1.1)}><span>system prompt · tool definitions · question</span></motion.i>
          </div>
          <b>{fmtInt(t1.inputTokens)}</b>
        </div>
        <div className="ctx-row">
          <label>Request 2</label>
          <div className="ctx-track">
            <motion.i className="prefix" {...bar(t1.inputTokens, 1.4)}><span>the same again</span></motion.i>
            <motion.i className="added" {...bar(grew, 1.9)}><span>+{fmtInt(grew)}: tool calls and their results</span></motion.i>
          </div>
          <b>{fmtInt(t2.inputTokens)}</b>
        </div>
      </div>
      <div className="ctx-points">
        <div><b>The context grows with every action</b>Each result is read again on every later request in the conversation.</div>
        <div><b>Caching helps, but doesn’t make it free</b>{fmtInt(t2.cachedInputTokens)} of request 2’s tokens came from the prompt cache. The rest had to be processed before the first output token.</div>
        <div><b>Small tool results are a performance feature</b>The demo’s MCP server trims every result to compact JSON on purpose.</div>
      </div>
      <div className="play-row">
        <button className="subtle-button" onClick={() => setK((x) => x + 1)}><Play size={17} /> Play again</button>
        <span>Measured: recorded run A, {day}, {run.model} via the Claude Code CLI. Token counts as reported by the API.</span>
      </div>
    </div>
  );
}
