"use client";

import { BellRing } from "lucide-react";
import { turnSecondsFor } from "@/lib/game/modules/teams";
import { useLocale } from "@/lib/i18n";
import { useTurnClock } from "@/hooks/use-turn-clock";
import { allowAction } from "@/lib/ui/tap-guard";
import { CardDisplay } from "../card-display";
import { useCardFlight } from "@/hooks/use-card-flight";
import { CardStage } from "../card-stage";
import { TurnCover } from "../turn-cover";
import { TurnTimerBar } from "../turn-timer-bar";
import { ActionBar, ActionButton, PassButton } from "../action-bar";
import type { StandardPlayViewProps } from "./standard-play-view";

export function TabooPlayView({ deck, session, currentCard, dispatch }: StandardPlayViewProps) {
  const { t } = useLocale(deck.language);
  const { direction, fly } = useCardFlight();
  const teams = session.teams;
  const turnSeconds = teams?.turnSeconds ?? turnSecondsFor("taboo", "auto");
  const { phase, secondsLeft, start, reset, beep } = useTurnClock(turnSeconds, {
    onExpire: teams ? () => dispatch({ type: "endTurn" }) : undefined,
  });

  const active = phase === "running";
  const over = phase === "over";

  if (!currentCard) return null;

  // Team play: the card stays hidden until the team whose turn it is taps Start turn.
  if (teams && !active) {
    return (
      <TurnCover
        team={teams.active}
        kicker={over ? t("teams.timesUp") : undefined}
        onStart={start}
        language={deck.language}
      />
    );
  }

  const onPass = () => dispatch({ type: "pass" });
  const onGotIt = () => dispatch({ type: "next" });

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

      <TurnTimerBar secondsLeft={secondsLeft} totalSeconds={turnSeconds} active={active} label={teams ? t(`teams.name.${teams.active}`) : undefined} />

      {over ? (
        <ActionBar stacked>
          <ActionButton
            variant="primary"
            className="h-14 flex-none"
            onClick={reset}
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
          <ActionButton variant="primary" onClick={start}>
            {t("actions.startTimer")}
          </ActionButton>
        </ActionBar>
      )}
    </>
  );
}
