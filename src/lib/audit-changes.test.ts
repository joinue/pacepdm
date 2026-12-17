import { describe, it, expect } from "vitest";
import { describeChanges, fieldChanges } from "./audit-changes";

describe("fieldChanges", () => {
  it("keeps what differs among the fields the update carries", () => {
    expect(
      fieldChanges(
        { name: "Acme", website: null, notes: "old" },
        { name: "Acme", website: "acme.test" },
        ["name", "website", "notes"]
      )
    ).toEqual({ website: { from: null, to: "acme.test" } });
  });

  it("treats empty and absent as the same", () => {
    expect(fieldChanges({ notes: null }, { notes: "" })).toEqual({});
  });
});

describe("describeChanges", () => {
  it("says each change, and what a list gained and lost", () => {
    expect(
      describeChanges({
        contactEmail: { from: null, to: "a@acme.test" },
        isActive: { from: true, to: false },
        permissions: { from: ["a", "b"], to: ["b", "c"] },
      })
    ).toBe("Contact email: none → a@acme.test. Active: on → off. Permissions: added c; removed a.");
  });

  it("is null for a row that recorded no changes", () => {
    expect(describeChanges(undefined)).toBeNull();
  });
});
