export type Experiment = "normal" | "degraded";

export interface RunOptions {
  question: string;
  experiment: Experiment;
  codeMode: boolean;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
}

export interface InfraSnapshot {
  at: string;
  checkoutP95Ms?: number;
  paymentsP95Ms?: number;
  checkoutRps?: number;
  checkoutThrottledPct?: number;
  checkoutCpuCores?: number;
  checkoutCpuLimitCores?: number;
  mcpServerCpuCores?: number;
}

/** Events streamed to the UI and stored in recordings. t = ms since run start. */
export type RunEvent =
  | { type: "run.start"; t: number; runId: string; traceId: string; question: string; experiment: Experiment; codeMode: boolean; provider: string; model: string; faultDelayMs: number; startedAt: string }
  | { type: "model.start"; t: number; turn: number; startT?: number }
  | { type: "model.end"; t: number; turn: number; startT: number; durationMs: number; usage?: Usage; toolCalls: string[]; text?: string; firstTokenMs?: number }
  | { type: "mcp.discover"; t: number; durationMs: number; tools: string[] }
  | { type: "tool.start"; t: number; callId: string; name: string; args: unknown }
  | {
      type: "tool.end";
      t: number;
      callId: string;
      name: string;
      durationMs: number;
      serverMs?: number;
      downstreamMs?: number;
      injectedDelayMs?: number;
      resultBytes: number;
      preview: string;
      isError: boolean;
    }
  | { type: "infra"; t: number; snapshot: InfraSnapshot }
  | { type: "run.complete"; t: number; answer: string; totals: Totals; traceId: string; grafanaUrl: string }
  | { type: "run.error"; t: number; message: string };

export interface Totals {
  e2eMs: number;
  modelMs: number;
  toolMs: number; // wall time with a tool call in flight and no model generation (critical-path tool time)
  toolBusyMs: number; // wall time with at least one tool call in flight
  otherMs: number; // runtime/CLI overhead, discovery, gaps
  modelRequests: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  toolCalls: number;
  injectedDelayMs: number;
  intermediateBytesToModel: number;
}

export interface SpanRow {
  spanId: string;
  parentId?: string;
  name: string;
  service: string;
  kind: string;
  startMs: number; // relative to run start
  durationMs: number;
  status: string;
  attributes: Record<string, unknown>;
}

export interface Recording {
  id: string;
  recordedAt: string;
  source: "live" | "recorded";
  options: RunOptions;
  provider: string;
  model: string;
  events: RunEvent[];
  totals?: Totals;
  answer?: string;
  traceId: string;
  spans: SpanRow[];
  spansSource: "tempo" | "runtime-only";
  infraBefore?: InfraSnapshot;
  infraAfter?: InfraSnapshot;
  notes: string[];
}
