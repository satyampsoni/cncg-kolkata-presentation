"use client";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronRight, Minus, Plus, RotateCcw } from "lucide-react";
import { fmtInt } from "./hooks";

/* Slide 12: the agent as a distributed system */
type Comp = { id: string; label: string; sub: string; x: number; y: number; w?: number; kind: string; role: string; fails: string; uses: string; scales: string };
const comps: Comp[] = [
  { id: "user", label: "User", sub: "chat UI / API", x: 2, y: 40, kind: "user", role: "Asks the question and waits for the whole workflow.", fails: "Gives up when end-to-end latency is too high.", uses: "Nothing on your side, but expects an answer in seconds.", scales: "-" },
  { id: "runtime", label: "Agent runtime", sub: "loop · state · policy", x: 20, y: 40, kind: "cpu", role: "Runs the agent loop: builds prompts, calls the model, dispatches tool calls, enforces limits.", fails: "Crashes lose in-flight runs unless state is persisted.", uses: "CPU and memory per concurrent session.", scales: "Concurrent sessions" },
  { id: "client", label: "MCP client", sub: "inside the runtime", x: 20, y: 74, kind: "cpu", role: "Keeps connections to MCP servers, discovers tools, serialises JSON-RPC.", fails: "Connection churn, timeouts, protocol version mismatch.", uses: "Sockets, CPU for (de)serialisation.", scales: "With the runtime" },
  { id: "model", label: "Inference server", sub: "vLLM · model weights", x: 42, y: 8, kind: "gpu", role: "Serves the language model: prefill and decode, batching, KV cache.", fails: "Queueing under load, out of KV-cache memory, preemption.", uses: "GPUs, GPU memory (weights + KV cache).", scales: "Waiting requests / KV-cache usage" },
  { id: "mcp1", label: "MCP: Kubernetes", sub: "read-only tools", x: 42, y: 50, kind: "cpu", role: "Translates tool calls into Kubernetes API reads.", fails: "Slow API server, RBAC denials, oversized results.", uses: "CPU, memory, connections.", scales: "Tool calls per second" },
  { id: "mcp2", label: "MCP: Prometheus", sub: "PromQL tool", x: 42, y: 74, kind: "cpu", role: "Runs PromQL queries and trims the series for the model.", fails: "Expensive queries, timeouts.", uses: "CPU, memory.", scales: "Tool calls per second" },
  { id: "workers", label: "Execution workers", sub: "sandboxed scripts", x: 42, y: 30, kind: "cpu", role: "Run model-generated code (Code Mode) in isolation, close to the tools.", fails: "Runaway scripts, budget exhaustion, sandbox escapes if weak.", uses: "CPU, memory, strict time limits.", scales: "Scripts per second" },
  { id: "k8s", label: "Kubernetes API", sub: "external system", x: 66, y: 50, kind: "ext", role: "The system of record the agent is investigating.", fails: "Rate limiting (API Priority and Fairness), latency spikes.", uses: "Not yours to scale freely.", scales: "Shared, protected by fairness" },
  { id: "prom", label: "Prometheus", sub: "metrics database", x: 66, y: 74, kind: "ext", role: "Time-series database the PromQL tool queries.", fails: "Heavy queries, high cardinality.", uses: "CPU, memory, disk.", scales: "Query load" },
  { id: "apis", label: "External APIs", sub: "SaaS · tickets · chat", x: 66, y: 22, kind: "ext", role: "Third-party systems some tools call.", fails: "Rate limits (429), outages, auth expiry.", uses: "Quota, not CPU.", scales: "Not at all. You get a quota." },
  { id: "obs", label: "Observability", sub: "OpenTelemetry · Prometheus · Tempo", x: 86, y: 40, kind: "obs", role: "Collects traces and metrics from every component and links them to one request.", fails: "Missing context propagation breaks the trace into pieces.", uses: "Pipelines, storage.", scales: "Span and sample volume" },
];
const links: [string, string][] = [["user", "runtime"], ["runtime", "model"], ["runtime", "client"], ["client", "mcp1"], ["client", "mcp2"], ["runtime", "workers"], ["mcp1", "k8s"], ["mcp2", "prom"], ["workers", "apis"]];
export function DistributedSlide() {
  const [shown, setShown] = useState(1);
  const [sel, setSel] = useState<Comp | null>(null);
  useEffect(() => {
    const id = setInterval(() => setShown((s) => (s >= comps.length ? s : s + 1)), 420);
    return () => clearInterval(id);
  }, []);
  const vis = new Set(comps.slice(0, shown).map((c) => c.id));
  const pos = (id: string) => comps.find((c) => c.id === id)!;
  return (
    <>
      <div className="dist-layout">
        <div className="dist-map">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {links.map(([a, b]) =>
              vis.has(a) && vis.has(b) ? (
                <motion.line key={a + b} x1={pos(a).x + 6} y1={pos(a).y + 6} x2={pos(b).x + 6} y2={pos(b).y + 6} className="dist-link" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.4 }} />
              ) : null,
            )}
            {vis.has("obs") &&
              comps
                .filter((c) => c.id !== "obs" && c.id !== "user")
                .map((c) => <motion.line key={"o" + c.id} x1={c.x + 6} y1={c.y + 6} x2={86 + 6} y2={46} className="dist-link obs" initial={{ opacity: 0 }} animate={{ opacity: 1 }} />)}
          </svg>
          {comps.map((c) => (
            <motion.button
              key={c.id}
              className={"dist-node " + c.kind + (sel?.id === c.id ? " active" : "")}
              style={{ left: c.x + "%", top: c.y + "%" }}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: vis.has(c.id) ? 1 : 0, scale: vis.has(c.id) ? 1 : 0.9 }}
              onClick={() => setSel(c)}
            >
              <strong>{c.label}</strong>
              <span>{c.sub}</span>
            </motion.button>
          ))}
          <span className="net-label">network between every box</span>
        </div>
        <div className="dist-detail">
          <AnimatePresence mode="wait">
            {sel ? (
              <motion.div key={sel.id} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}>
                <span className={"kind-chip " + sel.kind}>{{ gpu: "GPU", cpu: "CPU", ext: "External", obs: "Observability", user: "User" }[sel.kind]}</span>
                <h3>{sel.label}</h3>
                <dl>
                  <dt>Responsibility</dt>
                  <dd>{sel.role}</dd>
                  <dt>Fails by</dt>
                  <dd>{sel.fails}</dd>
                  <dt>Consumes</dt>
                  <dd>{sel.uses}</dd>
                  <dt>Scales on</dt>
                  <dd>{sel.scales}</dd>
                </dl>
              </motion.div>
            ) : (
              <motion.div key="none" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <h3>Select a component</h3>
                <p className="dist-hint">Each box is its own failure domain, with its own resources and its own scaling signal.</p>
                <ul className="dist-points">
                  <li>Independent failure domains</li>
                  <li>Different resource profiles</li>
                  <li>Network on every edge</li>
                  <li>Different scaling signals</li>
                </ul>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
      <div className="play-row">
        <button className="subtle-button" onClick={() => setShown(comps.length)}>
          Reveal all
        </button>
        <button className="subtle-button" onClick={() => { setShown(1); setSel(null); }}>
          <RotateCcw size={15} /> Restart
        </button>
        <span>Classic distributed systems, plus one participant that decides the call graph at run time.</span>
      </div>
    </>
  );
}

/* Slide 13: Kubernetes. Different workloads, different signals. */
function Pods({ n, max, kind }: { n: number; max: number; kind: string }) {
  return (
    <div className="pod-row">
      {Array.from({ length: max }, (_, i) => (
        <motion.span key={i} className={"pod " + kind} initial={false} animate={{ opacity: i < n ? 1 : 0.12, scale: i < n ? 1 : 0.85 }} transition={{ duration: 0.3 }} />
      ))}
    </div>
  );
}
export function KubernetesSlide() {
  const [inf, setInf] = useState(6);
  const [tools, setTools] = useState(40);
  const infReplicas = Math.min(6, Math.max(1, Math.ceil(inf / 8)));
  const mcpReplicas = Math.min(10, Math.max(2, Math.ceil(tools / 25)));
  const waiting = Math.max(0, inf - infReplicas * 8);
  return (
    <>
      <div className="k8s-layout">
        <div className="cluster">
          <span className="cluster-label">Kubernetes cluster</span>
          <div className="pool gpu">
            <span className="pool-label">GPU node pool</span>
            <div className="workload">
              <header>
                <strong>Deployment: model-server</strong>
                <code>vLLM · Service :8000</code>
              </header>
              <Pods n={infReplicas} max={6} kind="gpu" />
              <dl>
                <dt>requests / limits</dt>
                <dd>nvidia.com/gpu: 1 = 1 · cpu 4 · memory 32Gi</dd>
                <dt>scales on</dt>
                <dd>vllm:num_requests_waiting · KV-cache usage</dd>
              </dl>
            </div>
          </div>
          <div className="pool cpu">
            <span className="pool-label">CPU node pool</span>
            <div className="workload">
              <header>
                <strong>Deployment: mcp-server</strong>
                <code>Streamable HTTP · Service :8080</code>
              </header>
              <Pods n={mcpReplicas} max={10} kind="cpu" />
              <dl>
                <dt>requests / limits</dt>
                <dd>cpu 250m / 1 · memory 256Mi</dd>
                <dt>scales on</dt>
                <dd>tool calls/s · in-flight requests</dd>
              </dl>
            </div>
            <div className="workload-pair">
              <div className="workload small">
                <header><strong>agent-runtime</strong></header>
                <Pods n={2} max={3} kind="cpu" />
                <dd>cpu 500m · sessions</dd>
              </div>
              <div className="workload small">
                <header><strong>script-workers</strong></header>
                <Pods n={2} max={3} kind="cpu" />
                <dd>cpu 1 · strict timeouts</dd>
              </div>
              <div className="workload small obs">
                <header><strong>observability</strong></header>
                <Pods n={3} max={3} kind="obs" />
                <dd>OTel · Prometheus · Tempo</dd>
              </div>
            </div>
          </div>
        </div>
        <div className="k8s-controls">
          <label className="sim-slider inference">
            <span>
              Inference traffic <b>{inf} <small>concurrent chats</small></b>
            </span>
            <input type="range" min={1} max={48} value={inf} onChange={(e) => setInf(Number(e.target.value))} />
          </label>
          <div className="signal gpu">
            <span>Model-serving replicas</span>
            <strong>{infReplicas}</strong>
            <em>{waiting > 0 ? waiting + " requests waiting at max replicas" : "queue under control"}</em>
          </div>
          <label className="sim-slider tool">
            <span>
              Tool traffic <b>{tools} <small>MCP calls/s</small></b>
            </span>
            <input type="range" min={5} max={250} step={5} value={tools} onChange={(e) => setTools(Number(e.target.value))} />
          </label>
          <div className="signal cpu">
            <span>MCP server replicas</span>
            <strong>{mcpReplicas}</strong>
            <em>HPA on a custom metric: tool calls/s per pod</em>
          </div>
          <p className="k8s-note">
            Two different signals. Scaling everything on GPU utilization scales the wrong thing for tool-heavy agents. Kubernetes is the <b>orchestration layer</b>, not the agent framework.
          </p>
        </div>
      </div>
      <p className="footnote">Illustrative capacities: 8 concurrent chats per model replica, 25 tool calls/s per MCP replica. GPUs are extended resources: request must equal limit.</p>
    </>
  );
}

/* Slide 14: MCP server under concurrency. A tiny queueing simulation. */
const PER_REPLICA = 20; // req/s one replica can serve (illustrative)
const PER_AGENT = 1.5; // tool calls/s per busy agent (illustrative)
const DOWNSTREAM = 60; // req/s the backend allows (illustrative)
export function McpScaleSlide() {
  const [agents, setAgents] = useState(10);
  const [replicas, setReplicas] = useState(1);
  const [limit, setLimit] = useState(false);
  const [queue, setQueue] = useState(0);
  const [history, setHistory] = useState<number[]>([]);
  const ref = useRef({ agents, replicas, limit });
  ref.current = { agents, replicas, limit };
  useEffect(() => {
    const id = setInterval(() => {
      const { agents, replicas, limit } = ref.current;
      const arrival = agents * PER_AGENT;
      const capacity = Math.min(replicas * PER_REPLICA, limit ? DOWNSTREAM : Infinity);
      setQueue((q) => {
        const next = Math.max(0, Math.min(400, q + (arrival - capacity) * 0.25));
        setHistory((h) => [...h.slice(-59), next]);
        return next;
      });
    }, 250);
    return () => clearInterval(id);
  }, []);
  const arrival = agents * PER_AGENT;
  const capacity = Math.min(replicas * PER_REPLICA, limit ? DOWNSTREAM : Infinity);
  const throughput = Math.min(arrival, capacity);
  const util = Math.min(1, arrival / (replicas * PER_REPLICA));
  const waitMs = throughput > 0 ? (queue / throughput) * 1000 : 0;
  const latency = 120 + waitMs;
  const bound = limit && replicas * PER_REPLICA > DOWNSTREAM;
  const max = Math.max(40, ...history);
  return (
    <>
      <div className="queue-layout">
        <div className="queue-viz">
          <div className="q-agents">
            <span className="q-label">{agents} agents</span>
            <div className="agent-dots">
              {Array.from({ length: Math.min(agents, 60) }, (_, i) => (
                <i key={i} />
              ))}
            </div>
            <em>{arrival.toFixed(0)} tool calls/s</em>
          </div>
          <ChevronRight className="q-arrow" />
          <div className="q-queue">
            <span className="q-label">Request queue</span>
            <div className="q-stack">
              {Array.from({ length: Math.min(24, Math.ceil(queue / 8)) }, (_, i) => (
                <motion.i key={i} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} />
              ))}
            </div>
            <em className={queue > 40 ? "red-text" : ""}>{fmtInt(queue)} waiting</em>
          </div>
          <ChevronRight className="q-arrow" />
          <div className="q-replicas">
            <span className="q-label">MCP server replicas</span>
            <div className="q-pods">
              {Array.from({ length: replicas }, (_, i) => (
                <motion.div key={i} className="q-pod" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
                  <i style={{ height: util * 100 + "%" }} />
                </motion.div>
              ))}
            </div>
            <em>CPU {Math.round(util * 100)}% each</em>
          </div>
          <ChevronRight className="q-arrow" />
          <div className={"q-down" + (bound ? " bound" : "")}>
            <span className="q-label">Downstream</span>
            <strong>Kubernetes API · DB · SaaS</strong>
            <em>{limit ? DOWNSTREAM + " req/s limit" : "unlimited (in this sim)"}</em>
          </div>
        </div>
        <div className="queue-side">
          <div className="q-metrics">
            <div><span>Arrivals</span><b>{arrival.toFixed(0)}/s</b></div>
            <div><span>Throughput</span><b>{throughput.toFixed(0)}/s</b></div>
            <div><span>Queue depth</span><b className={queue > 40 ? "red-text" : ""}>{fmtInt(queue)}</b></div>
            <div><span>Est. latency</span><b className={latency > 2000 ? "red-text" : ""}>{latency > 10000 ? (latency / 1000).toFixed(0) + " s" : latency > 1000 ? (latency / 1000).toFixed(1) + " s" : Math.round(latency) + " ms"}</b></div>
          </div>
          <svg className="q-spark" viewBox="0 0 120 40" preserveAspectRatio="none" aria-label="queue depth over time">
            <polyline points={history.map((v, i) => `${i * 2},${40 - (v / max) * 38}`).join(" ")} />
          </svg>
          <label className="sim-slider tool">
            <span>
              Concurrent agents <b>{agents}</b>
            </span>
            <input type="range" min={1} max={80} value={agents} onChange={(e) => setAgents(Number(e.target.value))} />
          </label>
          <div className="replica-ctl">
            <span>Replicas</span>
            <button className="subtle-button" aria-label="Remove replica" onClick={() => setReplicas((r) => Math.max(1, r - 1))}><Minus size={16} /></button>
            <b>{replicas}</b>
            <button className="subtle-button" aria-label="Add replica" onClick={() => setReplicas((r) => Math.min(8, r + 1))}><Plus size={16} /></button>
            <button className={"subtle-button" + (limit ? " on" : "")} onClick={() => setLimit((l) => !l)}>
              Downstream limit {limit ? "on" : "off"}
            </button>
          </div>
          <AnimatePresence>
            {bound && (
              <motion.p className="bound-note" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                More replicas no longer help: the backend caps throughput at {DOWNSTREAM}/s. Add backpressure and per-agent rate limits.
              </motion.p>
            )}
          </AnimatePresence>
        </div>
      </div>
      <div className="concerns">
        {["Concurrent requests", "Connection management", "CPU and memory", "Request queues", "Backpressure", "Rate limits", "Horizontal scaling", "AuthN and AuthZ"].map((c) => (
          <span key={c}>{c}</span>
        ))}
      </div>
      <p className="footnote">Simulated: {PER_REPLICA} req/s per replica, {PER_AGENT} tool calls/s per agent, stateless server. Stateful sessions or a shared database change the picture.</p>
    </>
  );
}
