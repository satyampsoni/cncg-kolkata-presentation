/**
 * Agent Inspector API (same origin as the slides).
 *
 *   GET  /api/inspector/status          live availability (never exposes credentials or the cluster)
 *   GET  /api/inspector/recordings      genuine recorded runs, read from agent-inspector/recordings
 *   GET  /api/inspector/recordings/:id  one recorded run
 *   POST /api/inspector/run             live run, streamed as SSE from the local runtime
 *
 * Live mode is OFF unless INSPECTOR_LIVE=1 (or `next dev` on the presenter's laptop). The public
 * deployment is replay-only: it has no route to the runtime, the MCP server or the Kubernetes API.
 * Even in live mode the browser can only ask for one of three fixed experiments; the question,
 * tools and namespace are fixed server-side, and the runtime's MCP server is read-only by RBAC.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

const RUNTIME = process.env.INSPECTOR_RUNTIME_URL || "http://127.0.0.1:4200";
const LIVE_ENABLED =
  !process.env.VERCEL && (process.env.INSPECTOR_LIVE === "1" || (process.env.NODE_ENV === "development" && process.env.INSPECTOR_LIVE !== "0"));
const RECORDINGS = join(process.cwd(), "agent-inspector", "recordings");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "cache-control": "no-store" } });

function sameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!origin) return req.headers.get("sec-fetch-site") === "same-origin";
  return origin === req.nextUrl.origin;
}

async function runtime(path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  if (process.env.INSPECTOR_TOKEN) headers.set("authorization", "Bearer " + process.env.INSPECTOR_TOKEN);
  return fetch(RUNTIME + path, { ...init, headers, cache: "no-store" });
}

async function listRecordings() {
  const names = (await readdir(RECORDINGS).catch(() => [] as string[])).filter((n) => UUID.test(n.replace(/\.json$/, "")));
  const all = await Promise.all(
    names.map(async (n) => {
      const r = JSON.parse(await readFile(join(RECORDINGS, n), "utf8"));
      if (!r.totals) return null;
      const start = r.events?.find((e: { type: string }) => e.type === "run.start");
      return {
        id: r.id,
        recordedAt: r.recordedAt,
        options: r.options,
        model: r.model,
        provider: r.provider,
        totals: r.totals,
        faultDelayMs: start?.faultDelayMs ?? 0,
        spansSource: r.spansSource,
      };
    }),
  );
  let pinned: Record<string, string> = {};
  try {
    pinned = JSON.parse(await readFile(join(RECORDINGS, "pinned.json"), "utf8"));
  } catch {}
  const pinnedIds = new Set(Object.values(pinned));
  // Pinned runs (the ones quoted in the speaker notes) first, then newest first.
  return all
    .filter(Boolean)
    .map((r) => ({ ...r!, pinned: pinnedIds.has(r!.id) }))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.recordedAt.localeCompare(a.recordedAt));
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const path = (await ctx.params).path;
  if (path[0] === "status") {
    if (!LIVE_ENABLED) return json({ live: false, reason: "Replay-only deployment. Live runs need the local runtime and cluster." });
    try {
      const r = await runtime("/status", { signal: AbortSignal.timeout(4000) });
      const s = await r.json();
      // Only pass through what the UI needs. URLs are loopback addresses on the presenter's machine.
      return json({ live: !!s.live, busy: s.busy, provider: s.provider, model: s.model, backends: s.backends, grafanaUrl: s.grafanaUrl, faultDelayMs: s.faultDelayMs });
    } catch {
      return json({ live: false, reason: "Runtime not reachable on " + new URL(RUNTIME).host + ". Start it with: npm run inspector" });
    }
  }
  if (path[0] === "recordings" && path.length === 1) return json(await listRecordings());
  if (path[0] === "recordings" && path.length === 2) {
    if (!UUID.test(path[1])) return json({ error: "bad id" }, 400);
    try {
      return json(JSON.parse(await readFile(join(RECORDINGS, path[1] + ".json"), "utf8")));
    } catch {
      return json({ error: "not found" }, 404);
    }
  }
  return json({ error: "not found" }, 404);
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const path = (await ctx.params).path;
  if (path.join("/") !== "run") return json({ error: "not found" }, 404);
  if (!LIVE_ENABLED) return json({ error: "Live runs are disabled on this deployment. Use replay." }, 403);
  if (!sameOrigin(req)) return json({ error: "cross-origin request refused" }, 403);
  const input = await req.json().catch(() => ({}));
  const body = JSON.stringify({ experiment: input.experiment === "degraded" ? "degraded" : "normal", codeMode: input.codeMode === true });
  let upstream: Response;
  try {
    upstream = await runtime("/run", { method: "POST", body, headers: { "content-type": "application/json" }, signal: req.signal });
  } catch {
    return json({ error: "Runtime not reachable. Start it with: npm run inspector" }, 502);
  }
  if (!upstream.ok || !upstream.body) return json(await upstream.json().catch(() => ({ error: "runtime error " + upstream.status })), upstream.status);
  return new Response(upstream.body, {
    headers: { "content-type": "text/event-stream", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" },
  });
}
