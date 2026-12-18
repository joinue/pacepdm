import { describe, it, expect } from "vitest";
import { createFakeSupabase } from "@/lib/__mocks__/fake-supabase";
import type { ScopedDb } from "./tenant-db";
import type { HistoryContext } from "./record-history-text";
import {
  loadAuditLog,
  plainSummary,
  recordOf,
  recordsForActivity,
  resolveAuditSearch,
} from "./audit-log";

/**
 * The audit log read: paged, searched on the server, each row naming its
 * record and never showing a raw id.
 */

const PART = "11111111-1111-4111-8111-111111111111";
const FILE = "22222222-2222-4222-8222-222222222222";
const ECO = "33333333-3333-4333-8333-333333333333";
const BOM = "44444444-4444-4444-8444-444444444444";
const OTHER_PART = "55555555-5555-4555-8555-555555555555";
const TOKEN = "66666666-6666-4666-8666-666666666666";

const carol = { fullName: "Carol", email: "carol@example.com" };
const row = (n: number, extra: Record<string, unknown>) => ({
  id: `a${String(n).padStart(3, "0")}`,
  tenantId: "t1",
  userId: "u1",
  user: carol,
  createdAt: `2026-12-16T10:${String(n).padStart(2, "0")}:00.000Z`,
  details: null,
  ...extra,
});

function setup(audit: Record<string, unknown>[]) {
  const fake = createFakeSupabase({
    audit_logs: audit,
    parts: [
      { id: PART, tenantId: "t1", partNumber: "RVW-1001", name: "Mounting bracket" },
      { id: OTHER_PART, tenantId: "t1", partNumber: "ZZZ-9", name: "Spacer" },
    ],
    files: [
      { id: FILE, tenantId: "t1", name: "bracket-drawing.pdf", partNumber: null, folderId: "f" },
    ],
    ecos: [{ id: ECO, tenantId: "t1", ecoNumber: "ECO-0011", title: "Hole 6.5 to 7.0" }],
    boms: [{ id: BOM, tenantId: "t1", name: "Frame assembly", revision: "R2" }],
    issues: [{ id: "issue-1", tenantId: "t1", number: 12, title: "Hole misaligned" }],
    projects: [{ id: "project-1", tenantId: "t1", name: "Gen 3 frame" }],
    tenant_users: [{ id: "u1", tenantId: "t1", ...carol }],
    eco_items: [{ id: "ei1", ecoId: ECO, partId: PART, fileId: null }],
    bom_items: [{ id: "bi1", bomId: BOM, partId: PART }],
    part_files: [{ id: "pf1", partId: PART, fileId: FILE }],
    file_versions: [],
    releases: [],
  });
  return fake.client as unknown as ScopedDb;
}

describe("resolveAuditSearch", () => {
  it("follows a part number to its ECOs, its BOMs and its linked files", async () => {
    const targets = await resolveAuditSearch(setup([]), "RVW-1001");
    expect(targets.entityIds.sort()).toEqual([PART, FILE, ECO, BOM].sort());
    expect(targets.truncated).toBe(false);
  });

  it("finds people by name, for the rows they made", async () => {
    expect((await resolveAuditSearch(setup([]), "carol")).userIds).toEqual(["u1"]);
  });
});

describe("loadAuditLog", () => {
  const log = [
    row(1, { action: "part.create", entityType: "part", entityId: PART }),
    row(2, {
      action: "eco.status_change",
      entityType: "eco",
      entityId: ECO,
      details: { from: "IN_REVIEW", to: "APPROVED" },
    }),
    row(3, { action: "bom.create", entityType: "bom", entityId: BOM, details: { name: "Frame" } }),
    row(4, { action: "part.create", entityType: "part", entityId: OTHER_PART }),
    row(5, {
      action: "file.download",
      entityType: "file",
      entityId: FILE,
      details: { name: "bracket-drawing.pdf", version: 3 },
    }),
  ];

  it("finds every row about a part, and about the ECOs and BOMs it was on", async () => {
    const page = await loadAuditLog(setup(log), { q: "RVW-1001" });

    expect(page.rows.map((r) => r.entityType).sort()).toEqual(["bom", "eco", "file", "part"]);
    // The other part's row is the one thing left out.
    expect(page.rows.some((r) => r.entityId === OTHER_PART)).toBe(false);
  });

  it("names each record and links to it", async () => {
    const page = await loadAuditLog(setup(log), {});
    const records = Object.fromEntries(page.rows.map((r) => [r.entityId, r.record]));

    expect(records[PART]).toEqual({ label: "RVW-1001", href: `/parts?partId=${PART}` });
    expect(records[ECO]).toEqual({ label: "ECO-0011", href: `/ecos/${ECO}` });
    expect(records[BOM]).toEqual({ label: "Frame assembly Rev R2", href: `/boms/${BOM}` });
    expect(records[FILE]).toEqual({ label: "bracket-drawing.pdf", href: `/vault?fileId=${FILE}` });
  });

  it("writes what happened as a sentence, with who did it", async () => {
    const page = await loadAuditLog(setup(log), {});
    const download = page.rows.find((r) => r.action === "file.download")!;

    expect(download.summary).toBe("Downloaded version 3.");
    expect(download.user).toEqual(carol);
    // The stored row is kept for the expander and the export.
    expect(download.details).toEqual({ name: "bracket-drawing.pdf", version: 3 });
  });

  it("filters by action, record type, person and dates", async () => {
    const db = setup(log);
    const ids = async (query: Parameters<typeof loadAuditLog>[1]) =>
      (await loadAuditLog(db, query)).rows.map((r) => r.id).sort();

    expect(await ids({ action: "part.create" })).toEqual(["a001", "a004"]);
    expect(await ids({ entityType: "eco" })).toEqual(["a002"]);
    expect(await ids({ userId: "someone-else" })).toEqual([]);
    expect(await ids({ from: "2026-12-16T10:02:00.000Z", to: "2026-12-16T10:03:00.000Z" })).toEqual(
      ["a002", "a003"]
    );
  });

  it("pages: a full page hands back a cursor, the last page does not", async () => {
    const page = await loadAuditLog(setup(log), { limit: 2 });
    expect(page.rows).toHaveLength(2);
    expect(page.nextBefore).toMatch(/\|a\d{3}$/);

    expect((await loadAuditLog(setup(log), { limit: 50 })).nextBefore).toBeNull();
  });
});

describe("recordOf", () => {
  const ctx = {
    names: {
      people: new Map(),
      files: new Map(),
      parts: new Map(),
      ecos: new Map(),
      boms: new Map(),
      releases: new Map(),
    },
  } as unknown as HistoryContext;
  const audit = (entityType: string, details: Record<string, unknown>) => ({
    id: "a",
    action: "x",
    entityType,
    entityId: FILE,
    userId: null,
    details,
    createdAt: "2026-12-16T10:00:00Z",
  });

  it("names a deleted record from the row, without a link to nowhere", () => {
    expect(recordOf(audit("file", { name: "gone.pdf" }), ctx)).toEqual({
      label: "gone.pdf",
      href: null,
    });
  });

  it("names records that have no page of their own", () => {
    expect(recordOf(audit("role", { name: "Checker" }), ctx)).toEqual({
      label: "Checker",
      href: null,
    });
    expect(recordOf(audit("settings", {}), ctx)).toBeNull();
  });
});

describe("plainSummary", () => {
  const ctx = {
    names: {
      people: new Map([["u1", "Carol"]]),
      files: new Map(),
      parts: new Map([[PART, "RVW-1001"]]),
      ecos: new Map(),
      boms: new Map(),
      releases: new Map(),
    },
  } as unknown as HistoryContext;

  it("turns an id into the name it stands for, and leaves out the ones it cannot", () => {
    const summary = plainSummary(
      { partId: PART, tokenId: TOKEN, ecoId: ECO, mode: "RELEASED_ONLY", key: TOKEN },
      ctx
    );
    expect(summary).toBe("part: RVW-1001, mode: RELEASED_ONLY");
    expect(summary).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
  });

  it("does not repeat the record's own name, and spells keys as words", () => {
    expect(plainSummary({ name: "Checker", signatureLabel: "Released" }, ctx, "Checker")).toBe(
      "signature label: Released"
    );
  });
});

/**
 * The dashboard's "Recent activity" read "{person} · File Upload", with no
 * record. Everyone sees that feed, so it names only what the reader may open.
 */
describe("recordsForActivity", () => {
  const rows = [
    { id: "r1", entityType: "file", entityId: FILE },
    { id: "r2", entityType: "part", entityId: PART },
    { id: "r3", entityType: "eco", entityId: ECO },
    { id: "r4", entityType: "bom", entityId: BOM },
    { id: "r5", entityType: "role", entityId: "role-1" },
    { id: "r6", entityType: "file", entityId: "deleted-or-unknown" },
  ];

  it("names each record that has a page, and links to it", async () => {
    const records = await recordsForActivity(setup([]), rows, () => true);

    expect(Object.fromEntries(records)).toEqual({
      r1: { label: "bracket-drawing.pdf", href: `/vault?fileId=${FILE}` },
      r2: { label: "RVW-1001", href: `/parts?partId=${PART}` },
      r3: { label: "ECO-0011", href: `/ecos/${ECO}` },
      r4: { label: "Frame assembly Rev R2", href: `/boms/${BOM}` },
    });
  });

  it("still names a deleted record, with no link to a page that is gone", async () => {
    const fake = createFakeSupabase({
      ecos: [{ id: ECO, tenantId: "t1", ecoNumber: "ECO-0015", deletedAt: "2026-12-16T12:00:00Z" }],
    });
    const records = await recordsForActivity(
      fake.client as unknown as ScopedDb,
      [{ id: "r3", entityType: "eco", entityId: ECO }],
      () => true
    );
    expect(records.get("r3")).toEqual({ label: "ECO-0015", href: null });
  });

  it("names an issue for anyone, and a project only for a reader who can see projects", async () => {
    const more = [
      { id: "r7", entityType: "issue", entityId: "issue-1" },
      { id: "r8", entityType: "project", entityId: "project-1" },
    ];
    const without = await recordsForActivity(setup([]), more, () => true);
    expect(Object.fromEntries(without)).toEqual({
      r7: { label: "ISS-0012 Hole misaligned", href: "/issues/issue-1" },
    });

    const withProjects = await recordsForActivity(setup([]), more, () => true, {
      canSeeProjects: true,
    });
    expect(withProjects.get("r8")).toEqual({
      label: "Gen 3 frame",
      href: "/projects?project=project-1",
    });
  });

  it("leaves a file unnamed when the reader cannot open its folder", async () => {
    const records = await recordsForActivity(setup([]), rows, () => false);

    expect(records.has("r1")).toBe(false);
    expect(records.get("r2")?.label).toBe("RVW-1001");
  });
});
