# References

Every claim in the deck is either sourced below, measured in the demo, or labelled **illustrative** on the slide. Sources were checked on **10 December 2026** against official specs, project documentation, GitHub, the arXiv API and publisher pages. Per-slide sources also appear in the speaker notes in the presenter window (press **P** or **N**).

Maturity labels used on slide 18: **Production** (available in projects today), **Emerging** (early releases, evolving standards), **Research** (papers and prototypes) and **Future** (architectural possibility).

## Measured in this repository

| What | Where | Notes |
|---|---|---|
| Experiment A/B totals (slides 15, 16, Agent Inspector) | `agent-inspector/recordings/*.json`, pinned in `recordings/pinned.json` | Genuine runs on 11 Dec 2026, three per experiment, medians pinned: kind cluster, Claude Sonnet via the Claude Code CLI. Model time is client-measured **API latency**, not GPU time. |
| Token growth between model requests (slide 11) | the pinned run A | Input, cache-read and output tokens per request as reported by the API. |
| Trace on slide 15 | same recording (Experiment B) | Spans fetched back from Tempo. The 5 s delay is **artificial**, injected by the MCP server and recorded as `demo.injected_delay_ms`. |
| Checkout latency and throttling | Prometheus in the demo cluster | Induced on purpose: 100m CPU limit, `k8s/manifests/10-shop.yaml`. Measured checkout p95 ≈ 0.95 s with ~100% of CFS periods throttled; payments p95 ≈ 10 ms. |

Illustrative (not measured) values: token IDs (slide 3), the GPU/CPU timeline proportions (slide 8), the latency simulator (slide 9), the Amdahl example (slide 10), and the capacities in slides 13 and 14. Each is labelled on its slide.

## Model Context Protocol (slides 5, 6, 15, 19)

- MCP specification versioning. The current revision is 2026-07-28. https://modelcontextprotocol.io/specification/versioning
- Architecture: host, client and server roles. https://modelcontextprotocol.io/specification/2026-07-28/architecture
- Tools: `tools/list`, `tools/call`, `inputSchema` and annotations, where annotations are hints rather than security controls. https://modelcontextprotocol.io/specification/2026-07-28/server/tools
- Base protocol: JSON-RPC 2.0, `_meta`, and the trace-context keys in `params._meta`. https://modelcontextprotocol.io/specification/2026-07-28/basic
- Transports: stdio and Streamable HTTP. https://modelcontextprotocol.io/specification/2026-07-28/basic/transports and https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
- 2026-07-28 changelog: stateless protocol, no `initialize` handshake, no `Mcp-Session-Id`. https://modelcontextprotocol.io/specification/2026-07-28/changelog
- Schema. https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/schema/2026-07-28/schema.ts
- Introducing MCP (Anthropic, 25 Nov 2024). https://www.anthropic.com/news/model-context-protocol
- TypeScript SDK used in the demo: `@modelcontextprotocol/sdk` 1.32.2 (implements protocol 2025-11-25). https://github.com/modelcontextprotocol/typescript-sdk

## Foundations and project status (slides 18, 19)

- Linux Foundation forms the Agentic AI Foundation (9 Dec 2025), with MCP, goose and AGENTS.md as founding projects. https://www.linuxfoundation.org/press/linux-foundation-announces-the-formation-of-the-agentic-ai-foundation
- AAIF projects. https://aaif.io/projects/
- OpenTelemetry graduates in CNCF (21 May 2026). https://www.cncf.io/announcements/2026/05/21/cloud-native-computing-foundation-announces-opentelemetrys-graduation-solidifying-status-as-the-de-facto-observability-standard/ and https://opentelemetry.io/blog/2026/otel-graduates/
- CNCF landscape (project maturity data). https://raw.githubusercontent.com/cncf/landscape/master/landscape.yml
- llm-d: CNCF Sandbox (accepted Mar 2026), v1.0.0 on 20 Oct 2026. https://www.cncf.io/projects/llm-d/, https://www.cncf.io/blog/2026/03/24/welcome-llm-d-to-the-cncf-evolving-kubernetes-into-sota-ai-infrastructure/, https://github.com/llm-d/llm-d and https://llm-d.ai/
- KServe: CNCF Incubating. https://www.cncf.io/projects/kserve/
- kagent: CNCF Sandbox. https://www.cncf.io/projects/kagent/
- vLLM joins the PyTorch Foundation. https://pytorch.org/blog/pytorch-foundation-welcomes-vllm/
- Gateway API Inference Extension (kubernetes-sigs; InferencePool v1). https://github.com/kubernetes-sigs/gateway-api-inference-extension and https://gateway-api-inference-extension.sigs.k8s.io/

## OpenTelemetry (slides 15, 18)

- GenAI semantic conventions (Development status). https://opentelemetry.io/docs/specs/semconv/gen-ai/
- New home of the GenAI conventions. https://github.com/open-telemetry/semantic-conventions-genai
- Client inference spans (`chat {model}`, `gen_ai.usage.*`). https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/client-inference.md
- Tool execution spans. https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/execute-tool.md
- MCP conventions (`mcp.method.name`, span name `{method} {tool}`). https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/mcp.md
- GenAI metrics. https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/gen-ai-metrics.md
- Changelogs. https://github.com/open-telemetry/semantic-conventions-genai/blob/main/CHANGELOG.md and https://github.com/open-telemetry/semantic-conventions/blob/main/CHANGELOG.md

## Kubernetes (slides 13, 14, demo)

- Resource requests and limits, and CPU throttling. https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/
- CFS bandwidth control (kernel documentation). https://docs.kernel.org/scheduler/sched-bwc.html
- Horizontal Pod Autoscaler, including custom and external metrics. https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/
- Scheduling GPUs, where GPUs are extended resources and the request must equal the limit. https://kubernetes.io/docs/tasks/manage-gpus/scheduling-gpus/
- Device plugins. https://kubernetes.io/docs/concepts/extend-kubernetes/compute-storage-net/device-plugins/
- Dynamic Resource Allocation. https://kubernetes.io/docs/concepts/scheduling-eviction/dynamic-resource-allocation/ and https://kubernetes.io/blog/2025/09/01/kubernetes-v1-34-dra-updates/

## Inference and vLLM (slides 3, 13, 18)

- vLLM metrics, such as `vllm:num_requests_waiting` and `vllm:kv_cache_usage_perc`. https://docs.vllm.ai/en/latest/usage/metrics/ and https://docs.vllm.ai/en/latest/design/metrics/
- Automatic prefix caching. https://docs.vllm.ai/en/latest/features/automatic_prefix_caching/
- KV offloading. https://docs.vllm.ai/en/latest/features/kv_offloading_usage/
- Disaggregated prefill, which vLLM marks as experimental. https://docs.vllm.ai/en/latest/features/disagg_prefill/
- LMCache. https://github.com/LMCache/LMCache and https://docs.vllm.ai/en/latest/examples/disaggregated/lmcache/
- NVIDIA Dynamo. https://github.com/ai-dynamo/dynamo

## Research papers (slide 18; status: Research)

| Paper | Venue | Link |
|---|---|---|
| Kwon et al., *Efficient Memory Management for Large Language Model Serving with PagedAttention* | SOSP 2023 | https://arxiv.org/abs/2309.06180 |
| Raj et al., *Towards Understanding, Analyzing, and Optimizing Agentic AI Execution: A CPU-Centric Perspective* | arXiv 2511.00739 (venue not verified) | https://arxiv.org/abs/2511.00739 |
| Li et al., *Continuum: Efficient and Robust Multi-Turn LLM Agent Scheduling with KV Cache Time-to-Live* | arXiv 2511.02230 (venue not verified) | https://arxiv.org/abs/2511.02230 |
| Pan et al., *KVFlow: Efficient Prefix Caching for Accelerating LLM-Based Multi-Agent Workflows* | arXiv 2507.07400 (venue not verified) | https://arxiv.org/abs/2507.07400 |
| Abhyankar et al., *InferCept: Efficient Intercept Support for Augmented Large Language Model Inference*. Recomputation after tool interceptions costs 37–40% of model forwarding time. | ICML 2024 | https://arxiv.org/abs/2402.01869 and https://proceedings.mlr.press/v235/abhyankar24a.html |
| Luo et al., *Autellix: An Efficient Serving Engine for LLM Agents as General Programs* | arXiv 2502.13965 (venue not verified) | https://arxiv.org/abs/2502.13965 |
| Lin et al., *Parrot: Efficient Serving of LLM-based Applications with Semantic Variable* | OSDI 2024 | https://www.usenix.org/conference/osdi24/presentation/lin-chaofan |
| Patel et al., *Splitwise: Efficient generative LLM inference using phase splitting* | ISCA 2024 | https://arxiv.org/abs/2311.18677 and https://doi.org/10.1109/ISCA59077.2024.00019 |
| Zhong et al., *DistServe: Disaggregating Prefill and Decoding for Goodput-optimized Large Language Model Serving* | OSDI 2024 | https://arxiv.org/abs/2401.09670 |

## Context and prompt caching (slide 11)

- Anthropic, prompt caching: `total_input_tokens = cache_read_input_tokens + cache_creation_input_tokens + input_tokens`; cache hits are billed at a fraction of the base input price. https://platform.claude.com/docs/en/build-with-claude/prompt-caching
- MCP specification, tools: tool results are returned to the client, which passes them to the model. https://modelcontextprotocol.io/specification/2026-07-28/server/tools

## Agents and Amdahl's Law (slides 4, 10)

- Anthropic, "Building effective agents" (19 Dec 2024), on workflows versus agents. https://www.anthropic.com/engineering/building-effective-agents
- G. M. Amdahl, "Validity of the single processor approach to achieving large scale computing capabilities", AFIPS Spring Joint Computer Conference, 1967. https://doi.org/10.1145/1465482.1465560
- Overview: https://en.wikipedia.org/wiki/Amdahl%27s_law

## Checked but left out

- The conference venues of the CPU-centric paper, Continuum, KVFlow and Autellix. Only the arXiv entries were confirmed, so the deck cites arXiv.
- Join dates of AAIF projects added after the foundation was formed.
- Any claim that the Kubernetes docs name "CFS quota". They say "CPU throttling"; CFS bandwidth control is cited from the kernel docs.
