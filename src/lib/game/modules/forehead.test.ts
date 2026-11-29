import { describe, expect, test } from "bun:test";
import type { Card } from "@/types/card";
import type { Deck } from "@/types/deck";
import type { GameType } from "@/types/game";
import type { SessionState } from "@/types/session";
import { getGameModule } from "./registry";
import { supportsForehead } from "./forehead";

function deckOf(gameType: GameType, n = 4): Deck {
  const cards = Array.from({ length: n }, (_, i) => ({
    cardId: `c${i}`,
    type: "charades",
    prompt: `P${i}`,
  })) as unknown as Card[];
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

type Step = { type: string; cardId?: string; outcome?: string; team?: number };

function play(steps: Step[], opts: { teams?: boolean; forehead?: boolean; n?: number } = {}): SessionState {
  const { teams = false, forehead = true, n = 4 } = opts;
  const deck = deckOf("charades", n);
  const mod = getGameModule("charades");
  let s = mod.createSession(deck, {
    shuffleEnabled: false,
    ...(teams ? { teams: { turnSeconds: 45 } } : {}),
    ...(forehead ? { forehead: { turnSeconds: 45 } } : {}),
  });
  for (const step of steps) s = mod.reduce(s, step, deck);
  return s;
}

const amend = (cardId: string, outcome: "gotIt" | "pass", team?: number): Step => ({
  type: "amend",
  cardId,
  outcome,
  ...(team === undefined ? {} : { team }),
});

describe("forehead option", () => {
  test("only Charades supports it for now", () => {
    expect(supportsForehead("charades")).toBe(true);
    for (const type of ["trivia", "taboo", "justone", "monikers", "situation", "case"] as const) {
      expect(supportsForehead(type)).toBe(false);
    }
  });

  test("createSession stores the flag and turn length, with or without teams", () => {
    expect(play([]).forehead).toEqual({ turnSeconds: 45 });
    expect(play([]).teams).toBeUndefined();
    const both = play([], { teams: true });
    expect(both.forehead).toEqual({ turnSeconds: 45 });
    expect(both.teams).toEqual({ scores: [0, 0], active: 0, turnSeconds: 45 });
  });

  test("plain sessions carry no forehead field, so old saves are unchanged", () => {
    expect("forehead" in play([], { forehead: false })).toBe(false);
  });
});

describe("endTurn", () => {
  test("without teams, forehead mode puts the card in hand back in the pile", () => {
    const s = play([{ type: "endTurn" }]);
    expect(s.currentCardId).toBe("c1");
    expect(s.passedCardIds).toEqual(["c0"]);
    expect(s.teams).toBeUndefined();
  });

  test("without teams and without forehead it is still a no-op", () => {
    const deck = deckOf("charades");
    const mod = getGameModule("charades");
    const s = mod.createSession(deck, { shuffleEnabled: false });
    expect(mod.reduce(s, { type: "endTurn" }, deck)).toBe(s);
  });

  test("with teams and forehead it also hands over", () => {
    const s = play([{ type: "next" }, { type: "endTurn" }], { teams: true });
    expect(s.teams).toEqual({ scores: [1, 0], active: 1, turnSeconds: 45 });
    expect(s.passedCardIds).toEqual(["c1"]);
  });

  test("on the last card it stays for the next turn", () => {
    const s = play([{ type: "next" }, { type: "next" }, { type: "next" }, { type: "endTurn" }]);
    expect(s.currentCardId).toBe("c3");
    expect(s.passedCardIds).toEqual([]);
  });
});

describe("amend: got it to pass", () => {
  test("the card goes back into the pile and can come up again", () => {
    const s = play([{ type: "next" }, amend("c0", "pass")]);
    expect(s.passedCardIds).toEqual(["c0"]);
    expect(s.currentCardId).toBe("c1");
  });

  test("with teams the point comes back from the team that scored it", () => {
    const s = play([{ type: "next" }, { type: "next" }, { type: "endTurn" }, amend("c1", "pass", 0)], { teams: true });
    expect(s.teams?.scores).toEqual([1, 0]);
    expect(s.passedCardIds).toContain("c1");
  });

  test("without a team given, the active team loses the point", () => {
    const s = play([{ type: "next" }, amend("c0", "pass")], { teams: true });
    expect(s.teams?.scores).toEqual([0, 0]);
  });

  test("a score never goes below zero", () => {
    const s = play([{ type: "next" }, amend("c0", "pass", 1)], { teams: true });
    expect(s.teams?.scores).toEqual([1, 0]);
  });

  test("without teams there is no score to change", () => {
    const s = play([{ type: "next" }, amend("c0", "pass")]);
    expect(s.teams).toBeUndefined();
  });
});

describe("amend: pass to got it", () => {
  test("the card leaves the pile for good", () => {
    const s = play([{ type: "pass" }, amend("c0", "gotIt")]);
    expect(s.passedCardIds).toEqual([]);
    expect(s.remainingCardIds).toEqual(["c2", "c3"]);
    expect(s.currentCardId).toBe("c1");
  });

  test("a passed card that has already come round again is taken out of the upcoming cards", () => {
    // pass all four: the pile recycles and c0 is up again
    const s = play([{ type: "pass" }, { type: "pass" }, { type: "pass" }, { type: "pass" }, amend("c2", "gotIt")]);
    const mod = getGameModule("charades");
    expect(mod.cardIds(s)).not.toContain("c2");
  });

  test("with teams the point goes to the team given", () => {
    const s = play([{ type: "pass" }, { type: "endTurn" }, amend("c0", "gotIt", 0)], { teams: true });
    expect(s.teams?.scores).toEqual([1, 0]);
    const other = play([{ type: "pass" }, amend("c0", "gotIt", 1)], { teams: true });
    expect(other.teams?.scores).toEqual([0, 1]);
  });

  test("when the card in hand is amended the next card comes up", () => {
    // one card left in hand after time ran out: it stays current, and is amended to got it
    const s = play([{ type: "next" }, { type: "next" }, { type: "next" }, { type: "endTurn" }, amend("c3", "gotIt")]);
    expect(s.currentCardId).toBeNull();
    expect(getGameModule("charades").isComplete(s)).toBe(true);
  });

  test("amending the only passed card to got it leaves the card in hand and the game running", () => {
    const s = play([{ type: "next" }, { type: "next" }, { type: "pass" }, amend("c2", "gotIt")]);
    expect(s.passedCardIds).toEqual([]);
    expect(s.currentCardId).toBe("c3");
    expect(getGameModule("charades").isComplete(s)).toBe(false);
    expect(getGameModule("charades").isComplete(getGameModule("charades").reduce(s, { type: "next" }, deckOf("charades")))).toBe(true);
  });
});

describe("amend: no-ops return the same object", () => {
  const deck = deckOf("charades");
  const mod = getGameModule("charades");
  const base = mod.createSession(deck, { shuffleEnabled: false, forehead: { turnSeconds: 45 } });

  test("already in the requested state", () => {
    const passed = mod.reduce(base, { type: "pass" }, deck);
    expect(mod.reduce(passed, amend("c0", "pass"), deck)).toBe(passed);
    const scored = mod.reduce(base, { type: "next" }, deck);
    expect(mod.reduce(scored, amend("c0", "gotIt"), deck)).toBe(scored);
  });

  test("the card is not in the deck", () => {
    expect(mod.reduce(base, amend("nope", "gotIt"), deck)).toBe(base);
    expect(mod.reduce(base, amend("nope", "pass"), deck)).toBe(base);
  });
});
