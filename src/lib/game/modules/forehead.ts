import type { GameType } from "@/types/game";
import { GAMES } from "@/types/game";

/**
 * Forehead mode (Charades): the guesser holds the phone to their forehead and
 * tilts down for "got it", up to pass. Games opt in through
 * `GAMES[type].foreheadMode`; shared code checks this flag, never the game type.
 */
export function supportsForehead(type: GameType): boolean {
  return GAMES[type].foreheadMode === true;
}
