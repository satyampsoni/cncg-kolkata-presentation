/**
 * Read-only access to the Kubernetes API and Prometheus.
 *
 * In the cluster the server uses its ServiceAccount token. RBAC (k8s/manifests/30-agent-system.yaml)
 * only grants get/list/watch on a few resources in the "shop" namespace, so even a confused or
 * prompt-injected model cannot change anything. ALLOWED_NAMESPACES is a second, local guard.
 */
import { readFileSync } from "node:fs";
import { SpanKind, SpanStatusCode, type Context, type Tracer } from "@opentelemetry/api";

const SA = "/var/run/secrets/kubernetes.io/serviceaccount";
const apiServer =
  process.env.KUBE_API_URL ||
  (process.env.KUBERNETES_SERVICE_HOST
    ? "https://" + process.env.KUBERNETES_SERVICE_HOST + ":" + (process.env.KUBERNETES_SERVICE_PORT || "443")
    : "");
function token() {
  if (process.env.KUBE_TOKEN) return process.env.KUBE_TOKEN;
  try {
    return readFileSync(SA + "/token", "utf8").trim();
  } catch {
    return "";
  }
}
export const PROMETHEUS_URL = process.env.PROMETHEUS_URL || "http://127.0.0.1:19090";
export const ALLOWED_NAMESPACES = (process.env.ALLOWED_NAMESPACES || "shop").split(",").map((s) => s.trim()).filter(Boolean);

export class ToolInputError extends Error {}
export function assertNamespace(ns: string) {
  if (!ALLOWED_NAMESPACES.includes(ns))
    throw new ToolInputError("Namespace '" + ns + "' is not allowed. Allowed: " + ALLOWED_NAMESPACES.join(", "));
}

/** Time spent in downstream systems during the current tool call (for the timing breakdown). */
export interface Downstream {
  ms: number;
  calls: number;
}

async function traced<T>(
  tracer: Tracer,
  ctx: Context,
  name: string,
  attrs: Record<string, string | number>,
  down: Downstream,
  run: () => Promise<T>,
): Promise<T> {
  const span = tracer.startSpan(name, { kind: SpanKind.CLIENT, attributes: attrs }, ctx);
  const t0 = performance.now();
  try {
    return await run();
  } catch (e) {
    span.recordException(e as Error);
    span.setStatus({ code: SpanStatusCode.ERROR, message: String((e as Error).message) });
    throw e;
  } finally {
    down.ms += performance.now() - t0;
    down.calls++;
    span.end();
  }
}

export async function kube(tracer: Tracer, ctx: Context, down: Downstream, path: string, accept = "application/json") {
  if (!apiServer) throw new Error("Kubernetes API is not configured (run in-cluster or set KUBE_API_URL and KUBE_TOKEN).");
  const route = path.split("?")[0];
  return traced(
    tracer,
    ctx,
    "GET " + route.replace(/\/namespaces\/[^/]+/, "/namespaces/{ns}").replace(/\/pods\/[^/]+\/log/, "/pods/{pod}/log"),
    {
      "http.request.method": "GET",
      "url.path": route,
      "server.address": new URL(apiServer).hostname,
      "peer.service": "kubernetes-api",
    },
    down,
    async () => {
      const res = await fetch(apiServer + path, {
        headers: { authorization: "Bearer " + token(), accept },
        signal: AbortSignal.timeout(10000),
      });
      const body = await res.text();
      if (!res.ok) throw new Error("Kubernetes API " + res.status + ": " + body.slice(0, 200));
      return accept === "application/json" ? JSON.parse(body) : body;
    },
  );
}

export async function prometheus(tracer: Tracer, ctx: Context, down: Downstream, query: string) {
  return traced(
    tracer,
    ctx,
    "GET /api/v1/query",
    {
      "http.request.method": "GET",
      "server.address": new URL(PROMETHEUS_URL).hostname,
      "peer.service": "prometheus",
      "db.system.name": "prometheus",
      "db.query.text": query.slice(0, 500),
    },
    down,
    async () => {
      const res = await fetch(PROMETHEUS_URL + "/api/v1/query?query=" + encodeURIComponent(query), {
        signal: AbortSignal.timeout(10000),
      });
      const body = (await res.json()) as { status: string; error?: string; data?: { resultType: string; result: unknown[] } };
      if (body.status !== "success") throw new ToolInputError("PromQL error: " + (body.error || res.status));
      return body.data!;
    },
  );
}
