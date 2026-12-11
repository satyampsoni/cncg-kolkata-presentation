// One zero-dependency Node.js program that plays three roles in the "shop"
// namespace: the checkout service, the payments service and a load generator.
//
//   ROLE=checkout  CPU-bound request handler (pricing + fraud scoring), calls payments
//   ROLE=payments  light handler, healthy on purpose
//   ROLE=loadgen   closed-loop load: CONCURRENCY workers calling checkout forever
//
// The performance problem is induced by the Kubernetes manifest, not by this code:
// checkout gets a CPU limit (150m) far below what the load needs, so the
// container is throttled by the Linux CFS quota and requests wait for CPU time.
import http from "node:http";
import crypto from "node:crypto";
import { monitorEventLoopDelay } from "node:perf_hooks";

const ROLE = process.env.ROLE || "checkout";
const PORT = Number(process.env.PORT || 8080);
const SERVICE = process.env.SERVICE_NAME || ROLE;
const POD = process.env.POD_NAME || "local";
const log = (level, msg, extra = {}) =>
  process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), level, service: SERVICE, pod: POD, msg, ...extra }) + "\n");

// ── Minimal Prometheus registry ───────────────────────────────────────────────
const BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
const hist = new Map(); // key -> { labels, counts[], sum, count }
const counters = new Map();
function observe(route, status, seconds) {
  const key = route + "|" + status;
  let h = hist.get(key);
  if (!h) hist.set(key, (h = { labels: { route, status: String(status) }, counts: BUCKETS.map(() => 0), sum: 0, count: 0 }));
  BUCKETS.forEach((b, i) => { if (seconds <= b) h.counts[i]++; });
  h.sum += seconds;
  h.count++;
}
function inc(name, labels, by = 1) {
  const key = name + JSON.stringify(labels);
  const c = counters.get(key) || { name, labels, value: 0 };
  c.value += by;
  counters.set(key, c);
}
const lag = monitorEventLoopDelay({ resolution: 10 });
lag.enable();
const fmt = (labels) => Object.entries({ service: SERVICE, ...labels }).map(([k, v]) => k + '="' + v + '"').join(",");
function metrics() {
  const out = [
    "# HELP http_server_request_duration_seconds Duration of HTTP server requests.",
    "# TYPE http_server_request_duration_seconds histogram",
  ];
  for (const h of hist.values()) {
    BUCKETS.forEach((b, i) => out.push("http_server_request_duration_seconds_bucket{" + fmt({ ...h.labels, le: String(b) }) + "} " + h.counts[i]));
    out.push("http_server_request_duration_seconds_bucket{" + fmt({ ...h.labels, le: "+Inf" }) + "} " + h.count);
    out.push("http_server_request_duration_seconds_sum{" + fmt(h.labels) + "} " + h.sum);
    out.push("http_server_request_duration_seconds_count{" + fmt(h.labels) + "} " + h.count);
  }
  out.push("# HELP nodejs_eventloop_delay_p99_seconds Event loop delay, p99 over the last scrape interval.");
  out.push("# TYPE nodejs_eventloop_delay_p99_seconds gauge");
  out.push("nodejs_eventloop_delay_p99_seconds{" + fmt({}) + "} " + lag.percentile(99) / 1e9);
  lag.reset();
  for (const c of counters.values()) {
    out.push("# TYPE " + c.name + " counter");
    out.push(c.name + "{" + fmt(c.labels) + "} " + c.value);
  }
  return out.join("\n") + "\n";
}

// ── Work ──────────────────────────────────────────────────────────────────────
// A fixed amount of CPU per request: pricing rules and a fraud score.
const CPU_ITERATIONS = Number(process.env.CPU_ITERATIONS || 12000);
const burn = (n) => crypto.pbkdf2Sync("cart-" + Math.random(), "salt", n, 32, "sha256");

async function handleCheckout() {
  const cpu0 = process.cpuUsage();
  burn(CPU_ITERATIONS); // pricing + fraud scoring
  const cpuMs = (process.cpuUsage(cpu0).user + process.cpuUsage(cpu0).system) / 1000;
  const p0 = performance.now();
  const res = await fetch(process.env.PAYMENTS_URL || "http://payments:8080/authorize", { method: "POST" });
  await res.text();
  return { cpuMs, paymentsMs: performance.now() - p0, ok: res.ok };
}

if (ROLE === "loadgen") {
  const target = process.env.TARGET_URL || "http://checkout:8080/checkout";
  const workers = Number(process.env.CONCURRENCY || 10);
  const think = Number(process.env.THINK_MS || 50);
  let done = 0, failed = 0;
  setInterval(() => { log("info", "load report", { completed_last_30s: done, failed_last_30s: failed, concurrency: workers }); done = 0; failed = 0; }, 30000);
  const loop = async () => {
    for (;;) {
      try {
        const r = await fetch(target, { method: "POST", signal: AbortSignal.timeout(15000) });
        await r.text();
        r.ok ? done++ : failed++;
      } catch { failed++; }
      await new Promise((ok) => setTimeout(ok, think));
    }
  };
  log("info", "load generator started", { target, concurrency: workers, think_ms: think });
  for (let i = 0; i < workers; i++) loop();
} else {
  http
    .createServer(async (req, res) => {
      const t0 = performance.now();
      const url = new URL(req.url || "/", "http://x");
      if (url.pathname === "/metrics") {
        res.writeHead(200, { "content-type": "text/plain; version=0.0.4" });
        return res.end(metrics());
      }
      if (url.pathname === "/healthz") return res.end("ok");
      try {
        if (ROLE === "payments" && url.pathname === "/authorize") {
          burn(300);
          await new Promise((ok) => setTimeout(ok, 3 + Math.random() * 4)); // card network
          res.writeHead(200, { "content-type": "application/json" });
          res.end('{"authorized":true}');
          observe("/authorize", 200, (performance.now() - t0) / 1000);
          return;
        }
        if (ROLE === "checkout" && url.pathname === "/checkout") {
          const r = await handleCheckout();
          const ms = performance.now() - t0;
          observe("/checkout", 200, ms / 1000);
          inc("checkout_orders_total", { outcome: "ok" });
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
          if (ms > 750)
            log("warn", "slow checkout request", {
              duration_ms: Math.round(ms),
              handler_cpu_ms: Math.round(r.cpuMs),
              payments_ms: Math.round(r.paymentsMs),
              unaccounted_wait_ms: Math.round(ms - r.cpuMs - r.paymentsMs),
            });
          return;
        }
        res.writeHead(404).end();
      } catch (e) {
        observe(url.pathname, 500, (performance.now() - t0) / 1000);
        log("error", "request failed", { path: url.pathname, error: String(e && e.message || e) });
        res.writeHead(500).end();
      }
    })
    .listen(PORT, () => log("info", SERVICE + " listening", { port: PORT, cpu_iterations: ROLE === "checkout" ? CPU_ITERATIONS : undefined }));
}
