/**
 * Model provider: any OpenAI-compatible Chat Completions endpoint.
 * Works with vLLM (self-hosted, GPU), OpenAI, Anthropic's OpenAI-compatible endpoint, Ollama or a gateway.
 *
 * Here the runtime owns the agent loop and is the MCP client (official SDK, Streamable HTTP), so model
 * turns are measured exactly around each HTTP request. With an external API that is still
 * "API request latency": queueing, network and the provider's GPU time together.
 * With vLLM you can additionally scrape vllm:* metrics (TTFT, queue time) to split it further.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { config, SYSTEM_PROMPT } from "../config.js";
import type { Run } from "../run.js";

export async function runOpenAI(run: Run, proxyUrl: string, signal?: AbortSignal): Promise<string> {
  const o = config.openai;
  if (!o.model) throw new Error("Set OPENAI_MODEL (and OPENAI_BASE_URL / OPENAI_API_KEY) to use the openai provider.");
  run.model = o.model;
  const client = new Client({ name: "agent-inspector-runtime", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(proxyUrl)));
  try {
    const { tools } = await client.listTools();
    const fnTools = tools.map((t) => ({
      type: "function",
      function: { name: t.name, description: t.description || "", parameters: t.inputSchema },
    }));
    const messages: any[] = [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: run.options.question },
    ];
    for (let turn = 0; turn < config.maxTurns; turn++) {
      const start = run.now();
      run.announceTurn(start);
      const res = await fetch(o.baseUrl + "/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", ...(o.apiKey ? { authorization: "Bearer " + o.apiKey } : {}) },
        body: JSON.stringify({ model: o.model, messages, tools: fnTools, max_tokens: o.maxTokens }),
        signal,
      });
      if (!res.ok) throw new Error("Model API " + res.status + ": " + (await res.text()).slice(0, 300));
      const body: any = await res.json();
      const msg = body.choices?.[0]?.message || {};
      const calls: any[] = msg.tool_calls || [];
      run.recordTurn({
        start,
        end: run.now(),
        toolCalls: calls.map((c) => c.function?.name),
        text: msg.content || undefined,
        usage: {
          inputTokens: body.usage?.prompt_tokens || 0,
          outputTokens: body.usage?.completion_tokens || 0,
          cachedInputTokens: body.usage?.prompt_tokens_details?.cached_tokens || 0,
        },
      });
      messages.push({ role: "assistant", content: msg.content ?? null, ...(calls.length ? { tool_calls: calls } : {}) });
      if (!calls.length) return String(msg.content || "").trim();
      const results = await Promise.all(
        calls.map(async (c) => {
          let args = {};
          try {
            args = JSON.parse(c.function?.arguments || "{}");
          } catch {}
          const r: any = await client.callTool({ name: c.function.name, arguments: args });
          return { role: "tool", tool_call_id: c.id, content: (r.content || []).map((x: any) => x.text ?? "").join("\n") };
        }),
      );
      messages.push(...results);
    }
    throw new Error("Stopped after " + config.maxTurns + " model turns without a final answer.");
  } finally {
    await client.close().catch(() => {});
  }
}
