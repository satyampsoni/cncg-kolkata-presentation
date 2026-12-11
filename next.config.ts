import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // The hosted replay serves the genuine recordings that live next to the agent.
  outputFileTracingIncludes: {
    "/api/inspector/*": ["./agent-inspector/recordings/*.json"],
  },
};

export default nextConfig;
