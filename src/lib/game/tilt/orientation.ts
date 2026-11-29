import type { PlatformSign } from "./detector";

/**
 * Which way to turn the card so the word reads upright for the group while the
 * phone is on the guesser's forehead. Pure: gravity in, a CSS rotation out.
 *
 * Gravity is projected onto the page: the device frame is x right, y up (in
 * portrait), z out of the screen. `screenAngle` is how far the browser turned
 * the page (`screen.orientation.angle`). With the rotation lock on the page
 * stays at 0 and the card is turned in CSS; with it off the browser already
 * turned the page, gravity points down the page and the result is 0.
 */

export type CardRotation = 0 | 90 | 180 | 270;

/** One axis must lead the other by this much (m/s², about 0.6 g) to count as a direction. */
const LEAD = 0.6 * 9.81;
/** A new direction must hold this long before the card turns. */
export const ROTATION_HOLD_MS = 300;

export function normaliseScreenAngle(angle: number | undefined | null): CardRotation {
  if (angle === undefined || angle === null || !Number.isFinite(angle)) return 0;
  const snapped = (Math.round(angle / 90) * 90 + 360 * 4) % 360;
  return snapped as CardRotation;
}

/**
 * The rotation that puts the word's bottom towards the floor, or null when no
 * direction is clear (phone flat, or on a diagonal).
 */
export function cardRotationFor(
  gravity: { gx: number; gy: number },
  screenAngle: number | undefined | null,
  platformSign: PlatformSign,
): CardRotation | null {
  // Gravity pointing down, in the device frame (iOS reports it as is, others reversed).
  const dx = gravity.gx * platformSign;
  const dy = gravity.gy * platformSign;

  // Into the frame of the page (x right, y up) the browser draws.
  let px: number;
  let py: number;
  switch (normaliseScreenAngle(screenAngle)) {
    case 90:
      [px, py] = [-dy, dx];
      break;
    case 180:
      [px, py] = [-dx, -dy];
      break;
    case 270:
      [px, py] = [dy, -dx];
      break;
    default:
      [px, py] = [dx, dy];
  }

  if (Math.abs(Math.abs(px) - Math.abs(py)) < LEAD) return null;
  if (Math.abs(py) > Math.abs(px)) return py < 0 ? 0 : 180;
  // Gravity towards the right edge: the word's bottom goes right (a quarter turn anticlockwise).
  return px > 0 ? 270 : 90;
}

export interface RotationTracker {
  readonly rotation: CardRotation;
  /** Feed one reading; returns the rotation to show now. */
  push(sample: { t: number; gx: number; gy: number }, screenAngle: number | undefined | null): CardRotation;
}

/** Holds the rotation steady: it changes only once a new direction has held for `holdMs`. */
export function createRotationTracker(platformSign: PlatformSign, holdMs = ROTATION_HOLD_MS): RotationTracker {
  let current: CardRotation = 0;
  let pending: { rotation: CardRotation; since: number } | null = null;

  return {
    get rotation() {
      return current;
    },
    push(sample, screenAngle) {
      const candidate = cardRotationFor(sample, screenAngle, platformSign);
      if (candidate === null || candidate === current) {
        pending = null;
      } else if (!pending || pending.rotation !== candidate) {
        pending = { rotation: candidate, since: sample.t };
      } else if (sample.t - pending.since >= holdMs) {
        current = candidate;
        pending = null;
      }
      return current;
    },
  };
}
