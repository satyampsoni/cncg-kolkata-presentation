"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bot, Braces, ChevronLeft, ChevronRight, FileText, Play, Server, Wrench, Boxes } from "lucide-react";
import { useStepper } from "./hooks";

const toolDefinition = `{
  "name": "list_pods",
  "title": "List pods",
  "description": "List pods with phase, readiness, restart
    count, QoS class, node and container resources.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "namespace": { "type": "string",
        "description": "Kubernetes namespace." },
      "labelSelector": { "type": "string",
        "description": "e.g. app=checkout" }
    },
    "required": ["namespace"]
  },
  "annotations": { "readOnlyHint": true }
}`;

function JsonBlock({ code, highlight = [], title = "tools/list → tools[1]" }: { code: string; highlight?: string[]; title?: string }) {
  return (
    <div className="json-block">
      <div className="json-title">{title}</div>
      <pre>
        {code.split("\n").map((line, i) => {
          const hot = highlight.some((h) => line.includes(h));
          return (
            <div key={i} className={hot ? "hot" : ""}>
              {line.split(/("[^"]*"\s*:)/g).map((t, j) =>
                /^"[^"]*"\s*:$/.test(t) ? <span key={j} className="k">{t}</span> : <span key={j}>{t}</span>,
              )}
            </div>
          );
        })}
      </pre>
    </div>
  );
}

const roles = {
  host: { title: "Host", body: "The AI application the user talks to: Claude Code, an IDE or your own agent. It runs the model loop and decides which servers to connect." },
  client: { title: "MCP client", body: "Lives inside the host. One client per server connection. Speaks JSON-RPC 2.0, discovers capabilities and forwards tool calls." },
  server: { title: "MCP server", body: "A program that exposes capabilities. Ours wraps the Kubernetes API and Prometheus with five read-only tools." },
  system: { title: "External system", body: "The thing that actually does the work: the Kubernetes API server, Prometheus or a database. MCP doesn't replace it; it reaches it." },
} as const;
type Role = keyof typeof roles;

/* Slide 5: MCP architecture + tool definition */
export function McpSlide() {
  const [role, setRole] = useState<Role | null>(null);
  const node = (r: Role, icon: React.ReactNode, sub: string, delay: number) => (
    <motion.button
      className={"mcp-role" + (role === r ? " active" : "") + (r === "system" ? " ext" : "")}
      onClick={() => setRole(role === r ? null : r)}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
    >
      {icon}
      <strong>{roles[r].title}</strong>
      <span>{sub}</span>
    </motion.button>
  );
  return (
    <>
      <p className="lede">A model only produces text. MCP is the standard way an AI application reaches real systems</p>
      <div className="mcp-layout">
        <div>
          <div className="mcp-arch">
            <div className="mcp-host-frame">
              <span className="frame-label">Host application</span>
              <div className="mcp-host-inner">
                {node("host", <Bot size={26} strokeWidth={1.5} />, "runs the agent loop", 0.1)}
                <span className="mcp-wire" />
                {node("client", <img src="/mcp-logo.svg" alt="" width={26} height={26} />, "JSON-RPC 2.0", 0.25)}
              </div>
            </div>
            <motion.span className="mcp-wire long" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ delay: 0.45, duration: 0.4 }} />
            {node("server", <Server size={26} strokeWidth={1.5} />, "inspector-mcp", 0.6)}
            <motion.span className="mcp-wire" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ delay: 0.75, duration: 0.3 }} />
            {node("system", <Boxes size={26} strokeWidth={1.5} />, "Kubernetes API", 0.85)}
          </div>
          <AnimatePresence mode="wait">
            <motion.p key={role || "none"} className="role-detail" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              {role ? (
                <>
                  <b>{roles[role].title}.</b> {roles[role].body}
                </>
              ) : (
                <>Click a box to see its role. The model never talks to the server directly: the host does.</>
              )}
            </motion.p>
          </AnimatePresence>
          <div className="three-primitives mcp-prims">
            {[
              [Wrench, "Tools", "Actions the model can request", true],
              [FileText, "Resources", "Data the app can read", false],
              [Braces, "Prompts", "Reusable templates", false],
            ].map(([Icon, title, copy, main]) => {
              const I = Icon as typeof Wrench;
              return (
                <div key={String(title)} className={main ? "main" : ""}>
                  <span>
                    <I size={22} />
                  </span>
                  <strong>{String(title)}</strong>
                  <p>{String(copy)}</p>
                </div>
              );
            })}
          </div>
        </div>
        <div className="tool-def">
          <JsonBlock code={toolDefinition} highlight={['"name"', '"description"', '"inputSchema"', "readOnlyHint"]} />
          <ul className="spec-legend">
            <li><code>name</code> what the model asks for</li>
            <li><code>description</code> how the model decides when to use it</li>
            <li><code>inputSchema</code> JSON Schema the arguments must match</li>
            <li><code>annotations</code> hints only. Enforce access with RBAC</li>
          </ul>
        </div>
      </div>
    </>
  );
}

/* Slide 6: one MCP call, hop by hop */
type Cost = "gpu" | "cpu" | "net" | "ser" | "ext";
const costLabel: Record<Cost, string> = { gpu: "GPU inference", cpu: "CPU execution", net: "Network", ser: "Serialization", ext: "External latency" };
const lanes = ["Model", "Host", "MCP client", "MCP server", "Kubernetes API"];
const steps: { lane: number; to?: number; title: string; costs: Cost[]; payload: string; dir?: "out" | "back" }[] = [
  {
    lane: 2,
    to: 3,
    title: "Discovery: tools/list",
    costs: ["ser", "net", "cpu"],
    payload: '→ {"jsonrpc":"2.0","id":1,"method":"tools/list"}\n← {"result":{"tools":[ list_deployments, list_pods,\n     get_pod_logs, get_events, query_prometheus ]}}',
    dir: "out",
  },
  {
    lane: 0,
    title: "The model selects a tool",
    costs: ["gpu"],
    payload: 'tool_use  list_pods  { "namespace": "shop",\n                       "labelSelector": "app=checkout" }',
  },
  { lane: 1, to: 2, title: "Host invokes the MCP client", costs: ["cpu"], payload: "host: route tool 'list_pods' → client for server 'inspector'", dir: "out" },
  {
    lane: 2,
    to: 3,
    title: "JSON-RPC request over Streamable HTTP",
    costs: ["ser", "net"],
    payload: 'POST /mcp   traceparent: 00-4bf9…-01\n{"jsonrpc":"2.0","id":7,"method":"tools/call",\n "params":{"name":"list_pods","arguments":{"namespace":"shop"},\n           "_meta":{"traceparent":"00-4bf9…-01"}}}',
    dir: "out",
  },
  { lane: 3, title: "Server validates and runs the handler", costs: ["cpu"], payload: "zod validate → assertNamespace('shop') → listPods()" },
  {
    lane: 3,
    to: 4,
    title: "Business operation: Kubernetes API",
    costs: ["net", "ext"],
    payload: "GET /api/v1/namespaces/shop/pods?labelSelector=app%3Dcheckout\nAuthorization: Bearer <ServiceAccount token, read-only>",
    dir: "out",
  },
  {
    lane: 3,
    to: 2,
    title: "Structured response travels back",
    costs: ["ser", "net"],
    payload: '{"jsonrpc":"2.0","id":7,"result":{"content":[{"type":"text",\n "text":"[{\\"name\\":\\"checkout-5ddb…\\",\\"phase\\":\\"Running\\",\\"restarts\\":0,\n   \\"limits\\":{\\"cpu\\":\\"100m\\"}} …]"}]}}',
    dir: "back",
  },
  { lane: 0, title: "Result becomes input tokens for the next model call", costs: ["gpu"], payload: "context += 1,050 tokens  →  next chat request (prefill grows)" },
];

export function McpCallSlide() {
  const s = useStepper(steps.length, 1500);
  const cur = steps[s.step];
  return (
    <>
      <div className="lanes">
        {lanes.map((l, i) => (
          <div key={l} className={"lane" + (cur.lane === i || cur.to === i ? " active" : "") + (i === 4 ? " ext" : i === 0 ? " gpu" : "")}>
            <span>{l}</span>
            {i === 3 && <em>a pod in your cluster</em>}
            {i === 0 && <em>on a GPU somewhere</em>}
          </div>
        ))}
        <motion.span
          className={"lane-packet" + (cur.dir === "back" ? " back" : "")}
          animate={{ left: `calc(${((cur.to ?? cur.lane) + 0.5) * 20}% - 10px)` }}
          initial={false}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>
      <div className="call-body">
        <ol className="call-steps">
          {steps.map((st, i) => (
            <li key={i} className={i === s.step ? "current" : i < s.step ? "done" : ""} onClick={() => s.setStep(i)}>
              <span>{i === 0 ? "0" : i}</span>
              {st.title}
            </li>
          ))}
        </ol>
        <div className="call-detail">
          <AnimatePresence mode="wait">
            <motion.div key={s.step} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
              <div className="cost-tags">
                {cur.costs.map((c) => (
                  <span key={c} className={"cost " + c}>{costLabel[c]}</span>
                ))}
              </div>
              <pre className="payload">{cur.payload}</pre>
            </motion.div>
          </AnimatePresence>
          <div className="call-controls">
            <button className="subtle-button" onClick={s.prev} disabled={s.step === 0} aria-label="Previous step">
              <ChevronLeft size={18} />
            </button>
            <button className="primary-button" onClick={s.next} disabled={s.step === steps.length - 1}>
              Next step <ChevronRight size={18} />
            </button>
            <button className="subtle-button" onClick={s.play}>
              <Play size={16} /> Auto play
            </button>
          </div>
          <div className="transports">
            <div>
              <b>stdio</b>
              <span>Local. The host starts the server as a child process: stdin/stdout. Developer tools on a laptop.</span>
            </div>
            <div className="on">
              <b>Streamable HTTP</b>
              <span>Remote. One HTTP endpoint (POST, optional SSE stream). Deployed, scaled and secured like any API. Used tonight.</span>
            </div>
          </div>
        </div>
      </div>
      <p className="takeaway">
        Only two of these steps use a GPU. A deployed MCP server is <b>an infrastructure workload</b> with its own CPU, memory, network and failure modes.
      </p>
    </>
  );
}
