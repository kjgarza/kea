import type { GameType } from "@/types/game";
import { GAMES } from "@/types/game";
import type { BaseSessionState, TeamIndex, TeamsState } from "@/types/session";

/**
 * Two-team play (Charades, Taboo, Monikers): which team is up, their scores
 * and the turn length. Sessions without `teams` play as before.
 */

/** Turn-length choices on the start screen; "auto" = the game's default. */
export const TURN_LENGTH_CHOICES = ["auto", 30, 60, 90] as const;
export type TurnLengthChoice = (typeof TURN_LENGTH_CHOICES)[number];

export function supportsTeams(type: GameType): boolean {
  return GAMES[type].turnSeconds !== undefined;
}

export function turnSecondsFor(type: GameType, choice: TurnLengthChoice): number {
  if (choice !== "auto") return choice;
  return GAMES[type].turnSeconds ?? 60;
}

export function createTeams(turnSeconds: number): TeamsState {
  return { scores: [0, 0], active: 0, turnSeconds };
}

/** One point for the team whose turn it is. */
export function scorePoint<S extends BaseSessionState>(session: S): S {
  const { teams } = session;
  if (!teams) return session;
  const scores: [number, number] = [...teams.scores];
  scores[teams.active] += 1;
  return { ...session, teams: { ...teams, scores } };
}

/** Add (or take back) points for one team; a score never goes below zero. */
export function adjustScore<S extends BaseSessionState>(session: S, team: TeamIndex, delta: number): S {
  const { teams } = session;
  if (!teams) return session;
  const scores: [number, number] = [...teams.scores];
  scores[team] = Math.max(0, scores[team] + delta);
  return { ...session, teams: { ...teams, scores } };
}

/** Hand the turn to the other team. */
export function switchTeam<S extends BaseSessionState>(session: S): S {
  const { teams } = session;
  if (!teams) return session;
  return { ...session, teams: { ...teams, active: (1 - teams.active) as TeamIndex } };
}

/** The team with more points, or null for a tie. */
export function winningTeam(scores: [number, number]): TeamIndex | null {
  if (scores[0] === scores[1]) return null;
  return scores[0] > scores[1] ? 0 : 1;
}
