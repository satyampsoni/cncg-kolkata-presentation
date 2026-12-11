/**
 * The read-only troubleshooting operations. Each returns compact JSON: every byte here
 * may end up in the model's context window, so results are trimmed on purpose.
 */
import type { Context, Tracer } from "@opentelemetry/api";
import { assertNamespace, kube, prometheus, ToolInputError, type Downstream } from "./backends.js";

export interface Ctx {
  tracer: Tracer;
  ctx: Context;
  down: Downstream;
}

type K8sContainer = {
  name: string;
  image: string;
  resources?: { requests?: Record<string, string>; limits?: Record<string, string> };
};
const resources = (c: K8sContainer) => ({
  name: c.name,
  image: c.image,
  requests: c.resources?.requests || {},
  limits: c.resources?.limits || {},
});
const age = (iso?: string) => {
  if (!iso) return undefined;
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  return s < 120 ? s + "s" : s < 7200 ? Math.round(s / 60) + "m" : Math.round(s / 3600) + "h";
};

export async function listDeployments(c: Ctx, a: { namespace: string }) {
  assertNamespace(a.namespace);
  const list = await kube(c.tracer, c.ctx, c.down, "/apis/apps/v1/namespaces/" + a.namespace + "/deployments");
  return list.items.map((d: any) => ({
    name: d.metadata.name,
    replicas: { desired: d.spec.replicas, ready: d.status.readyReplicas || 0, available: d.status.availableReplicas || 0 },
    containers: d.spec.template.spec.containers.map(resources),
    age: age(d.metadata.creationTimestamp),
  }));
}

export async function listPods(c: Ctx, a: { namespace: string; labelSelector?: string }) {
  assertNamespace(a.namespace);
  const q = a.labelSelector ? "?labelSelector=" + encodeURIComponent(a.labelSelector) : "";
  const list = await kube(c.tracer, c.ctx, c.down, "/api/v1/namespaces/" + a.namespace + "/pods" + q);
  return list.items.map((p: any) => {
    const statuses = p.status.containerStatuses || [];
    return {
      name: p.metadata.name,
      app: p.metadata.labels?.app,
      phase: p.status.phase,
      ready: statuses.every((s: any) => s.ready),
      restarts: statuses.reduce((n: number, s: any) => n + (s.restartCount || 0), 0),
      lastTermination: statuses.map((s: any) => s.lastState?.terminated?.reason).filter(Boolean)[0],
      node: p.spec.nodeName,
      qosClass: p.status.qosClass,
      containers: p.spec.containers.map(resources),
      age: age(p.status.startTime),
    };
  });
}

export async function getPodLogs(c: Ctx, a: { namespace: string; pod: string; tailLines?: number; contains?: string }) {
  assertNamespace(a.namespace);
  if (!/^[a-z0-9.-]+$/.test(a.pod)) throw new ToolInputError("Invalid pod name");
  const tail = Math.min(Math.max(a.tailLines || 40, 1), 200);
  const text: string = await kube(
    c.tracer,
    c.ctx,
    c.down,
    "/api/v1/namespaces/" + a.namespace + "/pods/" + a.pod + "/log?tailLines=" + tail,
    "text/plain",
  );
  let lines = text.split("\n").filter(Boolean);
  if (a.contains) lines = lines.filter((l) => l.toLowerCase().includes(a.contains!.toLowerCase()));
  const kept = lines.slice(-25).map((l) => (l.length > 400 ? l.slice(0, 400) + "…" : l));
  return { pod: a.pod, linesScanned: text.split("\n").filter(Boolean).length, matched: lines.length, lines: kept };
}

export async function getEvents(c: Ctx, a: { namespace: string }) {
  assertNamespace(a.namespace);
  const list = await kube(c.tracer, c.ctx, c.down, "/api/v1/namespaces/" + a.namespace + "/events");
  return list.items
    .sort((x: any, y: any) => String(y.lastTimestamp || y.eventTime).localeCompare(String(x.lastTimestamp || x.eventTime)))
    .slice(0, 15)
    .map((e: any) => ({
      type: e.type,
      reason: e.reason,
      object: e.involvedObject?.kind + "/" + e.involvedObject?.name,
      message: String(e.message || "").slice(0, 200),
      count: e.count,
      last: age(e.lastTimestamp || e.eventTime),
    }));
}

export async function queryPrometheus(c: Ctx, a: { query: string }) {
  if (a.query.length > 1000) throw new ToolInputError("Query too long");
  const data: any = await prometheus(c.tracer, c.ctx, c.down, a.query);
  const series = (data.result || []).slice(0, 20).map((r: any) => ({
    labels: Object.fromEntries(Object.entries(r.metric || {}).filter(([k]) => !["instance", "job", "id", "image", "name"].includes(k))),
    value: r.value ? Number(Number(r.value[1]).toPrecision(4)) : undefined,
  }));
  return { resultType: data.resultType, series, truncated: (data.result || []).length > 20 };
}

export const METRICS_HELP = [
  "Available metrics (Prometheus, scraped every 5s):",
  "- http_server_request_duration_seconds_bucket{service,route,status,namespace,pod}: request latency histogram (services: checkout, payments)",
  "- http_server_request_duration_seconds_count: request counter (use rate() for RPS)",
  "- container_cpu_usage_seconds_total{namespace,pod,container}: CPU used (cAdvisor)",
  "- container_cpu_cfs_periods_total / container_cpu_cfs_throttled_periods_total{namespace,pod,container}: CFS quota periods and throttled periods",
  "- container_spec_cpu_quota / container_spec_cpu_period: configured CPU limit (quota/period = cores)",
  "- nodejs_eventloop_delay_p99_seconds{service,pod}: Node.js event loop delay",
  'Example: histogram_quantile(0.95, sum by (le, service) (rate(http_server_request_duration_seconds_bucket{namespace="shop"}[2m])))',
].join("\n");

export { ToolInputError };
