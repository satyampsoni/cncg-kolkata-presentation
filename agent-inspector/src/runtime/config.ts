export const config = {
  port: Number(process.env.INSPECTOR_PORT || 4200),
  /** claude-code: the signed-in Claude Code CLI (no API key needed). openai: any OpenAI-compatible endpoint (vLLM, OpenAI, Anthropic's compatibility endpoint, a gateway). */
  provider: (process.env.MODEL_PROVIDER || "claude-code") as "claude-code" | "openai",
  claudeModel: process.env.CLAUDE_MODEL || "sonnet",
  claudeBin: process.env.CLAUDE_BIN || "claude",
  openai: {
    baseUrl: (process.env.OPENAI_BASE_URL || "http://127.0.0.1:8000/v1").replace(/\/$/, ""),
    apiKey: process.env.OPENAI_API_KEY || "",
    model: process.env.OPENAI_MODEL || "",
    /** Free text for the UI and spans, e.g. "vllm" or "openai". */
    providerName: process.env.OPENAI_PROVIDER_NAME || "openai",
    maxTokens: Number(process.env.MODEL_MAX_TOKENS || 1200),
  },
  mcpUrl: process.env.MCP_URL || "http://127.0.0.1:18080/mcp",
  prometheusUrl: process.env.PROMETHEUS_URL || "http://127.0.0.1:19090",
  tempoUrl: process.env.TEMPO_URL || "http://127.0.0.1:13200",
  grafanaUrl: process.env.GRAFANA_URL || "http://127.0.0.1:13000",
  /** Experiment B: artificial delay added to every query_prometheus call, in ms. */
  faultDelayMs: Number(process.env.FAULT_DELAY_MS || 5000),
  maxTurns: Number(process.env.MODEL_MAX_TURNS || 12),
  /** Optional bearer token required on /run when the runtime is exposed beyond localhost. */
  token: process.env.INSPECTOR_TOKEN || "",
};

export const QUESTION = "Why is my checkout service experiencing high latency?";

export const SYSTEM_PROMPT = [
  "You are Agent Inspector, a read-only Kubernetes troubleshooting agent.",
  'The application runs in the Kubernetes namespace "shop" (services: checkout, payments, loadgen).',
  "Investigate with the available tools before answering. Base every claim on evidence you retrieved; quote numbers.",
  "Be efficient: request independent lookups in parallel when you can, and stop once the evidence is conclusive (aim for at most 8 tool calls).",
  "You cannot change anything. Suggest a fix, but do not claim to have applied it.",
  "Final answer format (markdown, under 180 words):",
  "**Diagnosis:** one sentence.",
  "**Evidence:** 3-5 bullets with the numbers you observed and which tool they came from.",
  "**Suggested fix:** 1-2 bullets.",
].join("\n");
