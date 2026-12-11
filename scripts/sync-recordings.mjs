#!/usr/bin/env node
// Builds lib/demo-data.json (used by the slides) from the genuine recordings in
// agent-inspector/recordings. For each experiment it takes the most recent completed run,
// unless a run id is pinned in agent-inspector/recordings/pinned.json.
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const dir = join(process.cwd(), "agent-inspector", "recordings");
const names = (await readdir(dir)).filter((n) => /^[0-9a-f-]{36}\.json$/.test(n));
const all = (await Promise.all(names.map(async (n) => JSON.parse(await readFile(join(dir, n), "utf8"))))).filter((r) => r.totals && r.answer);
let pinned = {};
try {
  pinned = JSON.parse(await readFile(join(dir, "pinned.json"), "utf8"));
} catch {}
const key = (r) => (r.options.codeMode ? "code" : r.options.experiment);
const pick = (k) => all.find((r) => r.id === pinned[k]) || all.filter((r) => key(r) === k).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0];
const summary = (r) =>
  r && {
    id: r.id,
    recordedAt: r.recordedAt,
    model: r.model,
    provider: r.provider,
    totals: r.totals,
    faultDelayMs: r.events.find((e) => e.type === "run.start")?.faultDelayMs || 0,
    toolCalls: r.events.filter((e) => e.type === "tool.end").map((e) => ({ name: e.name, durationMs: e.durationMs, injectedDelayMs: e.injectedDelayMs || 0 })),
    modelTurns: r.events.filter((e) => e.type === "model.end").map((e) => ({ turn: e.turn, durationMs: e.durationMs, usage: e.usage })),
    answer: r.answer,
    spansSource: r.spansSource,
    infra: r.infraBefore,
  };
const runs = { normal: summary(pick("normal")), degraded: summary(pick("degraded")), code: summary(pick("code")) };
const traceRun = pick("degraded") || pick("normal");
const out = { generatedAt: new Date().toISOString(), runs, trace: traceRun ? { id: traceRun.id, experiment: key(traceRun), spans: traceRun.spans, totals: traceRun.totals } : null };
await writeFile(join(process.cwd(), "lib", "demo-data.json"), JSON.stringify(out, null, 1));
console.log("lib/demo-data.json:", Object.entries(runs).map(([k, v]) => k + "=" + (v ? v.id.slice(0, 8) + " " + v.totals.e2eMs + "ms" : "missing")).join("  "));
