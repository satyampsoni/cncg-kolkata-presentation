"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, ExternalLink, Play } from "lucide-react";
import data from "../../lib/demo-data.json";
import { TraceWaterfall, type SpanRow } from "../trace";
import { fmtInt, fmtMs, useTimeline } from "./hooks";

type Totals = { e2eMs: number; modelMs: number; toolMs: number; toolBusyMs?: number; otherMs: number; modelRequests: number; inputTokens: number; outputTokens: number; toolCalls: number; injectedDelayMs: number };
type RunSummary = { id: string; recordedAt: string; model: string; totals: Totals; faultDelayMs: number; toolCalls: { name: string; durationMs: number; injectedDelayMs: number }[] } | undefined;
const runs = data.runs as unknown as Record<"normal" | "degraded" | "code", RunSummary>;
const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

/* Slide 15: a real trace */
export function OtelSlide() {
  const [crit, setCrit] = useState(false);
  const trace = data.trace as unknown as { spans: SpanRow[]; totals: Totals; experiment: string } | null;
  return (
    <>
      <div className="otel-layout">
        <div className="otel-main">
          {trace ? <TraceWaterfall spans={trace.spans} maxRows={22} compact showCritical={crit} /> : <p>No recording yet. Run npm run record.</p>}
        </div>
        <div className="otel-side">
          <div className="otel-terms">
            <div><b>Trace</b><span>the story of one request</span></div>
            <div><b>Span</b><span>one timed operation inside it, with attributes</span></div>
            <div><b>Metric</b><span>a number over time, e.g. p95 latency</span></div>
          </div>
          <button className={"subtle-button" + (crit ? " on" : "")} onClick={() => setCrit((c) => !c)}>
            {crit ? "Showing" : "Show"} the critical path
          </button>
          {trace && (
            <div className="otel-break">
              <span>Where the {fmtMs(trace.totals.e2eMs)} went</span>
              <div><i className="swatch inference" />Model requests<b>{fmtMs(trace.totals.modelMs)}</b></div>
              <div><i className="swatch tool" />Tools (not overlapped)<b>{fmtMs(trace.totals.toolMs)}</b></div>
              <div><i className="swatch network" />Runtime and protocol<b>{fmtMs(trace.totals.otherMs)}</b></div>
              {trace.totals.injectedDelayMs > 0 && <p className="inj-note">Includes an artificial MCP delay (Experiment B), recorded on the span.</p>}
            </div>
          )}
          <div className="gpu-vs-trace">
            <span>A GPU dashboard says</span>
            <strong>“the GPU was busy”</strong>
            <span>The trace says</span>
            <strong>which span made this request slow</strong>
          </div>
        </div>
      </div>
      <p className="footnote">Genuine trace from the demo cluster (OpenTelemetry SDK → Tempo), recorded {day(runs.degraded?.recordedAt)}. Runtime and MCP server spans are joined by W3C traceparent in the MCP request.</p>
    </>
  );
}

/* Slide 16: demo handoff with recorded results */
export function DemoSlide() {
  const a = runs.normal, b = runs.degraded, c = runs.code;
  const exps = [
    { key: "A", title: "Normal execution", run: a, note: "All MCP tools healthy" },
    { key: "B", title: "Degraded MCP", run: b, note: b ? "+" + fmtInt(b.faultDelayMs) + " ms injected into query_prometheus" : "" },
    { key: "C", title: "Code Mode (optional)", run: c, note: "One script, tools run next to the data" },
  ];
  const maxE2E = Math.max(...exps.map((e) => e.run?.totals.e2eMs || 0), 1);
  return (
    <div className="demo-handoff-agent">
      <div className="demo-left">
        <p className="lede">A read-only Kubernetes troubleshooting agent, a real cluster, real traces</p>
        <button className="primary-button big" onClick={() => window.open("/inspector", "agent-inspector")}>
          Open Agent Inspector <ArrowRight size={20} />
        </button>
        <span className="kbd-hint">or press <kbd>D</kbd></span>
        <ul className="demo-stack">
          <li><b>Cluster</b> kind · namespace <code>shop</code>: checkout (CPU limit 100m), payments, load generator</li>
          <li><b>MCP server</b> official TypeScript SDK · Streamable HTTP · read-only RBAC</li>
          <li><b>Model</b> Claude Sonnet via the Claude Code CLI (configurable: vLLM or any OpenAI-compatible API)</li>
          <li><b>Telemetry</b> OpenTelemetry → Tempo · Prometheus · Grafana</li>
        </ul>
      </div>
      <div className="demo-right">
        <span className="panel-label">Recorded results · {day(a?.recordedAt)}</span>
        {exps.map((e) => (
          <div key={e.key} className="exp-row">
            <div className="exp-title">
              <b>{e.key}</b>
              <div>
                <strong>{e.title}</strong>
                <span>{e.note}</span>
              </div>
            </div>
            {e.run ? (
              <>
                <div className="exp-bar">
                  <motion.i className="inference" initial={{ width: 0 }} animate={{ width: (e.run.totals.modelMs / maxE2E) * 100 + "%" }} transition={{ duration: 0.6 }} />
                  <motion.i className="tool" initial={{ width: 0 }} animate={{ width: (e.run.totals.toolMs / maxE2E) * 100 + "%" }} transition={{ duration: 0.6, delay: 0.2 }} />
                  <motion.i className="network" initial={{ width: 0 }} animate={{ width: (e.run.totals.otherMs / maxE2E) * 100 + "%" }} transition={{ duration: 0.6, delay: 0.3 }} />
                  <em>{fmtMs(e.run.totals.e2eMs)}</em>
                </div>
                <div className="exp-meta">
                  {e.run.totals.modelRequests} model requests · {e.run.totals.toolCalls} MCP calls · {fmtInt(e.run.totals.inputTokens)} input tokens
                </div>
              </>
            ) : (
              <div className="exp-meta">Not recorded yet</div>
            )}
          </div>
        ))}
        <div className="sim-legend">
          <div><i className="swatch inference" />Model requests (measured API latency)</div>
          <div><i className="swatch tool" />MCP tools</div>
          <div><i className="swatch network" />Runtime and protocol</div>
        </div>
      </div>
    </div>
  );
}

/* Slide 17: metrics */
const metricPairs = [
  ["Tokens per second", "Completed tasks per second"],
  ["Inference latency", "End-to-end task latency"],
  ["Cost per million tokens", "Cost per successful task"],
  ["GPU utilization", "Resource efficiency per task"],
  ["Individual tool success rate", "Workflow completion rate"],
];
export function MetricsSlide() {
  const [phase, restart] = useTimeline(metricPairs.map((_, i) => 400 + i * 650).concat([4200]));
  return (
    <>
      <div className="metric-table">
        <div className="mt-head">
          <span>Inference metrics</span>
          <span />
          <span>Agent-centric metrics</span>
        </div>
        {metricPairs.map(([l, r], i) => (
          <div key={l} className="mt-row">
            <motion.span className="mt-left" initial={{ opacity: 0 }} animate={{ opacity: phase > i ? 1 : 0 }}>
              {l}
            </motion.span>
            <motion.span className="mt-arrow" initial={{ scaleX: 0 }} animate={{ scaleX: phase > i ? 1 : 0 }} transition={{ delay: 0.2 }}>
              <ArrowRight size={22} />
            </motion.span>
            <motion.span className="mt-right" initial={{ opacity: 0, x: -10 }} animate={{ opacity: phase > i ? 1 : 0, x: phase > i ? 0 : -10 }} transition={{ delay: 0.35 }}>
              {r}
            </motion.span>
          </div>
        ))}
      </div>
      <motion.div className="metric-foot" animate={{ opacity: phase > metricPairs.length ? 1 : 0 }}>
        <div>
          <b>Still needed</b>
          <span>Inference metrics tell you if the model server is healthy.</span>
        </div>
        <div>
          <b>Not sufficient</b>
          <span>Five tools at 98% success each give 0.98⁵ ≈ 90% workflow success.</span>
        </div>
        <div>
          <b>The new objective</b>
          <span>Correct tasks completed, per second and per unit of cost.</span>
        </div>
      </motion.div>
      <div className="play-row">
        <button className="subtle-button" onClick={restart}>
          <Play size={17} /> Play again
        </button>
      </div>
    </>
  );
}

/* Slide 18: the future, with honest maturity labels */
type Maturity = "Production" | "Emerging" | "Research" | "Future";
const futures: { title: string; line: string; status: Maturity[]; detail: string; refs: [string, string][] }[] = [
  {
    title: "Agent-aware scheduling",
    line: "Schedule the agent program, not isolated requests.",
    status: ["Research", "Emerging"],
    detail: "Serving engines that know which requests belong to the same agent program can prioritise and route better. Autellix treats agent programs as first-class scheduling units; llm-d adds session-aware routing on Kubernetes.",
    refs: [["Autellix · arXiv 2502.13965", "https://arxiv.org/abs/2502.13965"], ["Parrot · OSDI 2024", "https://www.usenix.org/conference/osdi24/presentation/lin-chaofan"], ["llm-d (CNCF Sandbox)", "https://llm-d.ai/"]],
  },
  {
    title: "CPU–GPU coordination",
    line: "Treat inference and tool execution as one connected workload.",
    status: ["Research", "Future"],
    detail: "When a tool phase starts, GPU capacity can serve others. When it ends, the next inference should be ready. Profiling shows CPU-side tool processing can dominate agent latency.",
    refs: [["Raj et al. · arXiv 2511.00739", "https://arxiv.org/abs/2511.00739"]],
  },
  {
    title: "KV-cache management",
    line: "While the agent waits on a tool: keep, evict or offload its context?",
    status: ["Production", "Research"],
    detail: "Production: prefix caching and KV offloading to CPU or storage (vLLM, LMCache). Research: InferCept measured that recomputing context after tool calls costs 37–40% of forward time; Continuum assigns a time-to-live to cached context while tools run.",
    refs: [["vLLM KV offloading", "https://docs.vllm.ai/en/latest/features/kv_offloading_usage/"], ["LMCache", "https://github.com/LMCache/LMCache"], ["InferCept · ICML 2024", "https://arxiv.org/abs/2402.01869"], ["Continuum · arXiv 2511.02230", "https://arxiv.org/abs/2511.02230"], ["KVFlow · arXiv 2507.07400", "https://arxiv.org/abs/2507.07400"]],
  },
  {
    title: "MCP-aware observability",
    line: "Tool calls, inference and infrastructure in one trace.",
    status: ["Production", "Emerging"],
    detail: "You saw it tonight: OpenTelemetry spans for chat and tools/call, with trace context carried in MCP's params._meta. The GenAI and MCP semantic conventions are still in Development status.",
    refs: [["OTel GenAI conventions", "https://github.com/open-telemetry/semantic-conventions-genai"], ["OTel MCP conventions", "https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/mcp.md"]],
  },
  {
    title: "Task-level optimization",
    line: "Optimize for successful tasks, not busy components.",
    status: ["Future"],
    detail: "Schedulers, autoscalers and budgets that target completed, correct tasks per unit of cost, across GPU, CPU and every MCP dependency. Mostly an architectural direction today.",
    refs: [["Splitwise · ISCA 2024 (phase-aware serving)", "https://arxiv.org/abs/2311.18677"], ["DistServe · OSDI 2024", "https://arxiv.org/abs/2401.09670"]],
  },
];
export function FutureSlide() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <>
      <div className="future-grid">
        {futures.map((f, i) => (
          <motion.button
            key={f.title}
            className={"future-card" + (open === i ? " open" : "")}
            onClick={() => setOpen(open === i ? null : i)}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.1 }}
          >
            <div className="status-row">
              {f.status.map((s) => (
                <span key={s} className={"status " + s.toLowerCase()}>{s}</span>
              ))}
            </div>
            <strong>{f.title}</strong>
            <span>{f.line}</span>
          </motion.button>
        ))}
      </div>
      <AnimatePresence mode="wait">
        {open !== null && (
          <motion.div key={open} className="future-detail" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <p>{futures[open].detail}</p>
            <div className="refs">
              {futures[open].refs.map(([l, h]) => (
                <a key={h} href={h} target="_blank" rel="noreferrer">
                  {l} <ExternalLink size={13} />
                </a>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
          <motion.div className="future-legend" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <span className="status production">Production</span> available in projects today
            <span className="status emerging">Emerging</span> early releases and evolving standards
            <span className="status research">Research</span> published papers and prototypes
            <span className="status future">Future</span> architectural possibility
          </motion.div>
    </>
  );
}

/* Slide 19: two ecosystems, one system */
export function EcosystemsSlide() {
  const [phase] = useTimeline([300, 900, 1600]);
  return (
    <>
      <div className="eco">
        <motion.div className="eco-circle aaif" initial={{ opacity: 0, x: -30 }} animate={{ opacity: phase >= 1 ? 1 : 0, x: 0 }}>
          <span>Agentic AI Foundation</span>
          <strong>Agent interoperability</strong>
          <em>MCP · standard access to tools and data</em>
        </motion.div>
        <motion.div className="eco-circle cncf" initial={{ opacity: 0, x: 30 }} animate={{ opacity: phase >= 2 ? 1 : 0, x: 0 }}>
          <span>Cloud Native Computing Foundation</span>
          <strong>Cloud-native infrastructure</strong>
          <em>Kubernetes · Prometheus · OpenTelemetry</em>
        </motion.div>
        <motion.div className="eco-overlap" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: phase >= 3 ? 1 : 0, scale: phase >= 3 ? 1 : 0.9 }}>
          <strong>Production agentic systems</strong>
          <span>MCP servers run as cloud-native workloads</span>
          <span>Agent telemetry in the same OTel pipelines</span>
          <span>Schedulers that understand agents</span>
        </motion.div>
      </div>
      <div className="eco-demo">
        <span>In tonight’s demo</span>
        <div><b>Access</b> MCP server with read-only tools</div>
        <div><b>Orchestration</b> Kubernetes Deployments, Services, RBAC</div>
        <div><b>Observability</b> Prometheus metrics · OpenTelemetry traces</div>
      </div>
      <p className="footnote">Roles overlap; they are not exclusive. Foundation affiliations verified December 2026: MCP (AAIF, founded Dec 2025 under the Linux Foundation); Kubernetes, Prometheus and OpenTelemetry are CNCF graduated projects.</p>
    </>
  );
}
