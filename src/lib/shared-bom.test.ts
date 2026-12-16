import { describe, it, expect } from "vitest";
import { pickSharedBom, type SharedBomRevision } from "./shared-bom";

function rev(
  revision: string,
  status: string,
  over: Partial<SharedBomRevision> = {}
): SharedBomRevision {
  return {
    id: revision,
    name: "Gearbox",
    revision,
    status,
    previousRevisionId: null,
    supersededById: null,
    ...over,
  };
}

describe("pickSharedBom", () => {
  it("shows the released revision, not a draft made from it", () => {
    const pick = pickSharedBom([rev("A", "RELEASED"), rev("B", "DRAFT")], false);
    expect(pick).toMatchObject({ kind: "show", isPreliminary: false, bom: { revision: "A" } });
  });

  it("follows the BOM when a newer revision is released", () => {
    // The link was made for Rev A. Rev B replaced it; the link shows Rev B.
    const pick = pickSharedBom(
      [rev("A", "OBSOLETE", { supersededById: "B" }), rev("B", "RELEASED")],
      false
    );
    expect(pick).toMatchObject({ kind: "show", bom: { revision: "B" } });
  });

  it("shows nothing of a BOM that has never been released", () => {
    expect(pickSharedBom([rev("A", "DRAFT")], false)).toEqual({ kind: "not_released" });
    expect(pickSharedBom([rev("A", "APPROVED")], false)).toEqual({ kind: "not_released" });
  });

  it("shows a draft, marked preliminary, on a link that includes work in progress", () => {
    const pick = pickSharedBom([rev("A", "RELEASED"), rev("B", "IN_REVIEW")], true);
    expect(pick).toMatchObject({ kind: "show", isPreliminary: true, bom: { revision: "B" } });
  });

  it("does not mark the released revision preliminary on such a link", () => {
    const pick = pickSharedBom([rev("A", "RELEASED")], true);
    expect(pick).toMatchObject({ kind: "show", isPreliminary: false });
  });

  it("withdraws a BOM made obsolete with nothing replacing it, on either kind of link", () => {
    expect(pickSharedBom([rev("A", "OBSOLETE")], false)).toEqual({ kind: "withdrawn" });
    expect(pickSharedBom([rev("A", "OBSOLETE")], true)).toEqual({ kind: "withdrawn" });
  });

  it("has nothing to show for a BOM that is gone", () => {
    expect(pickSharedBom([], false)).toEqual({ kind: "not_released" });
  });
});
