import { describe, it, expect } from "vitest";
import { createFakeSupabase } from "@/lib/__mocks__/fake-supabase";
import type { ScopedDb } from "./tenant-db";
import { describeUnreleasedLines, unreleasedBomLines } from "./bom-release-check";

/**
 * What the person releasing a BOM is shown first: the lines that are not
 * released. A BOM with a WIP part on it used to go to Released with nothing
 * said.
 */

const BOM = "bom-1";
const line = (id: string, extra: Record<string, unknown>) => ({
  id,
  bomId: BOM,
  itemNumber: id,
  partNumber: null,
  name: null,
  partId: null,
  linkedBomId: null,
  ...extra,
});

function setup(items: Record<string, unknown>[]) {
  const fake = createFakeSupabase({
    bom_items: [...items, line("999", { bomId: "another-bom", partId: "p-wip" })],
    parts: [
      { id: "p-rel", tenantId: "t1", partNumber: "RVW-1001", lifecycleState: "Released" },
      { id: "p-wip", tenantId: "t1", partNumber: "PRT-00001", lifecycleState: "WIP" },
    ],
    boms: [
      {
        id: "b-rel",
        tenantId: "t1",
        name: "Bracket sub-assembly",
        revision: "R2",
        status: "RELEASED",
      },
      { id: "b-draft", tenantId: "t1", name: "Cover sub-assembly", revision: "Z", status: "DRAFT" },
    ],
  });
  return fake.client as unknown as ScopedDb;
}

describe("unreleasedBomLines", () => {
  it("lists a line whose part is not released, and says its state", async () => {
    const lines = await unreleasedBomLines(
      setup([line("001", { partId: "p-rel" }), line("002", { partId: "p-wip" })]),
      BOM
    );

    expect(lines).toEqual([{ itemNumber: "002", label: "PRT-00001", why: "WIP" }]);
    expect(describeUnreleasedLines(lines)).toBe("1 line is not released: 002 PRT-00001 (WIP)");
  });

  it("lists a sub-assembly that is not a released BOM, and a line linked to nothing", async () => {
    const lines = await unreleasedBomLines(
      setup([
        line("001", { linkedBomId: "b-rel" }),
        line("002", { linkedBomId: "b-draft" }),
        line("003", { name: "Loctite 243" }),
      ]),
      BOM
    );

    expect(lines).toEqual([
      { itemNumber: "002", label: "Cover sub-assembly Rev Z", why: "sub-assembly is Draft" },
      { itemNumber: "003", label: "Loctite 243", why: "not linked to a part" },
    ]);
  });

  it("is empty when every line is released", async () => {
    const lines = await unreleasedBomLines(
      setup([line("001", { partId: "p-rel" }), line("002", { linkedBomId: "b-rel" })]),
      BOM
    );
    expect(lines).toEqual([]);
    expect(describeUnreleasedLines(lines)).toBe("");
  });

  it("does not count what the same ECO is about to release", async () => {
    const db = setup([line("001", { partId: "p-wip" }), line("002", { linkedBomId: "b-draft" })]);

    expect(
      await unreleasedBomLines(db, BOM, {
        releasing: { partIds: ["p-wip"], bomIds: ["b-draft"] },
      })
    ).toEqual([]);
    expect(await unreleasedBomLines(db, BOM)).toHaveLength(2);
  });
});

describe("describeUnreleasedLines", () => {
  it("names the first few and counts the rest", () => {
    const many = Array.from({ length: 7 }, (_, i) => ({
      itemNumber: `00${i + 1}`,
      label: `P-${i + 1}`,
      why: "WIP",
    }));
    expect(describeUnreleasedLines(many, 2)).toBe(
      "7 lines are not released: 001 P-1 (WIP), 002 P-2 (WIP), and 5 more"
    );
  });
});
