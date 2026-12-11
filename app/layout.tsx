import type { Metadata } from "next";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/source-code-pro/400.css";
import "@fontsource/source-code-pro/500.css";
import "@fontsource/source-code-pro/600.css";
import "./globals.css";
import "./talk.css";
import "./inspector.css";

export const metadata: Metadata = {
  title: "The Secret Life of an AI Agent: From Tokens to Actions",
  description: "An interactive technical talk: an AI agent is a distributed system. Inference, MCP, Kubernetes and OpenTelemetry, with a live Agent Inspector demo.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
