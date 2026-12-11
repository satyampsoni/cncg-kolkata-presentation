"use client";
import { useMemo, useState } from "react";
import { motion } from "framer-motion";

export interface SpanRow {
  spanId: string;
  parentId?: string;
  name: string;
  service: string;
  kind: string;
  startMs: number;
  durationMs: number;
  status: string;
  attributes: Record<string, unknown>;
}

export function spanClass(s: SpanRow) {
  if (s.name.startsWith("invoke_agent")) return "root";
  if (s.name.startsWith("chat ")) return "gpu";
  if (s.name.startsWith("tools/call")) return s.service.includes("mcp-server") ? "cpu server" : "cpu";
  if (s.name.startsWith("GET /api/v1/query")) return "ext prom";
  if (s.name.startsWith("GET ")) return "ext";
  return "proto";
}

/** Depth-first order with depth, so children sit under their parents. */
export function orderSpans(spans: SpanRow[]) {
  const byParent = new Map<string | undefined, SpanRow[]>();
  const ids = new Set(spans.map((s) => s.spanId));
  for (const s of spans) {
    const p = s.parentId && ids.has(s.parentId) ? s.parentId : undefined;
    byParent.set(p, [...(byParent.get(p) || []), s]);
  }
  const out: { span: SpanRow; depth: number }[] = [];
  const walk = (p: string | undefined, depth: number) => {
    for (const s of (byParent.get(p) || []).sort((a, b) => a.startMs - b.startMs)) {
      out.push({ span: s, depth });
      walk(s.spanId, depth + 1);
    }
  };
  walk(undefined, 0);
  return out;
}

/** Spans that determined the end-to-end time: walk back from the end of each parent. */
export function criticalPath(spans: SpanRow[]) {
  const children = new Map<string, SpanRow[]>();
  for (const s of spans) if (s.parentId) children.set(s.parentId, [...(children.get(s.parentId) || []), s]);
  const crit = new Set<string>();
  const visit = (s: SpanRow) => {
    crit.add(s.spanId);
    let t = s.startMs + s.durationMs + 1;
    const kids = (children.get(s.spanId) || []).filter((k) => !k.name.startsWith("notifications/"));
    for (;;) {
      const cand = kids.filter((k) => k.startMs + k.durationMs <= t + 1 && !crit.has(k.spanId)).sort((a, b) => b.startMs + b.durationMs - (a.startMs + a.durationMs))[0];
      if (!cand || cand.startMs + cand.durationMs < s.startMs) break;
      visit(cand);
      t = cand.startMs;
      if (t <= s.startMs + 1) break;
    }
  };
  const root = spans.find((s) => !s.parentId || !spans.some((p) => p.spanId === s.parentId));
  if (root) visit(root);
  return crit;
}

export function TraceWaterfall({
  spans,
  animate = true,
  maxRows = 40,
  compact = false,
  showCritical: controlled,
}: {
  spans: SpanRow[];
  animate?: boolean;
  maxRows?: number;
  compact?: boolean;
  showCritical?: boolean;
}) {
  const [sel, setSel] = useState<SpanRow | null>(null);
  const [critOn, setCritOn] = useState(false);
  const showCrit = controlled ?? critOn;
  const rows = useMemo(() => orderSpans(spans).filter((r) => !r.span.name.startsWith("notifications/")), [spans]);
  const crit = useMemo(() => criticalPath(spans), [spans]);
  const end = Math.max(1, ...spans.map((s) => s.startMs + s.durationMs));
  const shown = rows.slice(0, maxRows);
  return (
    <div className={"trace-wf" + (compact ? " compact" : "")}>
      <div className="wf-head">
        <span>Span</span>
        <span>
          0 ms
          <em>{(end / 1000).toFixed(2)} s</em>
        </span>
        {controlled === undefined && (
          <button className={"wf-crit" + (critOn ? " on" : "")} onClick={() => setCritOn((c) => !c)}>
            Critical path
          </button>
        )}
      </div>
      <div className="wf-rows">
        {shown.map(({ span: s, depth }, i) => {
          const cls = spanClass(s);
          const injected = Number(s.attributes["demo.injected_delay_ms"] || 0);
          const isCrit = crit.has(s.spanId);
          return (
            <motion.button
              key={s.spanId}
              className={"wf-row" + (sel?.spanId === s.spanId ? " sel" : "") + (showCrit && !isCrit ? " dim" : "")}
              onClick={() => setSel(sel?.spanId === s.spanId ? null : s)}
              initial={animate ? { opacity: 0 } : false}
              animate={{ opacity: 1 }}
              transition={{ delay: animate ? Math.min(3.2, (s.startMs / end) * 3) : 0, duration: 0.25 }}
            >
              <span className="wf-name" style={{ paddingLeft: depth * 14 }}>
                <i className={"wf-dot " + cls} />
                <span className="svc">{s.service.replace("agent-inspector-", "").replace("inspector-", "")}</span>
                {s.name}
              </span>
              <span className="wf-track">
                <motion.span
                  className={"wf-bar " + cls + (showCrit && isCrit ? " crit" : "")}
                  style={{ left: (s.startMs / end) * 100 + "%" }}
                  initial={animate ? { width: 0 } : false}
                  animate={{ width: Math.max(0.25, (s.durationMs / end) * 100) + "%" }}
                  transition={{ delay: animate ? Math.min(3.2, (s.startMs / end) * 3) : 0, duration: 0.35 }}
                >
                  {injected > 0 && <i className="wf-injected" style={{ width: Math.min(100, (injected / s.durationMs) * 100) + "%" }} />}
                </motion.span>
                <em className="wf-dur" style={{ left: Math.min(92, ((s.startMs + s.durationMs) / end) * 100 + 0.5) + "%" }}>
                  {s.durationMs >= 1000 ? (s.durationMs / 1000).toFixed(2) + " s" : Math.round(s.durationMs) + " ms"}
                </em>
              </span>
            </motion.button>
          );
        })}
        {rows.length > shown.length && <div className="wf-more">+ {rows.length - shown.length} more spans</div>}
      </div>
      {sel && (
        <div className="wf-attrs">
          <strong>{sel.name}</strong>
          <span>
            {sel.service} · {sel.kind} · {sel.durationMs.toFixed(1)} ms
          </span>
          <dl>
            {Object.entries(sel.attributes)
              .filter(([k]) => !k.startsWith("demo.totals"))
              .slice(0, 12)
              .map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{String(v)}</dd>
                </div>
              ))}
          </dl>
        </div>
      )}
    </div>
  );
}
