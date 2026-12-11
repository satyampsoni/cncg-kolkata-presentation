/**
 * Agent Inspector MCP server.
 *
 * - Official MCP TypeScript SDK, Streamable HTTP transport, stateless mode
 *   (a fresh server per request: any replica can answer any request, which is what lets
 *   the Deployment scale horizontally behind a Service).
 * - Read-only tools only (annotations.readOnlyHint = true), backed by RBAC.
 * - Every request is a SERVER span, continued from the caller's trace context
 *   (params._meta.traceparent per the MCP spec, or the traceparent HTTP header).
 * - Prometheus metrics on /metrics: the MCP server is an infrastructure workload too.
 * - Optional fault injection for Experiment B, clearly labelled, off unless
 *   FAULT_INJECTION_ENABLED=true.
 */
import http from "node:http";
import * as z from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { SpanKind, SpanStatusCode, trace, type Span } from "@opentelemetry/api";
import { contextFrom, initTelemetry } from "../telemetry.js";
import * as tools from "./tools.js";
import { CODE_MODE_API, runScript } from "./codemode.js";
import type { Downstream } from "./backends.js";

const PORT = Number(process.env.PORT || 8080);
const FAULTS = process.env.FAULT_INJECTION_ENABLED === "true";
const MAX_FAULT_MS = 15000;
const telemetry = initTelemetry("inspector-mcp-server", {
  "k8s.pod.name": process.env.POD_NAME || "local",
  "k8s.namespace.name": process.env.POD_NAMESPACE || "local",
});
const { tracer } = telemetry;

// ── Prometheus metrics for the server itself ──────────────────────────────────
const BUCKETS = [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
const durations = new Map<string, { counts: number[]; sum: number; count: number }>();
const outcomes = new Map<string, number>();
let inflight = 0;
function record(tool: string, seconds: number, ok: boolean) {
  const h = durations.get(tool) || { counts: BUCKETS.map(() => 0), sum: 0, count: 0 };
  BUCKETS.forEach((b, i) => seconds <= b && h.counts[i]++);
  h.sum += seconds;
  h.count++;
  durations.set(tool, h);
  const k = tool + "|" + (ok ? "ok" : "error");
  outcomes.set(k, (outcomes.get(k) || 0) + 1);
}
function metricsText() {
  const out = ["# TYPE mcp_server_tool_duration_seconds histogram"];
  for (const [tool, h] of durations) {
    BUCKETS.forEach((b, i) => out.push('mcp_server_tool_duration_seconds_bucket{tool="' + tool + '",le="' + b + '"} ' + h.counts[i]));
    out.push('mcp_server_tool_duration_seconds_bucket{tool="' + tool + '",le="+Inf"} ' + h.count);
    out.push('mcp_server_tool_duration_seconds_sum{tool="' + tool + '"} ' + h.sum);
    out.push('mcp_server_tool_duration_seconds_count{tool="' + tool + '"} ' + h.count);
  }
  out.push("# TYPE mcp_server_tool_calls_total counter");
  for (const [k, v] of outcomes) {
    const [tool, outcome] = k.split("|");
    out.push('mcp_server_tool_calls_total{tool="' + tool + '",outcome="' + outcome + '"} ' + v);
  }
  out.push("# TYPE mcp_server_inflight_requests gauge", "mcp_server_inflight_requests " + inflight);
  return out.join("\n") + "\n";
}

// ── One MCP server per request (stateless Streamable HTTP) ────────────────────
interface RequestScope {
  span: Span;
  down: Downstream;
  faultDelayMs: number;
  injectedMs: number;
}

const ro = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const ns = z.string().describe('Kubernetes namespace. The demo workload runs in "shop".');

function build(scope: RequestScope, codeMode: boolean) {
  const server = new McpServer({ name: "agent-inspector", version: "1.0.0" });
  const ctx = () => ({ tracer, ctx: trace.setSpan(contextFrom({}), scope.span), down: scope.down });
  const injectFault = async () => {
    if (!scope.faultDelayMs) return;
    scope.span.addEvent("fault_injection.delay", { "demo.injected_delay_ms": scope.faultDelayMs, "demo.artificial": true });
    await new Promise((ok) => setTimeout(ok, scope.faultDelayMs));
    scope.injectedMs += scope.faultDelayMs;
  };
  const wrap = (name: string, run: () => Promise<unknown>) => async () => {
    const t0 = performance.now();
    try {
      const data = await run();
      return {
        content: [{ type: "text" as const, text: JSON.stringify(data) }],
        _meta: { "inspector/timing": timing(t0) },
      };
    } catch (e) {
      const msg = e instanceof tools.ToolInputError ? e.message : "Tool failed: " + (e as Error).message;
      scope.span.setStatus({ code: SpanStatusCode.ERROR, message: msg });
      return {
        isError: true,
        content: [{ type: "text" as const, text: msg }],
        _meta: { "inspector/timing": timing(t0) },
      };
    }
  };
  const timing = (t0: number) => ({
    serverMs: Math.round(performance.now() - t0),
    downstreamMs: Math.round(scope.down.ms),
    downstreamCalls: scope.down.calls,
    injectedDelayMs: scope.injectedMs,
  });

  if (codeMode) {
    server.registerTool(
      "run_inspection_script",
      {
        title: "Run inspection script",
        description:
          "Run a short JavaScript (async function body) next to the read-only Kubernetes and Prometheus tools. " +
          "Use it to call many tools in loops or in parallel and return only a compact summary. " +
          "Return a value with 'return'. API:\n" + CODE_MODE_API + "\n\n" + tools.METRICS_HELP,
        inputSchema: { code: z.string().describe("JavaScript async function body. Use await and return.") },
        annotations: ro,
      },
      async ({ code }) =>
        wrap("run_inspection_script", () =>
          runScript(ctx(), code, { beforePrometheus: injectFault, onCall: (n) => scope.span.addEvent("script.tool_call", { "gen_ai.tool.name": n }) }),
        )(),
    );
    return server;
  }

  server.registerTool(
    "list_deployments",
    {
      title: "List deployments",
      description: "List Deployments in a namespace with replica counts and container CPU/memory requests and limits.",
      inputSchema: { namespace: ns },
      annotations: ro,
    },
    async (a) => wrap("list_deployments", () => tools.listDeployments(ctx(), a))(),
  );
  server.registerTool(
    "list_pods",
    {
      title: "List pods",
      description: "List pods with phase, readiness, restart count, QoS class, node and container resources.",
      inputSchema: { namespace: ns, labelSelector: z.string().optional().describe("e.g. app=checkout") },
      annotations: ro,
    },
    async (a) => wrap("list_pods", () => tools.listPods(ctx(), a))(),
  );
  server.registerTool(
    "get_pod_logs",
    {
      title: "Get pod logs",
      description: "Read the most recent log lines of one pod, optionally keeping only lines that contain a substring.",
      inputSchema: {
        namespace: ns,
        pod: z.string().describe("Pod name from list_pods"),
        tailLines: z.number().int().min(1).max(200).optional().describe("Lines to scan, default 40"),
        contains: z.string().optional().describe("Case-insensitive filter, e.g. 'warn' or 'slow'"),
      },
      annotations: ro,
    },
    async (a) => wrap("get_pod_logs", () => tools.getPodLogs(ctx(), a))(),
  );
  server.registerTool(
    "get_events",
    {
      title: "Get events",
      description: "Recent Kubernetes events in a namespace (scheduling, probes, OOM kills, restarts).",
      inputSchema: { namespace: ns },
      annotations: ro,
    },
    async (a) => wrap("get_events", () => tools.getEvents(ctx(), a))(),
  );
  server.registerTool(
    "query_prometheus",
    {
      title: "Query Prometheus",
      description: "Run an instant PromQL query and return up to 20 series.\n" + tools.METRICS_HELP,
      inputSchema: { query: z.string().describe("PromQL expression") },
      annotations: { ...ro, openWorldHint: false },
    },
    async (a) =>
      wrap("query_prometheus", async () => {
        await injectFault();
        return tools.queryPrometheus(ctx(), a);
      })(),
  );
  return server;
}

async function readBody(req: http.IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://x");
    if (url.pathname === "/healthz") return res.end("ok");
    if (url.pathname === "/metrics") {
      res.writeHead(200, { "content-type": "text/plain; version=0.0.4" });
      return res.end(metricsText());
    }
    if (!url.pathname.startsWith("/mcp")) return res.writeHead(404).end();
    if (req.method !== "POST") {
      // Stateless server: no standalone SSE stream and no sessions to delete.
      res.writeHead(405, { allow: "POST" });
      return res.end();
    }
    const raw = await readBody(req);
    let message: any;
    try {
      message = JSON.parse(raw);
    } catch {
      res.writeHead(400);
      return res.end("invalid JSON");
    }
    const method: string = message?.method || "unknown";
    const toolName: string | undefined = method === "tools/call" ? message.params?.name : undefined;
    const carrier = { ...(req.headers as Record<string, string>), ...(message?.params?._meta || {}) };
    const span = tracer.startSpan(
      toolName ? method + " " + toolName : method,
      {
        kind: SpanKind.SERVER,
        attributes: {
          "mcp.method.name": method,
          "mcp.protocol.version": String(req.headers["mcp-protocol-version"] || ""),
          "network.transport": "tcp",
          "network.protocol.name": "http",
          ...(toolName ? { "gen_ai.tool.name": toolName, "gen_ai.operation.name": "execute_tool" } : {}),
          ...(message?.id !== undefined ? { "jsonrpc.request.id": String(message.id) } : {}),
        },
      },
      contextFrom(carrier),
    );
    const requested = Number(req.headers["x-inspector-fault-delay-ms"] || 0);
    const scope: RequestScope = {
      span,
      down: { ms: 0, calls: 0 },
      faultDelayMs: FAULTS && toolName ? Math.min(Math.max(requested, 0), MAX_FAULT_MS) : 0,
      injectedMs: 0,
    };
    const t0 = performance.now();
    inflight++;
    const server = build(scope, url.searchParams.get("mode") === "code" || req.headers["x-inspector-mode"] === "code");
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      inflight--;
      if (toolName) record(toolName, (performance.now() - t0) / 1000, !span.isRecording() || true);
      span.setAttribute("demo.downstream_ms", Math.round(scope.down.ms));
      if (scope.injectedMs) span.setAttribute("demo.injected_delay_ms", scope.injectedMs);
      span.end();
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, message);
    } catch (e) {
      span.recordException(e as Error);
      span.setStatus({ code: SpanStatusCode.ERROR });
      if (!res.headersSent) res.writeHead(500).end();
    }
  })
  .listen(PORT, () => {
    console.log(JSON.stringify({ msg: "agent-inspector MCP server listening", port: PORT, faultInjection: FAULTS }));
  });

for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => telemetry.flush().finally(() => process.exit(0)));
