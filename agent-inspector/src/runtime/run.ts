/**
 * One agent run: the event log, the timing model and the MCP proxy that every tool call goes through.
 *
 * The proxy is where the runtime observes the MCP traffic: it opens a CLIENT span per JSON-RPC request,
 * propagates W3C trace context to the MCP server (traceparent header and params._meta, as the MCP spec
 * and the OpenTelemetry MCP conventions describe), and, for Experiment B only, adds the
 * x-inspector-fault-delay-ms header that asks the server to delay query_prometheus.
 */
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { SpanKind, SpanStatusCode, type Span } from "@opentelemetry/api";
import { carrierFor, childOf, flatten, type Telemetry } from "../telemetry.js";
import { config } from "./config.js";
import type { InfraSnapshot, Recording, RunEvent, RunOptions, SpanRow, Totals, Usage } from "./events.js";
import { fetchTrace } from "./tempo.js";

type EventInput = RunEvent extends infer E ? (E extends RunEvent ? Omit<E, "t"> : never) : never;

interface Turn {
  turn: number;
  start: number;
  end: number;
  usage?: Usage;
  toolCalls: string[];
  text?: string;
  firstTokenMs?: number;
}

export class Run {
  readonly id = randomUUID();
  readonly t0 = performance.now();
  readonly epoch0 = Date.now();
  readonly events: RunEvent[] = [];
  readonly listeners = new Set<(e: RunEvent) => void>();
  readonly root: Span;
  readonly traceId: string;
  readonly notes: string[] = [];
  turns: Turn[] = [];
  private toolCalls = 0;
  private injected = 0;
  private bytesToModel = 0;
  model = "";
  infraBefore?: InfraSnapshot;
  infraAfter?: InfraSnapshot;
  done = false;

  constructor(
    readonly telemetry: Telemetry,
    readonly options: RunOptions,
    readonly provider: string,
  ) {
    this.root = telemetry.tracer.startSpan("invoke_agent agent-inspector", {
      kind: SpanKind.INTERNAL,
      attributes: {
        "gen_ai.operation.name": "invoke_agent",
        "gen_ai.agent.name": "agent-inspector",
        "gen_ai.conversation.id": this.id,
        "demo.experiment": options.experiment,
        "demo.code_mode": options.codeMode,
      },
    });
    this.traceId = this.root.spanContext().traceId;
  }

  now() {
    return Math.round((performance.now() - this.t0) * 10) / 10;
  }
  emit(e: EventInput) {
    const event = { ...e, t: this.now() } as RunEvent;
    this.events.push(event);
    for (const l of this.listeners) l(event);
  }

  // ── Model turns ────────────────────────────────────────────────────────────
  /** When the agent finished discovering tools, and when the most recent tool call returned. */
  discoveredAt?: number;
  lastToolEndAt = 0;
  private toolIntervals: [number, number][] = [];

  /** A model request with measured boundaries. Emits model.start/model.end for the UI. */
  recordTurn(t: { start: number; end: number; usage?: Usage; toolCalls: string[]; text?: string; firstTokenMs?: number }) {
    const turn: Turn = { turn: this.turns.length + 1, start: t.start, end: t.end, usage: t.usage, toolCalls: t.toolCalls, text: t.text, firstTokenMs: t.firstTokenMs };
    this.turns.push(turn);
    this.emit({ type: "model.end", turn: turn.turn, startT: t.start, durationMs: Math.round(t.end - t.start), usage: t.usage, toolCalls: t.toolCalls, text: t.text, firstTokenMs: t.firstTokenMs });
  }
  /** Live indicator only: a model request has started. */
  announceTurn(startT: number) {
    this.emit({ type: "model.start", turn: this.turns.length + 1, startT });
  }

  // ── MCP proxy ──────────────────────────────────────────────────────────────
  async proxy(body: string, headers: Record<string, string | string[] | undefined>) {
    let message: any;
    try {
      message = JSON.parse(body);
    } catch {
      return { status: 400, contentType: "text/plain", body: "invalid JSON" };
    }
    const method: string = message?.method || "unknown";
    const toolName: string | undefined = method === "tools/call" ? message.params?.name : undefined;
    const isNotification = message?.id === undefined;
    const span = this.telemetry.tracer.startSpan(
      toolName ? method + " " + toolName : method,
      {
        kind: SpanKind.CLIENT,
        attributes: {
          "mcp.method.name": method,
          "server.address": new URL(config.mcpUrl).hostname,
          "server.port": Number(new URL(config.mcpUrl).port || 80),
          "network.transport": "tcp",
          ...(toolName ? { "gen_ai.tool.name": toolName, "gen_ai.operation.name": "execute_tool" } : {}),
        },
      },
      childOf(this.root),
    );
    const carrier = carrierFor(span);
    if (message.params && typeof message.params === "object") message.params._meta = { ...(message.params._meta || {}), ...carrier };
    let callId = "";
    const startedAt = this.now();
    if (toolName) {
      callId = String(++this.toolCalls);
      this.emit({ type: "tool.start", callId, name: toolName, args: message.params?.arguments ?? {} });
    }
    const t = performance.now();
    const fault = toolName && this.options.experiment === "degraded" ? String(config.faultDelayMs) : undefined;
    try {
      const url = config.mcpUrl + (this.options.codeMode ? "?mode=code" : "");
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": String(headers["mcp-protocol-version"] || "2025-11-25"),
          ...carrier,
          ...(fault ? { "x-inspector-fault-delay-ms": fault } : {}),
        },
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(60000),
      });
      const text = await res.text();
      const ms = performance.now() - t;
      span.setAttribute("http.response.status_code", res.status);
      if (!isNotification && res.ok) {
        let reply: any = {};
        try {
          reply = JSON.parse(text);
        } catch {
          // SSE framing: take the last data line
          const data = text.split("\n").filter((l) => l.startsWith("data:")).pop();
          if (data) reply = JSON.parse(data.slice(5));
        }
        if (method === "tools/list") {
          const names = (reply.result?.tools || []).map((x: any) => x.name);
          this.discoveredAt = this.now();
          this.emit({ type: "mcp.discover", durationMs: Math.round(ms), tools: names });
        }
        if (toolName) {
          const timing = reply.result?._meta?.["inspector/timing"] || {};
          const content = JSON.stringify(reply.result?.content ?? reply.error ?? "");
          const bytes = Buffer.byteLength(content);
          this.bytesToModel += bytes;
          this.injected += timing.injectedDelayMs || 0;
          if (timing.injectedDelayMs) span.setAttribute("demo.injected_delay_ms", timing.injectedDelayMs);
          const isError = !!reply.result?.isError || !!reply.error;
          if (isError) span.setStatus({ code: SpanStatusCode.ERROR });
          const first = reply.result?.content?.[0]?.text ?? reply.error?.message ?? "";
          this.emit({
            type: "tool.end",
            callId,
            name: toolName,
            durationMs: Math.round(ms),
            serverMs: timing.serverMs,
            downstreamMs: timing.downstreamMs,
            injectedDelayMs: timing.injectedDelayMs,
            resultBytes: bytes,
            preview: String(first).slice(0, 600),
            isError,
          });
        }
      }
      return { status: res.status, contentType: res.headers.get("content-type") || "application/json", body: text };
    } catch (e) {
      span.recordException(e as Error);
      span.setStatus({ code: SpanStatusCode.ERROR });
      if (toolName)
        this.emit({ type: "tool.end", callId, name: toolName, durationMs: Math.round(performance.now() - t), resultBytes: 0, preview: String((e as Error).message), isError: true });
      return { status: 502, contentType: "application/json", body: JSON.stringify({ jsonrpc: "2.0", id: message.id, error: { code: -32000, message: "MCP server unreachable" } }) };
    } finally {
      span.end();
      if (toolName) {
        this.lastToolEndAt = this.now();
        this.toolIntervals.push([startedAt, this.lastToolEndAt]);
      }
    }
  }

  // ── Completion ─────────────────────────────────────────────────────────────
  totals(): Totals {
    const e2eMs = this.now();
    const modelI = this.turns.map((t) => [t.start, t.end] as [number, number]);
    const model = union(modelI);
    const tools = union(this.toolIntervals);
    const all = union([...modelI, ...this.toolIntervals]);
    const sum = (k: keyof Usage) => this.turns.reduce((s, t) => s + (t.usage?.[k] || 0), 0);
    return {
      e2eMs: Math.round(e2eMs),
      modelMs: Math.round(model),
      toolMs: Math.round(all - model), // tool time NOT hidden behind model generation
      toolBusyMs: Math.round(tools),
      otherMs: Math.max(0, Math.round(e2eMs - all)),
      modelRequests: this.turns.length,
      inputTokens: sum("inputTokens"),
      outputTokens: sum("outputTokens"),
      cachedInputTokens: sum("cachedInputTokens"),
      toolCalls: this.toolCalls,
      injectedDelayMs: this.injected,
      intermediateBytesToModel: this.bytesToModel,
    };
  }

  async complete(answer: string, providerName: string): Promise<Recording> {
    this.done = true;
    const totals = this.totals();
    // Model turns become "chat {model}" spans with their measured start and end times.
    for (const t of this.turns) {
      const s = this.telemetry.tracer.startSpan(
        "chat " + this.model,
        {
          kind: SpanKind.CLIENT,
          startTime: this.epoch0 + t.start,
          attributes: {
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": providerName,
            "gen_ai.request.model": this.model,
            "gen_ai.usage.input_tokens": t.usage?.inputTokens ?? 0,
            "gen_ai.usage.output_tokens": t.usage?.outputTokens ?? 0,
            "gen_ai.usage.cache_read.input_tokens": t.usage?.cachedInputTokens ?? 0,
            "demo.turn": t.turn,
            "demo.timing_source": this.provider === "claude-code" ? "Claude Code stream events (request sent -> message_stop), measured on the client" : "measured around the HTTP request",
          },
        },
        childOf(this.root),
      );
      s.end(this.epoch0 + (t.end ?? totals.e2eMs));
    }
    for (const [k, v] of Object.entries(totals)) this.root.setAttribute("demo.totals." + k, v);
    this.root.end(this.epoch0 + totals.e2eMs);
    const grafanaUrl = config.grafanaUrl + "/explore?schemaVersion=1&panes=" + encodeURIComponent(JSON.stringify({ a: { datasource: "tempo", queries: [{ refId: "A", datasource: { type: "tempo", uid: "tempo" }, queryType: "traceql", query: this.traceId }], range: { from: "now-1h", to: "now" } } })) + "&orgId=1";
    this.emit({ type: "run.complete", answer, totals, traceId: this.traceId, grafanaUrl });
    await this.telemetry.flush();
    let spans: SpanRow[] | null = null;
    for (let i = 0; i < 6 && !spans?.some((s) => s.service === "inspector-mcp-server"); i++) {
      await new Promise((ok) => setTimeout(ok, 1500));
      spans = await fetchTrace(this.traceId, this.epoch0);
    }
    const spansSource = spans?.length ? "tempo" : "runtime-only";
    if (!spans?.length) {
      this.notes.push("Tempo was not reachable; the trace contains only the runtime's own spans.");
      spans = this.telemetry.memory
        .getFinishedSpans()
        .filter((s) => s.spanContext().traceId === this.traceId)
        .map(flatten)
        .map((s) => ({ ...s, startMs: Math.round((s.startMs - this.epoch0) * 10) / 10, durationMs: Math.round(s.durationMs * 10) / 10 }));
    }
    const recording: Recording = {
      id: this.id,
      recordedAt: new Date(this.epoch0).toISOString(),
      source: "live",
      options: this.options,
      provider: this.provider,
      model: this.model,
      events: this.events,
      totals,
      answer,
      traceId: this.traceId,
      spans: spans as SpanRow[],
      spansSource,
      infraBefore: this.infraBefore,
      infraAfter: this.infraAfter,
      notes: this.notes,
    };
    const dir = new URL("../../recordings/", import.meta.url);
    await mkdir(dir, { recursive: true });
    await writeFile(new URL(this.id + ".json", dir), JSON.stringify(recording, null, 1));
    return recording;
  }

  fail(message: string) {
    this.done = true;
    this.root.setStatus({ code: SpanStatusCode.ERROR, message });
    this.root.end();
    this.emit({ type: "run.error", message });
  }
}

/** Total length covered by a set of [start, end] intervals. */
function union(intervals: [number, number][]) {
  const sorted = intervals.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let total = 0, curS = -1, curE = -1;
  for (const [s, e] of sorted) {
    if (s > curE) {
      if (curE > curS) total += curE - curS;
      curS = s;
      curE = e;
    } else curE = Math.max(curE, e);
  }
  if (curE > curS) total += curE - curS;
  return total;
}
