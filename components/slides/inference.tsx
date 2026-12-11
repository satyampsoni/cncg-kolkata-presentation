"use client";
import { motion } from "framer-motion";
import { Play } from "lucide-react";
import { useTimeline } from "./hooks";

const promptTokens = ["Why", " is", " my", " checkout", " service", " slow", "?"];
const outTokens = ["Let", " me", " check", " the", " pods", " and", " metrics", "…"];

/* Slide 3: tokenize → prefill (parallel) → decode (one token at a time) */
export function InferenceSlide() {
  // 0 prompt, 1 tokens, 2 prefill, 3.. decode tokens
  const times = [200, 1000, 2000, ...outTokens.map((_, i) => 3200 + i * 420)];
  const [phase, restart] = useTimeline(times);
  const decoded = Math.max(0, phase - 3);
  return (
    <>
      <p className="lede">Two phases on the GPU: read the whole prompt at once, then write the answer one token at a time</p>
      <div className="inf-pipeline">
        <div className={"inf-stage" + (phase >= 1 ? " on" : "")}>
          <span className="inf-label">1 · Prompt</span>
          <div className="inf-prompt">“Why is my checkout service slow?”</div>
        </div>
        <div className={"inf-stage" + (phase >= 2 ? " on" : "")}>
          <span className="inf-label">2 · Tokenize</span>
          <div className="token-row">
            {promptTokens.map((t, i) => (
              <motion.span key={i} className="token" initial={{ opacity: 0, y: 6 }} animate={{ opacity: phase >= 2 ? 1 : 0, y: phase >= 2 ? 0 : 6 }} transition={{ delay: i * 0.06 }}>
                {t.trim() || "␣"}
                <i>{[5195, 382, 856, 33232, 2532, 6435, 30][i]}</i>
              </motion.span>
            ))}
          </div>
          <span className="inf-caption">Text becomes token IDs. The model only sees numbers.</span>
        </div>
        <div className={"inf-stage gpu" + (phase >= 3 ? " on" : "")}>
          <span className="inf-label">3 · Prefill</span>
          <div className="prefill-grid">
            {promptTokens.map((_, i) => (
              <motion.span key={i} animate={{ opacity: phase >= 3 ? 1 : 0.15, scale: phase === 3 ? [1, 1.15, 1] : 1 }} transition={{ duration: 0.5 }} />
            ))}
          </div>
          <div className="kv-bar">
            <motion.i initial={{ width: 0 }} animate={{ width: phase >= 3 ? 7 * 22 + "px" : 0 }} transition={{ duration: 0.6 }} />
            <motion.i className="grow" animate={{ width: decoded * 22 + "px" }} transition={{ duration: 0.3 }} />
            <span>KV cache</span>
          </div>
          <span className="inf-caption">All input tokens in one parallel pass → time to first token</span>
        </div>
        <div className={"inf-stage gpu" + (phase >= 4 ? " on" : "")}>
          <span className="inf-label">4 · Decode</span>
          <div className="decode-row">
            {outTokens.map((t, i) => (
              <motion.span key={i} className="token out" initial={{ opacity: 0 }} animate={{ opacity: i < decoded ? 1 : 0 }} transition={{ duration: 0.2 }}>
                {t.trim()}
              </motion.span>
            ))}
            {phase >= 4 && decoded < outTokens.length && <span className="cursor" />}
          </div>
          <span className="inf-caption">One token per step, each step reads the KV cache → generation time</span>
        </div>
        <div className={"inf-stage" + (decoded >= outTokens.length ? " on" : "")}>
          <span className="inf-label">5 · Response</span>
          <div className="inf-prompt answer">“Let me check the pods and metrics…”</div>
        </div>
      </div>
      <div className="inf-bottom">
        <div className="gpu-why">
          <div className="gpu-cores" aria-hidden="true">
            {Array.from({ length: 96 }, (_, i) => (
              <motion.span
                key={i}
                animate={{ opacity: phase === 3 ? 1 : phase >= 4 && decoded < outTokens.length ? (i % 12 === decoded % 12 ? 1 : 0.25) : 0.18 }}
                transition={{ duration: 0.25 }}
              />
            ))}
          </div>
          <div>
            <strong>Why GPUs?</strong>
            <p>Both phases are mostly matrix multiplication. A GPU runs thousands of identical operations in parallel and keeps the weights and KV cache in fast on-package memory.</p>
          </div>
        </div>
        <div className="phase-cards">
          <div>
            <b>Prefill</b>
            <span>Wide and parallel. Grows with <em>prompt</em> length.</span>
          </div>
          <div>
            <b>Decode</b>
            <span>Long and sequential. Grows with <em>answer</em> length.</span>
          </div>
        </div>
      </div>
      <div className="play-row">
        <button className="subtle-button" onClick={restart}>
          <Play size={17} /> Play again
        </button>
        <span>Token IDs are illustrative. No transformer maths required.</span>
      </div>
    </>
  );
}

/* Slide 4: chatbot vs agent */
export function AgentsSlide() {
  const [phase, restart] = useTimeline([300, 900, 1500, 2300, 3000, 3700, 4400]);
  const agentSteps = [
    { label: "User", cls: "user" },
    { label: "Language model", cls: "gpu" },
    { label: "Tools", cls: "cpu" },
    { label: "External systems", cls: "ext" },
    { label: "Language model", cls: "gpu" },
    { label: "Response", cls: "user" },
  ];
  return (
    <>
      <p className="lede">An agent puts the model inside a loop, with tools and real systems between model calls</p>
      <div className="arch-compare">
        <div className="arch-panel">
          <span className="panel-label">Chatbot</span>
          <div className="flow-line-h">
            {["User", "Language model", "Response"].map((l, i) => (
              <div key={l} className="flow-cell">
                <motion.div className={"flow-box " + (i === 1 ? "gpu" : "user")} initial={{ opacity: 0, y: 8 }} animate={{ opacity: phase >= 1 ? 1 : 0, y: phase >= 1 ? 0 : 8 }} transition={{ delay: i * 0.12 }}>
                  {l}
                </motion.div>
                {i < 2 && <span className="flow-arrow">→</span>}
              </div>
            ))}
          </div>
          <dl className="arch-stats">
            <div><dt>Model calls</dt><dd>1</dd></div>
            <div><dt>Network hops</dt><dd>1</dd></div>
            <div><dt>Things that can fail</dt><dd>1</dd></div>
          </dl>
        </div>
        <div className="arch-panel agent">
          <span className="panel-label">AI agent</span>
          <div className="flow-line-h wrap">
            {agentSteps.map((s, i) => (
              <div key={i} className="flow-cell">
                <motion.div
                  className={"flow-box " + s.cls + (i >= 2 && i <= 4 ? " new" : "")}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: phase >= i + 1 ? 1 : 0, y: phase >= i + 1 ? 0 : 8 }}
                  transition={{ duration: 0.35 }}
                >
                  {s.label}
                </motion.div>
                {i < agentSteps.length - 1 && (
                  <motion.span className="flow-arrow" animate={{ opacity: phase >= i + 2 ? 1 : 0 }}>
                    →
                  </motion.span>
                )}
              </div>
            ))}
          </div>
          <motion.div className="loop-note" animate={{ opacity: phase >= 7 ? 1 : 0 }}>
            ↻ repeats until the model decides it has enough evidence
          </motion.div>
          <dl className="arch-stats">
            <div><dt>Model calls</dt><dd>2 … n</dd></div>
            <div><dt>Network hops</dt><dd>5+</dd></div>
            <div><dt>Things that can fail</dt><dd>5+</dd></div>
          </dl>
        </div>
      </div>
      <div className="new-deps">
        {[
          ["New dependencies", "Tool servers, APIs, databases, each with an owner and an SLO"],
          ["New execution paths", "The call graph is decided by the model at run time"],
          ["New latency", "Every tool call is a round trip, followed by another model call"],
        ].map(([t, d], i) => (
          <motion.div key={t} initial={{ opacity: 0, y: 8 }} animate={{ opacity: phase >= 7 ? 1 : 0, y: phase >= 7 ? 0 : 8 }} transition={{ delay: i * 0.12 }}>
            <strong>{t}</strong>
            <span>{d}</span>
          </motion.div>
        ))}
      </div>
      <div className="play-row">
        <button className="subtle-button" onClick={restart}>
          <Play size={17} /> Play again
        </button>
      </div>
    </>
  );
}
