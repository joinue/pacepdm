import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * A released file reopened by mistake had one way out: check something in and
 * release it, leaving an empty revision on the record. While nothing has been
 * checked in the reopen can be taken back.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
const notices = vi.hoisted(() => ({ notifyReopenCancelled: vi.fn() }));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/notifications", () => ({
  notifyReopenCancelled: notices.notifyReopenCancelled,
  sideEffect: (p: Promise<unknown>) => p,
}));
vi.mock("@/lib/eco-content-lock", () => ({
  lockingEcoForFile: vi.fn(async () => null),
  ecoLockMessage: () => "locked",
}));
vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return { ...actual, getFolderAccessScope: vi.fn(async () => actual.openScope()) };
});

import { POST } from "./route";

const FILE = "11111111-1111-4111-8111-111111111111";
const cancel = () =>
  POST(new NextRequest(`http://localhost/api/files/${FILE}/cancel-revision`, { method: "POST" }), {
    params: Promise.resolve({ fileId: FILE }),
  });
const file = () => state.fake.tables.files[0];

beforeEach(() => {
  vi.clearAllMocks();
  state.user = {
    id: "u1",
    tenantId: "t1",
    fullName: "Carol",
    role: { permissions: ["file.transition"] },
  };
  state.fake = createFakeSupabase({
    files: [
      {
        id: FILE,
        tenantId: "t1",
        folderId: "folder-1",
        name: "bracket-drawing.pdf",
        // Released as R2 at version 3, then reopened; nothing checked in.
        revision: "R2",
        currentVersion: 3,
        releasedVersion: 3,
        releasedAt: "2026-12-01T09:00:00.000Z",
        lifecycleState: "WIP",
        isFrozen: false,
        isCheckedOut: false,
        deletedAt: null,
      },
    ],
    file_versions: [{ id: "v3", fileId: FILE, version: 3, revision: "R2" }],
    approval_requests: [],
    audit_logs: [],
  });
});

describe("POST /api/files/[fileId]/cancel-revision", () => {
  it("puts the file back to Released at the revision and date it was released", async () => {
    const res = await cancel();

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ newState: "Released", revision: "R2" });
    expect(file()).toMatchObject({
      lifecycleState: "Released",
      isFrozen: true,
      revision: "R2",
      currentVersion: 3,
      // The same release as before: its date is not moved to today.
      releasedAt: "2026-12-01T09:00:00.000Z",
    });
    expect(state.fake.tables.audit_logs).toEqual([
      expect.objectContaining({
        action: "file.reopen_cancelled",
        details: expect.objectContaining({ revision: "R2", version: 3 }),
      }),
    ]);
    expect(notices.notifyReopenCancelled).toHaveBeenCalledWith(
      expect.objectContaining({ fileName: "bracket-drawing.pdf", revision: "R2", actorId: "u1" })
    );
  });

  it("puts back the letter of a file reopened under the old rule", async () => {
    file().revision = "R3"; // moved at the reopen, with nothing checked in
    await cancel();
    expect(file()).toMatchObject({ lifecycleState: "Released", revision: "R2" });
  });

  it("refuses once a version has been checked in: there is a change now", async () => {
    file().currentVersion = 4;
    const res = await cancel();

    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/A version has been checked in since/);
    expect(file().lifecycleState).toBe("WIP");
  });

  it("refuses a file that was never released, is checked out, or is still released", async () => {
    file().releasedVersion = null;
    expect((await cancel()).status).toBe(409);

    Object.assign(file(), { releasedVersion: 3, isCheckedOut: true });
    expect((await cancel()).status).toBe(409);

    Object.assign(file(), { isCheckedOut: false, lifecycleState: "Released" });
    expect((await cancel()).status).toBe(409);
  });

  it("needs the permission to change a file's state", async () => {
    state.user = { id: "u2", tenantId: "t1", role: { permissions: ["file.view"] } };
    expect((await cancel()).status).toBe(403);
  });
});
