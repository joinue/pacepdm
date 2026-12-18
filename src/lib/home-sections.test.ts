import { describe, expect, it } from "vitest";
import { arrangeHomeSections, HOME_SECTION_IDS, withRearranged } from "./home-sections";

describe("arrangeHomeSections", () => {
  it("is the default order when nothing was saved", () => {
    expect(arrangeHomeSections([])).toEqual(HOME_SECTION_IDS);
  });

  it("puts the person's order first, pinned sections on top, the rest after", () => {
    const order = arrangeHomeSections(["activity", "start-something", "pick-up", "activity"]);
    expect(order.slice(0, 3)).toEqual(["start-something", "activity", "pick-up"]);
    expect(order).toHaveLength(HOME_SECTION_IDS.length);
    expect(new Set(order).size).toBe(order.length);
    // Never placed: after theirs, in the default order.
    expect(order.slice(3)).toEqual(
      HOME_SECTION_IDS.filter((id) => !["start-something", "activity", "pick-up"].includes(id))
    );
  });
});

describe("withRearranged", () => {
  it("saves no order when nothing was moved, so later sections land where they belong", () => {
    const shown = arrangeHomeSections([]).filter((id) => id !== "start-something");
    expect(withRearranged(arrangeHomeSections([]), shown)).toEqual([]);
    // Moved back to the default by hand: also none.
    const moved = withRearranged(arrangeHomeSections([]), ["activity", "needs-you"]);
    expect(withRearranged(moved, ["needs-you", "activity"])).toEqual([]);
  });

  it("fills the shown sections' places in their new order, and leaves the rest where they were", () => {
    // They can see three sections, and moved Recent activity to the top.
    const next = withRearranged(arrangeHomeSections([]), ["activity", "needs-you", "whats-new"]);
    expect(next).toEqual([
      "activity",
      "team-queues",
      "your-reports",
      "pick-up",
      "your-projects",
      "change-pipeline",
      "needs-you",
      "whats-new",
    ]);
  });
});
