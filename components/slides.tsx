"use client";
import { HandsPoll } from "./interactive";
import { ClosingSlide, TitleSlide } from "./slides/opening";
import { AgentsSlide, InferenceSlide } from "./slides/inference";
import { McpCallSlide, McpSlide } from "./slides/mcp";
import { AmdahlSlide, CodeModeSlide, FollowSlide, GpuCpuSlide, SimulatorSlide } from "./slides/agent";
import { DistributedSlide, KubernetesSlide, McpScaleSlide } from "./slides/platform";
import { DemoSlide, EcosystemsSlide, FutureSlide, MetricsSlide, OtelSlide } from "./slides/observe";

const map: Record<string, () => React.ReactNode> = {
  title: TitleSlide,
  poll: HandsPoll,
  inference: InferenceSlide,
  agents: AgentsSlide,
  mcp: McpSlide,
  "mcp-call": McpCallSlide,
  follow: FollowSlide,
  "gpu-cpu": GpuCpuSlide,
  simulator: SimulatorSlide,
  amdahl: AmdahlSlide,
  "code-mode": CodeModeSlide,
  distributed: DistributedSlide,
  kubernetes: KubernetesSlide,
  "mcp-scale": McpScaleSlide,
  otel: OtelSlide,
  demo: DemoSlide,
  metrics: MetricsSlide,
  future: FutureSlide,
  ecosystems: EcosystemsSlide,
  closing: ClosingSlide,
};

export function SlideContent({ id }: { id: string }) {
  const C = map[id];
  return C ? <C /> : null;
}
