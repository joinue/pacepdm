import { describe, it, expect } from "vitest";
import { createFakeSupabase } from "@/lib/__mocks__/fake-supabase";
import type { ScopedDb } from "./tenant-db";
import {
  bomCreatorsToTell,
  bomNoticeMessage,
  describeReleased,
  listSome,
} from "./eco-release-notices";

/** Who is told what when an ECO releases its changes. */

describe("describeReleased", () => {
  it("names the parts with their new revision, the BOMs and the files", () => {
    expect(
      describeReleased({
        parts: [{ partNumber: "RVW-1001", toRevision: "Z" }],
        boms: ["Frame assembly"],
        files: ["bracket-drawing.pdf"],
        hiddenFiles: 0,
      })
    ).toBe("RVW-1001 at Rev Z, BOM Frame assembly and bracket-drawing.pdf");
  });

  it("counts, and never names, a file in a folder with its own access rules", () => {
    expect(describeReleased({ parts: [], boms: [], files: ["open.pdf"], hiddenFiles: 2 })).toBe(
      "open.pdf, and 2 files in restricted folders"
    );
    expect(describeReleased({ parts: [], boms: [], files: [], hiddenFiles: 1 })).toBe(
      "1 file in a restricted folder"
    );
  });

  it("is empty when nothing was released, and stops listing after a few", () => {
    expect(describeReleased({ parts: [], boms: [], files: [], hiddenFiles: 0 })).toBe("");
    expect(listSome(["a", "b", "c", "d", "e", "f"], 4)).toBe("a, b, c, d and 2 more");
  });
});

describe("bomCreatorsToTell", () => {
  const released = [{ id: "p1", partNumber: "RVW-1001", toRevision: "Z" }];
  const bom = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    tenantId: "t1",
    name: `BOM ${id}`,
    revision: "R2",
    status: "RELEASED",
    createdById: "u-ana",
    supersededById: null,
    deletedAt: null,
    ...extra,
  });
  const setup = (boms: Record<string, unknown>[]) =>
    createFakeSupabase({
      boms,
      bom_items: [
        ...boms.map((b, i) => ({ id: `line-${i}`, bomId: b.id, partId: "p1" })),
        { id: "other", bomId: "b-unrelated", partId: "p-other" },
      ],
    }).client as unknown as ScopedDb;

  it("gives the creator of a BOM one notice naming their BOM and the part", async () => {
    const [notice, ...rest] = await bomCreatorsToTell(setup([bom("b1")]), released);

    expect(rest).toEqual([]);
    expect(notice).toEqual({
      creatorId: "u-ana",
      boms: [{ id: "b1", name: "BOM b1", revision: "R2" }],
      parts: ["RVW-1001 at Rev Z"],
    });
    expect(bomNoticeMessage(notice, "ECO-0011")).toBe(
      "RVW-1001 at Rev Z was released by ECO-0011. It is on your BOM BOM b1 Rev R2."
    );
  });

  it("is one notice for someone with several BOMs, and one each for different people", async () => {
    const notices = await bomCreatorsToTell(
      setup([bom("b1"), bom("b2"), bom("b3", { createdById: "u-ben" })]),
      released
    );

    const ana = notices.find((n) => n.creatorId === "u-ana")!;
    expect(notices).toHaveLength(2);
    expect(ana.boms.map((b) => b.id).sort()).toEqual(["b1", "b2"]);
    expect(bomNoticeMessage(ana, "ECO-0011")).toMatch(
      /on your BOMs BOM b1 Rev R2 and BOM b2 Rev R2\.$/
    );
  });

  it("says nothing about a BOM nobody builds from: obsolete, superseded or deleted", async () => {
    const notices = await bomCreatorsToTell(
      setup([
        bom("b1", { status: "OBSOLETE" }),
        bom("b2", { supersededById: "b9" }),
        bom("b3", { deletedAt: "2026-12-01T00:00:00Z" }),
        bom("b4", { createdById: null }),
      ]),
      released
    );
    expect(notices).toEqual([]);
  });

  it("asks nothing when no part was released", async () => {
    expect(await bomCreatorsToTell(setup([bom("b1")]), [])).toEqual([]);
  });
});
