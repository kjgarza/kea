import { describe, expect, test } from "bun:test";
import { createTiltDetector, type TiltEvent, type TiltSample } from "./detector";
import lockOffAJson from "./fixtures/iphone-lock-off-a.json";
import lockOnJson from "./fixtures/iphone-lock-on.json";
import androidDownJson from "./fixtures/android-down.json";

interface Fixture {
  platformSign: 1 | -1;
  segments: [number, string][];
  samples: number[][];
}

const lockOffA = lockOffAJson as unknown as Fixture;
const lockOn = lockOnJson as unknown as Fixture;
const androidDown = androidDownJson as unknown as Fixture;

const labelAt = (fixture: Fixture, t: number) => {
  let label = fixture.segments[0][1];
  for (const [from, name] of fixture.segments) {
    if (from <= t) label = name;
  }
  return label;
};

/** Calibrate on the "calibrate" samples, push the rest; returns each hit with the prompt label at that moment. */
function replay(fixture: Fixture) {
  const detector = createTiltDetector(fixture.platformSign);
  const all: (TiltSample & { label: string })[] = fixture.samples.map(([t, gx, gy, gz]) => ({
    t,
    gx,
    gy,
    gz,
    label: labelAt(fixture, t),
  }));
  detector.calibrate(all.filter((s) => s.label === "calibrate"));
  const hits: { event: TiltEvent; label: string }[] = [];
  for (const sample of all) {
    if (sample.label === "calibrate") continue;
    const event = detector.push(sample);
    if (event) hits.push({ event, label: sample.label });
  }
  return hits;
}

const letters = (hits: { event: TiltEvent; label: string }[]) =>
  hits
    .filter((h) => h.label !== "noise")
    .map((h) => (h.event === "down" ? "D" : "U"))
    .join("");

/** Levenshtein distance between the prompted and detected sequences. */
function editDistance(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

const PROMPTED = "DDDDUUUUDUDDUU";

describe("replaying real sensor recordings", () => {
  test("iPhone, rotation lock off: the prompted tilts come out in order with at most one extra", () => {
    const got = letters(replay(lockOffA));
    expect(got.length).toBeLessThanOrEqual(PROMPTED.length + 1);
    expect(editDistance(PROMPTED, got)).toBeLessThanOrEqual(1);
  });

  // Pinned so a threshold change is a visible change. This run was recorded with the screen facing
  // the player (not forehead play), so the swing back after a "down" overshoots past -25 degrees and
  // reads as "up". The probe's Python reference v3 gives the same sequence. It is not a target.
  test("iPhone, rotation lock on: matches the probe's reference replay (not yet 14/14)", () => {
    expect(letters(replay(lockOn))).toBe("DUDUDUUUUUDDU");
  });

  test.each([
    ["rotation lock off", lockOffA],
    ["rotation lock on", lockOn],
  ])("iPhone, %s: ten seconds of head movement while talking scores at most once", (_name, fixture) => {
    const noise = replay(fixture).filter((h) => h.label === "noise");
    expect(noise.length).toBeLessThanOrEqual(1);
  });

  test("Android with platform sign -1: the tilts prompted as down read as down", () => {
    const hits = replay(androidDown);
    const inDown = hits.filter((h) => h.label === "down");
    expect(inDown.length).toBeGreaterThan(0);
    expect(inDown.every((h) => h.event === "down")).toBe(true);
    expect(hits.filter((h) => h.label === "calibrate")).toHaveLength(0);
  });

  test("Android with the wrong sign would read the same tilts as up", () => {
    const wrong = { ...androidDown, platformSign: 1 as const };
    const inDown = replay(wrong).filter((h) => h.label === "down");
    expect(inDown.every((h) => h.event === "up")).toBe(true);
  });
});

describe("synthetic streams", () => {
  const G = 9.81;
  const STEP = 1000 / 60;

  /** Gravity for a phone whose pitch is `deg` (iOS sign: positive = screen tips towards the floor). */
  const sampleAt = (t: number, deg: number): TiltSample => {
    const rad = (deg * Math.PI) / 180;
    return { t, gx: -G * Math.cos(rad), gy: 0, gz: G * Math.sin(rad) };
  };

  /** Run the detector: 3 s at rest to calibrate, then pitch(t) for `ms` milliseconds. */
  function run(pitch: (ms: number) => number, ms: number, restDeg = 0) {
    const detector = createTiltDetector(1);
    const calibration: TiltSample[] = [];
    for (let t = 0; t < 3000; t += STEP) calibration.push(sampleAt(t, restDeg));
    detector.calibrate(calibration);
    const events: TiltEvent[] = [];
    for (let t = 0; t < ms; t += STEP) {
      const event = detector.push(sampleAt(3000 + t, pitch(t)));
      if (event) events.push(event);
    }
    return { events, detector };
  }

  test("the resting angle is the median of the calibration window", () => {
    const { detector } = run(() => 0, 100, 20);
    expect(detector.restAngle).toBeCloseTo(20, 0);
  });

  test("a tilt held for two seconds fires once", () => {
    const { events } = run((t) => (t < 500 ? 0 : t < 2500 ? 60 : 0), 3500);
    expect(events).toEqual(["down"]);
  });

  test("a held tilt up fires once, as up", () => {
    const { events } = run((t) => (t < 500 ? 0 : t < 2500 ? -45 : 0), 3500);
    expect(events).toEqual(["up"]);
  });

  test("a tilt that wobbles at its bottom fires once", () => {
    const { events } = run((t) => (t < 500 ? 0 : t < 3000 ? 60 + 15 * Math.sin(t / 60) : 0), 4000);
    expect(events).toEqual(["down"]);
  });

  test("drift of 20 degrees over 10 seconds with no tilt fires nothing", () => {
    const { events } = run((t) => (20 * t) / 10_000, 10_000);
    expect(events).toEqual([]);
  });

  test("a dip to 25 degrees does not fire down, a rise to -26 fires up", () => {
    const dip = run((t) => (t > 500 && t < 2000 ? 25 : 0), 3000);
    expect(dip.events).toEqual([]);
    const rise = run((t) => (t > 500 && t < 2000 ? -26 : 0), 3000);
    expect(rise.events).toEqual(["up"]);
  });

  test("a quick tilt of 120 ms counts, a flick of 50 ms does not", () => {
    const quick = run((t) => (t > 500 && t < 620 ? 60 : 0), 2000);
    expect(quick.events).toEqual(["down"]);
    const flick = run((t) => (t > 500 && t < 550 ? 60 : 0), 2000);
    expect(flick.events).toEqual([]);
  });

  test("tilting back to rest and down again scores each tilt once", () => {
    const { events } = run((t) => (t > 1400 && t % 1500 < 700 ? 60 : 0), 5000);
    expect(events).toEqual(["down", "down", "down"]);
  });

  test("after a hit, the swing back past rest does not score the other way", () => {
    // down, then straight back through rest to a small overshoot of -20 (under the 25 threshold)
    const { events } = run((t) => (t < 500 ? 0 : t < 1500 ? 60 : t < 2000 ? -20 : 0), 3500);
    expect(events).toEqual(["down"]);
  });

  test("a tilt from the player's own resting angle, not from level", () => {
    // rests at 40 degrees; 70 is 30 above rest
    const { events } = run((t) => (t > 500 && t < 1500 ? 75 : 40), 2500, 40);
    expect(events).toEqual(["down"]);
  });

  test("readings before calibration score nothing", () => {
    const detector = createTiltDetector(1);
    expect(detector.restAngle).toBeNull();
    for (let t = 0; t < 500; t += STEP) expect(detector.push(sampleAt(t, 60))).toBeNull();
  });

  test("a reading with no gravity is ignored", () => {
    const detector = createTiltDetector(1);
    detector.calibrate([sampleAt(0, 0), sampleAt(17, 0)]);
    expect(detector.push({ t: 100, gx: 0, gy: 0, gz: 0 })).toBeNull();
  });
});
