# The Secret Life of an AI Agent: From Tokens to Actions

An interactive technical talk (25–30 minutes, CNCG Kolkata) and a live demo, **Agent Inspector**, that shows what one AI-agent request really does: model inference on GPUs, MCP tool calls on CPUs, Kubernetes, Prometheus and OpenTelemetry, all in one trace.

- **Deck:** 19 slides in Next.js on a fixed 1600×900 canvas. Keyboard driven, with a presenter window, speaker notes, a timer, polls, a quiz and simulators.
- **Agent Inspector** (`/inspector`): a chat panel next to a real-time execution dashboard. **Live** runs against a local kind cluster; **Replay** plays genuine recorded runs, so the hosted deck works without the cluster.
- **Demo backend** (`agent-inspector/`): a read-only Kubernetes troubleshooting agent, its MCP server (official TypeScript SDK) and its OpenTelemetry instrumentation.

```
cncg-kolkata-presentation/
├─ app/                      Next.js app: deck (/), Agent Inspector (/inspector), API (/api/inspector/*)
├─ components/               slides, presenter shell, trace waterfall, inspector UI
├─ lib/slides.ts             slide list, durations and full speaker notes with sources
├─ lib/demo-data.json        numbers and trace shown on slide 14 and in Agent Inspector (generated from recordings)
├─ agent-inspector/          agent runtime + MCP server (separate package, never deployed to Vercel)
│  ├─ src/mcp/               MCP server, read-only tools, fault injection
│  ├─ src/runtime/           agent runtime, model providers, MCP proxy, Tempo/Prometheus readers
│  └─ recordings/            genuine runs used by Replay (pinned.json = the runs quoted in the notes)
├─ k8s/                      kind config, demo workload, observability stack, RBAC, setup.sh
├─ scripts/                  recording sync and tests
├─ REFERENCES.md             every source, checked 10 Dec 2026
└─ script.md                 brief for writing the speaking script
```

## Quick start (slides and replay only)

```bash
nvm use            # Node 22 (.nvmrc)
npm install
npm run dev        # http://localhost:3000, Agent Inspector at /inspector (or press D)
```

Without the cluster, the Inspector shows **replay only** and plays the recorded runs at their measured timing (1×, 2× or 4×).

## Presenting

| Key | Action |
|---|---|
| ← → Space | previous / next slide (`?slide=N` deep-links, 0-based) |
| G | go to slide number |
| O | overview grid |
| R | replay the current slide's animation |
| F | fullscreen |
| P or N | presenter window: current and next slide, timer, structured notes, sources |
| T | start/pause the 30-minute timer |
| B | dark / white theme (dark by default) |
| D | open Agent Inspector in its own window |
| 1–4, Enter | quiz on slide 10: record the room's pick, reveal |
| ? | shortcut guide |

The presenter window stays in sync through `BroadcastChannel`. Put it on your laptop screen and the deck on the projector.

Speaker notes for every slide (in `lib/slides.ts`) contain: the concept, what to say, technical depth, how to operate the slide, a question for the audience, the transition, and sources. Planned durations add up to about 29 minutes, including a 5-minute demo.

**Agent Inspector keys:** `1`/`2` pick experiment A/B, `Enter` run, `Esc` stop, `↑`/`↓` step through the agent loop, `L`/`R` live/replay, `T` theme.

## The live demo

### Prerequisites

- Docker (Docker Desktop, OrbStack or Colima) with about 4 CPUs and 6 GB RAM
- [kind](https://kind.sigs.k8s.io/) and kubectl
- Node 22
- One model provider (see [Model configuration](#model-configuration)). No GPU is needed.

### Bring it up

```bash
cp .env.example .env.local     # optional: change the model provider and fault delay
npm run cluster:up             # kind cluster, images, manifests (k8s/setup.sh), about 3–5 minutes
npm run inspector              # agent runtime on 127.0.0.1:4200
npm run dev                    # deck + Agent Inspector
```

`cluster:up` creates the context `kind-agent-inspector`. kind makes it your **current** kubectl context. Every script here passes `--context kind-agent-inspector` explicitly, but switch back afterwards if you use other clusters (`kubectl config use-context …`). `npm run cluster:down` deletes the cluster.

| Service | URL on your laptop |
|---|---|
| MCP server (read-only) | http://127.0.0.1:18080/mcp |
| Prometheus | http://127.0.0.1:19090 |
| Grafana (anonymous viewer, dashboard "Agent Inspector") | http://127.0.0.1:13000 |
| Tempo API / OTLP HTTP | http://127.0.0.1:13200 / http://127.0.0.1:14318 |
| Agent runtime | http://127.0.0.1:4200 |

Give the load generator about 2 minutes after setup, so p95 latency and throttling have data.

### The induced problem (documented on purpose)

`checkout` (namespace `shop`) runs 2 replicas with a **100m CPU limit** and CPU-heavy request handling, while the load generator keeps 24 requests in flight. The CFS quota throttles it in nearly every period. Measured on 10 Dec 2026: checkout p95 ≈ 0.95 s, ~100% of CFS periods throttled, CPU pinned at the limit; `payments` p95 ≈ 10 ms. The expected diagnosis is "checkout is CPU-throttled by its limit". See `k8s/manifests/10-shop.yaml`.

### Experiments

| | What changes | What to look for |
|---|---|---|
| **A · Normal** | nothing | where the time goes: model requests vs MCP tools vs runtime |
| **B · Degraded MCP** | the MCP server sleeps `FAULT_DELAY_MS` (default 5000) inside `query_prometheus`. The delay is **artificial** and labelled everywhere: UI badge, `demo.injected_delay_ms` span attribute, `fault_injection.delay` span event | same model, same question, slower agent; parallel tool calls overlap the delay |

Recorded results (11 Dec 2026, three runs each, the medians are pinned): **A** 8.0 / **8.6** / 10.2 s, pinned 8.63 s (model 6.92 s, tools 1 ms on the critical path, 5 MCP calls, 7,071 input tokens); **B** 12.5 / **12.8** / 13.9 s, pinned 12.82 s (model 7.09 s, tools 5.01 s; three parallel Prometheus queries, 3 × 5 s injected). Model time ranged from 6.7 to 8.4 s across all six runs.

### What the Inspector shows

The screen follows the talk, so every concept on the slides can be pointed at in a real run:

| Column | What it is | Slides |
|---|---|---|
| **Agent loop** | the run as steps: discover → think (model request) → act (tool calls) → think → answer. `↑`/`↓` walks through them | 4, 7 |
| **Where the time went** | end to end split into model requests (API latency, not GPU time), MCP tools on the critical path, runtime and protocol | 8, 9, 10 |
| **Distributed trace** | the OpenTelemetry trace: runtime spans, MCP server spans and the Kubernetes API / Prometheus calls behind them, joined by W3C traceparent. Replays reveal the recorded spans at their real timing; live runs draw the runtime's steps as they happen and swap in the full trace from Tempo at the end | 12, 15 |
| **Step detail** | for a model request: input/cached/output tokens and how much the context grew from tool results. For a tool call: the exact JSON-RPC request (id, arguments, `_meta.traceparent`), where its milliseconds went (network, MCP server, Kubernetes API or Prometheus, artificial delay) and the result that went back to the model. For the run: the cluster metrics and A vs B | 3, 6, 11, 13 |

### How it is wired

```
 browser ──/api/inspector/run (SSE)──▶ Next.js route ──▶ agent runtime (127.0.0.1:4200)
                                                          │  root span "invoke_agent agent-inspector"
                                                          │  "chat {model}" spans with measured timing and tokens
                                          model provider ◀┤  (Claude Code CLI or an OpenAI-compatible API)
                                                          │
                                   MCP proxy (CLIENT spans, traceparent in header + params._meta)
                                                          ▼
                     inspector-mcp (kind, agent-system, Streamable HTTP, stateless)
                       SERVER spans → Kubernetes API / Prometheus CLIENT spans
                                                          ▼
                                      OTLP → Tempo ◀── Grafana ──▶ Prometheus
```

- **Totals** use interval unions, because Claude Code runs tools while the model is still streaming. modelMs is the union of model requests; toolMs is tool time not overlapped by the model (critical-path tool time); otherMs is the rest of end-to-end (CLI start, discovery, gaps). toolBusyMs is also reported.
- **Model time is API latency** measured on the client. With a hosted API you cannot see GPU time. With vLLM, its own metrics show it.
- After a run, the runtime fetches the trace back from Tempo (falling back to its in-memory spans), saves `agent-inspector/recordings/<id>.json` and streams it to the UI.

## Security model

The brief: *do not expose credentials, unrestricted Kubernetes API access or administrative operations through the public application; use read-only RBAC.*

- **Read-only RBAC.** ServiceAccount `inspector-mcp` has ClusterRole `inspector-readonly` with `get`/`list`/`watch` on pods, pods/log, events, services, deployments and replicasets. It has no secrets, no configmaps, no exec and no write verbs. The role is bound **only in namespace `shop`** by a RoleBinding. The tools also enforce a namespace allow-list (`ALLOWED_NAMESPACES=shop`).
- **No Kubernetes access from the web app.** The Next.js app never holds a kubeconfig or token. Its API route can only: read recordings from disk, report status, and (in live mode) ask the local runtime to run one of two fixed experiments. The question, tools and namespace are fixed server-side.
- **Live mode is off on public deployments.** It is enabled only under `next dev` or with `INSPECTOR_LIVE=1`, and never on Vercel. Live requests must be same-origin; `INSPECTOR_TOKEN` adds a bearer token between the route and the runtime. The runtime and MCP server bind to 127.0.0.1 (the MCP NodePort is mapped to loopback only).
- **Bounded tools.** Log tails ≤ 200 lines (≤ 25 returned), ≤ 20 Prometheus series, a fault delay of at most 15 s that can only be enabled by an env flag on the server.
- The MCP server container runs as non-root with a read-only root filesystem, all capabilities dropped and no privilege escalation.

## Model configuration

Set in `.env.local` (read by the runtime and `npm run record`):

| Variable | Default | Meaning |
|---|---|---|
| `MODEL_PROVIDER` | `claude-code` | `claude-code` or `openai` |
| `CLAUDE_MODEL` | `sonnet` | model alias for the Claude Code CLI |
| `CLAUDE_BIN` | `claude` | path to the CLI |
| `OPENAI_BASE_URL` | – | any OpenAI-compatible endpoint, e.g. `http://127.0.0.1:8000/v1` for vLLM |
| `OPENAI_API_KEY` / `OPENAI_MODEL` / `OPENAI_PROVIDER_NAME` | – | key, model id, label shown in the UI and on spans |
| `MODEL_MAX_TOKENS` / `MODEL_MAX_TURNS` | 1200 / 12 | output cap and agent-loop cap |
| `FAULT_DELAY_MS` | 5000 | Experiment B delay |
| `MCP_URL`, `PROMETHEUS_URL`, `TEMPO_URL`, `GRAFANA_URL`, `OTEL_EXPORTER_OTLP_ENDPOINT` | kind port mappings | backend locations |
| `INSPECTOR_PORT` / `INSPECTOR_TOKEN` | 4200 / – | runtime port, optional bearer token |
| `INSPECTOR_LIVE` / `INSPECTOR_RUNTIME_URL` | dev only / `http://127.0.0.1:4200` | web app: allow live runs, where the runtime is |

**Claude Code CLI (default).** It uses your logged-in `claude` CLI. The CLI owns the agent loop and connects to the runtime's MCP proxy over Streamable HTTP. The runtime starts it with `--tools ""`, `--strict-mcp-config` and `--allowedTools mcp__inspector`, so the agent can **only** use the read-only MCP tools: no shell, no file access.

**vLLM (self-hosted).** Run vLLM on any GPU box, for example `vllm serve Qwen/Qwen3-8B --enable-auto-tool-choice --tool-call-parser hermes`. Then set `MODEL_PROVIDER=openai`, `OPENAI_BASE_URL=http://<host>:8000/v1` and `OPENAI_PROVIDER_NAME=vllm`. Tool calling needs a model and parser that support it. Its Prometheus metrics (`vllm:num_requests_waiting`, `vllm:kv_cache_usage_perc`) are what slide 13 scales on.

## Recording and replay

```bash
npm run record -- normal degraded        # genuine runs into agent-inspector/recordings/
node scripts/sync-recordings.mjs         # refresh lib/demo-data.json (slide 14 and Agent Inspector)
```

`sync-recordings` uses the runs listed in `agent-inspector/recordings/pinned.json` and otherwise falls back to the newest run per experiment. **Update `pinned.json`, the demo notes in `lib/slides.ts` and `script.md` together**, because the notes quote the pinned numbers. Live runs from the Inspector are saved too. Older runs can be moved to `recordings/archive/`, which is git-ignored.

## Deploying the deck (replay-only)

```bash
npx vercel deploy          # preview
npx vercel deploy --prod
```

No environment variables are needed. The API route ships `agent-inspector/recordings/*.json` with the function (`outputFileTracingIncludes` in `next.config.ts`) and refuses live runs. `agent-inspector/` itself is never deployed.

## Tests

```bash
npm test            # deck + recordings + RBAC/security checks, then the MCP server's namespace guard tests
npm run typecheck
npm run build
```

## Conference checklist

**The day before**
- [ ] `npm run cluster:up`, wait 2 minutes, run A and B live once (this also warms images and Tempo).
- [ ] If numbers change much, re-record, update `pinned.json`, run `sync-recordings` and update the notes.
- [ ] Deploy the replay-only deck and open the hosted URL on a second device as a fallback.
- [ ] Check the presenter window, timer and theme on the venue resolution (the deck scales a 1600×900 canvas).

**One hour before**
- [ ] Laptop on power, notifications off, display mirroring decided.
- [ ] `docker` running → `kubectl --context kind-agent-inspector get pods -A` all Running.
- [ ] `npm run inspector` and `npm run dev`; open `/inspector` → the badge says *cluster connected*.
- [ ] Run Experiment A once so the first live run isn't a cold start.
- [ ] Open Grafana (dashboard "Agent Inspector") in a background tab.
- [ ] Reset the poll (it lives in `sessionStorage`; a fresh tab resets it).

**If something fails on stage:** switch the Inspector to **Replay** (`R`, then `Enter`). The recorded runs are genuine and show their recording date. Say so.
