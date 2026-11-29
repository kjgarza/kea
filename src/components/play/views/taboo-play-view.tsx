"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BellRing } from "lucide-react";
import { TABOO_TIMER_SECONDS } from "@/lib/game/constants";
import { useLocale } from "@/lib/i18n";
import { allowAction } from "@/lib/ui/tap-guard";
import { CardDisplay } from "../card-display";
import { useCardFlight } from "@/hooks/use-card-flight";
import { CardStage } from "../card-stage";
import { ActionBar, ActionButton, PassButton } from "../action-bar";
import type { StandardPlayViewProps } from "./standard-play-view";

/** Short sine beep; silently ignored where Web Audio is unavailable. */
function useBeep() {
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

  const beep = useCallback((frequency: number) => {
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
  }, [getContext]);

  return { beep, prime };
}

/**
 * Taboo: one 60s clock per turn, shared by every card played in that turn.
 * The turn stores its end time, so a page the phone suspended still shows the
 * right time on return. Local state only: a reload comes back idle.
 */
type Turn = { phase: "idle" } | { phase: "running"; endsAt: number } | { phase: "over" };

export function TabooPlayView({ deck, session, currentCard, dispatch }: StandardPlayViewProps) {
  const { t } = useLocale(deck.language);
  const { beep, prime } = useBeep();
  const { direction, fly } = useCardFlight();
  const [turn, setTurn] = useState<Turn>({ phase: "idle" });
  const [now, setNow] = useState(() => Date.now());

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

  const active = turn.phase === "running";
  const over = turn.phase === "over";
  let seconds = TABOO_TIMER_SECONDS;
  if (turn.phase === "running") {
    seconds = Math.max(0, Math.min(TABOO_TIMER_SECONDS, Math.ceil((turn.endsAt - now) / 1000)));
  } else if (over) {
    seconds = 0;
  }

  const startTurn = () => {
    prime();
    const start = Date.now();
    setNow(start);
    setTurn({ phase: "running", endsAt: start + TABOO_TIMER_SECONDS * 1000 });
  };

  if (!currentCard) return null;

  const onPass = () => dispatch({ type: "pass" });
  const onGotIt = () => dispatch({ type: "next" });
  const isLow = active && seconds <= 10;

  return (
    <>
      <CardStage
        cardKey={currentCard.cardId}
        direction={direction}
        fly={fly}
        onSwipeLeft={over ? undefined : onPass}
        onSwipeRight={active ? onGotIt : undefined}
        leftLabel={t("actions.pass")}
        rightLabel={t("actions.gotIt")}
      >
        <CardDisplay card={currentCard} language={deck.language} />
      </CardStage>

      {/* Lives outside the card so it stays put while cards change. */}
      <div className="flex shrink-0 items-center gap-3 px-4 pt-2">
        <div className="h-3 flex-1 overflow-hidden rounded-full bg-foreground/15">
          <div
            className={`h-full origin-left rounded-full transition-transform duration-1000 ease-linear ${
              isLow ? "bg-game" : "bg-foreground"
            }`}
            style={{ transform: `scaleX(${seconds / TABOO_TIMER_SECONDS})` }}
          />
        </div>
        <span
          className={`font-display w-14 text-right text-2xl leading-none font-extrabold tabular-nums ${
            active ? "" : "text-muted-foreground"
          }`}
        >
          {String(seconds).padStart(2, "0")}s
        </span>
      </div>

      {over ? (
        <ActionBar stacked>
          <ActionButton
            variant="primary"
            className="h-14 flex-none"
            onClick={() => setTurn({ phase: "idle" })}
          >
            {t("actions.nextTurn")}
          </ActionButton>
          <div
            role="status"
            // Plain text, not a filled block: it sits where Got it was and must not look tappable.
            className="font-display flex h-16 items-center justify-center text-2xl font-extrabold text-paper"
          >
            {t("actions.timesUp")}
          </div>
        </ActionBar>
      ) : active ? (
        <ActionBar stacked>
          <button
            type="button"
            onClick={() => {
              // Counts as an action so a next-turn button appearing under this
              // tap at expiry is ignored; the alert itself always beeps.
              allowAction();
              beep(800);
            }}
            className="font-display flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-paper text-xl font-extrabold text-game-deep transition-transform active:scale-[0.97]"
          >
            <BellRing className="size-6" aria-hidden />
            {t("actions.alert")}
          </button>
          <div className="flex gap-2.5">
            <PassButton onClick={fly(-1, onPass)} language={deck.language} />
            <ActionButton variant="primary" onClick={fly(1, onGotIt)}>
              {t("actions.gotIt")}
            </ActionButton>
          </div>
        </ActionBar>
      ) : (
        <ActionBar>
          <PassButton onClick={fly(-1, onPass)} language={deck.language} />
          <ActionButton variant="primary" onClick={startTurn}>
            {t("actions.startTimer")}
          </ActionButton>
        </ActionBar>
      )}
    </>
  );
}
