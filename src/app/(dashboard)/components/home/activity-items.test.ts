import { describe, expect, it } from "vitest";
import type { SectionSwitches } from "@/lib/workspace-sections";
import {
  loadActivity,
  myRecordIds,
  newestRows,
  visibleWorkTypes,
  type ActivityRow,
} from "./activity-items";
import { eqValue, fakeScopedDb } from "./fake-scoped-db";

const NOW = new Date("2026-12-17T12:00:00Z");
const ALL_ON: SectionSwitches = { projects: true, changeLog: true, leadTimes: true, issues: true };
const ALL_OFF: SectionSwitches = {
  projects: false,
  changeLog: false,
  leadTimes: false,
  issues: false,
};
const caller = (permissions: string[]) => ({
  id: "u1",
  tenantId: "t1",
  roleId: "r1",
  role: { permissions },
});

function row(id: string, createdAt: string, entityType = "file"): ActivityRow {
  return {
    id,
    action: "file.checkin",
    entityType,
    entityId: `${entityType}-1`,
    createdAt,
    user: null,
  };
}

describe("newestRows", () => {
  it("merges several newest-first reads into one, newest first, without repeats", () => {
    const merged = newestRows(
      [
        [row("a", "2026-12-15"), row("b", "2026-12-10")],
        [row("c", "2026-12-16"), row("a", "2026-12-15")],
      ],
      3
    );
    expect(merged.map((r) => r.id)).toEqual(["c", "a", "b"]);
  });
});

describe("visibleWorkTypes", () => {
  it("adds issues with Issues on, and projects only with Projects on and project.view", () => {
    expect(visibleWorkTypes(caller([]), ALL_OFF)).toEqual(["file", "part", "bom", "eco"]);
    expect(visibleWorkTypes(caller([]), ALL_ON)).toEqual(["file", "part", "bom", "eco", "issue"]);
    expect(visibleWorkTypes(caller(["project.view"]), ALL_ON)).toContain("project");
    expect(visibleWorkTypes(caller(["*"]), ALL_OFF)).not.toContain("project");
  });
});

describe("myRecordIds", () => {
  it("collects what you created, reported, own and lead, changed in the last 30 days", async () => {
    const f = fakeScopedDb({
      files: (calls) => ({ data: eqValue(calls, "createdById") === "u1" ? [{ id: "f1" }] : [] }),
      issues: (calls) => ({
        data:
          eqValue(calls, "reporterId") === "u1"
            ? [{ id: "i1" }]
            : eqValue(calls, "ownerId") === "u1"
              ? [{ id: "i1" }, { id: "i2" }]
              : [],
      }),
      projects: { data: [{ id: "p1" }] },
      project_members: { data: [{ projectId: "p2" }, { projectId: "p1" }] },
    });
    const mine = await myRecordIds(f.db, caller(["project.view"]), ALL_ON, NOW);
    expect(Object.fromEntries(mine)).toEqual({
      file: ["f1"],
      issue: ["i1", "i2"],
      project: ["p1", "p2"],
    });
    const files = f.reads.find((r) => r.table === "files")!;
    expect(files.calls).toContainEqual(["gte", ["updatedAt", "2026-11-17T12:00:00.000Z"]]);
  });

  it("reads no issues or projects when the workspace has them off", async () => {
    const f = fakeScopedDb({});
    await myRecordIds(f.db, caller(["*"]), ALL_OFF, NOW);
    expect(f.tablesRead()).not.toContain("issues");
    expect(f.tablesRead()).not.toContain("projects");
    expect(f.tablesRead()).not.toContain("project_members");
  });

  it("reads no projects without project.view, even with Projects on", async () => {
    const f = fakeScopedDb({});
    await myRecordIds(f.db, caller(["file.edit"]), ALL_ON, NOW);
    expect(f.tablesRead()).not.toContain("projects");
    expect(f.tablesRead()).toContain("issues");
  });
});

describe("loadActivity", () => {
  it("Everyone else is the newest work on records, never your own actions or workspace setup", async () => {
    const f = fakeScopedDb({ audit_logs: { data: [row("a", "2026-12-16")] } });
    const rows = await loadActivity(f.db, caller([]), ALL_OFF, "everyone", NOW);
    expect(rows.map((r) => r.id)).toEqual(["a"]);
    expect(f.tablesRead()).toEqual(["audit_logs"]);
    const read = f.reads[0];
    expect(read.calls).toContainEqual(["in", ["entityType", ["file", "part", "bom", "eco"]]]);
    expect(read.calls).toContainEqual(["or", ["userId.is.null,userId.neq.u1"]]);
  });

  it("Mine reads only your records' rows, by anyone but you", async () => {
    const f = fakeScopedDb({
      ecos: { data: [{ id: "e1" }] },
      audit_logs: (calls) => ({
        data: eqValue(calls, "entityType") === "eco" ? [row("x", "2026-12-16", "eco")] : [],
      }),
    });
    const rows = await loadActivity(f.db, caller([]), ALL_OFF, "mine", NOW);
    expect(rows.map((r) => r.id)).toEqual(["x"]);
    const logRead = f.reads.find((r) => r.table === "audit_logs")!;
    expect(logRead.calls).toContainEqual(["in", ["entityId", ["e1"]]]);
    expect(logRead.calls).toContainEqual(["or", ["userId.is.null,userId.neq.u1"]]);
  });

  it("throws when a read fails, rather than showing an empty feed", async () => {
    const f = fakeScopedDb({ ecos: { data: [], error: { message: "boom" } } });
    await expect(loadActivity(f.db, caller([]), ALL_OFF, "mine", NOW)).rejects.toThrow(
      "Home could not read your ecos: boom"
    );
  });

  it("Mine is empty, with no audit read at all, for someone with nothing of their own", async () => {
    const f = fakeScopedDb({});
    expect(await loadActivity(f.db, caller([]), ALL_OFF, "mine", NOW)).toEqual([]);
    expect(f.tablesRead()).not.toContain("audit_logs");
  });
});
