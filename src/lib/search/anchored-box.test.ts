import { describe, it, expect } from "vitest";
import {
  FIELD_INSET_PX,
  PALETTE_GUTTER_PX,
  PALETTE_TOP_MIN_PX,
  PALETTE_WIDTH_PX,
  anchoredBox,
} from "./anchored-box";

describe("anchoredBox", () => {
  it("centers on a pill in the middle of a wide window", () => {
    const box = anchoredBox({ top: 100, left: 900, width: 120, height: 28 }, 1920);
    expect(box.width).toBe(PALETTE_WIDTH_PX);
    expect(box.left + box.width / 2).toBeCloseTo(960, 0);
    // The panel starts as the field laid over the pill.
    expect(box.left + box.pillX).toBe(900 - FIELD_INSET_PX);
    expect(box.pillWidth).toBe(120 + FIELD_INSET_PX * 2);
  });

  it("holds to the right gutter for the header's pill beside the bell", () => {
    const box = anchoredBox({ top: 10, left: 1180, width: 120, height: 28 }, 1366);
    expect(box.left + box.width).toBe(1366 - PALETTE_GUTTER_PX);
    expect(box.left + box.pillX).toBe(1180 - FIELD_INSET_PX);
  });

  it("never opens above the window", () => {
    const box = anchoredBox({ top: 10, left: 1180, width: 120, height: 28 }, 1366);
    expect(box.top).toBe(PALETTE_TOP_MIN_PX);
  });

  it("narrows to the window, keeping both gutters", () => {
    const box = anchoredBox({ top: 10, left: 300, width: 120, height: 28 }, 500);
    expect(box.width).toBe(500 - PALETTE_GUTTER_PX * 2);
    expect(box.left).toBe(PALETTE_GUTTER_PX);
  });
});
