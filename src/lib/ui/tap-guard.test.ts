import { beforeEach, describe, expect, test } from "bun:test";
import { allowAction, holdActions, resetTapGuard, TAP_GUARD_MS } from "./tap-guard";

describe("tap guard", () => {
  beforeEach(resetTapGuard);

  test("the first action is allowed", () => {
    expect(allowAction(1000)).toBe(true);
  });

  test("a second action inside the window is ignored", () => {
    expect(allowAction(1000)).toBe(true);
    expect(allowAction(1150)).toBe(false);
  });

  test("an ignored action does not extend the window", () => {
    expect(allowAction(1000)).toBe(true);
    expect(allowAction(1300)).toBe(false);
    expect(allowAction(1000 + TAP_GUARD_MS)).toBe(true);
  });

  test("actions 500 ms apart both count", () => {
    expect(allowAction(1000)).toBe(true);
    expect(allowAction(1500)).toBe(true);
  });

  test("holdActions blocks the next tap even right after a counted one", () => {
    expect(allowAction(1000)).toBe(true);
    holdActions(1300);
    expect(allowAction(1500)).toBe(false);
    expect(allowAction(1300 + TAP_GUARD_MS)).toBe(true);
  });
});
