"use client";

import { createContext, useContext, useLayoutEffect } from "react";

/**
 * Lets a PlayView take the whole screen for a stretch (a running forehead turn)
 * without being unmounted: the play screen hides its header while any view asks
 * for it. A module's `showChrome` can't do this when the decision depends on
 * view-local state, and swapping layouts would remount the view and lose the
 * turn clock.
 */
export const PlayChromeContext = createContext<(hidden: boolean) => void>(() => {});

/** While `hidden` is true the play screen's header (exit, language, restart) is not shown. */
export function useHideChrome(hidden: boolean) {
  const setHidden = useContext(PlayChromeContext);
  useLayoutEffect(() => {
    setHidden(hidden);
    return () => setHidden(false);
  }, [hidden, setHidden]);
}
