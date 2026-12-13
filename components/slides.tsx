"use client";
import { HandsPoll } from "./interactive";
import { ClosingSlide, ThanksSlide, TitleSlide } from "./slides/opening";
import { AgentsSlide, InferenceSlide } from "./slides/inference";
import { McpCallSlide, McpSlide } from "./slides/mcp";
import { AmdahlSlide, ContextSlide, FollowSlide, GpuCpuSlide, SimulatorSlide } from "./slides/agent";
import { DistributedSlide, KubernetesSlide } from "./slides/platform";
import { EcosystemsSlide, FutureSlide, MetricsSlide, OtelSlide } from "./slides/observe";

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
  context: ContextSlide,
  distributed: DistributedSlide,
  kubernetes: KubernetesSlide,
  otel: OtelSlide,
  metrics: MetricsSlide,
  future: FutureSlide,
  ecosystems: EcosystemsSlide,
  closing: ClosingSlide,
  thanks: ThanksSlide,
};

export function SlideContent({ id }: { id: string }) {
  const C = map[id];
  return C ? <C /> : null;
}
