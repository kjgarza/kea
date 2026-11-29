/**
 * One shared clock for game actions. A second action within TAP_GUARD_MS of
 * the last one is ignored, so a double tap (or a tap on a button that just
 * appeared under the finger) never counts twice. Buttons and swipes all go
 * through `allowAction`.
 */
export const TAP_GUARD_MS = 400;

let lastAction = -Infinity;

/** True (and starts a new window) unless the last action was under TAP_GUARD_MS ago. */
export function allowAction(now: number = performance.now()): boolean {
  if (now - lastAction < TAP_GUARD_MS) return false;
  lastAction = now;
  return true;
}

/** Wraps a handler so it only runs when `allowAction` says so. */
export function guarded<A extends unknown[]>(action: (...args: A) => void) {
  return (...args: A) => {
    if (allowAction()) action(...args);
  };
}

/** Test hook: forget the last action. */
export function resetTapGuard() {
  lastAction = -Infinity;
}
