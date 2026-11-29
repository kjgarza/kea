import type { Card } from "@/types/card";
import type { Deck } from "@/types/deck";
import type { PassBehavior } from "@/types/game";
import type { StandardSessionState } from "@/types/session";
import { countCompletedCards, createBaseSession } from "../stack";
import type { Progress, StartOptions } from "../types";
import type { TeamIndex } from "@/types/session";
import { adjustScore, scorePoint, switchTeam } from "../teams";

/**
 * Pure logic for the "standard stack" games (Charades, Trivia, Taboo,
 * Just One): one pass through the deck; passed cards are either recycled to
 * the end or discarded, per the game's `passBehavior`.
 */

export type StandardAction =
  | { type: "next" }
  | { type: "pass" }
  | { type: "reveal" }
  // Teams or forehead mode: the turn is over; the card in hand goes back into the pile.
  | { type: "endTurn" }
  // Forehead mode: correct a card scored in the turn just played. `team` is the
  // team that played it (default: the team up).
  | { type: "amend"; cardId: string; outcome: "gotIt" | "pass"; team?: TeamIndex };

export function createStandardSession(
  deck: Deck,
  opts: StartOptions
): StandardSessionState {
  return createBaseSession(deck, opts) as StandardSessionState;
}

export function nextStandard(
  session: StandardSessionState,
  passBehavior: PassBehavior
): StandardSessionState {
  const { remainingCardIds, passedCardIds } = session;

  if (remainingCardIds.length > 0) {
    const [nextCardId, ...rest] = remainingCardIds;
    return {
      ...session,
      currentCardId: nextCardId,
      remainingCardIds: rest,
      isRevealed: false,
    };
  }

  if (passBehavior === "recycle" && passedCardIds.length > 0) {
    const [nextCardId, ...rest] = passedCardIds;
    return {
      ...session,
      currentCardId: nextCardId,
      remainingCardIds: rest,
      passedCardIds: [],
      isRevealed: false,
    };
  }

  return { ...session, currentCardId: null, isRevealed: false };
}

export function passStandard(
  session: StandardSessionState,
  passBehavior: PassBehavior
): StandardSessionState {
  const currentCardId = session.currentCardId;
  if (!currentCardId) return session;

  if (passBehavior === "discard") {
    return nextStandard(session, passBehavior);
  }

  const [nextCardId, ...remainingRest] = session.remainingCardIds;
  if (nextCardId) {
    return {
      ...session,
      passedCardIds: [...session.passedCardIds, currentCardId],
      currentCardId: nextCardId,
      remainingCardIds: remainingRest,
      isRevealed: false,
    };
  }

  if (session.passedCardIds.length > 0) {
    const [firstPassed, ...restPassed] = [
      ...session.passedCardIds,
      currentCardId,
    ];
    return {
      ...session,
      currentCardId: firstPassed,
      remainingCardIds: restPassed,
      passedCardIds: [],
      isRevealed: false,
    };
  }

  // Only one card left; can't pass.
  return session;
}

/**
 * Change how a card from the turn just played was scored. A card that is in
 * the pile (or in hand) counts as passed; a card that is not counts as got it.
 * Returns the same object when nothing changes or the card is not in the deck.
 */
export function amendStandard(
  session: StandardSessionState,
  action: Extract<StandardAction, { type: "amend" }>,
  passBehavior: PassBehavior,
  deck?: Deck<Card>
): StandardSessionState {
  const { cardId, outcome } = action;
  if (deck && !deck.cards.some((c) => c.cardId === cardId)) return session;
  const inPile = standardCardIds(session).includes(cardId);
  const team = action.team ?? session.teams?.active;

  if (outcome === "pass") {
    if (inPile) return session;
    let next: StandardSessionState = {
      ...session,
      passedCardIds: [...session.passedCardIds, cardId],
    };
    if (next.currentCardId === null) next = nextStandard(next, passBehavior);
    return team === undefined ? next : adjustScore(next, team, -1);
  }

  if (!inPile) return session;
  const without = (ids: string[]) => ids.filter((id) => id !== cardId);
  let next: StandardSessionState = {
    ...session,
    remainingCardIds: without(session.remainingCardIds),
    passedCardIds: without(session.passedCardIds),
  };
  if (session.currentCardId === cardId) next = nextStandard(next, passBehavior);
  return team === undefined ? next : adjustScore(next, team, 1);
}

export function reduceStandard(
  session: StandardSessionState,
  action: StandardAction,
  passBehavior: PassBehavior,
  deck?: Deck<Card>
): StandardSessionState {
  switch (action.type) {
    case "next": {
      // "next" is Got it: a point for the team whose turn it is.
      const scored = session.currentCardId ? scorePoint(session) : session;
      return nextStandard(scored, passBehavior);
    }
    case "pass":
      return passStandard(session, passBehavior);
    case "endTurn":
      if (!session.teams && !session.forehead) return session;
      return switchTeam(passStandard(session, "recycle"));
    case "amend":
      return amendStandard(session, action, passBehavior, deck);
    case "reveal":
      return session.isRevealed ? session : { ...session, isRevealed: true };
  }
}

export function isStandardComplete(session: StandardSessionState): boolean {
  return (
    session.currentCardId === null &&
    session.remainingCardIds.length === 0 &&
    session.passedCardIds.length === 0
  );
}

export function standardProgress(
  session: StandardSessionState,
  deck: Deck<Card>
): Progress {
  const total = deck.cards.length;
  const passed = session.passedCardIds.length;
  const remaining =
    session.remainingCardIds.length + (session.currentCardId ? 1 : 0);
  return {
    completed: countCompletedCards(total, remaining, passed),
    remaining,
    passed,
    total,
  };
}

export function standardCardIds(session: StandardSessionState): string[] {
  return [
    ...session.remainingCardIds,
    ...session.passedCardIds,
    ...(session.currentCardId ? [session.currentCardId] : []),
  ];
}
