import { describe, it, expect } from "vitest";
import {
  changedRecordIds,
  pickedToIds,
  recordHref,
  refsToPicked,
  unnamedRecordLabel,
  type RecordRef,
} from "./record-refs";

const part: RecordRef = {
  kind: "part",
  id: "p-1",
  label: "P-100 Bracket",
  href: "/parts?partId=p-1",
};
/** A file in a folder this reader cannot open: named to them as a file, and nothing else. */
const hiddenFile: RecordRef = { kind: "file", id: "f-1", label: null, href: null };

describe("recordHref", () => {
  it("opens the record itself, never its list", () => {
    expect(recordHref("part", "p-1")).toBe("/parts?partId=p-1");
    expect(recordHref("file", "f-1")).toBe("/vault?fileId=f-1");
    expect(recordHref("eco", "e-1")).toBe("/ecos/e-1");
    expect(recordHref("release", "r-1")).toBe("/releases/r-1");
  });
});

describe("pickedToIds", () => {
  it("sends an id for what was picked and nothing for the rest", () => {
    expect(
      pickedToIds(["part", "file", "release"], [{ kind: "part", id: "p-1", label: "P-100" }])
    ).toEqual({ partId: "p-1" });
    expect(pickedToIds(["part", "file", "release"], [])).toEqual({});
  });
});

describe("changedRecordIds", () => {
  const kinds = ["part", "file", "release"] as const;

  it("sends nothing when nothing changed", () => {
    expect(changedRecordIds(kinds, [part], refsToPicked([part]))).toEqual({});
  });

  it("sends the kind that was added, swapped or removed", () => {
    expect(changedRecordIds(kinds, [], [{ kind: "part", id: "p-2", label: "P-200" }])).toEqual({
      partId: "p-2",
    });
    expect(changedRecordIds(kinds, [part], [{ kind: "part", id: "p-2", label: "P-200" }])).toEqual({
      partId: "p-2",
    });
    expect(changedRecordIds(kinds, [part], [])).toEqual({ partId: null });
  });

  it("never unlinks a file the person could not see", () => {
    // The picker was never given the hidden file, so it is not among its values.
    const picked = refsToPicked([part, hiddenFile]);
    expect(picked).toEqual([{ kind: "part", id: "p-1", label: "P-100 Bracket" }]);
    expect(changedRecordIds(kinds, [part, hiddenFile], picked)).toEqual({});
  });
});

describe("unnamedRecordLabel", () => {
  it("says a file is named without saying which", () => {
    expect(unnamedRecordLabel("file")).toBe("A file you do not have access to");
  });
});
