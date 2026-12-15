import { describe, it, expect } from "vitest";
import {
  avatarRow,
  boardColumns,
  cardsByLine,
  dateMoved,
  fieldsBefore,
  formatDay,
  initials,
  nameIn,
  patchProject,
  sortCards,
  updatedLabel,
  type BoardListEntry,
  type BoardProject,
} from "./board-model";

const entry = (id: string, sortOrder: number): BoardListEntry => ({
  id,
  name: id,
  tone: "muted",
  sortOrder,
  archivedAt: null,
});
const stages = [entry("concept", 0), entry("design", 1), entry("testing", 2)];
const lines = [entry("cutting", 0), entry("mounting", 1)];

const project = (id: string, over: Partial<BoardProject> = {}): BoardProject => ({
  id,
  name: id,
  description: null,
  productLineId: "cutting",
  stageId: "design",
  leadId: "raul",
  health: "ON_TRACK",
  sourcing: null,
  isAccessory: false,
  customerName: null,
  targetDate: "2027-03-15",
  baselineTargetDate: "2027-03-15",
  lastUpdateAt: null,
  createdAt: "2027-01-04T16:00:00Z",
  archivedAt: null,
  memberIds: [],
  updateOverdue: false,
  ...over,
});

const ids = (list: Array<{ id: string }>) => list.map((p) => p.id);

describe("sortCards", () => {
  it("orders by stage first, in the board's stage order", () => {
    const cards = [
      project("c", { stageId: "testing" }),
      project("a", { stageId: "concept" }),
      project("b", { stageId: "design" }),
    ];
    expect(ids(sortCards(cards, stages))).toEqual(["a", "b", "c"]);
  });

  it("then by target date, soonest first", () => {
    const cards = [
      project("later", { targetDate: "2027-06-01" }),
      project("sooner", { targetDate: "2027-02-01" }),
    ];
    expect(ids(sortCards(cards, stages))).toEqual(["sooner", "later"]);
  });

  it("then by name", () => {
    const cards = [project("b"), project("a")];
    expect(ids(sortCards(cards, stages))).toEqual(["a", "b"]);
  });

  it("puts a card whose stage is no longer listed last, not first", () => {
    const cards = [project("orphan", { stageId: "retired" }), project("a", { stageId: "testing" })];
    expect(ids(sortCards(cards, stages))).toEqual(["a", "orphan"]);
  });

  it("does not reorder the list it was given", () => {
    const cards = [project("b"), project("a")];
    sortCards(cards, stages);
    expect(ids(cards)).toEqual(["b", "a"]);
  });
});

describe("cardsByLine", () => {
  it("gives every line a column, empty or not", () => {
    const columns = cardsByLine([project("a")], lines, stages);
    expect(ids(columns.get("cutting")!)).toEqual(["a"]);
    expect(columns.get("mounting")).toEqual([]);
  });

  it("leaves out a card whose line is not on the board", () => {
    const columns = cardsByLine([project("a", { productLineId: "archived" })], lines, stages);
    expect([...columns.values()].flat()).toEqual([]);
  });
});

describe("boardColumns", () => {
  const lines = [{ id: "cutting" }, { id: "mounting" }, { id: "grinding" }];
  const card = { id: "p" } as BoardProject;

  it("keeps the lines that have a card, in the lines' own order", () => {
    const columns = new Map([
      ["grinding", [card]],
      ["cutting", [card, card]],
      ["mounting", []],
    ]);
    expect(boardColumns(lines, columns).map((line) => line.id)).toEqual(["cutting", "grinding"]);
  });

  it("is empty for a board with no cards, and for a line the map has never heard of", () => {
    expect(boardColumns(lines, new Map())).toEqual([]);
    expect(boardColumns(lines, new Map([["mounting", []]]))).toEqual([]);
  });
});

describe("initials", () => {
  it("takes the first and last name", () => {
    expect(initials("Raul Gomez")).toBe("RG");
    expect(initials("Ana María de la Cruz")).toBe("AC");
  });

  it("takes two letters of a single name", () => {
    expect(initials("Cristian")).toBe("CR");
  });

  it("has an answer for nobody", () => {
    expect(initials(null)).toBe("?");
    expect(initials("   ")).toBe("?");
  });
});

describe("avatarRow", () => {
  it("puts the lead first and counts what does not fit", () => {
    expect(avatarRow("lead", ["a", "b", "c", "d", "e"])).toEqual({
      shown: ["lead", "a", "b", "c"],
      extra: 2,
    });
  });

  it("does not show a lead twice who is also listed as a contributor", () => {
    expect(avatarRow("lead", ["lead", "a"])).toEqual({ shown: ["lead", "a"], extra: 0 });
  });

  it("works for a card with no lead", () => {
    expect(avatarRow(null, ["a"])).toEqual({ shown: ["a"], extra: 0 });
  });
});

describe("formatDay", () => {
  const now = new Date("2027-01-06T17:00:00Z");

  it("reads a stored date as that calendar day wherever the reader is", () => {
    expect(formatDay("2027-03-15", now, "en-US")).toBe("Mar 15");
    expect(formatDay("2027-03-01", now, "en-US")).toBe("Mar 1");
  });

  it("adds the year when it is not this one", () => {
    expect(formatDay("2028-03-15", now, "en-US")).toBe("Mar 15, 2028");
  });

  it("hands back what it cannot read", () => {
    expect(formatDay("soon", now, "en-US")).toBe("soon");
  });
});

describe("dateMoved", () => {
  it("is true once the target date differs from the one the card started with", () => {
    expect(dateMoved(project("a"))).toBe(false);
    expect(dateMoved(project("a", { targetDate: "2027-04-01" }))).toBe(true);
  });
});

describe("updatedLabel", () => {
  const now = new Date("2027-01-11T16:00:00Z");

  it("says so when there has been no update", () => {
    expect(updatedLabel(null, now)).toBe("No update yet");
  });

  it("counts whole days", () => {
    expect(updatedLabel("2027-01-11T15:00:00Z", now)).toBe("Updated today");
    expect(updatedLabel("2027-01-10T15:00:00Z", now)).toBe("Updated yesterday");
    expect(updatedLabel("2027-01-08T15:00:00Z", now)).toBe("Updated 3 days ago");
  });
});

describe("patchProject — a failed move restores only that card", () => {
  it("changes one card and leaves the others as the same objects", () => {
    const a = project("a");
    const b = project("b");
    const next = patchProject([a, b], "a", { productLineId: "mounting" });
    expect(next[0].productLineId).toBe("mounting");
    expect(next[1]).toBe(b);
  });

  it("puts back only the fields that were touched, keeping a refresh that landed in between", () => {
    const original = project("a", { productLineId: "cutting", health: "ON_TRACK" });
    const patch = { productLineId: "mounting" };
    const before = fieldsBefore(original, patch);

    // The move is shown, then the board refreshes: someone else blocked this
    // card and renamed another.
    let list = patchProject([original, project("b")], "a", patch);
    list = [{ ...list[0], health: "BLOCKED" }, project("b", { name: "renamed" })];

    // The server refuses the move.
    list = patchProject(list, "a", before);

    expect(list[0]).toMatchObject({ productLineId: "cutting", health: "BLOCKED" });
    expect(list[1].name).toBe("renamed");
  });
});

describe("nameIn", () => {
  const people = [{ id: "raul", fullName: "Raul" }];

  it("names the people it knows and admits to the ones it does not", () => {
    expect(nameIn(people, "raul")).toBe("Raul");
    expect(nameIn(people, "gone")).toBe("Someone");
    expect(nameIn(people, null)).toBe("Nobody");
  });
});
