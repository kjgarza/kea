import { describe, expect, test } from "bun:test";
import { cardRotationFor, createRotationTracker, normaliseScreenAngle } from "./orientation";

const G = 9.81;

describe("cardRotationFor: which way the word must turn to read upright", () => {
  // iOS reports gravity itself (sign +1); Android reports the reaction (sign -1).
  const cases: [string, { gx: number; gy: number }, number, 0 | 90 | 180 | 270 | null][] = [
    // Rotation lock on: the page stays portrait (angle 0), the phone is held any way.
    ["portrait, upright", { gx: 0, gy: -G }, 0, 0],
    ["portrait, a little off upright", { gx: 1.5, gy: -9.5 }, 0, 0],
    ["held with the left edge down", { gx: -G, gy: 0 }, 0, 90],
    ["held with the right edge down", { gx: G, gy: 0 }, 0, 270],
    ["held upside down", { gx: 0, gy: G }, 0, 180],
    // Rotation lock off: the browser has already turned the page, so the card stays as is.
    ["page turned 90, phone on its side", { gx: -G, gy: 0 }, 90, 0],
    ["page turned 270, phone on its other side", { gx: G, gy: 0 }, 270, 0],
    ["page turned 180, phone upside down", { gx: 0, gy: G }, 180, 0],
    // Lock off, but the head is turned the other way from the page.
    ["page turned 90, phone upright in the world after all", { gx: 0, gy: -G }, 90, 270],
    // No clear direction: lying flat on a table.
    ["flat on the table", { gx: 0.3, gy: -0.4 }, 0, null],
    // Diagonal: neither axis leads by enough.
    ["on the diagonal", { gx: -6, gy: -6 }, 0, null],
  ];

  test.each(cases)("iOS: %s", (_name, g, angle, expected) => {
    expect(cardRotationFor(g, angle, 1)).toBe(expected);
  });

  test("Android reports gravity with the opposite sign and reads the same", () => {
    expect(cardRotationFor({ gx: 0, gy: G }, 0, -1)).toBe(0);
    expect(cardRotationFor({ gx: G, gy: 0 }, 0, -1)).toBe(90);
    expect(cardRotationFor({ gx: G, gy: 0 }, 90, -1)).toBe(0);
  });
});

describe("normaliseScreenAngle", () => {
  test("snaps to 0, 90, 180 or 270, and takes the legacy -90", () => {
    expect(normaliseScreenAngle(0)).toBe(0);
    expect(normaliseScreenAngle(90)).toBe(90);
    expect(normaliseScreenAngle(-90)).toBe(270);
    expect(normaliseScreenAngle(360)).toBe(0);
    expect(normaliseScreenAngle(88)).toBe(90);
    expect(normaliseScreenAngle(undefined)).toBe(0);
    expect(normaliseScreenAngle(Number.NaN)).toBe(0);
  });
});

describe("createRotationTracker: steady, no flicker", () => {
  const upright = { gx: 0, gy: -G };
  const sideways = { gx: -G, gy: 0 };

  /** Feed `ms` of constant gravity at 60 Hz starting at `from`; returns the last rotation. */
  function feed(tracker: ReturnType<typeof createRotationTracker>, g: { gx: number; gy: number }, from: number, ms: number) {
    let rotation = tracker.rotation;
    for (let t = from; t <= from + ms; t += 16) rotation = tracker.push({ t, ...g }, 0);
    return rotation;
  }

  test("starts upright", () => {
    expect(createRotationTracker(1).rotation).toBe(0);
  });

  test("turns only after the new direction has held for about 300 ms", () => {
    const tracker = createRotationTracker(1);
    expect(feed(tracker, sideways, 0, 200)).toBe(0);
    expect(feed(tracker, sideways, 216, 200)).toBe(90);
  });

  test("a brief opposite reading does not turn it", () => {
    const tracker = createRotationTracker(1);
    feed(tracker, sideways, 0, 400);
    expect(tracker.rotation).toBe(90);
    expect(feed(tracker, upright, 416, 150)).toBe(90);
    expect(feed(tracker, sideways, 580, 400)).toBe(90);
  });

  test("an unclear reading in between restarts the wait", () => {
    const tracker = createRotationTracker(1);
    feed(tracker, sideways, 0, 200);
    feed(tracker, { gx: 0.2, gy: 0.2 }, 216, 50);
    expect(feed(tracker, sideways, 280, 200)).toBe(0);
    expect(feed(tracker, sideways, 500, 200)).toBe(90);
  });

  test("turns back once the other direction holds", () => {
    const tracker = createRotationTracker(1);
    feed(tracker, sideways, 0, 400);
    expect(feed(tracker, upright, 416, 400)).toBe(0);
  });
});
