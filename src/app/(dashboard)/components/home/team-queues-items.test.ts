import { describe, expect, it, vi } from "vitest";
import type { SectionSwitches } from "@/lib/workspace-sections";

vi.mock("@/lib/folder-access", () => ({
  getFolderAccessScope: vi.fn(async () => ({ hidden: new Set(["secret-folder"]) })),
  canViewFolder: (scope: { hidden: Set<string> }, folderId: string) => !scope.hidden.has(folderId),
}));

import { loadTeamQueues, workableQueues } from "./team-queues-items";
import { available } from "./team-queues";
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

describe("workableQueues (check 1)", () => {
  it("gives each queue to whoever holds its own area's permission, never by role", () => {
    expect(workableQueues(caller(["issue.manage"]), ALL_ON)).toEqual(["issues"]);
    expect(workableQueues(caller(["leadtime.edit"]), ALL_ON)).toEqual(["lead-times"]);
    expect(workableQueues(caller(["eco.edit"]), ALL_ON)).toEqual(["ecos"]);
    expect(workableQueues(caller(["*"]), ALL_ON)).toEqual([
      "issues",
      "lead-times",
      "ecos",
      "checkouts",
    ]);
  });

  it("gives anyone's checkouts only to someone who can release them", () => {
    // Releasing another person's checkout takes admin.settings too.
    expect(workableQueues(caller(["file.checkin"]), ALL_ON)).toEqual([]);
    expect(workableQueues(caller(["file.checkin", "admin.settings"]), ALL_ON)).toEqual([
      "checkouts",
    ]);
  });

  it("gives an account admin with only admin.users nothing", () => {
    expect(available(caller(["admin.users"]), ALL_ON)).toBe(false);
  });

  it("leaves out the issue and lead-time queues while those areas are off", () => {
    expect(workableQueues(caller(["*"]), ALL_OFF)).toEqual(["ecos", "checkouts"]);
  });
});

describe("loadTeamQueues", () => {
  it("counts new issues and names the one that has waited longest", async () => {
    const { db, reads } = fakeScopedDb({
      issues: {
        data: [{ id: "i1", number: 7, title: "Weld cracks", createdAt: "2026-12-10T00:00:00Z" }],
        count: 3,
      },
    });
    const lines = await loadTeamQueues(db, caller(["issue.manage"]), ALL_ON, NOW);
    expect(lines).toEqual([
      {
        kind: "issues",
        count: 3,
        oldest: { title: "ISS-0007 Weld cracks", detail: null, since: "2026-12-10T00:00:00Z" },
        href: "/issues?tab=new",
      },
    ]);
    expect(eqValue(reads[0].calls, "status")).toBe("OPEN");
  });

  it("shows nothing for an empty queue", async () => {
    const { db } = fakeScopedDb({ issues: { data: [], count: 0 } });
    expect(await loadTeamQueues(db, caller(["issue.manage"]), ALL_ON, NOW)).toEqual([]);
  });

  it("opens a single stale approved ECO, and the list for several", async () => {
    const eco = {
      id: "e1",
      ecoNumber: "ECO-0003",
      title: "Thicker plate",
      updatedAt: "2026-11-01",
    };
    const one = fakeScopedDb({ ecos: { data: [eco], count: 1 } });
    expect((await loadTeamQueues(one.db, caller(["eco.edit"]), ALL_ON, NOW))[0].href).toBe(
      "/ecos/e1"
    );
    const many = fakeScopedDb({ ecos: { data: [eco], count: 4 } });
    expect((await loadTeamQueues(many.db, caller(["eco.edit"]), ALL_ON, NOW))[0].href).toBe(
      "/ecos"
    );
    // Only those approved two weeks ago or more.
    const lte = many.reads[0].calls.find(([m]) => m === "lte");
    expect(lte?.[1]).toEqual(["updatedAt", "2026-12-03T12:00:00.000Z"]);
  });

  it("counts and names only checkouts in folders the reader can open", async () => {
    const { db } = fakeScopedDb({
      files: {
        data: [
          {
            id: "f-hidden",
            name: "Secret.SLDPRT",
            folderId: "secret-folder",
            checkedOutAt: "2026-10-01T00:00:00Z",
            checkedOutBy: { fullName: "Ana" },
          },
          {
            id: "f1",
            name: "Bracket.SLDPRT",
            folderId: "open",
            checkedOutAt: "2026-10-20T00:00:00Z",
            checkedOutBy: { fullName: "Ben" },
          },
        ],
      },
    });
    const [line] = await loadTeamQueues(
      db,
      caller(["file.checkin", "admin.settings"]),
      ALL_ON,
      NOW
    );
    expect(line).toMatchObject({
      kind: "checkouts",
      count: 1,
      oldest: { title: "Bracket.SLDPRT", detail: "Held by Ben" },
      href: "/vault?fileId=f1",
    });
  });

  it("reads no issue or lead-time table while those areas are off", async () => {
    const { db, tablesRead } = fakeScopedDb({});
    await loadTeamQueues(db, caller(["*"]), ALL_OFF, NOW);
    expect(tablesRead()).not.toContain("issues");
    expect(tablesRead()).not.toContain("equipment_lead_times");
  });

  it("fails loudly rather than showing an empty queue when a read fails", async () => {
    const { db } = fakeScopedDb({ issues: { data: [], error: { message: "boom" } } });
    await expect(loadTeamQueues(db, caller(["issue.manage"]), ALL_ON, NOW)).rejects.toThrow(
      /new issues/
    );
  });
});
