// Deck, recording and safety checks. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const read = (p) => readFileSync(join(root, p), "utf8");

test("20 slides, unique ids, every slide mapped to a component", () => {
  const src = read("lib/slides.ts");
  const ids = [...src.matchAll(/^\s{4}id: "([a-z-]+)"/gm)].map((m) => m[1]);
  assert.equal(ids.length, 20, "slide count");
  assert.equal(new Set(ids).size, 20, "unique ids");
  const map = read("components/slides.tsx");
  for (const id of ids) assert.match(map, new RegExp('["\']?' + id + '["\']?\\s*:'), "component for " + id);
});

test("talk length is 25 to 30 minutes and every slide has full notes", () => {
  const src = read("lib/slides.ts");
  const durations = [...src.matchAll(/^\s{4}duration: (\d+),/gm)].map((m) => Number(m[1]));
  assert.equal(durations.length, 20);
  const minutes = durations.reduce((a, b) => a + b, 0) / 60;
  assert.ok(minutes >= 25 && minutes <= 30, "total " + minutes.toFixed(1) + " min");
  for (const key of ["concept", "say", "transition"]) {
    assert.equal([...src.matchAll(new RegExp("^\\s{6}" + key + ": ", "gm"))].length, 20, key + " on every slide");
  }
});

const recDir = join(root, "agent-inspector", "recordings");
const recordings = readdirSync(recDir)
  .filter((n) => /^[0-9a-f-]{36}\.json$/.test(n))
  .map((n) => JSON.parse(readFileSync(join(recDir, n), "utf8")));

test("recordings are complete genuine runs with consistent totals", () => {
  assert.ok(recordings.length >= 3, "at least A, B and C recorded");
  for (const r of recordings) {
    const t = r.totals;
    assert.ok(t && r.answer, r.id + " completed");
    assert.ok(Math.abs(t.modelMs + t.toolMs + t.otherMs - t.e2eMs) <= 3, r.id + " model+tool+other = e2e");
    assert.equal(r.events[0].type, "run.start");
    assert.equal(r.events.at(-1).type, "run.complete");
    const tools = r.events.filter((e) => e.type === "tool.end");
    assert.equal(tools.length, t.toolCalls, r.id + " tool count");
    assert.equal(r.events.filter((e) => e.type === "model.end").length, t.modelRequests, r.id + " model requests");
  }
});

test("injected delay appears only in Experiment B and is labelled on the spans", () => {
  for (const r of recordings) {
    const injectedSpans = r.spans.filter((s) => s.attributes["demo.injected_delay_ms"] > 0);
    if (r.options.experiment === "degraded") {
      assert.ok(r.totals.injectedDelayMs > 0, r.id + " B has injected delay");
      if (r.spansSource === "tempo") assert.ok(injectedSpans.length > 0, r.id + " delay recorded on spans");
    } else {
      assert.equal(r.totals.injectedDelayMs, 0, r.id + " no delay outside B");
      assert.equal(injectedSpans.length, 0);
    }
  }
});

test("traces from Tempo join the runtime and the MCP server", () => {
  for (const r of recordings.filter((x) => x.spansSource === "tempo")) {
    const services = new Set(r.spans.map((s) => s.service));
    assert.ok(services.has("agent-inspector-runtime") && services.has("inspector-mcp-server"), r.id + " " + [...services]);
  }
});

test("lib/demo-data.json points at existing recordings", () => {
  const data = JSON.parse(read("lib/demo-data.json"));
  const ids = new Set(recordings.map((r) => r.id));
  for (const k of ["normal", "degraded", "code"]) assert.ok(data.runs[k] && ids.has(data.runs[k].id), k);
  assert.ok(ids.has(data.trace.id));
});

test("agent RBAC is read-only and scoped to namespace shop", () => {
  const y = read("k8s/manifests/30-agent-system.yaml");
  const verbs = [...y.matchAll(/verbs:\s*\[([^\]]*)\]/g)].flatMap((m) => m[1].split(",").map((v) => v.trim().replace(/"/g, "")));
  assert.ok(verbs.length > 0);
  for (const v of verbs) assert.ok(["get", "list", "watch"].includes(v), "verb " + v);
  const resources = [...y.matchAll(/resources:\s*\[([^\]]*)\]/g)].flatMap((m) => m[1].split(",").map((v) => v.trim().replace(/"/g, "")));
  assert.ok(resources.length > 0);
  for (const r of resources) assert.ok(!["secrets", "configmaps", "pods/exec", "pods/attach", "*"].includes(r), "resource " + r);
  assert.doesNotMatch(y, /kind: ClusterRoleBinding/);
  assert.match(y, /kind: RoleBinding[\s\S]*namespace: shop/);
});

test("public deployment is replay-only and live runs are same-origin", () => {
  const route = read("app/api/inspector/[...path]/route.ts");
  assert.match(route, /!process\.env\.VERCEL/);
  assert.match(route, /sameOrigin\(req\)/);
  assert.match(route, /experiment: input\.experiment === "degraded" \? "degraded" : "normal"/, "only fixed experiments are forwarded");
  assert.ok(!/KUBECONFIG|serviceaccount\/token/.test(route), "no cluster credentials in the web app");
});

test("no secrets committed", () => {
  for (const f of [".env", ".env.local"]) {
    if (existsSync(join(root, f))) assert.match(read(".gitignore"), /\.env/);
  }
});
