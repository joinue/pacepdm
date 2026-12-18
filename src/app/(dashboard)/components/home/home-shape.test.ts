import { describe, expect, it } from "vitest";
import { DEFAULT_HOME_SHAPE, decodeHomeShape, encodeHomeShape } from "./home-shape";

describe("home shape cookie", () => {
  it("reads back what it wrote", () => {
    const shapes = [
      { gettingStarted: true, startActions: 3, needsYou: true, activity: true },
      { gettingStarted: false, startActions: 1, needsYou: false, activity: true },
      { gettingStarted: false, startActions: 0, needsYou: false, activity: false },
    ];
    for (const shape of shapes) expect(decodeHomeShape(encodeHomeShape(shape))).toEqual(shape);
    expect(encodeHomeShape(shapes[2])).toBe("-");
  });

  it("draws Home as it comes without a cookie, or with one it cannot read", () => {
    expect(decodeHomeShape(undefined)).toEqual(DEFAULT_HOME_SHAPE);
    expect(decodeHomeShape("")).toEqual(DEFAULT_HOME_SHAPE);
    expect(decodeHomeShape("s99.x")).toEqual(DEFAULT_HOME_SHAPE);
    expect(decodeHomeShape("<script>")).toEqual(DEFAULT_HOME_SHAPE);
  });
});
