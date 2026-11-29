"use client";

import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Pause, Play } from "lucide-react";
import type { Card } from "@/types/card";
import { isCharadesCard } from "@/types/card";
import type { TeamIndex } from "@/types/session";
import type { TiltEvent } from "@/lib/game/tilt/detector";
import type { CardRotation } from "@/lib/game/tilt/orientation";
import { useLocale, type TranslateFn } from "@/lib/i18n";
import { guarded } from "@/lib/ui/tap-guard";
import { TurnPauseContext, useTurnClock } from "@/hooks/use-turn-clock";
import { useTiltSensor } from "@/hooks/use-tilt-sensor";
import { useCardFlight } from "@/hooks/use-card-flight";
import type { Deck } from "@/types/deck";
import { CardDisplay } from "../card-display";
import { CardStage } from "../card-stage";
import { useHideChrome } from "../play-chrome";
import { TurnCover } from "../turn-cover";
import { TurnTimerBar } from "../turn-timer-bar";
import { ActionBar, ActionButton, PassButton } from "../action-bar";
import type { StandardPlayViewProps } from "./standard-play-view";

/** Seconds of "phone on your forehead" before the clock starts; the resting angle is taken at the end. */
export const COUNTDOWN_SECONDS = 3;
const GOT_IT_TONE = 880;
const PASS_TONE = 330;

type Phase = "cover" | "waiting" | "countdown" | "running" | "paused" | "summary";
type Outcome = "gotIt" | "pass";

/** One card played this turn, with how it ended up scored. View state: a reload comes back to the cover. */
interface TurnEntry {
  cardId: string;
  label: string;
  outcome: Outcome;
}

function labelOf(card: Card): string {
  return isCharadesCard(card) ? card.prompt : card.cardId;
}

/**
 * Forehead mode: the guesser holds the phone to their forehead, screen facing
 * out, and tilts down for "got it" and up to pass. Cover, countdown (resting
 * angle), a full-screen turn with the card turned upright for the group, then
 * a summary where a mis-scored card can be corrected before the next turn.
 */
export function ForeheadPlayView(props: StandardPlayViewProps) {
  const outerPaused = useContext(TurnPauseContext);
  const [userPaused, setUserPaused] = useState(false);
  // The turn clock freezes for the restart dialog and for the Pause button alike.
  return (
    <TurnPauseContext.Provider value={outerPaused || userPaused}>
      <ForeheadTurn {...props} setUserPaused={setUserPaused} />
    </TurnPauseContext.Provider>
  );
}

function ForeheadTurn({
  deck,
  session,
  currentCard,
  dispatch,
  setUserPaused,
}: StandardPlayViewProps & { setUserPaused: (paused: boolean) => void }) {
  const { t } = useLocale(deck.language);
  const reduceMotion = useReducedMotion();
  const teams = session.teams;
  const turnSeconds = session.forehead?.turnSeconds ?? teams?.turnSeconds ?? 60;

  const [phase, setPhase] = useState<Phase>("cover");
  const [resuming, setResuming] = useState(false);
  const [countdown, setCountdown] = useState(COUNTDOWN_SECONDS);
  const [log, setLog] = useState<TurnEntry[]>([]);
  const [flash, setFlash] = useState<{ outcome: Outcome; n: number } | null>(null);
  const playedTeam = useRef<TeamIndex | undefined>(undefined);

  // Latest values for the sensor and clock callbacks, which outlive a render.
  const phaseRef = useRef(phase);
  const cardRef = useRef(currentCard);
  const tiltHandler = useRef<(event: TiltEvent) => void>(() => {});
  useEffect(() => {
    phaseRef.current = phase;
    cardRef.current = currentCard;
  });

  const paused = useContext(TurnPauseContext);
  const pausedRef = useRef(paused);
  useEffect(() => {
    pausedRef.current = paused;
  });
  const [setCardBox, boxRatio] = useBoxRatio();

  const tilt = useTiltSensor({ onTilt: (event) => tiltHandler.current(event) });
  const { stop: stopTilt } = tilt;

  const clock = useTurnClock(turnSeconds, {
    onExpire: () => {
      // The card in hand goes back in the pile; listening stops so putting the phone down scores nothing.
      stopTilt();
      dispatch({ type: "endTurn" });
      setPhase("summary");
    },
  });

  const fallback = tilt.status === "fallback";
  useHideChrome((phase === "countdown" || phase === "running") && !fallback);

  /** Record how a card was scored this turn (one entry per card, the latest outcome wins). */
  const record = useCallback((card: Card, outcome: Outcome) => {
    setLog((entries) => [
      ...entries.filter((e) => e.cardId !== card.cardId),
      { cardId: card.cardId, label: labelOf(card), outcome },
    ]);
  }, []);

  const score = useCallback(
    (outcome: Outcome) => {
      const card = cardRef.current;
      if (!card) return;
      record(card, outcome);
      dispatch(outcome === "gotIt" ? { type: "next" } : { type: "pass" });
    },
    [dispatch, record],
  );

  // A tilt scores the card, with a coloured flash and a high or low beep.
  useEffect(() => {
    tiltHandler.current = (event) => {
      // Not while the clock is frozen (restart dialog open, or paused).
      if (phaseRef.current !== "running" || pausedRef.current) return;
      const outcome: Outcome = event === "down" ? "gotIt" : "pass";
      clock.beep(outcome === "gotIt" ? GOT_IT_TONE : PASS_TONE);
      setFlash((previous) => ({ outcome, n: (previous?.n ?? 0) + 1 }));
      score(outcome);
    };
  });

  const startTurn = () => {
    clock.prime(); // audio may only start inside this tap
    playedTeam.current = teams?.active;
    setLog([]);
    setResuming(false);
    setUserPaused(false);
    setFlash(null);
    tilt.begin(); // asks for motion access inside this tap
    // The countdown waits for motion access and the first reading, so a slow prompt can't eat it.
    setPhase("waiting");
  };

  /** The countdown is over: the resting angle is set; the clock starts (or carries on after a pause). */
  const beginRunning = useCallback(
    (wasResuming: boolean) => {
      if (wasResuming) setUserPaused(false);
      else clock.start();
      setPhase("running");
    },
    [clock, setUserPaused],
  );

  // Readings are arriving: now the countdown can record the resting angle.
  useEffect(() => {
    if (phase !== "waiting" || tilt.status !== "listening") return;
    tilt.beginCalibration();
    setCountdown(COUNTDOWN_SECONDS);
    setPhase("countdown");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, tilt.status]);

  // Countdown: one tick a second; the last one records the resting angle.
  useEffect(() => {
    if (phase !== "countdown" || fallback) return;
    const id = setTimeout(() => {
      if (countdown > 1) {
        setCountdown(countdown - 1);
        return;
      }
      // Too few readings to trust the resting angle: give up on tilt rather than ignore every tilt.
      if (!tilt.finishCalibration()) {
        tilt.giveUp();
        return;
      }
      beginRunning(resuming);
    }, 1000);
    return () => clearTimeout(id);
    // `tilt` and `beginRunning` change identity every render; the timer must not restart for that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, countdown, fallback, resuming]);

  // No tilt (no sensor, access refused, no readings): skip the countdown and play with the buttons.
  useEffect(() => {
    if ((phase === "countdown" || phase === "waiting") && fallback) beginRunning(resuming);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, fallback]);

  // Hide the flash again after a moment.
  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => setFlash(null), 400);
    return () => clearTimeout(id);
  }, [flash]);

  const pause = () => {
    setUserPaused(true);
    // Without tilt there is nothing to stop, and the fallback must survive the pause.
    if (!fallback) stopTilt();
    setPhase("paused");
  };

  const resume = () => {
    if (fallback) {
      setUserPaused(false);
      setPhase("running");
      return;
    }
    tilt.begin();
    setResuming(true);
    setPhase("waiting");
  };

  const done = () => {
    clock.reset();
    setLog([]);
    setPhase("cover");
  };

  const amend = (entry: TurnEntry, outcome: Outcome) => {
    if (entry.outcome === outcome) return;
    dispatch({ type: "amend", cardId: entry.cardId, outcome, team: playedTeam.current });
    setLog((entries) => entries.map((e) => (e.cardId === entry.cardId ? { ...e, outcome } : e)));
  };

  if (phase === "cover") {
    return (
      <TurnCover
        team={teams?.active}
        title={t("forehead.coverTitle")}
        body={teams ? undefined : t("forehead.coverBody")}
        extra={teams ? t("forehead.coverBody") : undefined}
        note={t("forehead.motionNote")}
        onStart={startTurn}
        language={deck.language}
      />
    );
  }

  if (phase === "summary") {
    return (
      <TurnSummary
        log={log}
        scores={teams?.scores}
        onAmend={amend}
        onDone={done}
        t={t}
      />
    );
  }

  if (phase === "paused") {
    return (
      <div data-testid="forehead-paused" className="flex min-h-0 flex-1 flex-col justify-between px-5 pt-10">
        <div>
          <h2 className="display-type text-[3.5rem] [--type-width:84%]">{t("forehead.paused")}</h2>
          <div className="-mx-4 mt-4" data-testid="forehead-paused-time">
            <TurnTimerBar secondsLeft={clock.secondsLeft} totalSeconds={turnSeconds} active={false} />
          </div>
        </div>
        <div className="pb-safe-3 pt-4">
          <ActionButton variant="primary" className="w-full" icon={<Play className="size-6" aria-hidden />} onClick={resume}>
            {t("forehead.resume")}
          </ActionButton>
        </div>
      </div>
    );
  }

  if (phase === "waiting") {
    return (
      <div data-testid="forehead-waiting" className="flex min-h-0 flex-1 flex-col justify-center px-6">
        <h2 className="display-type text-[3rem] [--type-width:84%]">{t("forehead.waitingTitle")}</h2>
        <p className="mt-4 text-xl font-bold">{t("forehead.waitingHint")}</p>
      </div>
    );
  }

  const label = teams ? t(`teams.name.${teams.active}`) : undefined;

  if (phase === "running" && fallback) {
    return (
      <ButtonTurn
        deck={deck}
        card={currentCard}
        secondsLeft={clock.secondsLeft}
        totalSeconds={turnSeconds}
        label={label}
        onScore={score}
        onPause={guarded(pause)}
        t={t}
      />
    );
  }

  // Countdown and running turn: the whole screen, turned so the group reads it upright.
  return (
    <div data-testid="forehead-turn" data-phase={phase} className="pt-safe pb-safe-3 relative flex min-h-0 flex-1 flex-col">
      <TurnedFrame rotation={tilt.rotation}>
        {phase === "countdown" ? (
          <div data-testid="forehead-countdown" className="flex min-h-0 flex-1 flex-col items-center justify-center px-8 text-center">
            <p className="text-2xl font-bold">{t("forehead.countdownTitle")}</p>
            <p aria-live="polite" className="display-type my-4 text-[9rem] leading-none tabular-nums">
              {countdown}
            </p>
            <p className="text-lg font-bold text-muted-foreground">{t("forehead.countdownHint")}</p>
          </div>
        ) : (
          <>
            <div
              ref={setCardBox}
              data-testid="forehead-card"
              className="relative mx-4 mt-3 mb-1 min-h-0 flex-1 [container-type:size]"
            >
              {currentCard && <CardDisplay card={currentCard} language={deck.language} boxRatio={boxRatio} />}
            </div>
            <TurnTimerBar secondsLeft={clock.secondsLeft} totalSeconds={turnSeconds} active label={label} />
            <PauseButton onClick={guarded(pause)} t={t} />
          </>
        )}
      </TurnedFrame>

      {/* Coloured flash over everything: green for got it, amber for pass. */}
      {flash && (
        <motion.div
          key={flash.n}
          aria-hidden
          data-testid="tilt-flash"
          data-outcome={flash.outcome}
          className={`pointer-events-none absolute inset-0 z-20 ${flash.outcome === "gotIt" ? "bg-success" : "bg-[#f6a623]"}`}
          initial={{ opacity: reduceMotion ? 0.55 : 0.9 }}
          animate={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0.15 : 0.4, ease: "easeOut" }}
        />
      )}
      <p role="status" className="sr-only">
        {flash ? t(flash.outcome === "gotIt" ? "forehead.outcome.gotIt" : "forehead.outcome.pass") : ""}
      </p>
    </div>
  );
}

function PauseButton({ onClick, t }: { onClick: () => void; t: TranslateFn }) {
  return (
    <div className="flex shrink-0 justify-end px-4 pt-1 pb-2">
      <button
        type="button"
        onClick={onClick}
        className="font-display inline-flex min-h-11 items-center gap-2 rounded-full bg-foreground/12 px-4 text-base font-extrabold active:bg-foreground/20"
      >
        <Pause className="size-5" aria-hidden />
        {t("forehead.pause")}
      </button>
    </div>
  );
}

/** Height over width of an element, kept up to date. Used to size the word to the turned card. */
function useBoxRatio() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [ratio, setRatio] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth > 0) setRatio(el.clientHeight / el.clientWidth);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [setEl, ratio] as const;
}

/** No tilt on this phone: the usual Pass and Got it buttons and swipes, with a notice. */
function ButtonTurn({
  deck,
  card,
  secondsLeft,
  totalSeconds,
  label,
  onScore,
  onPause,
  t,
}: {
  deck: Deck;
  card: Card | null;
  secondsLeft: number;
  totalSeconds: number;
  label?: string;
  onScore: (outcome: Outcome) => void;
  onPause: () => void;
  t: TranslateFn;
}) {
  const { direction, fly } = useCardFlight();
  if (!card) return null;
  const onPass = () => onScore("pass");
  const onGotIt = () => onScore("gotIt");
  return (
    <>
      <p
        role="status"
        data-testid="forehead-fallback"
        className="mx-4 mt-1 shrink-0 rounded-2xl bg-foreground/12 px-4 py-3 text-base font-bold"
      >
        {t("forehead.fallbackNotice")}
      </p>
      <CardStage
        cardKey={card.cardId}
        direction={direction}
        fly={fly}
        onSwipeLeft={onPass}
        onSwipeRight={onGotIt}
        leftLabel={t("actions.pass")}
        rightLabel={t("actions.gotIt")}
      >
        <CardDisplay card={card} language={deck.language} />
      </CardStage>
      <TurnTimerBar secondsLeft={secondsLeft} totalSeconds={totalSeconds} active label={label} />
      <PauseButton onClick={onPause} t={t} />
      <ActionBar>
        <PassButton onClick={fly(-1, onPass)} language={deck.language} />
        <ActionButton variant="primary" onClick={fly(1, onGotIt)}>
          {t("actions.gotIt")}
        </ActionButton>
      </ActionBar>
    </>
  );
}

/**
 * A box as big as the screen, turned by `rotation`. Sideways it is as wide as
 * the screen is tall (and the reverse), so its content, including the card's
 * `cqi`-sized type, is laid out for the turned shape.
 */
function TurnedFrame({ rotation, children }: { rotation: CardRotation; children: React.ReactNode }) {
  // Turn by the short way round (270 to 0 is a quarter turn, not three).
  const [angle, setAngle] = useState<number>(rotation);
  const [seen, setSeen] = useState<CardRotation>(rotation);
  if (rotation !== seen) {
    setSeen(rotation);
    const from = ((angle % 360) + 360) % 360;
    setAngle(angle + ((((rotation - from) % 360) + 540) % 360) - 180);
  }

  const sideways = rotation === 90 || rotation === 270;
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden [container-type:size]">
      <div
        data-testid="turned-frame"
        data-rotation={rotation}
        className="absolute flex flex-col motion-safe:transition-transform motion-safe:duration-200"
        style={{
          left: "50%",
          top: "50%",
          width: sideways ? "100cqh" : "100cqw",
          height: sideways ? "100cqw" : "100cqh",
          transform: `translate(-50%, -50%) rotate(${angle}deg)`,
        }}
      >
        {children}
      </div>
    </div>
  );
}

function TurnSummary({
  log,
  scores,
  onAmend,
  onDone,
  t,
}: {
  log: TurnEntry[];
  scores?: [number, number];
  onAmend: (entry: TurnEntry, outcome: Outcome) => void;
  onDone: () => void;
  t: TranslateFn;
}) {
  const outcomes: Outcome[] = ["gotIt", "pass"];
  return (
    <div data-testid="turn-summary" className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-4">
        <p className="text-2xl font-bold">{t("teams.timesUp")}</p>
        <h2 className="display-type mt-1 text-[2.75rem] [--type-width:84%]">{t("forehead.summaryTitle")}</h2>
        {scores && (
          <p data-testid="summary-score" className="font-display mt-2 text-2xl font-extrabold tabular-nums">
            {t("teams.name.0")} {scores[0]} · {t("teams.name.1")} {scores[1]}
          </p>
        )}
        <p className="mt-2 text-base font-bold text-muted-foreground">{t("forehead.summaryHint")}</p>

        {log.length === 0 ? (
          <p className="mt-6 text-xl font-bold">{t("forehead.summaryEmpty")}</p>
        ) : (
          <ul className="mt-4 grid gap-2 pb-4">
            {log.map((entry) => (
              <li
                key={entry.cardId}
                data-testid="summary-card"
                className="flex items-center gap-2 rounded-2xl bg-foreground/10 py-2 pr-2 pl-4"
              >
                <span className="min-w-0 flex-1 text-lg leading-tight font-bold [overflow-wrap:anywhere]">{entry.label}</span>
                <div role="group" aria-label={entry.label} className="flex shrink-0 gap-1">
                  {outcomes.map((outcome) => {
                    const selected = entry.outcome === outcome;
                    return (
                      <button
                        key={outcome}
                        type="button"
                        aria-pressed={selected}
                        onClick={guarded(() => onAmend(entry, outcome))}
                        className={`font-display min-h-11 min-w-[4.5rem] rounded-xl px-3 text-base font-extrabold transition-colors ${
                          selected
                            ? "bg-primary text-primary-foreground"
                            : "bg-foreground/12 text-foreground active:bg-foreground/20"
                        }`}
                      >
                        {t(outcome === "gotIt" ? "forehead.outcome.gotIt" : "forehead.outcome.pass")}
                      </button>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="pb-safe-3 px-4 pt-3">
        <ActionButton variant="primary" className="w-full" onClick={onDone}>
          {t("forehead.done")}
        </ActionButton>
      </div>
    </div>
  );
}
