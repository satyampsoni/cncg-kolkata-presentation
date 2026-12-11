/**
 * Record genuine runs for the replay mode:  npm run record -- normal degraded code
 * Each run is saved to agent-inspector/recordings/<id>.json with its events, totals and the full
 * distributed trace fetched back from Tempo.
 */
import { config } from "./config.js";
import { server, startRun } from "./server.js";

const plan = process.argv.slice(2).length ? process.argv.slice(2) : ["normal", "degraded"];
server.listen(config.port, "127.0.0.1", async () => {
  for (const step of plan) {
    const experiment = step === "degraded" ? "degraded" : "normal";
    const codeMode = step === "code";
    process.stdout.write("\n▶ " + step + " … ");
    try {
      const rec = await startRun(experiment, codeMode, (e: any) => {
        if (e.type === "tool.end") process.stdout.write(e.name + "(" + e.durationMs + "ms) ");
        if (e.type === "model.end") process.stdout.write("[model " + e.durationMs + "ms] ");
      });
      console.log("\n  saved " + rec.id + "  e2e " + rec.totals?.e2eMs + "ms  model " + rec.totals?.modelMs + "ms  tools " + rec.totals?.toolMs + "ms  spans " + rec.spans.length + " (" + rec.spansSource + ")");
    } catch (e) {
      console.log("\n  failed: " + (e as Error).message);
    }
  }
  server.close();
  process.exit(0);
});
