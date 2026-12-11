import type { Metadata } from "next";
import Inspector from "../../components/inspector";

export const metadata: Metadata = { title: "Agent Inspector · The Secret Life of an AI Agent" };

export default function InspectorPage() {
  return <Inspector />;
}
