import { describe, expect, test } from "bun:test";
import type { Card } from "@/types/card";
import type { Deck } from "@/types/deck";
import type { GameType } from "@/types/game";
import type { MonikersSessionState, SessionState } from "@/types/session";
import { getGameModule } from "./registry";
import { supportsTeams, turnSecondsFor, winningTeam } from "./teams";

function deckOf(gameType: GameType, n = 3): Deck {
  const cards = Array.from({ length: n }, (_, i) => {
    const cardId = `c${i}`;
    switch (gameType) {
      case "taboo":
        return { cardId, type: "taboo", target: `T${i}`, forbidden: ["a", "b", "c", "d", "e"] };
      case "monikers":
        return { cardId, type: "monikers", name: `M${i}`, description: "d", points: 1 };
      default:
        return { cardId, type: "charades", prompt: `P${i}` };
    }
  }) as unknown as Card[];
  return {
    schemaVersion: 1,
    deckId: `d-${gameType}`,
    version: "1",
    name: "D",
    gameType,
    language: "en",
    difficulty: "easy",
    topics: [],
    nsfw: false,
    cards,
  } as Deck;
}

function play(gameType: GameType, actions: string[], n = 3): SessionState {
  const deck = deckOf(gameType, n);
  const mod = getGameModule(gameType);
  let s = mod.createSession(deck, { shuffleEnabled: false, teams: { turnSeconds: 45 } });
  for (const type of actions) s = mod.reduce(s, { type }, deck);
  return s;
}

describe("team options", () => {
  test("only Charades, Taboo and Monikers support teams", () => {
    expect(supportsTeams("charades")).toBe(true);
    expect(supportsTeams("taboo")).toBe(true);
    expect(supportsTeams("monikers")).toBe(true);
    expect(supportsTeams("trivia")).toBe(false);
    expect(supportsTeams("justone")).toBe(false);
    expect(supportsTeams("situation")).toBe(false);
    expect(supportsTeams("case")).toBe(false);
  });

  test("auto turn length comes from the game", () => {
    expect(turnSecondsFor("charades", "auto")).toBe(90);
    expect(turnSecondsFor("taboo", "auto")).toBe(60);
    expect(turnSecondsFor("monikers", "auto")).toBe(60);
    expect(turnSecondsFor("taboo", 30)).toBe(30);
  });

  test("winner, or null for a tie", () => {
    expect(winningTeam([3, 1])).toBe(0);
    expect(winningTeam([1, 4])).toBe(1);
    expect(winningTeam([2, 2])).toBeNull();
  });
});

describe("sessions without teams are unchanged", () => {
  test("createSession leaves teams unset", () => {
    const deck = deckOf("charades");
    const s = getGameModule("charades").createSession(deck, { shuffleEnabled: false });
    expect(s.teams).toBeUndefined();
  });

  test("endTurn is a no-op without teams", () => {
    const deck = deckOf("taboo");
    const mod = getGameModule("taboo");
    const s = mod.createSession(deck, { shuffleEnabled: false });
    expect(mod.reduce(s, { type: "endTurn" }, deck)).toBe(s);
  });
});

describe.each(["charades", "taboo"] as const)("%s in teams", (game) => {
  test("starts with team A at 0-0 and the chosen length", () => {
    expect(play(game, []).teams).toEqual({ scores: [0, 0], active: 0, turnSeconds: 45 });
  });

  test("got it scores for the active team, pass scores nothing", () => {
    const s = play(game, ["next", "pass", "next"]);
    expect(s.teams?.scores).toEqual([2, 0]);
  });

  test("end turn hands over and recycles the card in hand", () => {
    const s = play(game, ["endTurn"]);
    expect(s.teams?.active).toBe(1);
    expect(s.currentCardId).toBe("c1");
    expect(s.passedCardIds).toEqual(["c0"]);
    const t = play(game, ["endTurn", "next"]);
    expect(t.teams?.scores).toEqual([0, 1]);
  });

  test("end turn on the last card keeps it for the next team", () => {
    const s = play(game, ["next", "next", "endTurn"]);
    expect(s.currentCardId).toBe("c2");
    expect(s.teams).toEqual({ scores: [2, 0], active: 1, turnSeconds: 45 });
  });

  test("the last got it finishes the game with the score kept", () => {
    const s = play(game, ["next", "endTurn", "next", "next"]);
    expect(getGameModule(game).isComplete(s)).toBe(true);
    expect(s.teams?.scores).toEqual([1, 2]);
  });
});

describe("monikers in teams", () => {
  test("correct scores; scores carry across rounds; the other team opens the next round", () => {
    const one = play("monikers", ["correct", "correct"], 2);
    expect(one.teams?.scores).toEqual([2, 0]);
    const two = play("monikers", ["correct", "correct", "nextRound"], 2);
    expect((two as MonikersSessionState).monikersRound).toBe(2);
    expect(two.teams).toEqual({ scores: [2, 0], active: 1, turnSeconds: 45 });
    const after = play("monikers", ["correct", "correct", "nextRound", "correct"], 2);
    expect(after.teams?.scores).toEqual([2, 1]);
  });

  test("pass scores nothing and end turn switches team", () => {
    const s = play("monikers", ["pass", "endTurn"], 3);
    expect(s.teams).toEqual({ scores: [0, 0], active: 1, turnSeconds: 45 });
  });
});
