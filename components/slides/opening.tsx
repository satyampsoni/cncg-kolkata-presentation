"use client";
import { motion } from "framer-motion";
import { useTimeline } from "./hooks";

/* Slide 1: a prompt enters, fans out into operations, converges into an answer. */
const ops = [
  { x: 640, y: 70, kind: "gpu" },
  { x: 760, y: 150, kind: "cpu" },
  { x: 700, y: 240, kind: "ext" },
  { x: 860, y: 60, kind: "cpu" },
  { x: 900, y: 200, kind: "gpu" },
  { x: 1000, y: 120, kind: "ext" },
  { x: 1060, y: 230, kind: "cpu" },
];
const edges: [number, number][] = [[0, 1], [1, 2], [0, 3], [3, 4], [1, 4], [4, 5], [5, 6], [2, 6]];

export function TitleSlide() {
  const [phase] = useTimeline([400, 1100, 2600, 3300]);
  return (
    <div className="title-slide agent-title">
      <div className="title-kicker">
        <span className="small-mark">◆</span>
        Cloud Native Community Group Kolkata
      </div>
      <h1>
        The Secret Life
        <br />
        of an <span>AI Agent</span>
      </h1>
      <p>From Tokens to Actions</p>
      <svg className="title-flow" viewBox="0 0 1424 300" aria-hidden="true">
        <motion.g initial={{ opacity: 0, x: -30 }} animate={{ opacity: phase >= 1 ? 1 : 0, x: phase >= 1 ? 0 : -30 }} transition={{ duration: 0.5 }}>
          <rect x="0" y="125" width="300" height="56" rx="28" className="tf-pill" />
          <text x="150" y="160" textAnchor="middle" className="tf-pill-text">Why is checkout slow?</text>
        </motion.g>
        <motion.path d="M300 153 C 420 153, 470 150, 560 150" className="tf-edge" initial={{ pathLength: 0 }} animate={{ pathLength: phase >= 1 ? 1 : 0 }} transition={{ duration: 0.6, delay: 0.3 }} />
        <motion.circle cx="580" cy="150" r="20" className="tf-core" initial={{ scale: 0 }} animate={{ scale: phase >= 2 ? 1 : 0 }} transition={{ duration: 0.4 }} />
        {edges.map(([a, b], i) => (
          <motion.line
            key={i}
            x1={ops[a].x}
            y1={ops[a].y}
            x2={ops[b].x}
            y2={ops[b].y}
            className="tf-edge thin"
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{ pathLength: phase >= 2 ? 1 : 0, opacity: phase >= 2 ? 1 : 0 }}
            transition={{ duration: 0.5, delay: 0.25 + i * 0.12 }}
          />
        ))}
        {[0, 2].map((i) => (
          <motion.line key={"in" + i} x1={580} y1={150} x2={ops[i].x} y2={ops[i].y} className="tf-edge thin" initial={{ pathLength: 0 }} animate={{ pathLength: phase >= 2 ? 1 : 0 }} transition={{ duration: 0.4, delay: 0.15 }} />
        ))}
        {ops.map((o, i) => (
          <motion.circle
            key={i}
            cx={o.x}
            cy={o.y}
            r={13}
            className={"tf-op " + o.kind}
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: phase >= 2 ? 1 : 0, opacity: phase >= 2 ? 1 : 0 }}
            transition={{ duration: 0.35, delay: 0.2 + i * 0.16 }}
          />
        ))}
        <motion.path d="M1060 230 C 1120 200, 1130 160, 1150 153" className="tf-edge" initial={{ pathLength: 0 }} animate={{ pathLength: phase >= 3 ? 1 : 0 }} transition={{ duration: 0.5 }} />
        <motion.g initial={{ opacity: 0, x: 30 }} animate={{ opacity: phase >= 4 ? 1 : 0, x: phase >= 4 ? 0 : 30 }} transition={{ duration: 0.5 }}>
          <rect x="1150" y="125" width="274" height="56" rx="28" className="tf-pill answer" />
          <text x="1287" y="160" textAnchor="middle" className="tf-pill-text">Answer</text>
        </motion.g>
      </svg>
      <div className="title-speaker agent-speaker">
        <img src="/speaker.jpg" alt="" width={64} height={64} />
        <div>
          <strong>Satyam Soni</strong>
          <span>CNCF Ambassador · Agentic AI Foundation Ambassador</span>
        </div>
      </div>
    </div>
  );
}

const lines = [
  "We optimized infrastructure for applications.",
  "Then we optimized infrastructure for models.",
  "Now, we need to optimize infrastructure for agents.",
];
export function ClosingSlide() {
  const [phase] = useTimeline([300, 1500, 2700, 4200]);
  return (
    <div className="closing-agent">
      <div className="closing-lines">
        {lines.map((l, i) => (
          <motion.p
            key={l}
            className={i === 2 ? "strong" : ""}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: phase > i ? 1 : 0, y: phase > i ? 0 : 14 }}
            transition={{ duration: 0.6 }}
          >
            {l}
          </motion.p>
        ))}
      </div>
      <motion.div className="closing-question-agent" initial={{ opacity: 0 }} animate={{ opacity: phase >= 4 ? 1 : 0 }} transition={{ duration: 0.6 }}>
        <span>One question to take home</span>
        <strong>What part of your agent would you optimize first?</strong>
      </motion.div>
    </div>
  );
}

export function ThanksSlide() {
  return (
    <div className="closing-slide thanks">
      <div>
        <motion.h1 initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}>
          Thank you
        </motion.h1>
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6, delay: 0.3 }}>
          Questions welcome
        </motion.p>
        <motion.div className="thanks-who" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6, delay: 0.5 }}>
          <strong>Satyam Soni</strong>
          <span>Slides, demo repository and sources shared on LinkedIn</span>
        </motion.div>
      </div>
      <motion.div className="thanks-qr" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6, delay: 0.4 }}>
        <img src="/linkedin-qr.png" alt="QR code to Satyam Soni on LinkedIn" width={300} height={300} />
        <span>Scan to connect</span>
      </motion.div>
    </div>
  );
}
