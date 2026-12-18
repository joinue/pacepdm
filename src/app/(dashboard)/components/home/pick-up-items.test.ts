import { describe, expect, it, vi } from "vitest";
import type { TenantUserForAccess } from "@/lib/folder-access";
import { agoLabel, loadPickUp, PICK_UP_LIMIT } from "./pick-up-items";
import { eqValue, fakeScopedDb } from "./fake-scoped-db";

vi.mock("@/lib/folder-access", () => ({
  getFolderAccessScope: vi.fn(async () => ({ hidden: new Set(["secret-folder"]) })),
  canViewFolder: (scope: { hidden: Set<string> }, folderId: string) => !scope.hidden.has(folderId),
}));

const NOW = new Date("2026-12-18T12:00:00Z");
const CALLER = { id: "u1", role: { permissions: [] } } as unknown as TenantUserForAccess;

function log(id: string, entityType: string, entityId: string, action: string, createdAt: string) {
  return { id, entityType, entityId, action, createdAt };
}

describe("loadPickUp", () => {
  it("lists the records you changed, one row per record, with your last action on it", async () => {
    const { db, reads } = fakeScopedDb({
      audit_logs: {
        data: [
          log("a1", "file", "f1", "file.checkin", "2026-12-18T10:00:00Z"),
          log("a2", "eco", "e1", "eco.update", "2026-12-17T10:00:00Z"),
          log("a3", "file", "f1", "file.checkout", "2026-12-16T10:00:00Z"),
        ],
      },
      files: { data: [{ id: "f1", name: "BRACKET-LH.SLDPRT", folderId: "open", deletedAt: null }] },
      ecos: { data: [{ id: "e1", ecoNumber: "ECO-0003", deletedAt: null }] },
    });
    const items = await loadPickUp(db, CALLER, NOW);
    expect(items).toEqual([
      {
        key: "file:f1",
        type: "file",
        label: "BRACKET-LH.SLDPRT",
        href: "/vault?fileId=f1",
        action: "file.checkin",
        at: "2026-12-18T10:00:00Z",
      },
      expect.objectContaining({ key: "eco:e1", label: "ECO-0003", href: "/ecos/e1" }),
    ]);
    const auditRead = reads.find((r) => r.table === "audit_logs")!;
    expect(eqValue(auditRead.calls, "userId")).toBe("u1");
    expect(auditRead.calls).toContainEqual(["gte", ["createdAt", "2026-11-18T12:00:00.000Z"]]);
  });

  it("leaves out a file you can no longer open, and anything deleted", async () => {
    const { db } = fakeScopedDb({
      audit_logs: {
        data: [
          log("a1", "file", "f1", "file.checkin", "2026-12-18T10:00:00Z"),
          log("a2", "part", "p1", "part.delete", "2026-12-17T10:00:00Z"),
          log("a3", "bom", "b1", "bom.update", "2026-12-16T10:00:00Z"),
        ],
      },
      files: {
        data: [{ id: "f1", name: "SECRET.STEP", folderId: "secret-folder", deletedAt: null }],
      },
      parts: { data: [{ id: "p1", partNumber: "100-200", deletedAt: "2026-12-17T10:00:00Z" }] },
      boms: { data: [{ id: "b1", name: "Frame", revision: "B", deletedAt: null }] },
    });
    const items = await loadPickUp(db, CALLER, NOW);
    expect(items.map((i) => i.label)).toEqual(["Frame Rev B"]);
  });

  it(`shows at most ${PICK_UP_LIMIT}`, async () => {
    const ecos = Array.from({ length: PICK_UP_LIMIT + 3 }, (_, i) => ({
      id: `e${i}`,
      ecoNumber: `ECO-000${i}`,
      deletedAt: null,
    }));
    const { db } = fakeScopedDb({
      audit_logs: {
        data: ecos.map((e, i) =>
          log(
            `a${i}`,
            "eco",
            e.id,
            "eco.update",
            `2026-12-${String(17 - i).padStart(2, "0")}T00:00:00Z`
          )
        ),
      },
      ecos: { data: ecos },
    });
    const items = await loadPickUp(db, CALLER, NOW);
    expect(items.map((i) => i.key)).toEqual(ecos.slice(0, PICK_UP_LIMIT).map((e) => `eco:${e.id}`));
  });

  it("reads nothing more when you changed nothing", async () => {
    const { db, tablesRead } = fakeScopedDb({});
    expect(await loadPickUp(db, CALLER, NOW)).toEqual([]);
    expect(tablesRead()).toEqual(["audit_logs"]);
  });

  it("says so when the read fails, rather than showing nothing", async () => {
    const { db } = fakeScopedDb({ audit_logs: { data: [], error: { message: "boom" } } });
    await expect(loadPickUp(db, CALLER, NOW)).rejects.toThrow();
  });
});

describe("agoLabel", () => {
  const zone = "America/Phoenix"; // UTC-7, no daylight saving
  const nineAm = new Date("2026-12-18T16:00:00Z");

  it("counts calendar days on the reader's clock, not 24-hour spans", () => {
    // Yesterday 4 pm in Phoenix: 17 hours ago, but yesterday.
    expect(agoLabel("2026-12-17T23:00:00Z", zone, nineAm)).toBe("Yesterday");
    // Today 12:30 am in Phoenix, though it was still the 18th's morning in UTC.
    expect(agoLabel("2026-12-18T07:30:00Z", zone, nineAm)).toBe("Today");
    // 11 pm on the 16th in Phoenix: 34 hours ago, two days back.
    expect(agoLabel("2026-12-17T06:00:00Z", zone, nineAm)).toBe("2 days ago");
  });
});
