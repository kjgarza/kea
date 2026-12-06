import type { SituationCard } from "@/types/card";
import type { SituationSessionState } from "@/types/session";
import { SituationPlayView } from "@/components/situation/situation-play-view";
import { defineGameModule } from "../types";
import {
  createSituationSession,
  getMode,
  isSituationComplete,
  reduceSituation,
  situationCardIds,
  situationProgress,
  type SituationAction,
} from "./logic";

export type { SituationAction } from "./logic";

/**
 * Situation puzzles: puzzle picker → content warnings → setup → keeper
 * (mode-specific panel, see src/components/situation/keeper-panels.tsx) →
 * end screen, then the next puzzle along the card stack.
 */
export const situationModule = defineGameModule<
  SituationSessionState,
  SituationCard,
  SituationAction
>({
  type: "situation",
  createSession: (deck, opts) => createSituationSession(deck, opts),
  // A new game keeps the keeper mode (human / AI / solo) the group chose.
  carryOver: (previous, next) => ({ ...next, mode: getMode(previous) }),
  // Re-entry hides the solution again; the keeper confirms the reveal anew.
  onResume: (session) =>
    session.puzzle && session.puzzle.outcome === null && session.puzzle.solutionRevealed
      ? { ...session, puzzle: { ...session.puzzle, solutionRevealed: false } }
      : session,
  reduce: reduceSituation,
  isComplete: isSituationComplete,
  progress: situationProgress,
  cardIds: situationCardIds,
  PlayView: SituationPlayView,
  completeTitle: "situation.complete.title",
  surface: "paper",
});
