import { config } from "./config.js";
import type { InfraSnapshot } from "./events.js";

async function scalar(query: string): Promise<number | undefined> {
  try {
    const r = await fetch(config.prometheusUrl + "/api/v1/query?query=" + encodeURIComponent(query), { signal: AbortSignal.timeout(4000) });
    const body = (await r.json()) as any;
    const v = body?.data?.result?.[0]?.value?.[1];
    return v === undefined || v === "NaN" ? undefined : Number(v);
  } catch {
    return undefined;
  }
}
const round = (v: number | undefined, f = 1) => (v === undefined ? undefined : Math.round(v * f) / f);

/** Infrastructure context for the dashboard. Queried by the runtime, not by the agent. */
export async function snapshot(): Promise<InfraSnapshot> {
  const [p95, pay, rps, thr, cpu, limit, mcp] = await Promise.all([
    scalar('histogram_quantile(0.95, sum by (le) (rate(http_server_request_duration_seconds_bucket{service="checkout"}[1m])))'),
    scalar('histogram_quantile(0.95, sum by (le) (rate(http_server_request_duration_seconds_bucket{service="payments"}[1m])))'),
    scalar('sum(rate(http_server_request_duration_seconds_count{service="checkout"}[1m]))'),
    scalar('sum(rate(container_cpu_cfs_throttled_periods_total{namespace="shop",pod=~"checkout-.*",container="checkout"}[1m])) / sum(rate(container_cpu_cfs_periods_total{namespace="shop",pod=~"checkout-.*",container="checkout"}[1m]))'),
    scalar('sum(rate(container_cpu_usage_seconds_total{namespace="shop",pod=~"checkout-.*",container="checkout"}[1m]))'),
    scalar('sum(container_spec_cpu_quota{namespace="shop",pod=~"checkout-.*",container="checkout"} / container_spec_cpu_period{namespace="shop",pod=~"checkout-.*",container="checkout"})'),
    scalar('sum(rate(container_cpu_usage_seconds_total{namespace="agent-system",container="mcp"}[1m]))'),
  ]);
  return {
    at: new Date().toISOString(),
    checkoutP95Ms: round(p95 === undefined ? undefined : p95 * 1000),
    paymentsP95Ms: round(pay === undefined ? undefined : pay * 1000, 10),
    checkoutRps: round(rps, 10),
    checkoutThrottledPct: round(thr === undefined ? undefined : thr * 100),
    checkoutCpuCores: round(cpu, 1000),
    checkoutCpuLimitCores: round(limit, 1000),
    mcpServerCpuCores: round(mcp, 1000),
  };
}
