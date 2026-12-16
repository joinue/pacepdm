import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * The tenant-wide audit log is behind `audit.view` and nothing else. The read
 * is built in lib/audit-log.ts (tested there); this pins the gate and that
 * the query string reaches it validated.
 */

const state: { user: unknown } = { user: null };
const audit = vi.hoisted(() => ({ loadAuditLog: vi.fn() }));

vi.mock("@/lib/db", () => ({ getServiceClient: () => ({}) }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit-log", async () => {
  const actual = await vi.importActual<typeof import("@/lib/audit-log")>("@/lib/audit-log");
  return { ...actual, loadAuditLog: audit.loadAuditLog };
});

import { GET } from "./route";

const get = (query = "") =>
  GET(new NextRequest(`http://localhost/api/audit-log${query}`), { params: Promise.resolve({}) });
const as = (permissions: string[]) => ({ id: "u1", tenantId: "t1", role: { permissions } });

beforeEach(() => {
  vi.clearAllMocks();
  state.user = as(["audit.view"]);
  audit.loadAuditLog.mockResolvedValue({ rows: [], nextBefore: null, searchTruncated: false });
});

describe("GET /api/audit-log", () => {
  it("is refused without audit.view, however much else the caller may do", async () => {
    state.user = as(["file.view", "eco.edit", "admin.users"]);
    expect((await get()).status).toBe(403);
    expect(audit.loadAuditLog).not.toHaveBeenCalled();
  });

  it("is a 401 without a session", async () => {
    state.user = null;
    expect((await get()).status).toBe(401);
  });

  it("passes the search, the filters and the cursor through", async () => {
    const res = await get(
      "?q=RVW-1001&action=eco.status_change&entityType=eco&userId=u9" +
        "&from=2026-12-01T07:00:00.000Z&before=2026-12-16T10:00:00.000Z%7Ca1&limit=50"
    );

    expect(res.status).toBe(200);
    expect(audit.loadAuditLog).toHaveBeenCalledWith(expect.anything(), {
      q: "RVW-1001",
      action: "eco.status_change",
      entityType: "eco",
      userId: "u9",
      from: "2026-12-01T07:00:00.000Z",
      before: "2026-12-16T10:00:00.000Z|a1",
      limit: 50,
    });
  });

  it("refuses a date that is not an instant, and a page larger than the cap", async () => {
    expect((await get("?from=yesterday")).status).toBe(400);
    expect((await get("?limit=5000")).status).toBe(400);
  });
});
