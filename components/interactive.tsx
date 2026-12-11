"use client";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Hand } from "lucide-react";

/* ───────────────────────── Ask the room: hands-up poll ───────────────────────── */

const pollRows = [
  "I use AI agents regularly",
  "I understand how LLM inference works",
  "I have built or used an MCP server",
  "I have deployed applications on Kubernetes",
];
const pollLevels = ["", "A few", "About half", "Most"];
const pollTags = ["Agents", "Inference", "MCP", "Kubernetes"];

export function HandsPoll() {
  // Start from zeros on the server and the first client render, then restore the saved tally (no hydration mismatch).
  const [levels, setLevels] = useState([0, 0, 0, 0]);
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem("agent-talk-poll") || "null");
      if (Array.isArray(saved) && saved.length === 4) setLevels(saved as number[]);
    } catch {}
    setRestored(true);
  }, []);
  useEffect(() => {
    if (!restored) return;
    try {
      sessionStorage.setItem("agent-talk-poll", JSON.stringify(levels));
    } catch {}
  }, [levels, restored]);
  return (
    <>
      <p className="lede">Raise your hand while the sentence is true for you</p>
      <div className="poll-rows">
        {pollRows.map((row, i) => (
          <motion.button
            key={row}
            className={"poll-row" + (levels[i] ? " counted" : "")}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.12, duration: 0.3 }}
            onClick={() =>
              setLevels((current) => current.map((v, j) => (j === i ? (v + 1) % 4 : v)))
            }
          >
            <span className="poll-hand">
              <Hand size={26} strokeWidth={1.5} />
            </span>
            <strong>
              <small>{pollTags[i]}</small>
              {row}
            </strong>
            <span className="poll-meter">
              <i style={{ width: (levels[i] / 3) * 100 + "%" }} />
            </span>
            <em>{pollLevels[levels[i]] || "Tap to record the room"}</em>
          </motion.button>
        ))}
      </div>
      <div className="poll-disciplines">
        {pollTags.map((t, i) => (
          <span key={t} className={levels[i] ? "on" : ""}>{t}</span>
        ))}
        <em>Four disciplines. One agent.</em>
      </div>
    </>
  );
}

/* ───────────────────────── Ask the room: quiz ───────────────────────── */

type QuizSpec = {
  setup?: string;
  options: string[];
  answer: number;
  why: string;
};

export const quizzes: Record<string, QuizSpec> = {};

export function Quiz({ id }: { id: string }) {
  const quiz = quizzes[id];
  const [picked, setPicked] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const n = Number(event.key);
      if (n >= 1 && n <= quiz.options.length) setPicked(n - 1);
      if (event.key === "Enter") setRevealed(true);
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [quiz.options.length]);
  return (
    <div className="quiz">
      {quiz.setup && <p className="lede">{quiz.setup}</p>}
      <div className="quiz-options">
        {quiz.options.map((option, i) => {
          const state = revealed
            ? i === quiz.answer
              ? " correct"
              : i === picked
                ? " wrong"
                : " dimmed"
            : i === picked
              ? " picked"
              : "";
          return (
            <motion.button
              key={option}
              className={"quiz-option" + state}
              aria-pressed={i === picked}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 + i * 0.08, duration: 0.3 }}
              onClick={() => setPicked(i)}
            >
              <span>{revealed && i === quiz.answer ? <Check size={22} /> : "ABCD"[i]}</span>
              <strong>{option}</strong>
              {!revealed && i === picked && <em>The room says</em>}
            </motion.button>
          );
        })}
      </div>
      <div className="quiz-bottom">
        <AnimatePresence mode="wait">
          {revealed ? (
            <motion.div
              key="why"
              className="quiz-why"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
            >
              <span>
                {picked === null
                  ? "The answer"
                  : picked === quiz.answer
                    ? "The room got it"
                    : "Not quite"}
              </span>
              <p>{quiz.why}</p>
            </motion.div>
          ) : (
            <motion.div key="ask" className="quiz-ask" exit={{ opacity: 0 }}>
              <button className="primary-button" onClick={() => setRevealed(true)}>
                Reveal the answer
              </button>
              <span>Take a show of hands, click the room’s pick, then reveal · keys 1–4 and Enter</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

