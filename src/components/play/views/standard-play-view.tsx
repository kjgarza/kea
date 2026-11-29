"use client";

import type { Card } from "@/types/card";
import type { StandardSessionState } from "@/types/session";
import type { PlayViewProps } from "@/lib/game/modules/types";
import type { StandardAction } from "@/lib/game/modules/standard-stack/logic";
import { useLocale } from "@/lib/i18n";
import { useTurnClock } from "@/hooks/use-turn-clock";
import { CardDisplay } from "../card-display";
import { useCardFlight } from "@/hooks/use-card-flight";
import { CardStage } from "../card-stage";
import { TurnCover } from "../turn-cover";
import { TurnTimerBar } from "../turn-timer-bar";
import { ActionBar, ActionButton, PassButton } from "../action-bar";
import { ForeheadPlayView } from "./forehead-play-view";

export type StandardPlayViewProps = PlayViewProps<
  StandardSessionState,
  Card,
  StandardAction
>;

/** Charades and Just One: card plus Pass / Got it, by button or by swiping. */
export function StandardPlayView(props: StandardPlayViewProps) {
  // Forehead mode and team play run a timed turn; otherwise the stack plays as it always did.
  if (props.session.forehead) return <ForeheadPlayView {...props} />;
  return props.session.teams ? <TeamStandardPlayView {...props} /> : <PlainStandardPlayView {...props} />;
}

function PlainStandardPlayView({ deck, currentCard, dispatch }: StandardPlayViewProps) {
  const { t } = useLocale(deck.language);
  const { direction, fly } = useCardFlight();
  if (!currentCard) return null;

  const onPass = () => dispatch({ type: "pass" });
  const onGotIt = () => dispatch({ type: "next" });

  return (
    <>
      <CardStage
        cardKey={currentCard.cardId}
        direction={direction}
        fly={fly}
        onSwipeLeft={onPass}
        onSwipeRight={onGotIt}
        leftLabel={t("actions.pass")}
        rightLabel={t("actions.gotIt")}
      >
        <CardDisplay card={currentCard} language={deck.language} />
      </CardStage>
      <ActionBar>
        <PassButton onClick={fly(-1, onPass)} language={deck.language} />
        <ActionButton variant="primary" onClick={fly(1, onGotIt)}>
          {t("actions.gotIt")}
        </ActionButton>
      </ActionBar>
    </>
  );
}

/** Team play: a cover for the team up, then a timed turn; time's up hands over. */
function TeamStandardPlayView({ deck, session, currentCard, dispatch }: StandardPlayViewProps) {
  const { t } = useLocale(deck.language);
  const { direction, fly } = useCardFlight();
  const teams = session.teams;
  const turnSeconds = teams?.turnSeconds ?? 60;
  const { phase, secondsLeft, start } = useTurnClock(turnSeconds, {
    onExpire: () => dispatch({ type: "endTurn" }),
  });
  if (!teams || !currentCard) return null;

  if (phase !== "running") {
    return (
      <TurnCover
        team={teams.active}
        kicker={phase === "over" ? t("teams.timesUp") : undefined}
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
        onSwipeLeft={onPass}
        onSwipeRight={onGotIt}
        leftLabel={t("actions.pass")}
        rightLabel={t("actions.gotIt")}
      >
        <CardDisplay card={currentCard} language={deck.language} />
      </CardStage>
      <TurnTimerBar secondsLeft={secondsLeft} totalSeconds={turnSeconds} active label={t(`teams.name.${teams.active}`)} />
      <ActionBar>
        <PassButton onClick={fly(-1, onPass)} language={deck.language} />
        <ActionButton variant="primary" onClick={fly(1, onGotIt)}>
          {t("actions.gotIt")}
        </ActionButton>
      </ActionBar>
    </>
  );
}
