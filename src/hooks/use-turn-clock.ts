"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { allowAction } from "@/lib/ui/tap-guard";

/** Short sine beep; silently ignored where Web Audio is unavailable. */
export function useBeep() {
  const audioContextRef = useRef<AudioContext | null>(null);

  const getContext = useCallback(() => {
    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext();
    }
    return audioContextRef.current;
  }, []);

  /** Call from a tap: iOS only lets audio start (or resume) inside a user gesture. */
  const prime = useCallback(() => {
    try {
      const ctx = getContext();
      if (ctx.state === "suspended") void ctx.resume?.()?.catch?.(() => {});
    } catch {
      // Ignore errors (e.g. unsupported browser)
    }
  }, [getContext]);

  const beep = useCallback(
    (frequency: number) => {
      try {
        const ctx = getContext();
        const oscillator = ctx.createOscillator();
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(frequency, ctx.currentTime);
        oscillator.connect(ctx.destination);
        oscillator.start();
        oscillator.stop(ctx.currentTime + 0.3);
      } catch {
        // Ignore errors (e.g. unsupported browser)
      }
    },
    [getContext],
  );

  return { beep, prime };
}

/**
 * One clock per turn, shared by every card played in that turn. The turn
 * stores its end time, so a page the phone suspended still shows the right
 * time on return. Local state only: a reload comes back idle.
 */
type Turn = { phase: "idle" } | { phase: "running"; endsAt: number } | { phase: "over" };

export type TurnPhase = Turn["phase"];

interface TurnClockOptions {
  /** Runs once when the clock reaches zero. */
  onExpire?: () => void;
}

export function useTurnClock(seconds: number, { onExpire }: TurnClockOptions = {}) {
  const { beep, prime } = useBeep();
  const [turn, setTurn] = useState<Turn>({ phase: "idle" });
  const [now, setNow] = useState(() => Date.now());
  const onExpireRef = useRef(onExpire);
  useEffect(() => {
    onExpireRef.current = onExpire;
  });

  const endsAt = turn.phase === "running" ? turn.endsAt : null;

  // Re-read the clock every tick and when the page comes back to the front.
  useEffect(() => {
    if (endsAt === null) return;
    let expired = false; // the interval and a visibility change can both land after the deadline
    const tick = () => {
      if (expired) return;
      const current = Date.now();
      if (current >= endsAt) {
        expired = true;
        setTurn({ phase: "over" });
        beep(400);
        // A tap landing on a button that appears at expiry is not a choice.
        allowAction();
        onExpireRef.current?.();
      } else {
        setNow(current);
      }
    };
    const id = setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [endsAt, beep]);

  /** Call from a tap: unlocks audio, then runs the clock for `seconds`. */
  const start = useCallback(() => {
    prime();
    const startedAt = Date.now();
    setNow(startedAt);
    setTurn({ phase: "running", endsAt: startedAt + seconds * 1000 });
  }, [prime, seconds]);

  const reset = useCallback(() => setTurn({ phase: "idle" }), []);

  let secondsLeft = seconds;
  if (turn.phase === "running") {
    secondsLeft = Math.max(0, Math.min(seconds, Math.ceil((turn.endsAt - now) / 1000)));
  } else if (turn.phase === "over") {
    secondsLeft = 0;
  }

  return { phase: turn.phase, secondsLeft, start, reset, beep, prime };
}
