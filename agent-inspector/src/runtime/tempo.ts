import { config } from "./config.js";
import type { SpanRow } from "./events.js";

const kinds: Record<string, string> = { SPAN_KIND_SERVER: "server", SPAN_KIND_CLIENT: "client", SPAN_KIND_INTERNAL: "internal", 2: "server", 3: "client", 1: "internal" };
const b64hex = (s: string) => (/^[0-9a-f]+$/i.test(s) && s.length >= 16 ? s.toLowerCase() : Buffer.from(s, "base64").toString("hex"));
function attrValue(v: any): unknown {
  if (!v) return undefined;
  return v.stringValue ?? (v.intValue !== undefined ? Number(v.intValue) : undefined) ?? v.doubleValue ?? v.boolValue;
}

/** Fetch the full distributed trace (runtime + MCP server spans) back from Tempo. */
export async function fetchTrace(traceId: string, runStartEpochMs: number): Promise<SpanRow[] | null> {
  try {
    const r = await fetch(config.tempoUrl + "/api/traces/" + traceId, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const body = (await r.json()) as any;
    const batches = body.batches || body.resourceSpans || body.trace?.resourceSpans || [];
    const rows: SpanRow[] = [];
    for (const b of batches) {
      const service = String(attrValue((b.resource?.attributes || []).find((a: any) => a.key === "service.name")?.value) || "");
      for (const ss of b.scopeSpans || b.instrumentationLibrarySpans || [])
        for (const s of ss.spans || []) {
          const start = Number(BigInt(s.startTimeUnixNano) / 1000n) / 1000;
          const end = Number(BigInt(s.endTimeUnixNano) / 1000n) / 1000;
          rows.push({
            spanId: b64hex(s.spanId),
            parentId: s.parentSpanId ? b64hex(s.parentSpanId) : undefined,
            name: s.name,
            service,
            kind: kinds[s.kind] || "internal",
            startMs: Math.round((start - runStartEpochMs) * 10) / 10,
            durationMs: Math.round((end - start) * 10) / 10,
            status: s.status?.code === "STATUS_CODE_ERROR" || s.status?.code === 2 ? "error" : "ok",
            attributes: Object.fromEntries((s.attributes || []).map((a: any) => [a.key, attrValue(a.value)])),
          });
        }
    }
    return rows.sort((a, b) => a.startMs - b.startMs);
  } catch {
    return null;
  }
}
