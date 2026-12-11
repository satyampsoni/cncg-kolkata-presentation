/**
 * Model provider: the signed-in Claude Code CLI in headless mode (claude -p).
 *
 * Claude Code owns the agent loop and is the MCP host/client. It connects to this runtime's MCP proxy
 * over Streamable HTTP, so every tools/list and tools/call is observed and traced by the runtime.
 * Built-in tools, user settings and tool search are switched off: the model sees only our system prompt
 * and the MCP tools.
 *
 * Timing: with --include-partial-messages Claude Code forwards the API's streaming events. A model
 * request is measured from the moment it could be sent (the previous tool result arrived) to message_stop.
 * (Claude Code may forward stream events in bursts, so we do not derive time-to-first-token.) This is API request latency as seen by the
 * client (network, provider queueing and GPU time together). GPU execution time is not observable here.
 * Claude Code starts a tool as soon as its tool_use block has streamed, so tool calls can overlap the
 * end of a model request; the totals count that overlap once.
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { config, SYSTEM_PROMPT } from "../config.js";
import type { Run } from "../run.js";
import type { Usage } from "../events.js";

interface RawUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
}
const toUsage = (u: RawUsage = {}): Usage => ({
  inputTokens: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0),
  outputTokens: u.output_tokens || 0,
  cachedInputTokens: u.cache_read_input_tokens || 0,
});

export async function runClaudeCode(run: Run, proxyUrl: string, signal?: AbortSignal): Promise<string> {
  run.model = "claude-" + config.claudeModel;
  const dir = await mkdtemp(join(tmpdir(), "agent-inspector-"));
  const mcpConfig = join(dir, "mcp.json");
  await writeFile(mcpConfig, JSON.stringify({ mcpServers: { inspector: { type: "http", url: proxyUrl } } }));
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== "CLAUDECODE" && !k.startsWith("CLAUDE_CODE_")) env[k] = v;
  env.ENABLE_TOOL_SEARCH = "false";
  const child = spawn(
    config.claudeBin,
    [
      "-p", run.options.question,
      "--model", config.claudeModel,
      "--tools", "",
      "--setting-sources", "project",
      "--strict-mcp-config",
      "--mcp-config", mcpConfig,
      "--allowedTools", "mcp__inspector",
      "--system-prompt", SYSTEM_PROMPT,
      "--output-format", "stream-json",
      "--verbose",
      "--include-partial-messages",
      "--no-session-persistence",
    ],
    { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] },
  );
  const kill = () => child.kill("SIGTERM");
  signal?.addEventListener("abort", kill, { once: true });
  const limit = setTimeout(kill, 240000);
  let stderr = "";
  let lastStop = 0;
  child.stderr.on("data", (c: Buffer) => (stderr = (stderr + c.toString()).slice(-2000)));
  interface Msg {
    start: number;
    firstToken?: number;
    end?: number;
    usage: RawUsage;
    tools: string[];
    text: string;
  }
  let current: Msg | undefined;
  let messages = 0;
  let result: any;
  const finish = () => {
    if (!current) return;
    const m = current;
    current = undefined;
    run.recordTurn({
      start: m.start,
      end: m.end ?? run.now(),
      usage: toUsage(m.usage),
      toolCalls: m.tools,
      text: m.text.trim().slice(0, 400) || undefined,
    });
  };
  try {
    const exit = new Promise<number | null>((ok, fail) => {
      child.on("error", fail);
      child.on("close", ok);
    });
    for await (const text of createInterface({ input: child.stdout })) {
      let line: any;
      try {
        line = JSON.parse(text);
      } catch {
        continue;
      }
      if (line.type === "system" && line.subtype === "init" && line.model) run.model = line.model;
      if (line.type === "stream_event" && !line.parent_tool_use_id) {
        const ev = line.event || {};
        if (ev.type === "message_start") {
          finish();
          messages++;
          // The request could only be sent once the previous tool results were in.
          const start = messages === 1 ? (run.discoveredAt ?? 0) : Math.max(run.lastToolEndAt, lastStop);
          current = { start, firstToken: run.now(), usage: { ...(ev.message?.usage || {}) }, tools: [], text: "" };
          run.announceTurn(start);
          if (ev.message?.model) run.model = ev.message.model;
        }
        if (current && ev.type === "content_block_start" && ev.content_block?.type === "tool_use") current.tools.push(ev.content_block.name.replace(/^mcp__inspector__/, ""));
        if (current && ev.type === "content_block_delta" && ev.delta?.type === "text_delta" && current.text.length < 400) current.text += ev.delta.text;
        if (current && ev.type === "message_delta" && ev.usage) Object.assign(current.usage, Object.fromEntries(Object.entries(ev.usage).filter(([, v]) => typeof v === "number")));
        if (current && ev.type === "message_stop") {
          current.end = lastStop = run.now();
          finish();
        }
      }
      if (line.type === "result") result = line;
    }
    await exit;
    finish();
    if (!result) throw new Error("Claude Code ended without a result. " + (stderr.trim().split("\n").pop() || "Is the claude CLI installed and signed in?"));
    if (result.is_error || result.subtype !== "success") throw new Error("Claude Code: " + (result.result || result.subtype));
    const reported = result.usage ? toUsage(result.usage) : undefined;
    const counted = run.turns.reduce((s, t) => s + (t.usage?.outputTokens || 0), 0);
    if (reported && reported.outputTokens !== counted)
      run.notes.push("Per-request output tokens sum to " + counted + "; Claude Code's run total reports " + reported.outputTokens + ".");
    return String(result.result || "").trim();
  } finally {
    clearTimeout(limit);
    signal?.removeEventListener("abort", kill);
    if (child.exitCode === null) child.kill("SIGTERM");
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
