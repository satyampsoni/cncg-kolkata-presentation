"use client";
import { useCallback, useEffect, useState } from "react";

/** Advances a phase counter at fixed times (ms). Deterministic; restart() replays it. */
export function useTimeline(times: number[], autoplay = true) {
  const [phase, setPhase] = useState(autoplay ? 0 : times.length);
  const [run, setRun] = useState(autoplay ? 1 : 0);
  useEffect(() => {
    if (!run) return;
    setPhase(0);
    const ids = times.map((t, i) => setTimeout(() => setPhase(i + 1), t));
    return () => ids.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);
  const restart = useCallback(() => setRun((r) => r + 1), []);
  return [phase, restart, setPhase] as const;
}

/** A manual stepper with optional autoplay. */
export function useStepper(count: number, intervalMs = 1400) {
  const [step, setStep] = useState(0);
  const [auto, setAuto] = useState(false);
  useEffect(() => {
    if (!auto) return;
    if (step >= count - 1) {
      setAuto(false);
      return;
    }
    const id = setTimeout(() => setStep((s) => Math.min(count - 1, s + 1)), intervalMs);
    return () => clearTimeout(id);
  }, [auto, step, count, intervalMs]);
  return {
    step,
    next: () => setStep((s) => Math.min(count - 1, s + 1)),
    prev: () => setStep((s) => Math.max(0, s - 1)),
    reset: () => {
      setAuto(false);
      setStep(0);
    },
    play: () => {
      setStep(0);
      setAuto(true);
    },
    setStep,
    auto,
  };
}

export const fmtMs = (ms: number) => (ms >= 10000 ? (ms / 1000).toFixed(1) + " s" : ms >= 1000 ? (ms / 1000).toFixed(2) + " s" : Math.round(ms) + " ms");
export const fmtInt = (n: number) => Math.round(n).toLocaleString("en-US");
