import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SectionSwitches } from "@/lib/workspace-sections";

vi.mock("@/lib/approval-subject", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/approval-subject")>();
  return { ...actual, loadApprovalSubjects: vi.fn(async () => new Map()) };
});
vi.mock("@/lib/eco-sign-off", () => ({
  ecosAwaitingDirectDecision: vi.fn(async () => []),
}));
vi.mock("@/lib/folder-access", () => ({
  getFolderAccessScope: vi.fn(async () => ({ hidden: new Set(["secret-folder"]) })),
  canViewFolder: (scope: { hidden: Set<string> }, folderId: string) => !scope.hidden.has(folderId),
}));

import { ecosAwaitingDirectDecision } from "@/lib/eco-sign-off";
import {
  arrangeNeedsYou,
  loadNeedsYou,
  type NeedsYouItem,
  type NeedsYouKind,
} from "./needs-you-items";
import { fakeScopedDb } from "./fake-scoped-db";

const NOW = new Date("2026-12-17T12:00:00Z");
/** The workspace's today is passed in: the loader reads no clock of its own for dates. */
const CLOCK = { now: NOW, today: "2026-12-17" };
const ALL_ON: SectionSwitches = { projects: true, changeLog: true, leadTimes: true, issues: true };
const ALL_OFF: SectionSwitches = {
  projects: false,
  changeLog: false,
  leadTimes: false,
  issues: false,
};

function item(kind: NeedsYouKind, since: string, key = `${kind}:${since}`): NeedsYouItem {
  return { kind, key, title: key, detail: null, href: "/", since };
}

const fakeDb = fakeScopedDb;

const caller = (permissions: string[]) => ({
  id: "u1",
  tenantId: "t1",
  roleId: "r1",
  role: { permissions },
});

describe("arrangeNeedsYou", () => {
  it("puts urgent kinds first and the oldest first within a kind", () => {
    const { items } = arrangeNeedsYou([
      item("checkout", "2026-12-01"),
      item("approval", "2026-12-10"),
      item("issue", "2026-12-05"),
      item("approval", "2026-12-02"),
    ]);
    expect(items.map((i) => i.key)).toEqual([
      "approval:2026-12-02",
      "approval:2026-12-10",
      "issue:2026-12-05",
      "checkout:2026-12-01",
    ]);
  });

  it("caps the list and counts what was cut, per kind, including rows never fetched", () => {
    const approvals = Array.from({ length: 3 }, (_, i) => item("approval", `2026-12-0${i + 1}`));
    const checkouts = Array.from({ length: 2 }, (_, i) => item("checkout", `2026-11-0${i + 1}`));
    const { items, more } = arrangeNeedsYou([...approvals, ...checkouts], { approval: 7 }, 4);
    expect(items).toHaveLength(4);
    expect(more).toEqual({ approval: 4, checkout: 1 });
  });

  it("reports nothing more when everything fits", () => {
    expect(arrangeNeedsYou([item("issue", "2026-12-01")]).more).toEqual({});
  });
});

describe("loadNeedsYou", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lists approvals from your groups once per request, only while the request is open", async () => {
    const { db } = fakeDb({
      approval_group_members: { data: [{ groupId: "g1" }, { groupId: "g2" }] },
      approval_decisions: {
        data: [
          {
            id: "d1",
            createdAt: "2026-12-01",
            request: {
              id: "r1",
              title: "Release bracket",
              status: "PENDING",
              entityType: "file",
              entityId: "f1",
            },
          },
          {
            id: "d2",
            createdAt: "2026-12-02",
            request: {
              id: "r1",
              title: "Release bracket",
              status: "PENDING",
              entityType: "file",
              entityId: "f1",
            },
          },
          {
            id: "d3",
            createdAt: "2026-12-03",
            request: {
              id: "r2",
              title: "Recalled",
              status: "REJECTED",
              entityType: "eco",
              entityId: "e1",
            },
          },
        ],
      },
    });
    const { items } = await loadNeedsYou(db, caller([]), ALL_OFF, CLOCK);
    expect(items.filter((i) => i.kind === "approval").map((i) => i.title)).toEqual([
      "Release bracket",
    ]);
  });

  it("gives an approver with no permissions at all their approvals: group membership decides", async () => {
    const { db } = fakeDb({
      approval_group_members: { data: [{ groupId: "g1" }] },
      approval_decisions: {
        data: [
          {
            id: "d1",
            createdAt: "2026-12-01",
            request: {
              id: "r1",
              title: "ECO-0012",
              status: "PENDING",
              entityType: "eco",
              entityId: "e1",
            },
          },
        ],
      },
    });
    const { items } = await loadNeedsYou(db, caller([]), ALL_OFF, CLOCK);
    expect(items.map((i) => i.kind)).toEqual(["approval"]);
  });

  it("lists ECOs waiting for a direct decision, as the Approvals badge counts them", async () => {
    vi.mocked(ecosAwaitingDirectDecision).mockResolvedValueOnce([
      { id: "e9", ecoNumber: "ECO-0024", title: "Swap fastener", updatedAt: "2026-12-05" } as never,
    ]);
    const { db } = fakeDb({});
    const { items } = await loadNeedsYou(db, caller(["eco.approve"]), ALL_OFF, CLOCK);
    expect(items).toEqual([
      expect.objectContaining({ kind: "approval", title: "Swap fastener", href: "/ecos/e9" }),
    ]);
    expect(ecosAwaitingDirectDecision).toHaveBeenCalledWith(db, ["eco.approve"]);
  });

  it("does not list your own ECOs without eco.edit, which implementing and reworking need", async () => {
    const ecos = {
      data: [{ id: "e1", ecoNumber: "ECO-1", title: "Mine", updatedAt: "2026-12-01" }],
    };
    const without = fakeDb({ ecos });
    await loadNeedsYou(without.db, caller(["eco.create"]), ALL_OFF, CLOCK);
    expect(without.tablesRead()).not.toContain("ecos");

    const withEdit = fakeDb({ ecos });
    const { items } = await loadNeedsYou(withEdit.db, caller(["eco.edit"]), ALL_OFF, CLOCK);
    expect(items.map((i) => i.kind)).toEqual(["eco-rejected", "eco-approved"]);
  });

  it("treats the * permission as holding eco.edit and project.view", async () => {
    const f = fakeDb({});
    await loadNeedsYou(f.db, caller(["*"]), ALL_ON, CLOCK);
    expect(f.tablesRead()).toEqual(expect.arrayContaining(["ecos", "issues", "projects"]));
  });

  it("reads nothing about issues or projects when the workspace has them switched off", async () => {
    const f = fakeDb({});
    await loadNeedsYou(f.db, caller(["*"]), ALL_OFF, CLOCK);
    expect(f.tablesRead()).not.toContain("issues");
    expect(f.tablesRead()).not.toContain("projects");
  });

  it("needs project.view for projects you lead, even with Projects on", async () => {
    const f = fakeDb({});
    await loadNeedsYou(f.db, caller(["eco.edit"]), ALL_ON, CLOCK);
    expect(f.tablesRead()).not.toContain("projects");
  });

  it("splits due projects into overdue and soon, and leaves out finished stages", async () => {
    const { db } = fakeDb({
      projects: {
        data: [
          { id: "p1", name: "Late", targetDate: "2026-12-10", stageId: "s-build" },
          { id: "p2", name: "Soon", targetDate: "2026-12-24", stageId: "s-build" },
          { id: "p3", name: "Shipped", targetDate: "2026-12-01", stageId: "s-done" },
        ],
      },
      project_stages: {
        data: [
          { id: "s-build", name: "Build", isDone: false },
          { id: "s-done", name: "Done", isDone: true },
        ],
      },
    });
    const { items } = await loadNeedsYou(db, caller(["project.view"]), ALL_ON, CLOCK);
    expect(items.map((i) => [i.kind, i.title])).toEqual([
      ["project-overdue", "Late"],
      ["project-due", "Soon"],
    ]);
  });

  it("judges a project late on the workspace's today, not UTC's", async () => {
    // 18:00 in Phoenix on the 16th is already the 17th in UTC. A project due
    // on the 16th is due today there, not a day late.
    const { db, reads } = fakeDb({
      projects: { data: [{ id: "p1", name: "Gen 3", targetDate: "2026-12-16", stageId: "s" }] },
      project_stages: { data: [{ id: "s", name: "Build", isDone: false }] },
    });
    const { items } = await loadNeedsYou(db, caller(["project.view"]), ALL_ON, {
      now: new Date("2026-12-17T01:00:00Z"),
      today: "2026-12-16",
    });
    expect(items.map((i) => i.kind)).toEqual(["project-due"]);
    const read = reads.find((r) => r.table === "projects")!;
    expect(read.calls).toContainEqual(["lte", ["targetDate", "2026-12-30"]]);
  });

  it("lists only checkouts held a week or more, and does not name one in a folder you cannot open", async () => {
    const f = fakeDb({
      files: {
        data: [
          {
            id: "f1",
            name: "bracket.sldprt",
            checkedOutAt: "2026-12-01",
            folderId: "open",
            folder: { name: "Brackets" },
          },
          {
            id: "f2",
            name: "hidden.sldprt",
            checkedOutAt: "2026-12-02",
            folderId: "secret-folder",
            folder: null,
          },
        ],
        count: 2,
      },
    });
    const { items, more } = await loadNeedsYou(f.db, caller([]), ALL_OFF, CLOCK);
    expect(items.map((i) => i.title)).toEqual(["bracket.sldprt"]);
    expect(more.checkout).toBe(1);
    const files = f.reads.find((r) => r.table === "files")!;
    expect(files.calls).toContainEqual(["lte", ["checkedOutAt", "2026-12-10T12:00:00.000Z"]]);
    expect(files.calls).toContainEqual(["eq", ["checkedOutById", "u1"]]);
  });

  it("lists open issues you own and never ones that are closed", async () => {
    const f = fakeDb({
      issues: {
        data: [{ id: "i1", number: 4, title: "Hole misaligned", createdAt: "2026-12-01" }],
      },
    });
    const { items } = await loadNeedsYou(f.db, caller([]), ALL_ON, CLOCK);
    expect(items.map((i) => i.title)).toEqual(["Hole misaligned"]);
    const issues = f.reads.find((r) => r.table === "issues")!;
    expect(issues.calls).toContainEqual(["eq", ["ownerId", "u1"]]);
    expect(issues.calls).toContainEqual(["not", ["status", "in", "(RESOLVED,WONT_FIX)"]]);
  });

  it("throws when a read fails, rather than saying nothing is waiting", async () => {
    const { db } = fakeDb({ files: { data: [], error: { message: "column does not exist" } } });
    await expect(loadNeedsYou(db, caller([]), ALL_OFF, CLOCK)).rejects.toThrow(
      "Home could not read your checked-out files: column does not exist"
    );
  });

  it("gives a session with no permissions and nothing of its own an empty list, not an error", async () => {
    const { db } = fakeDb({});
    expect(await loadNeedsYou(db, caller([]), ALL_OFF, CLOCK)).toEqual({ items: [], more: {} });
  });
});
