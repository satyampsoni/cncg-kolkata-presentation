/**
 * Agent Inspector runtime: runs the troubleshooting agent and streams what happens.
 *
 *   GET  /status              provider, model and which backends are reachable
 *   POST /run                 { experiment: "normal" | "degraded", codeMode?: boolean } -> text/event-stream of RunEvents
 *   POST /mcp-proxy/:runId    the MCP endpoint the agent's MCP client talks to (traced, forwarded to the MCP server)
 *   GET  /recordings          summaries of saved runs
 *   GET  /recordings/:id      one saved run
 *
 * Binds to 127.0.0.1. It never exposes the Kubernetes API: the only cluster access is through the
 * read-only MCP server. Set INSPECTOR_TOKEN to require a bearer token on /run.
 */
import http from "node:http";
import { readdir, readFile } from "node:fs/promises";
import { initTelemetry } from "../telemetry.js";
import { config, QUESTION } from "./config.js";
import type { Experiment, Recording } from "./events.js";
import { snapshot } from "./infra.js";
import { Run } from "./run.js";
import { runClaudeCode } from "./providers/claude-code.js";
import { runOpenAI } from "./providers/openai.js";

const telemetry = initTelemetry("agent-inspector-runtime");
const runs = new Map<string, Run>();
let busy = false;

async function reachable(url: string) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(1500) });
    return r.status < 500;
  } catch {
    return false;
  }
}

export async function startRun(experiment: Experiment, codeMode: boolean, onEvent?: (e: unknown) => void, signal?: AbortSignal) {
  const run = new Run(telemetry, { question: QUESTION, experiment, codeMode }, config.provider);
  runs.set(run.id, run);
  if (onEvent) run.listeners.add(onEvent);
  run.model = config.provider === "claude-code" ? "claude-" + config.claudeModel : config.openai.model;
  run.infraBefore = await snapshot();
  run.emit({
    type: "run.start",
    runId: run.id,
    traceId: run.traceId,
    question: QUESTION,
    experiment,
    codeMode,
    provider: config.provider === "claude-code" ? "Claude Code CLI (Anthropic API)" : config.openai.providerName,
    model: run.model,
    faultDelayMs: experiment === "degraded" ? config.faultDelayMs : 0,
    startedAt: new Date(run.epoch0).toISOString(),
  });
  run.emit({ type: "infra", snapshot: run.infraBefore });
  const proxyUrl = "http://127.0.0.1:" + config.port + "/mcp-proxy/" + run.id;
  try {
    const answer =
      config.provider === "claude-code" ? await runClaudeCode(run, proxyUrl, signal) : await runOpenAI(run, proxyUrl, signal);
    run.infraAfter = await snapshot();
    run.emit({ type: "infra", snapshot: run.infraAfter });
    return await run.complete(answer, config.provider === "claude-code" ? "anthropic" : config.openai.providerName);
  } catch (e) {
    run.fail((e as Error).message);
    throw e;
  } finally {
    setTimeout(() => runs.delete(run.id), 60000);
  }
}

async function body(req: http.IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}
const json = (res: http.ServerResponse, status: number, value: unknown) => {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(value));
};
const recordingsDir = new URL("../../recordings/", import.meta.url);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://x");
  try {
    const proxy = /^\/mcp-proxy\/([0-9a-f-]{36})$/.exec(url.pathname);
    if (proxy) {
      if (req.method !== "POST") return res.writeHead(405, { allow: "POST" }).end();
      const run = runs.get(proxy[1]);
      if (!run || run.done) return json(res, 404, { error: "unknown or finished run" });
      const out = await run.proxy(await body(req), req.headers);
      res.writeHead(out.status, { "content-type": out.contentType });
      return res.end(out.body);
    }
    if (url.pathname === "/status") {
      const [mcp, prometheus, tempo, grafana] = await Promise.all([
        reachable(config.mcpUrl.replace(/\/mcp$/, "/healthz")),
        reachable(config.prometheusUrl + "/-/ready"),
        reachable(config.tempoUrl + "/ready"),
        reachable(config.grafanaUrl + "/api/health"),
      ]);
      return json(res, 200, {
        live: mcp,
        busy,
        provider: config.provider,
        model: config.provider === "claude-code" ? "claude-" + config.claudeModel : config.openai.model,
        backends: { mcp, prometheus, tempo, grafana },
        grafanaUrl: config.grafanaUrl,
        faultDelayMs: config.faultDelayMs,
      });
    }
    if (url.pathname === "/recordings" && req.method === "GET") {
      const names = (await readdir(recordingsDir).catch(() => [] as string[])).filter((n) => n.endsWith(".json"));
      const list = await Promise.all(
        names.map(async (n) => {
          const r = JSON.parse(await readFile(new URL(n, recordingsDir), "utf8")) as Recording;
          return { id: r.id, recordedAt: r.recordedAt, options: r.options, model: r.model, totals: r.totals };
        }),
      );
      return json(res, 200, list.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)));
    }
    const one = /^\/recordings\/([0-9a-f-]{36})$/.exec(url.pathname);
    if (one) return json(res, 200, JSON.parse(await readFile(new URL(one[1] + ".json", recordingsDir), "utf8")));
    if (url.pathname === "/run" && req.method === "POST") {
      if (config.token && req.headers.authorization !== "Bearer " + config.token) return json(res, 401, { error: "unauthorized" });
      if (busy) return json(res, 409, { error: "A run is already in progress. One at a time keeps the measurements clean." });
      const input = JSON.parse((await body(req)) || "{}");
      const experiment: Experiment = input.experiment === "degraded" ? "degraded" : "normal";
      busy = true;
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store, no-transform", connection: "keep-alive" });
      const send = (e: unknown) => res.write("data: " + JSON.stringify(e) + "\n\n");
      const abort = new AbortController();
      res.on("close", () => abort.abort());
      try {
        const rec = await startRun(experiment, !!input.codeMode, send, abort.signal);
        send({ type: "recording", id: rec.id, spans: rec.spans, spansSource: rec.spansSource, notes: rec.notes });
      } catch {
        // run.error already streamed
      } finally {
        busy = false;
        res.end();
      }
      return;
    }
    json(res, 404, { error: "not found" });
  } catch (e) {
    if (!res.headersSent) json(res, 500, { error: (e as Error).message });
  }
});

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop()!)) {
  server.listen(config.port, "127.0.0.1", () =>
    console.log("Agent Inspector runtime on http://127.0.0.1:" + config.port + " (provider: " + config.provider + ", MCP: " + config.mcpUrl + ")"),
  );
}
export { server, telemetry };
