import { describe, it, expect } from "vitest";
import { loadRecordHistory } from "./record-history";
import type { ScopedDb } from "./tenant-db";

/**
 * Which audit rows make up a record's history, and how the list is paged.
 * The sentences themselves are in record-history-text.test.ts.
 *
 * The database here is a small stand-in that records each query's filters, so
 * the tests can read exactly what was asked for.
 */

type Row = Record<string, unknown>;
interface Query {
  table: string;
  or: string[];
  eq: Record<string, unknown>;
  in: Record<string, unknown[]>;
  limit?: number;
}

function makeDb(tables: Record<string, Row[]>) {
  const queries: Query[] = [];
  function from(table: string) {
    const q: Query = { table, or: [], eq: {}, in: {} };
    queries.push(q);
    let range: [number, number] | null = null;
    const result = () => {
      let rows = [...(tables[table] ?? [])];
      for (const [col, val] of Object.entries(q.eq)) rows = rows.filter((r) => r[col] === val);
      for (const [col, vals] of Object.entries(q.in))
        rows = rows.filter((r) => vals.includes(r[col]));
      if (range) rows = rows.slice(range[0], range[1] + 1);
      if (q.limit !== undefined) rows = rows.slice(0, q.limit);
      return { data: rows, error: null };
    };
    const chain: Record<string, (...args: never[]) => unknown> = {
      select: () => chain,
      order: () => chain,
      is: () => chain,
      eq: (col: string, val: unknown) => ((q.eq[col] = val), chain),
      in: (col: string, vals: unknown[]) => ((q.in[col] = vals), chain),
      or: (expr: string) => (q.or.push(expr), chain),
      limit: (n: number) => ((q.limit = n), chain),
      range: (a: number, b: number) => ((range = [a, b]), chain),
      then: (resolve: (v: unknown) => unknown) => resolve(result()),
    };
    return chain;
  }
  return { db: { from } as unknown as ScopedDb, queries };
}

const FILE = "file-1";
const PART = "part-1";
const audit = (id: string, action: string, createdAt: string, over: Row = {}) => ({
  id,
  action,
  entityType: "file",
  entityId: FILE,
  userId: "u-ana",
  details: {},
  createdAt,
  ...over,
});

describe("loadRecordHistory — a file", () => {
  const tables = () => ({
    // Newest first, as the query orders them.
    audit_logs: [
      audit("a4", "file.checkin", "2026-12-16T16:24:32", { details: { version: 2 } }),
      audit("a3", "file.download", "2026-12-16T16:24:10", { details: { version: 1 } }),
      audit("a2", "file.checkout", "2026-12-16T16:24:01"),
      audit("a1", "file.upload", "2026-12-16T16:22:46", { details: { version: 1 } }),
    ],
    tenant_users: [{ id: "u-ana", fullName: "Ana Ruiz" }],
    files: [{ id: FILE, name: "bracket-drawing.pdf", folderId: "fo1" }],
    file_versions: [
      {
        fileId: FILE,
        version: 1,
        revision: "A",
        comment: "Initial upload",
        createdAt: "2026-12-16T16:22:46",
      },
      {
        fileId: FILE,
        version: 2,
        revision: "A",
        comment: "Hole 6.5 mm",
        createdAt: "2026-12-16T16:24:32",
      },
    ],
  });

  it("reads the file's own rows, newest first, with who did each", async () => {
    const { db, queries } = makeDb(tables());
    const page = await loadRecordHistory(db, { type: "file", id: FILE });

    const read = queries.find((q) => q.table === "audit_logs")!;
    expect(read.or).toEqual([`and(entityType.eq.file,entityId.eq.${FILE})`]);
    expect(page.events.map((e) => [e.text, e.actor, e.detail])).toEqual([
      ["Checked in version 2.", "Ana Ruiz", "Hole 6.5 mm"],
      ["Checked out.", "Ana Ruiz", null],
      ["Uploaded as version 1.", "Ana Ruiz", null],
    ]);
    expect(page.nextBefore).toBeNull();
  });

  it("asks for one row past the page, and hands back a cursor when there is an older page", async () => {
    const { db, queries } = makeDb(tables());
    const page = await loadRecordHistory(db, { type: "file", id: FILE }, { limit: 2 });

    expect(queries.find((q) => q.table === "audit_logs")!.limit).toBe(3);
    // The download on the page is not shown, but the page still ends at it.
    expect(page.events.map((e) => e.id)).toEqual(["a4"]);
    expect(page.nextBefore).toBe("2026-12-16T16:24:10|a3");
  });

  it("continues from a cursor, breaking ties on the row id", async () => {
    const { db, queries } = makeDb(tables());
    await loadRecordHistory(db, { type: "file", id: FILE }, { before: "2026-12-16T16:24:10|a3" });

    expect(queries.find((q) => q.table === "audit_logs")!.or[1]).toBe(
      "createdAt.lt.2026-12-16T16:24:10,and(createdAt.eq.2026-12-16T16:24:10,id.lt.a3)"
    );
  });

  it("ignores a cursor that is not a timestamp and an id", async () => {
    const { db, queries } = makeDb(tables());
    await loadRecordHistory(db, { type: "file", id: FILE }, { before: "x),or(tenantId.neq.t|a3" });
    expect(queries.find((q) => q.table === "audit_logs")!.or).toHaveLength(1);
  });

  it("keeps the page size within bounds", async () => {
    const { db, queries } = makeDb(tables());
    await loadRecordHistory(db, { type: "file", id: FILE }, { limit: 5000 });
    expect(queries.find((q) => q.table === "audit_logs")!.limit).toBe(101);
  });
});

describe("loadRecordHistory — a part", () => {
  const tables = () => ({
    eco_items: [
      { partId: PART, ecoId: "eco-1" },
      { partId: PART, ecoId: "eco-1" },
      { partId: "part-OTHER", ecoId: "eco-9" },
    ],
    part_files: [
      {
        partId: PART,
        fileId: "f-open",
        file: { id: "f-open", folderId: "fo-open", deletedAt: null },
      },
      {
        partId: PART,
        fileId: "f-hidden",
        file: { id: "f-hidden", folderId: "fo-secret", deletedAt: null },
      },
      {
        partId: PART,
        fileId: "f-trash",
        file: { id: "f-trash", folderId: "fo-open", deletedAt: "2026-12-01" },
      },
    ],
    audit_logs: [
      audit("p2", "part.eco_released", "2026-12-16T16:34:31", {
        entityType: "part",
        entityId: PART,
        details: { ecoId: "eco-1", ecoNumber: "ECO-0011", fromRevision: "A", toRevision: "B" },
      }),
      audit("e1", "eco.status_change", "2026-12-16T16:34:15", {
        entityType: "eco",
        entityId: "eco-1",
        details: { from: "IN_REVIEW", to: "APPROVED" },
      }),
      audit("f1", "file.transition", "2026-12-16T16:25:06", {
        entityId: "f-open",
        details: { from: "WIP", to: "In Review" },
      }),
    ],
    ecos: [{ id: "eco-1", ecoNumber: "ECO-0011" }],
    files: [{ id: "f-open", name: "bracket-drawing.pdf", folderId: "fo-open" }],
    parts: [{ id: PART, partNumber: "RVW-1001" }],
    tenant_users: [{ id: "u-ana", fullName: "Ana Ruiz" }],
  });
  const canSeeFile = (f: { folderId: string | null }) => f.folderId === "fo-open";

  it("follows the ECOs that carried it and its visible documents", async () => {
    const { db, queries } = makeDb(tables());
    const page = await loadRecordHistory(db, { type: "part", id: PART }, { canSeeFile });

    expect(queries.find((q) => q.table === "audit_logs")!.or[0]).toBe(
      [
        `and(entityType.eq.part,entityId.eq.${PART})`,
        "and(entityType.eq.eco,entityId.in.(eco-1),action.in.(eco.status_change,eco.implemented))",
        "and(entityType.eq.file,entityId.in.(f-open),action.in.(file.transition,file.bulk_transition,file.transition.approved,file.eco_implemented,file.eco_obsoleted))",
      ].join(",")
    );
    expect(page.events.map((e) => e.text)).toEqual([
      "Released at Rev B by ECO-0011 (was Rev A).",
      "ECO-0011: Approved.",
      "bracket-drawing.pdf: Moved from WIP to In Review.",
    ]);
    expect(page.events[0].link).toEqual({ href: "/ecos/eco-1", label: "ECO-0011" });
  });

  it("does not follow a document in a folder the caller cannot view, or one in the trash", async () => {
    const { db, queries } = makeDb(tables());
    await loadRecordHistory(db, { type: "part", id: PART }, { canSeeFile });
    const targets = queries.find((q) => q.table === "audit_logs")!.or[0];
    expect(targets).not.toContain("f-hidden");
    expect(targets).not.toContain("f-trash");
  });
});
