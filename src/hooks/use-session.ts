"use client";

import { useState, useEffect, useCallback } from "react";
import type { SessionState } from "@/types/session";
import type { Deck } from "@/types/deck";
import {
  loadSession,
  saveSession,
  clearSession,
} from "@/lib/session/session-storage";
import {
  validateSessionAgainstDeck,
  type ValidationResult,
} from "@/lib/session/session-validator";

/** A new session, or an updater over the latest one (null = no session). */
export type SessionUpdate =
  | SessionState
  | ((prev: SessionState | null) => SessionState | null);

export interface UseSessionOptions {
  /** Auto-save session on changes */
  autoSave?: boolean;
}

export interface UseSessionReturn {
  /** Current session state (null if not loaded or invalid) */
  session: SessionState | null;
  /** Whether session is being loaded */
  isLoading: boolean;
  /** Validation result if session exists but is invalid */
  validationError: ValidationResult | null;
  /** True once the held session (if any) has been checked against the loaded deck */
  isValidated: boolean;
  /** Whether a saved session exists for this deck */
  hasSavedSession: boolean;
  /**
   * Update session state: a new session, or an updater that receives the
   * latest one (use this when the next state depends on the previous one).
   */
  setSession: (session: SessionUpdate) => void;
  /** Clear the session */
  clear: () => void;
  /** Force reload session from storage */
  reload: () => void;
}

/**
 * Hook for managing game session state
 * Handles loading, saving, and validating sessions
 */
export function useSession(
  deckId: string,
  deck: Deck | null,
  options: UseSessionOptions = {}
): UseSessionReturn {
  const { autoSave = true } = options;

  const [session, setSessionState] = useState<SessionState | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [validationError, setValidationError] =
    useState<ValidationResult | null>(null);
  const [hasSavedSession, setHasSavedSession] = useState(false);
  // The deck the current session state was last checked against (null until a
  // loaded deck has been through the load effect below).
  const [validatedDeck, setValidatedDeck] = useState<Deck | null>(null);

  // Load session on mount
  useEffect(() => {
    setIsLoading(true);
    const savedSession = loadSession(deckId);

    if (savedSession) {
      setHasSavedSession(true);

      // Validate against deck if deck is loaded
      if (deck) {
        const validation = validateSessionAgainstDeck(savedSession, deck);
        if (validation.isValid) {
          setSessionState(savedSession);
          setValidationError(null);
        } else {
          // Stale save: drop it so the start screen has no dead Resume button.
          clearSession(deckId);
          setHasSavedSession(false);
          setSessionState(null);
          setValidationError(validation);
        }
      } else {
        // Deck not loaded yet, store session temporarily
        setSessionState(savedSession);
      }
    } else {
      setHasSavedSession(false);
      setSessionState(null);
    }

    setValidatedDeck(deck);
    setIsLoading(false);
  }, [deckId, deck]);

  // Re-validate when deck loads
  useEffect(() => {
    if (deck && session && !validationError) {
      const validation = validateSessionAgainstDeck(session, deck);
      if (!validation.isValid) {
        clearSession(deck.deckId);
        setHasSavedSession(false);
        setValidationError(validation);
        setSessionState(null);
      }
    }
  }, [deck, session, validationError]);

  // Auto-save session changes
  useEffect(() => {
    if (autoSave && session) {
      saveSession(session);
    }
  }, [autoSave, session]);

  const setSession = useCallback((newSession: SessionUpdate) => {
    setSessionState(newSession);
    setValidationError(null);
    // An updater may return null (it ran on a cleared save): don't claim a save then.
    if (typeof newSession !== "function") setHasSavedSession(true);
  }, []);

  const clear = useCallback(() => {
    clearSession(deckId);
    setSessionState(null);
    setValidationError(null);
    setHasSavedSession(false);
  }, [deckId]);

  const reload = useCallback(() => {
    setIsLoading(true);
    const savedSession = loadSession(deckId);

    if (savedSession && deck) {
      const validation = validateSessionAgainstDeck(savedSession, deck);
      if (validation.isValid) {
        setSessionState(savedSession);
        setValidationError(null);
        setHasSavedSession(true);
      } else {
        clearSession(deckId);
        setSessionState(null);
        setValidationError(validation);
        setHasSavedSession(false);
      }
    } else if (savedSession) {
      setSessionState(savedSession);
      setHasSavedSession(true);
    } else {
      setSessionState(null);
      setHasSavedSession(false);
    }

    setIsLoading(false);
  }, [deckId, deck]);

  return {
    session,
    isLoading,
    validationError,
    isValidated: deck !== null && validatedDeck === deck,
    // A held session is a saved one, however it got here (updaters don't set the flag).
    hasSavedSession: hasSavedSession || session !== null,
    setSession,
    clear,
    reload,
  };
}
