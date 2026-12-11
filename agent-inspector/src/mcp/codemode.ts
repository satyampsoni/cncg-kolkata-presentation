/**
 * Experiment C: programmable tool execution ("Code Mode").
 *
 * The model sends one JavaScript program. It runs here, next to the tools, and can call them
 * in loops and in parallel. Intermediate results stay in this process; only the program's
 * return value goes back to the model.
 *
 * IMPORTANT: node:vm is NOT a security boundary. It is used here only to keep the demo small.
 * The real boundaries in this demo are (1) the read-only RBAC of the pod's ServiceAccount,
 * (2) the namespace allow-list, (3) a call budget and a timeout. Production systems should use
 * a real isolate (V8 isolates, QuickJS/WebAssembly, gVisor, Firecracker microVMs).
 */
import vm from "node:vm";
import * as tools from "./tools.js";
import type { Ctx } from "./tools.js";

const CALL_BUDGET = 40;
const TIMEOUT_MS = 20000;

export const CODE_MODE_API = `interface Container { name: string; image: string; requests: Record<string,string>; limits: Record<string,string> }
interface Deployment { name: string; replicas: { desired: number; ready: number; available: number }; containers: Container[]; age?: string }
interface Pod { name: string; app?: string; phase: string; ready: boolean; restarts: number; lastTermination?: string; node?: string; qosClass?: string; containers: Container[]; age?: string }
interface Event { type: string; reason: string; object: string; message: string; count?: number; last?: string }
// Objects are flat: use pod.name, not pod.metadata.name.
interface K8s {
  listDeployments(a: { namespace: string }): Promise<Deployment[]>;
  listPods(a: { namespace: string; labelSelector?: string }): Promise<Pod[]>;
  getPodLogs(a: { namespace: string; pod: string; tailLines?: number; contains?: string }): Promise<{ pod: string; linesScanned: number; matched: number; lines: string[] }>;
  getEvents(a: { namespace: string }): Promise<Event[]>;
  queryPrometheus(a: { query: string }): Promise<{ resultType: string; series: { labels: Record<string,string>; value?: number }[]; truncated: boolean }>;
}
declare const k8s: K8s;          // read-only, namespace "shop"
declare function log(...a: unknown[]): void;`;

export async function runScript(c: Ctx, code: string, hooks: { beforePrometheus: () => Promise<void>; onCall: (name: string) => void }) {
  if (code.length > 8000) throw new tools.ToolInputError("Script too long (8,000 characters max)");
  let calls = 0;
  const logs: string[] = [];
  const wrap =
    <A,>(name: string, fn: (c: Ctx, a: A) => Promise<unknown>, before?: () => Promise<void>) =>
    async (a: A) => {
      if (++calls > CALL_BUDGET) throw new Error("Tool-call budget exhausted (" + CALL_BUDGET + ")");
      hooks.onCall(name);
      if (before) await before();
      // structuredClone keeps host objects from leaking into the script's realm
      return structuredClone(await fn(c, a));
    };
  const k8s = Object.freeze({
    listDeployments: wrap("listDeployments", tools.listDeployments),
    listPods: wrap("listPods", tools.listPods),
    getPodLogs: wrap("getPodLogs", tools.getPodLogs),
    getEvents: wrap("getEvents", tools.getEvents),
    queryPrometheus: wrap("queryPrometheus", tools.queryPrometheus, hooks.beforePrometheus),
  });
  const sandbox = vm.createContext(
    { k8s, log: (...a: unknown[]) => logs.length < 50 && logs.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")) },
    { codeGeneration: { strings: false, wasm: false } },
  );
  const program = new vm.Script("(async () => {\n" + code + "\n})()", { filename: "inspection-script.js" });
  let timer: NodeJS.Timeout | undefined;
  const result = await Promise.race([
    program.runInContext(sandbox, { timeout: 2000 }),
    new Promise((_, reject) => (timer = setTimeout(() => reject(new Error("Script timed out after " + TIMEOUT_MS / 1000 + "s")), TIMEOUT_MS))),
  ]).finally(() => clearTimeout(timer));
  let json = JSON.stringify(result ?? null);
  if (json.length > 6000) json = json.slice(0, 6000) + "…(truncated)";
  return { toolCalls: calls, logs, result: json };
}
