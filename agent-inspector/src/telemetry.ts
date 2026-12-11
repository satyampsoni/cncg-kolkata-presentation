/**
 * OpenTelemetry setup shared by the MCP server and the agent runtime.
 *
 * We use the OpenTelemetry SDK directly (no auto-instrumentation) so every span
 * in the demo is created on purpose and is easy to read on stage:
 *   - GenAI semantic conventions for model calls (chat {model}, gen_ai.* attributes)
 *   - MCP semantic conventions for tool calls ({mcp.method.name} {tool}, mcp.* attributes)
 * Both conventions are in "Development" status upstream; attribute names may change.
 */
import { context, trace, propagation, type Context, type Span, type Tracer } from "@opentelemetry/api";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchSpanProcessor, InMemorySpanExporter, SimpleSpanProcessor, TracerProvider, type ReadableSpan } from "@opentelemetry/sdk-trace";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";

export interface Telemetry {
  tracer: Tracer;
  provider: TracerProvider;
  memory: InMemorySpanExporter;
  flush(): Promise<void>;
}

export function initTelemetry(serviceName: string, extra: Record<string, string> = {}): Telemetry {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT || "http://127.0.0.1:14318";
  const memory = new InMemorySpanExporter();
  const provider = new TracerProvider({
    resource: resourceFromAttributes({
      "service.name": serviceName,
      "service.namespace": "agent-inspector",
      "deployment.environment.name": process.env.DEPLOY_ENV || "demo",
      ...extra,
    }),
    spanProcessors: [
      new BatchSpanProcessor({
        exporter: new OTLPTraceExporter({ url: endpoint.replace(/\/$/, "") + "/v1/traces" }),
        scheduledDelayMillis: 500,
      }),
      // A local copy so the runtime can stream its own spans to the UI even if Tempo is down.
      new SimpleSpanProcessor({ exporter: memory }),
    ],
  });
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  trace.setGlobalTracerProvider(provider);
  return {
    tracer: provider.getTracer(serviceName, "1.0.0"),
    provider,
    memory,
    flush: () => provider.forceFlush(),
  };
}

/** W3C traceparent for a span, for HTTP headers and MCP params._meta. */
export function carrierFor(span: Span): Record<string, string> {
  const carrier: Record<string, string> = {};
  propagation.inject(trace.setSpan(context.active(), span), carrier);
  return carrier;
}

export function contextFrom(carrier: Record<string, unknown> | undefined): Context {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(carrier || {})) if (typeof v === "string") clean[k.toLowerCase()] = v;
  return propagation.extract(context.active(), clean);
}

export const childOf = (span: Span) => trace.setSpan(context.active(), span);

export interface FlatSpan {
  traceId: string;
  spanId: string;
  parentId?: string;
  name: string;
  service: string;
  kind: string;
  startMs: number; // epoch ms
  durationMs: number;
  status: "ok" | "error" | "unset";
  attributes: Record<string, string | number | boolean>;
  events?: { name: string; atMs: number; attributes?: Record<string, unknown> }[];
}

const kinds = ["internal", "server", "client", "producer", "consumer"];
export function flatten(span: ReadableSpan): FlatSpan {
  const ms = (t: [number, number]) => t[0] * 1000 + t[1] / 1e6;
  return {
    traceId: span.spanContext().traceId,
    spanId: span.spanContext().spanId,
    parentId: span.parentSpanContext?.spanId,
    name: span.name,
    service: String(span.resource.attributes["service.name"] || ""),
    kind: kinds[span.kind] || "internal",
    startMs: ms(span.startTime),
    durationMs: ms(span.duration),
    status: span.status.code === 2 ? "error" : span.status.code === 1 ? "ok" : "unset",
    attributes: span.attributes as Record<string, string | number | boolean>,
    events: span.events.map((e) => ({ name: e.name, atMs: ms(e.time), attributes: e.attributes })),
  };
}
