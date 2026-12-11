export type Note = {
  /** The one idea this slide must land */
  concept: string;
  /** What to say, conversationally */
  say: string;
  /** Extra depth if the room is technical or someone asks */
  technical?: string;
  /** How to operate the interactive parts */
  operate?: string;
  /** Question to put to the room */
  ask?: string;
  /** Bridge into the next slide */
  transition: string;
  sources?: [string, string][];
};

export type Slide = {
  id: string;
  title: string;
  section: string;
  /** Planned speaking time in seconds */
  duration: number;
  notes: Note;
  bare?: boolean;
};

export const TALK_TITLE = "The Secret Life of an AI Agent";
export const TALK_SUBTITLE = "From Tokens to Actions";
export const RUNNING_QUESTION = "Why is my checkout service experiencing high latency?";

export const slides: Slide[] = [
  {
    id: "title",
    title: "The Secret Life of an AI Agent",
    section: "",
    duration: 30,
    bare: true,
    notes: {
      concept: "A single prompt quietly turns into many operations before an answer appears.",
      say: "Watch the screen. One prompt goes in, one answer comes out. In between, the prompt splits into a handful of operations, some of them thinking and some of them doing, before it comes back together as an answer. Tonight we follow that path from the first input token to the final action. Hi, I'm Satyam.",
      operate: "The animation plays on its own. Press R to replay it.",
      transition: "Before we open the box, I want to know who is in the room.",
    },
  },
  {
    id: "poll",
    title: "Before we begin",
    section: "Ask the room",
    duration: 60,
    notes: {
      concept: "This talk sits at the junction of four disciplines, and almost nobody here is an expert in all four.",
      say: "Hands up, and keep them up while the sentence is true for you. Use AI agents regularly? Understand how LLM inference works? Built or used an MCP server? Deployed something on Kubernetes? Look around. Most of you raised your hand for one or two of these. Very few people sit across all four, and that is exactly the gap this talk is about.",
      operate: "Click a row to record the room: none, a few, about half, most. Click again to cycle.",
      ask: "Read each of the four lines aloud and wait two seconds for hands.",
      transition: "Let's start with the part most people think is the whole story: the model.",
    },
  },
  {
    id: "inference",
    title: "What happens when you send a prompt?",
    section: "Inference",
    duration: 90,
    notes: {
      concept: "Inference has two phases. Prefill reads your whole prompt at once; decode writes the answer one token at a time.",
      say: "First the text is cut into tokens, which are pieces of words; the model only sees numbers. Then prefill: the model reads every input token in one big parallel pass and builds a cache of what it has read, called the KV cache. Then decode: it produces one token, appends it, and produces the next, again and again until it stops. Prefill is a wide, parallel job, so the time to the first token grows with prompt length. Decode is a long sequential loop, so total time grows with answer length. Both are huge amounts of matrix multiplication, which is why we run them on GPUs: thousands of small cores doing the same maths in parallel, with very fast memory next to them.",
      technical: "Prefill is compute-bound; decode is usually memory-bandwidth-bound, because every step re-reads the weights and the KV cache to emit one token. That is why serving engines such as vLLM batch many requests together, and why PagedAttention (Kwon et al., SOSP 2023) manages KV-cache memory in pages. Time to first token (TTFT) roughly tracks prefill; inter-token latency tracks decode.",
      operate: "The animation runs once. Press Play to run it again, or R to replay the slide.",
      ask: "Quick check: if I double the length of my prompt, which phase gets slower? (Prefill.)",
      transition: "That is a chatbot. An agent does something a chatbot never does.",
      sources: [
        ["PagedAttention / vLLM, Kwon et al. (SOSP 2023)", "https://arxiv.org/abs/2309.06180"],
        ["vLLM metrics (TTFT, inter-token latency)", "https://docs.vllm.ai/en/latest/usage/metrics/"],
      ],
    },
  },
  {
    id: "agents",
    title: "From chatbots to agents",
    section: "Inference",
    duration: 70,
    notes: {
      concept: "An agent puts the model inside a loop, with tools and external systems between the model calls.",
      say: "On the left is a chatbot: user, model, response. One request, one dependency. On the right is an agent. The model doesn't answer straight away. It decides to call a tool. The tool talks to a real system, a cluster or a database, and the result goes back to the model, which decides what to do next. Every new box is a new dependency, with its own latency, its own failure modes and its own owner. The model is now one participant in a workflow.",
      technical: "Anthropic's 'Building effective agents' separates workflows, which follow predefined code paths, from agents, which dynamically direct their own process and tool use. The loop on the right is the second kind: the number of iterations is decided at run time.",
      operate: "The agent side builds itself after the chatbot. Press Play to replay.",
      ask: "How many of the boxes on the right could fail independently? (All of them.)",
      transition: "But how does a model, which only produces text, actually reach a database or a cluster?",
      sources: [["Anthropic, Building effective agents (Dec 2024)", "https://www.anthropic.com/engineering/building-effective-agents"]],
    },
  },
  {
    id: "mcp",
    title: "Giving AI agents hands",
    section: "MCP",
    duration: 90,
    notes: {
      concept: "MCP is the standard plug between an AI application and the systems it needs to act on.",
      say: "A language model can only read and write text. It can't open a socket, read a pod or query Prometheus. Something outside the model has to do that. The Model Context Protocol, MCP, standardises that 'something'. The host is the AI application, for example Claude Code or your own agent. Inside it, an MCP client keeps one connection to each MCP server. A server exposes capabilities, and behind it sits the real system. Servers offer three primitives: tools are actions the model can request, resources are data it can read, and prompts are reusable templates. Tonight is about tools. On the right is a real tool from tonight's demo: a name, a description the model reads to decide when to use it, and a JSON Schema for its inputs. The annotation says it is read-only, but clients must treat annotations as hints, not as a security guarantee.",
      technical: "MCP uses JSON-RPC 2.0. Anthropic introduced it in November 2024, and it has been part of the Linux Foundation's Agentic AI Foundation since December 2025. The current specification revision is 2026-07-28; the demo server uses the official TypeScript SDK (protocol 2025-11-25) in stateless mode.",
      operate: "Click Host, Client, Server or System in the diagram to highlight each role.",
      ask: "Which system would you connect first at work?",
      transition: "Let's slow down and watch one of these calls actually happen.",
      sources: [
        ["MCP specification: architecture", "https://modelcontextprotocol.io/specification/2026-07-28/architecture"],
        ["MCP specification: tools", "https://modelcontextprotocol.io/specification/2026-07-28/server/tools"],
        ["Anthropic, Introducing MCP (Nov 2024)", "https://www.anthropic.com/news/model-context-protocol"],
      ],
    },
  },
  {
    id: "mcp-call",
    title: "What actually happens during an MCP call?",
    section: "MCP",
    duration: 90,
    notes: {
      concept: "An MCP call is a network request to a server doing real work, so a deployed MCP server is an infrastructure workload.",
      say: "Step through it with me. At start-up, the client asks the server what it can do with tools/list. Later the model decides it needs list_pods. The model only produces that intention as structured output. The host hands it to the MCP client, which serialises a JSON-RPC tools/call and sends it. The server deserialises it, validates the arguments, runs business logic on its CPU, and calls the Kubernetes API, which is another network hop. Then the result comes all the way back and becomes input tokens for the next model call. Look at the colours: network, serialisation, CPU and external latency. None of that is GPU time.",
      technical: "Two standard transports. stdio: the host launches the server as a local child process and talks over stdin/stdout, which is good for developer tools on a laptop. Streamable HTTP: the server is a remote service at one HTTP endpoint (POST for messages, optional server-sent events for streaming), which is what you deploy, scale and secure like any API. The 2026-07-28 revision makes the protocol stateless: no initialize handshake and no Mcp-Session-Id, with method and name headers so gateways can route without parsing the body.",
      operate: "Press Next step (or the → button on the slide) to advance one hop at a time; Auto play runs all of them.",
      transition: "Now let's give the agent a real job, and keep that job for the rest of the talk.",
      sources: [
        ["MCP transports (stdio, Streamable HTTP)", "https://modelcontextprotocol.io/specification/2026-07-28/basic/transports"],
        ["MCP 2026-07-28 changelog", "https://modelcontextprotocol.io/specification/2026-07-28/changelog"],
      ],
    },
  },
  {
    id: "follow",
    title: "Follow a single agent request",
    section: "The running example",
    duration: 80,
    notes: {
      concept: "One question turns into a sequence that alternates between thinking (inference) and doing (tools).",
      say: "Here's our running example. A user asks: why is my checkout service experiencing high latency? Watch the agent. First it thinks: what do I need to know? It discovers the tools it has. It inspects the Kubernetes workloads, queries Prometheus and reads the logs. Then it thinks again, correlating everything, and writes a diagnosis. Notice the rhythm: think, act, act, act, think. The model is not running the whole time. Later in the talk you'll see this exact agent run live against a real cluster.",
      operate: "The sequence plays automatically. Press Play to replay.",
      ask: "In this sequence, which steps need a GPU?",
      transition: "Let's put that rhythm on a timeline and colour it by the hardware doing the work.",
    },
  },
  {
    id: "gpu-cpu",
    title: "GPUs think, CPUs act",
    section: "Heterogeneous compute",
    duration: 80,
    notes: {
      concept: "An agent's lifetime moves between different kinds of compute, and the GPU is idle for much of it.",
      say: "Same request, as a timeline. Blue is model inference on GPUs. Amber is CPU work: the agent runtime, the MCP server, parsing JSON, running scripts. Green is databases and external systems. The striped segments are the network. While the agent waits on Prometheus, the GPU serving this agent has nothing to do for it. That is heterogeneous computing: one workload, several kinds of hardware, each good at something different. 'GPUs think, CPUs act' is a simplification. Tokenisation and scheduling run on CPUs, and tools can use GPUs. But it's a useful way to see the shape of the work.",
      technical: "Raj et al. (arXiv 2511.00739) profile agentic workloads from a CPU-centric perspective and report that tool processing on CPUs can be a significant share of end-to-end latency. The segments on this slide are illustrative proportions, not measurements; the demo later shows measured ones.",
      operate: "The timeline draws itself. Hover over a segment to see its label. The toggle switches between the view by phase and the view by resource.",
      ask: "Are we optimising the entire agent, or just the GPU?",
      transition: "Let's find out what really dominates, with a simulator you can control.",
      sources: [["Raj et al., Agentic AI execution: a CPU-centric perspective (arXiv 2511.00739)", "https://arxiv.org/abs/2511.00739"]],
    },
  },
  {
    id: "simulator",
    title: "Where does the agent spend its time?",
    section: "Heterogeneous compute",
    duration: 100,
    notes: {
      concept: "End-to-end latency is the sum of everything on the critical path; the model is only part of it.",
      say: "These sliders are illustrative inputs, not benchmarks. Start with model inference at 800 milliseconds per call, MCP tools at 400, some CPU and network. With four sequential tool calls, the agent makes five model calls. Now I'll push MCP latency up and leave the model alone. Watch the total: the model didn't change at all, and yet the agent got dramatically slower. Now add more sequential tool calls. Every extra call adds a tool round trip and another model call.",
      technical: "Model: total = (calls + 1) × inference + calls × (tool + CPU + 2 × network). Sequential calls only; parallel calls would overlap. Real agents also grow the prompt each turn, so later inference calls get slower. That is ignored here to keep the maths visible.",
      operate: "Drag the sliders. Use the 'Slow MCP' preset to jump MCP latency to 2.5 s while inference stays at 800 ms. 'Reset' restores the defaults.",
      ask: "Before I move the slider: if MCP gets five times slower, does the agent get five times slower?",
      transition: "So let's test your intuition properly with a quiz.",
    },
  },
  {
    id: "amdahl",
    title: "Can a faster GPU make your agent faster?",
    section: "Ask the room",
    duration: 70,
    notes: {
      concept: "Amdahl's Law: speeding up one part only helps in proportion to how much time that part takes.",
      say: "Our hypothetical agent takes 10 seconds. Inference is 2 seconds of that; the rest is tools, CPU and network. We buy a GPU that makes inference twice as fast. How much faster is the agent? Take hands for each option. The answer: inference drops from 2 to 1 second, and the agent goes from 10 to 9. That's about 11% faster, not 2×. Even infinitely fast inference only gets you to 8 seconds. The part you didn't optimise sets the floor. That's Amdahl's Law, from 1967, and it applies to agents as much as to parallel computers.",
      technical: "Speedup = 1 / ((1 − p) + p / s), with p = 0.2 and s = 2 → 1 / (0.8 + 0.1) ≈ 1.11×. The limit as s → ∞ is 1 / 0.8 = 1.25×.",
      operate: "Press 1 to 4 (or click) to record the room's pick, then Enter or 'Reveal' to animate the calculation.",
      transition: "If the model isn't the only cost, maybe not everything should go through the model at all.",
      sources: [
        ["Amdahl (1967), AFIPS", "https://doi.org/10.1145/1465482.1465560"],
        ["Amdahl's law (overview)", "https://en.wikipedia.org/wiki/Amdahl%27s_law"],
      ],
    },
  },
  {
    id: "code-mode",
    title: "Does everything need to go through the model?",
    section: "Placing computation",
    duration: 90,
    notes: {
      concept: "Put computation where it belongs. Filtering, looping and aggregation can run on CPUs next to the tools, not inside the model's context.",
      say: "Say the agent must inspect twelve checkout pods. On the left is classic tool calling: every pod inspection is a tool call, and every raw result goes back into the model as input tokens. The context grows with each call, and every turn is another model request. On the right is the programmable approach, which Cloudflare and Anthropic both described in 2025 and which people call Code Mode. The model writes one small script. The script runs in a sandbox, loops over the pods, filters and aggregates on a CPU, and returns only the summary. Same tools, far fewer tokens and model requests. But be honest about it: this doesn't make everything faster. If the work is one tool call, writing a script just adds a step. In our demo the token saving was modest because the results were small. The principle is bigger than Code Mode: put each piece of computation in the right execution environment.",
      technical: "Anthropic's engineering post shows an example dropping from 150,000 to 2,000 tokens (98.7%) by loading tool definitions on demand and processing data in code. The numbers on this slide are illustrative token estimates. The demo's Experiment C has measured numbers for our small workload. Generated code needs a real sandbox (isolates, WebAssembly, microVMs) plus the same authorization as direct tool calls.",
      operate: "Press Play to run both paths side by side. The counters show model requests, MCP invocations, intermediate bytes and input tokens.",
      ask: "Which of your agent's tool results really need to be read by the model?",
      transition: "Step back and look at everything we have drawn so far. It's a distributed system.",
      sources: [
        ["Cloudflare, Code Mode (Sep 2025)", "https://blog.cloudflare.com/code-mode/"],
        ["Anthropic, Code execution with MCP (Nov 2025)", "https://www.anthropic.com/engineering/code-execution-with-mcp"],
      ],
    },
  },
  {
    id: "distributed",
    title: "An AI agent is a distributed system",
    section: "Architecture",
    duration: 80,
    notes: {
      concept: "Agents inherit every classic distributed-systems problem: partial failure, network dependencies, independent scaling and observability.",
      say: "Here's the full architecture, built up one piece at a time: the inference server, the agent runtime, the MCP client, several MCP servers, CPU execution workers for scripts, databases, external APIs, the network between all of them, and observability across them. Each box can fail on its own, needs its own resources and scales on its own signal. If you have run microservices, you have seen this movie before. The difference is that one participant is non-deterministic and decides the call graph at run time.",
      operate: "Press Reveal all, or step with Next. Click any component to see its responsibility, how it fails and what it consumes.",
      ask: "Which box would page you at 3 a.m. first?",
      transition: "So where do we run a distributed system? You know the answer.",
    },
  },
  {
    id: "kubernetes",
    title: "Kubernetes enters the picture",
    section: "Architecture",
    duration: 80,
    notes: {
      concept: "Different agent components need different resources and scale on different signals. Kubernetes orchestrates them; it is not an agent framework.",
      say: "Map the architecture onto a cluster. Inference pods request GPUs, for example running vLLM. MCP server pods are CPU and memory. The agent runtime and the script workers are CPU too. Each is a Deployment behind a Service with its own requests and limits. Now watch the controls: more chat traffic scales the model-serving pods, because the queue of waiting inference requests grows. More tool traffic scales the MCP server replicas instead. Those are two different scaling signals. If you scale everything on GPU utilisation, you scale the wrong thing half the time.",
      technical: "GPUs are extended resources (e.g. nvidia.com/gpu) exposed by device plugins and can't be overcommitted, so request must equal limit. CPU limits are enforced by throttling (the CFS bandwidth controller). The HorizontalPodAutoscaler (autoscaling/v2) can scale on custom and external metrics such as vllm:num_requests_waiting or MCP request rate. Dynamic Resource Allocation gives finer-grained device claims. KEDA or the Gateway API Inference Extension can route and scale inference more intelligently.",
      operate: "Drag 'Inference traffic' and 'Tool traffic'. The simulated controller scales the matching Deployment. All values are illustrative.",
      ask: "What metric do you autoscale your model servers on today?",
      transition: "Let's zoom into the box people forget to capacity-plan: the MCP server.",
      sources: [
        ["Kubernetes: resource requests and limits", "https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/"],
        ["Kubernetes: scheduling GPUs", "https://kubernetes.io/docs/tasks/manage-gpus/scheduling-gpus/"],
        ["Kubernetes: Horizontal Pod Autoscaling", "https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/"],
        ["Kubernetes: Dynamic Resource Allocation", "https://kubernetes.io/docs/concepts/scheduling-eviction/dynamic-resource-allocation/"],
        ["vLLM metrics", "https://docs.vllm.ai/en/latest/usage/metrics/"],
      ],
    },
  },
  {
    id: "mcp-scale",
    title: "MCP servers as infrastructure workloads",
    section: "Platform engineering",
    duration: 80,
    notes: {
      concept: "Scaling agents means scaling everything they touch: MCP servers, and the databases and APIs behind them.",
      say: "Imagine fifty agents hitting the same MCP server. Each request holds a connection, uses CPU and memory, and waits on the backend. When arrivals exceed capacity, the queue grows and latency explodes. Add replicas and the queue drains, as long as the server is stateless. But look at the downstream limit. The Kubernetes API, the database or a SaaS API with a rate limit doesn't scale because you added pods. Past that point, more replicas just move the queue downstream. You need backpressure, rate limits per agent, authentication and authorization per user, and timeouts. It's the same platform engineering as for any API.",
      technical: "Stateless MCP servers scale horizontally behind a Service. That is the direction of the 2026-07-28 spec, which removes protocol sessions; the demo server already runs stateless. Stateful servers need session affinity or shared state. Authorization in MCP is OAuth-based for HTTP transports. Treat tool annotations as untrusted hints.",
      operate: "Drag 'Agents' to increase load and watch the queue. Add replicas with + and −. Toggle 'Downstream limit' to cap the backend at a fixed request rate. Values are simulated.",
      ask: "Who owns the MCP servers in your organisation: the AI team or the platform team?",
      transition: "With this many moving parts, how do we even see what an agent did?",
    },
  },
  {
    id: "otel",
    title: "How do we observe an AI agent?",
    section: "Observability",
    duration: 90,
    notes: {
      concept: "A distributed trace connects one user request across model calls, MCP calls and infrastructure, so you can find the critical path.",
      say: "OpenTelemetry gives us a common language. A trace is the story of one request. A span is one operation in that story, with a start, an end and attributes. Metrics are numbers over time. This trace is a real recording from tonight's demo. Under the root span invoke_agent are two chat spans for model requests, and tools/call spans that cross the network into the MCP server. Inside the server you can see the Kubernetes API and Prometheus calls. Trace context travels inside the MCP request, so the server's spans join the same trace. Now the key point: a GPU dashboard tells you how busy the GPU is. It can't tell you why this request was slow. The trace can: follow the longest chain of spans, the critical path, and you know which component to fix.",
      technical: "Spans follow the OpenTelemetry GenAI semantic conventions (chat {model}, gen_ai.usage.input_tokens, gen_ai.operation.name) and the MCP conventions (mcp.method.name, span name '{method} {tool}'). Both are in Development status and moved to the semantic-conventions-genai repository in 2026. Trace context is propagated in params._meta (traceparent) as well as the HTTP header. OpenTelemetry graduated in CNCF in May 2026.",
      operate: "The trace builds itself in start order. Click a span to see its attributes. Toggle 'Critical path' to highlight the spans that determined the end-to-end time.",
      ask: "If you only had GPU utilisation, could you have found this bottleneck?",
      transition: "Enough slides. Let's run it.",
      sources: [
        ["OpenTelemetry GenAI semantic conventions", "https://github.com/open-telemetry/semantic-conventions-genai"],
        ["OpenTelemetry MCP semantic conventions", "https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/mcp.md"],
        ["MCP: _meta trace context", "https://modelcontextprotocol.io/specification/2026-07-28/basic"],
        ["OpenTelemetry graduates (CNCF, May 2026)", "https://opentelemetry.io/blog/2026/otel-graduates/"],
      ],
    },
  },
  {
    id: "demo",
    title: "Live demonstration: Agent Inspector",
    section: "Live demo",
    duration: 300,
    notes: {
      concept: "Measured, not drawn: the same agent and model get slower when one MCP tool degrades.",
      say: "This is Agent Inspector, a small read-only Kubernetes troubleshooting agent. The cluster on my laptop runs a checkout service that I've deliberately starved of CPU: its limit is 100 millicores while the load needs much more. Experiment A: I ask the question with everything healthy. Watch the chat on the left and the execution on the right: model requests, tokens, MCP calls and the trace building up. Read the diagnosis: CPU throttling. Experiment B: same question, same model, but I inject a delay into the Prometheus MCP tool. That delay is artificial and labelled as such. Compare the totals. In the recorded runs, A took 8.1 seconds and B took 12.4 seconds. The model time barely moved: 6.8 against 6.6 seconds. The MCP side went from about 20 milliseconds to 5 seconds. Same model, same question, more than 4 seconds slower, and the GPU never knew. If there's time, Experiment C runs the same investigation as one Code Mode script. It made 1 MCP call instead of 6, but at this tiny scale it wasn't faster: 9.2 seconds, because writing the script is itself a longer generation. The bottleneck came from outside the model, and the fix is not always where you expect.",
      technical: "Stack: kind cluster; checkout, payments and a load generator in namespace shop; MCP server (official TypeScript SDK, Streamable HTTP, stateless) in agent-system with a read-only ServiceAccount bound only in shop; Prometheus scraping the apps and cAdvisor; Tempo and Grafana; an agent runtime on the laptop that runs Claude Sonnet through the Claude Code CLI. Model timings are API request latency measured on the client, not GPU time. Claude may issue several tool calls in one message. In run B the three Prometheus queries ran in parallel, so 15 s of injected delay (3 × 5 s) cost about 5 s of wall time. That is why tool time on the critical path is 5.0 s, while tools were busy for 5.9 s in total. Recorded runs from 10 Dec 2026: A 8,087 ms (model 6,822, tools 18, runtime 1,247; 2 requests, 6 MCP calls). B 12,448 ms (model 6,610, tools 5,007; 5 s artificial delay per query_prometheus call). C 9,240 ms (model 8,388; 1 MCP call that ran 8 operations; 7,373 input tokens vs 8,363 in A). Honest caveat for C: the agent's own PromQL used sum by (pod) on cAdvisor series without a container filter. That double-counts pod and container cgroups, so it reported 0.20 cores per pod instead of 0.10. The diagnosis is still right, and the exact query is visible on the span. It's a good reminder that agents make ordinary operator mistakes.",
      operate: "Press D (or the button) to open /inspector. Choose Live if the cluster is up; otherwise Replay plays the genuine recorded runs. Run A, then B, then open Compare. 'Open in Grafana' shows the same trace in Tempo. Fallback: Replay mode, recorded on the date shown on screen.",
      ask: "Before running B: how much slower do you expect it to be?",
      transition: "If the bottleneck can be outside the model, then our usual metrics are measuring the wrong thing.",
    },
  },
  {
    id: "metrics",
    title: "Are we optimizing the wrong metrics?",
    section: "Rethinking metrics",
    duration: 70,
    notes: {
      concept: "Inference metrics still matter, but agents need task-level metrics: completed tasks, end-to-end latency and cost per successful task.",
      say: "On the left are the metrics we all track for inference. On the right is what an agent's user actually experiences. Tokens per second becomes completed tasks per second. Inference latency becomes end-to-end task latency. Cost per million tokens becomes cost per successful task, because a cheap model that needs three attempts isn't cheap. GPU utilisation becomes resource efficiency per task. Tool success rate becomes workflow completion rate, because five tools at 98% each only give you about 90% for the whole workflow. And correctness matters: a fast wrong diagnosis is worse than a slow right one.",
      technical: "0.98^5 ≈ 0.904. Workflow reliability multiplies across sequential steps.",
      operate: "Each row animates from the left metric to the right one. Press Play to replay.",
      ask: "Which metric on the right does your team track today?",
      transition: "So what does infrastructure that optimises for agents look like?",
    },
  },
  {
    id: "future",
    title: "The future of agentic infrastructure",
    section: "Looking ahead",
    duration: 90,
    notes: {
      concept: "Agent-aware infrastructure is emerging. Some pieces are production-ready, some are research and some are still ideas.",
      say: "Five directions, each with an honest maturity label. Agent-aware scheduling: schedulers that know an agent's resource needs change over its lifetime. CPU-GPU coordination: treating inference and tool execution as connected phases of one workload. KV-cache management: when an agent waits on a tool, the engine must decide whether to keep its cached context on the GPU, evict it, or offload it to CPU memory. Recomputing it later costs time. MCP-aware observability: tool calls and inference in one trace, which you just saw. And task-level optimisation: optimising for completed tasks, not busy GPUs.",
      technical: "Production: KV offloading in vLLM (OffloadingConnector) and LMCache; prefix-cache-aware routing via the Gateway API Inference Extension and llm-d (CNCF Sandbox; v1.0 in Oct 2026); OTel GenAI and MCP conventions (Development status, but usable). Research: InferCept (ICML 2024, tool interruptions cost 37–40% of forward time in recomputation), Continuum (KV-cache time-to-live for multi-turn agents, arXiv 2511.02230), KVFlow (arXiv 2507.07400), Autellix (agent programs as the unit of scheduling, arXiv 2502.13965), Parrot (OSDI 2024). Prefill/decode disaggregation: Splitwise (ISCA 2024), DistServe (OSDI 2024); vLLM labels its disaggregated prefill as experimental.",
      operate: "Click each card to see what it means, today's status and a source.",
      ask: "Which of these would help your workloads first?",
      transition: "None of this is built by one company or one foundation.",
      sources: [
        ["vLLM KV offloading", "https://docs.vllm.ai/en/latest/features/kv_offloading_usage/"],
        ["LMCache", "https://github.com/LMCache/LMCache"],
        ["llm-d (CNCF Sandbox)", "https://www.cncf.io/projects/llm-d/"],
        ["Gateway API Inference Extension", "https://gateway-api-inference-extension.sigs.k8s.io/"],
        ["InferCept (ICML 2024)", "https://arxiv.org/abs/2402.01869"],
        ["Continuum (arXiv 2511.02230)", "https://arxiv.org/abs/2511.02230"],
        ["KVFlow (arXiv 2507.07400)", "https://arxiv.org/abs/2507.07400"],
        ["Autellix (arXiv 2502.13965)", "https://arxiv.org/abs/2502.13965"],
        ["Parrot (OSDI 2024)", "https://www.usenix.org/conference/osdi24/presentation/lin-chaofan"],
        ["Splitwise (arXiv 2311.18677)", "https://arxiv.org/abs/2311.18677"],
        ["DistServe (arXiv 2401.09670)", "https://arxiv.org/abs/2401.09670"],
        ["vLLM disaggregated prefill (experimental)", "https://docs.vllm.ai/en/latest/features/disagg_prefill/"],
      ],
    },
  },
  {
    id: "ecosystems",
    title: "CNCF meets the Agentic AI Foundation",
    section: "Ecosystems",
    duration: 60,
    notes: {
      concept: "Agent interoperability and cloud-native infrastructure have to evolve together.",
      say: "Look back at the demo. MCP gave the agent standard access to the cluster and to Prometheus. MCP lives in the Agentic AI Foundation, which the Linux Foundation formed in December 2025. Kubernetes ran every workload. Prometheus and OpenTelemetry, both graduated CNCF projects, told us what happened. Neither ecosystem builds production agents on its own. The work is in the overlap: MCP servers deployed as cloud-native workloads, agent telemetry flowing into the same pipelines, and schedulers that understand agents.",
      technical: "Affiliations verified December 2026. AAIF founding projects: MCP, goose and AGENTS.md. Kubernetes and Prometheus are CNCF graduated (2018) and OpenTelemetry graduated in May 2026. llm-d is a CNCF Sandbox project, KServe is CNCF Incubating, and kagent is CNCF Sandbox. vLLM is hosted by the PyTorch Foundation, not CNCF. The responsibilities overlap rather than divide cleanly.",
      operate: "Static slide. The overlap animates in.",
      transition: "Let me leave you with one thought.",
      sources: [
        ["Linux Foundation: Agentic AI Foundation (Dec 2025)", "https://www.linuxfoundation.org/press/linux-foundation-announces-the-formation-of-the-agentic-ai-foundation"],
        ["AAIF projects", "https://aaif.io/projects/"],
        ["CNCF: OpenTelemetry graduation (May 2026)", "https://opentelemetry.io/blog/2026/otel-graduates/"],
        ["PyTorch Foundation welcomes vLLM", "https://pytorch.org/blog/pytorch-foundation-welcomes-vllm/"],
      ],
    },
  },
  {
    id: "closing",
    title: "What would you optimize first?",
    section: "Closing",
    duration: 40,
    bare: true,
    notes: {
      concept: "The unit of optimisation is moving from the model request to the whole agent workflow.",
      say: "We optimised infrastructure for applications. Then we optimised infrastructure for models. Now we need to optimise infrastructure for agents. One question to take home: what part of your agent would you optimise first? Thank you. The QR code is my LinkedIn. Connect there and I'll share the slides, the demo repository and every source.",
      operate: "Lines appear one by one. Leave this slide up during Q&A.",
      transition: "Q&A.",
    },
  },
];
