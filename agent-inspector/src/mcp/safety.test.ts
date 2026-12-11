import { test } from "node:test";
import assert from "node:assert/strict";
import { assertNamespace, ToolInputError } from "./backends.js";
import { runScript } from "./codemode.js";
import type { Ctx } from "./tools.js";

const noCtx = {} as Ctx;
const hooks = { beforePrometheus: async () => {}, onCall: () => {} };

test("only allow-listed namespaces are reachable", () => {
  assert.doesNotThrow(() => assertNamespace("shop"));
  for (const ns of ["kube-system", "agent-system", "default", "", "shop/../kube-system"]) {
    assert.throws(() => assertNamespace(ns), ToolInputError, ns);
  }
});

test("code mode returns only the script's value", async () => {
  const out = await runScript(noCtx, "log('hi'); return { a: 1 + 1 };", hooks);
  assert.equal(out.result, JSON.stringify({ a: 2 }));
  assert.deepEqual(out.logs, ["hi"]);
  assert.equal(out.toolCalls, 0);
});

test("code mode has no Node globals and no string code generation", async () => {
  const out = await runScript(noCtx, "return [typeof process, typeof require, typeof fetch];", hooks);
  assert.equal(out.result, JSON.stringify(["undefined", "undefined", "undefined"]));
  await assert.rejects(runScript(noCtx, "return eval('1+1');", hooks));
  await assert.rejects(runScript(noCtx, "return new Function('return 1')();", hooks));
});

test("code mode stops runaway synchronous loops", async () => {
  await assert.rejects(runScript(noCtx, "while (true) {}", hooks), /timed out/i);
});

test("code mode enforces the tool-call budget", async () => {
  const stub = { beforePrometheus: async () => {}, onCall: () => { throw new Error("stubbed"); } };
  const out = await runScript(noCtx, "let last; for (let i = 0; i < 41; i++) { try { await k8s.getEvents({ namespace: 'shop' }); } catch (e) { last = e.message; } } return last;", stub);
  assert.match(out.result, /budget exhausted/);
});

test("code mode rejects oversized scripts", async () => {
  await assert.rejects(runScript(noCtx, "//" + "x".repeat(8001), hooks), ToolInputError);
});
