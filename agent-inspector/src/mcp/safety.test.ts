import test from "node:test";
import assert from "node:assert/strict";
import { trace, context } from "@opentelemetry/api";
import { assertNamespace, ToolInputError } from "./backends.js";
import * as tools from "./tools.js";

const c = { tracer: trace.getTracer("test"), ctx: context.active(), down: { ms: 0, calls: 0 } };

test("only the shop namespace is allowed", () => {
  assert.doesNotThrow(() => assertNamespace("shop"));
  for (const ns of ["kube-system", "agent-system", "default", "", "shop,kube-system"]) {
    assert.throws(() => assertNamespace(ns), ToolInputError, ns);
  }
});

test("tools reject other namespaces before touching the cluster", async () => {
  await assert.rejects(tools.listDeployments(c, { namespace: "kube-system" }), ToolInputError);
  await assert.rejects(tools.listPods(c, { namespace: "kube-system" }), ToolInputError);
  await assert.rejects(tools.getEvents(c, { namespace: "kube-system" }), ToolInputError);
  await assert.rejects(tools.getPodLogs(c, { namespace: "kube-system", pod: "x" }), ToolInputError);
  assert.equal(c.down.calls, 0);
});
