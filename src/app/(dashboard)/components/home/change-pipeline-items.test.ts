import { describe, expect, it } from "vitest";
import { loadChangePipeline, PIPELINE_STATUSES } from "./change-pipeline-items";
import { eqValue, fakeScopedDb, type FakeTable } from "./fake-scoped-db";

const NOW = new Date("2026-12-18T12:00:00Z");

/** ecos answers three reads: your recent ECOs, a count per status, the longest waiting. */
function ecos(opts: {
  createdByYou?: number;
  byStatus?: Record<string, number>;
  longest?: unknown[];
}): FakeTable {
  return (calls) => {
    if (eqValue(calls, "createdById")) return { data: [], count: opts.createdByYou ?? 0 };
    const status = eqValue(calls, "status") as string | undefined;
    if (status) return { data: [], count: opts.byStatus?.[status] ?? 0 };
    return { data: opts.longest ?? [] };
  };
}

describe("loadChangePipeline", () => {
  it("is not shown to someone in no approval group who has created no ECO lately", async () => {
    const { db, reads } = fakeScopedDb({
      approval_group_members: { data: [], count: 0 },
      ecos: ecos({ createdByYou: 0, byStatus: { DRAFT: 4 } }),
    });
    expect(await loadChangePipeline(db, "u1", NOW)).toBeNull();
    // Only the two involvement counts ran.
    expect(reads).toHaveLength(2);
  });

  it("counts each step for an approval group member, and names the longest waiting", async () => {
    const { db } = fakeScopedDb({
      approval_group_members: { data: [], count: 1 },
      ecos: ecos({
        byStatus: { DRAFT: 2, SUBMITTED: 1, APPROVED: 3 },
        longest: [
          {
            id: "e9",
            ecoNumber: "ECO-0009",
            title: "Thicker wall",
            updatedAt: "2026-12-10T00:00:00Z",
          },
        ],
      }),
    });
    const pipeline = await loadChangePipeline(db, "u1", NOW);
    expect(pipeline?.steps.map((s) => [s.status, s.count])).toEqual(
      PIPELINE_STATUSES.map((s) => [s, { DRAFT: 2, SUBMITTED: 1, APPROVED: 3 }[s] ?? 0])
    );
    expect(pipeline?.steps.map((s) => s.status)).not.toContain("IMPLEMENTED");
    expect(pipeline?.longest).toEqual({
      id: "e9",
      title: "ECO-0009 Thicker wall",
      since: "2026-12-10T00:00:00Z",
    });
  });

  it("shows to someone who created an ECO lately, counted since 90 days ago", async () => {
    const { db, reads } = fakeScopedDb({
      approval_group_members: { data: [], count: 0 },
      ecos: ecos({ createdByYou: 1, byStatus: { DRAFT: 1 } }),
    });
    const pipeline = await loadChangePipeline(db, "u1", NOW);
    expect(pipeline?.longest).toBeNull();
    const yours = reads.find((r) => r.table === "ecos" && eqValue(r.calls, "createdById"))!;
    expect(yours.calls).toContainEqual(["gte", ["createdAt", "2026-09-19T12:00:00.000Z"]]);
  });

  it("is not shown when nothing is in the pipeline", async () => {
    const { db } = fakeScopedDb({
      approval_group_members: { data: [], count: 1 },
      ecos: ecos({}),
    });
    expect(await loadChangePipeline(db, "u1", NOW)).toBeNull();
  });

  it("says so when a count fails, rather than showing zero", async () => {
    const { db } = fakeScopedDb({
      approval_group_members: { data: [], count: 0, error: { message: "boom" } },
      ecos: ecos({}),
    });
    await expect(loadChangePipeline(db, "u1", NOW)).rejects.toThrow();
  });
});
