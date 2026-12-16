import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ScopedDb } from "./tenant-db";

/**
 * What an approval request is about, as something the approver can open: the
 * file with the revision and version under review, or the ECO.
 */

const access = vi.hoisted(() => ({
  getFolderAccessScope: vi.fn(),
  hidden: new Set<string>(),
}));
vi.mock("@/lib/folder-access", () => ({
  getFolderAccessScope: access.getFolderAccessScope,
  canViewFolder: (_scope: unknown, folderId: string) => !access.hidden.has(folderId),
}));

import { loadApprovalSubjects, subjectKey, withSubject } from "./approval-subject";

type Row = Record<string, unknown>;

function makeDb(tables: Record<string, Row[]>) {
  const asked: string[] = [];
  function from(table: string) {
    asked.push(table);
    let rows = [...(tables[table] ?? [])];
    const chain: Record<string, (...args: never[]) => unknown> = {
      select: () => chain,
      order: () => chain,
      // selectAll pages until an empty page, so the range has to be honoured.
      range: (from: number, to: number) => ((rows = rows.slice(from, to + 1)), chain),
      is: (col: string, val: unknown) => (
        (rows = rows.filter((r) => (r[col] ?? null) === val)),
        chain
      ),
      in: (col: string, vals: unknown[]) => (
        (rows = rows.filter((r) => vals.includes(r[col]))),
        chain
      ),
      then: (resolve: (v: unknown) => unknown) => resolve({ data: rows, error: null }),
    };
    return chain;
  }
  return { db: { from, tenantId: "tenant-1" } as unknown as ScopedDb, asked };
}

const user = { id: "u1", tenantId: "tenant-1", roleId: "r1", role: { permissions: [] } };
const file = (id: string, extra: Row = {}) => ({
  id,
  name: `${id}.pdf`,
  revision: "R2",
  currentVersion: 3,
  folderId: "folder-open",
  deletedAt: null,
  ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  access.hidden = new Set();
  access.getFolderAccessScope.mockResolvedValue({});
});

describe("loadApprovalSubjects", () => {
  it("gives a file its vault link and the revision and version under review", async () => {
    const { db } = makeDb({ files: [file("f1")] });
    const subjects = await loadApprovalSubjects(db, user, [{ entityType: "file", entityId: "f1" }]);

    expect(subjects.get("file:f1")).toEqual({
      kind: "file",
      id: "f1",
      href: "/vault?fileId=f1",
      name: "f1.pdf",
      revision: "R2",
      version: 3,
    });
  });

  it("gives an ECO its own page and its number", async () => {
    const { db } = makeDb({ ecos: [{ id: "e1", ecoNumber: "ECO-0009" }] });
    const subjects = await loadApprovalSubjects(db, user, [{ entityType: "eco", entityId: "e1" }]);

    expect(subjects.get("eco:e1")).toEqual({
      kind: "eco",
      id: "e1",
      href: "/ecos/e1",
      ecoNumber: "ECO-0009",
    });
  });

  it("has no link for a file in a folder the caller cannot see", async () => {
    access.hidden = new Set(["folder-closed"]);
    const { db } = makeDb({ files: [file("f1"), file("f2", { folderId: "folder-closed" })] });
    const subjects = await loadApprovalSubjects(db, user, [
      { entityType: "file", entityId: "f1" },
      { entityType: "file", entityId: "f2" },
    ]);

    expect([...subjects.keys()]).toEqual(["file:f1"]);
  });

  it("has no link for a deleted file, or a record that is gone", async () => {
    const { db } = makeDb({ files: [file("f1", { deletedAt: "2026-12-01T00:00:00Z" })] });
    const subjects = await loadApprovalSubjects(db, user, [
      { entityType: "file", entityId: "f1" },
      { entityType: "eco", entityId: "gone" },
    ]);

    expect(subjects.size).toBe(0);
  });

  it("does not resolve folder access when no request is about a file", async () => {
    const { db } = makeDb({ ecos: [{ id: "e1", ecoNumber: "ECO-0009" }] });
    await loadApprovalSubjects(db, user, [{ entityType: "eco", entityId: "e1" }]);

    expect(access.getFolderAccessScope).not.toHaveBeenCalled();
  });

  it("asks for nothing when there are no requests", async () => {
    const { db, asked } = makeDb({});
    expect((await loadApprovalSubjects(db, user, [])).size).toBe(0);
    expect(asked).toEqual([]);
  });
});

describe("withSubject", () => {
  it("attaches the subject, or null when there is nothing to open", async () => {
    const { db } = makeDb({ files: [file("f1")] });
    const subjects = await loadApprovalSubjects(db, user, [{ entityType: "file", entityId: "f1" }]);

    const found = withSubject({ id: "req-1", entityType: "file", entityId: "f1" }, subjects);
    expect(found.subject?.href).toBe("/vault?fileId=f1");
    expect(found.id).toBe("req-1");
    expect(withSubject({ entityType: "file", entityId: "other" }, subjects).subject).toBeNull();
    expect(subjectKey({ entityType: "eco", entityId: "e1" })).toBe("eco:e1");
  });
});
