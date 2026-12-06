"use client";

import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import type { SessionState } from "@/types/session";
import type { Deck } from "@/types/deck";
import type { Card } from "@/types/card";
import type { AnyGameModule, GameActionBase, StartOptions } from "@/lib/game/modules/types";
import { getGameModule } from "@/lib/game/modules/registry";
import { getCurrentCard } from "@/lib/game/modules/stack";
import { useDeck } from "./use-deck";
import { useSession } from "./use-session";

export interface UseGameStateReturn {
  // Data
  deck: Deck | null;
  /** The deck's game module (null until the deck loads). */
  gameModule: AnyGameModule | null;
  /** Session once the game has started or resumed, else null. */
  session: SessionState | null;
  currentCard: Card | null;
  /** The saved session as loaded, even before the player resumes it (start screen only). */
  savedSession: SessionState | null;

  // Status
  isLoading: boolean;
  error: Error | null;
  isNotFound: boolean;
  isComplete: boolean;
  /** An unfinished saved session exists (finished and stale saves don't count). */
  hasSavedSession: boolean;
  /** Re-entry cover to show before the PlayView (module `resumeCover`). */
  showResumeCover: boolean;

  // Actions
  startGame: (shuffleEnabled: boolean, teams?: StartOptions["teams"]) => void;
  resumeGame: () => void;
  /** Dismiss the re-entry cover. */
  dismissResumeCover: () => void;
  /** Send a module-specific action through the module's reducer. */
  dispatch: (action: GameActionBase) => void;
  handleRestart: () => void;
}

/**
 * Main hook for the play screen: loads the deck and session and routes every
 * game action through the deck's module from the registry. It has no
 * knowledge of individual game types.
 */
export function useGameState(deckId: string): UseGameStateReturn {
  const { deck, isLoading: isDeckLoading, error, isNotFound } = useDeck(deckId);
  const {
    session,
    isLoading: isSessionLoading,
    hasSavedSession,
    isValidated,
    setSession,
    clear,
  } = useSession(deckId, deck);

  const [hasStarted, setHasStarted] = useState(false);
  const [showResumeCover, setShowResumeCover] = useState(false);
  // The game Restart cleared, so the next Start can carry choices over.
  const restartedFromRef = useRef<SessionState | null>(null);

  const gameModule = useMemo(
    () => (deck ? getGameModule(deck.gameType) : null),
    [deck]
  );

  const currentCard = deck && session ? getCurrentCard(session, deck) : null;
  const isComplete =
    session && gameModule ? gameModule.isComplete(session) : false;

  // Reopening an unfinished deck resumes silently, with any secret hidden
  // again. A finished deck stays on the start screen. Only a session already
  // checked against the loaded deck is resumed, so a stale save is dropped
  // rather than revived from the previous render's values.
  const enterSession = useCallback(() => {
    if (!gameModule) return;
    const onResume = gameModule.onResume;
    if (onResume) setSession((prev) => (prev ? onResume(prev) : prev));
    setShowResumeCover(Boolean(gameModule.resumeCover));
    setHasStarted(true);
  }, [gameModule, setSession]);

  useEffect(() => {
    if (hasStarted || isDeckLoading || isSessionLoading || !isValidated) return;
    if (!hasSavedSession || !session || !gameModule || gameModule.isComplete(session)) return;
    enterSession();
  }, [hasStarted, isDeckLoading, isSessionLoading, isValidated, hasSavedSession, session, gameModule, enterSession]);

  const startGame = useCallback(
    (shuffleEnabled: boolean, teams?: StartOptions["teams"]) => {
      if (!deck || !gameModule) return;
      const shuffleSeed = shuffleEnabled
        ? `${Date.now()}-${Math.random()}`
        : undefined;
      const fresh = gameModule.createSession(deck, { shuffleEnabled, shuffleSeed, teams });
      const previous = session ?? restartedFromRef.current;
      restartedFromRef.current = null;
      setSession(previous && gameModule.carryOver ? gameModule.carryOver(previous, fresh) : fresh);
      setShowResumeCover(false);
      setHasStarted(true);
    },
    [deck, gameModule, session, setSession]
  );

  const resumeGame = useCallback(() => {
    if (session) enterSession();
  }, [session, enterSession]);

  // Reduce the latest session, not the one captured at render: two async
  // results (e.g. a keeper answer and a theory grade) can land before React
  // re-renders, and the second must build on the first.
  const dispatch = useCallback(
    (action: GameActionBase) => {
      if (!deck || !gameModule) return;
      setSession((prev) => (prev ? gameModule.reduce(prev, action, deck) : prev));
    },
    [deck, gameModule, setSession]
  );

  const dismissResumeCover = useCallback(() => setShowResumeCover(false), []);

  // Restart and Play again go back to the start screen (shuffle switch, fresh
  // seed on Start) instead of replaying the same order.
  const handleRestart = useCallback(() => {
    restartedFromRef.current = session;
    clear();
    setShowResumeCover(false);
    setHasStarted(false);
  }, [clear, session]);

  return {
    deck,
    gameModule,
    session: hasStarted ? session : null,
    currentCard: hasStarted ? currentCard : null,
    savedSession: session,

    isLoading: isDeckLoading || isSessionLoading,
    error,
    isNotFound,
    isComplete: hasStarted && isComplete,
    hasSavedSession: hasSavedSession && !isComplete,
    showResumeCover: hasStarted && showResumeCover,

    startGame,
    resumeGame,
    dismissResumeCover,
    dispatch,
    handleRestart,
  };
}
