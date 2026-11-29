/**
 * Forehead-mode tilt detector. Pure: no DOM, no clock; time comes in with the
 * samples. Port of the v3 detector from the 2026-11-29 probe (see
 * notes/.../kea/forehead-tilt-probe).
 *
 * Input is gravity from `devicemotion` `accelerationIncludingGravity`. Pitch =
 * asin(gz / |g|) in degrees times the platform sign (iOS +1, others -1), so a
 * positive angle means the screen tips towards the floor ("down" = got it).
 */

export type TiltEvent = "down" | "up";

export interface TiltSample {
  /** Milliseconds, any origin. */
  t: number;
  gx: number;
  gy: number;
  gz: number;
}

export interface TiltDetectorConfig {
  /** Degrees above rest that count as a tilt down. */
  down: number;
  /** Degrees below rest that count as a tilt up (lower: up tilts peak smaller). */
  up: number;
  /** How long the angle must stay past the threshold. */
  holdMs: number;
  /** After a hit, re-arm only this far back from the peak (and inside the trigger angle). */
  rearmFromPeak: number;
  /** While armed and within this many degrees of rest, rest follows the player. */
  stillBand: number;
  /** Fraction of the offset the resting angle moves per sample while still. */
  recentre: number;
}

export const DEFAULT_TILT_CONFIG: TiltDetectorConfig = {
  down: 30,
  up: 25,
  holdMs: 80,
  rearmFromPeak: 20,
  stillBand: 12,
  recentre: 0.01,
};

export type PlatformSign = 1 | -1;

/** iOS reports gravity with the opposite sign to everything else. */
export function platformSignFor(isIos: boolean): PlatformSign {
  return isIos ? 1 : -1;
}

/** Pitch in degrees, or null when the reading carries no gravity. */
export function pitchOf(sample: TiltSample, platformSign: PlatformSign): number | null {
  const magnitude = Math.hypot(sample.gx, sample.gy, sample.gz);
  if (!Number.isFinite(magnitude) || magnitude < 1e-6) return null;
  const ratio = Math.max(-1, Math.min(1, sample.gz / magnitude));
  return platformSign * ((Math.asin(ratio) * 180) / Math.PI);
}

export interface TiltDetector {
  /** Set the resting angle to the median pitch of these samples. */
  calibrate(samples: readonly TiltSample[]): void;
  /** Feed one reading; returns the tilt it completes, if any. Scores nothing before calibration. */
  push(sample: TiltSample): TiltEvent | null;
  readonly restAngle: number | null;
}

export function createTiltDetector(
  platformSign: PlatformSign,
  overrides: Partial<TiltDetectorConfig> = {},
): TiltDetector {
  const config = { ...DEFAULT_TILT_CONFIG, ...overrides };
  let rest: number | null = null;
  let armed = true;
  // Armed: which side of a threshold the angle is on, and since when.
  let overDir: 0 | 1 | -1 = 0;
  let overSince = 0;
  // Disarmed: the furthest offset reached in the hit's direction.
  let peak = 0;

  return {
    get restAngle() {
      return rest;
    },

    calibrate(samples) {
      const angles = samples
        .map((s) => pitchOf(s, platformSign))
        .filter((a): a is number => a !== null)
        .sort((a, b) => a - b);
      if (angles.length === 0) return;
      rest = angles[Math.floor(angles.length / 2)];
      armed = true;
      overDir = 0;
      peak = 0;
    },

    push(sample) {
      if (rest === null) return null;
      const pitch = pitchOf(sample, platformSign);
      if (pitch === null) return null;
      const d = pitch - rest;

      if (armed) {
        const dir = d > config.down ? 1 : d < -config.up ? -1 : 0;
        if (dir === 0) {
          overDir = 0;
          if (Math.abs(d) < config.stillBand) rest += config.recentre * d;
          return null;
        }
        if (overDir !== dir) {
          overDir = dir;
          overSince = sample.t;
          return null;
        }
        if (sample.t - overSince >= config.holdMs) {
          armed = false;
          overDir = 0;
          peak = d;
          return dir === 1 ? "down" : "up";
        }
        return null;
      }

      // Disarmed after a hit: one tilt scores once. Track the peak, then wait
      // for the player to come back off it and back inside the trigger angle.
      if (d > 0 === peak > 0 && Math.abs(d) > Math.abs(peak)) peak = d;
      const backFromPeak = Math.abs(peak - d) >= config.rearmFromPeak;
      const insideTrigger = Math.abs(d) < (peak > 0 ? config.down : config.up);
      if (backFromPeak && insideTrigger) armed = true;
      return null;
    },
  };
}
