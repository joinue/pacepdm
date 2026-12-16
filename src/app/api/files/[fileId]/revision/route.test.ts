import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Every upload started at A, so a drawing brought in at Rev D was wrong from
 * the first day and nothing could fix it. An admin can correct the letter of
 * a file that has never been released; after a release it is the record.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return { ...actual, getFolderAccessScope: vi.fn(async () => actual.openScope()) };
});

import { PUT } from "./route";

const FILE = "11111111-1111-4111-8111-111111111111";
const put = (revision: unknown) =>
  PUT(
    new NextRequest(`http://localhost/api/files/${FILE}/revision`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ revision }),
    }),
    { params: Promise.resolve({ fileId: FILE }) }
  );
const file = () => state.fake.tables.files[0];

beforeEach(() => {
  state.user = { id: "u-admin", tenantId: "t1", role: { permissions: ["admin.settings"] } };
  state.fake = createFakeSupabase({
    files: [
      {
        id: FILE,
        tenantId: "t1",
        folderId: "folder-1",
        name: "bracket-drawing.pdf",
        revision: "A",
        lifecycleState: "WIP",
        releasedVersion: null,
        isCheckedOut: false,
        deletedAt: null,
      },
    ],
    file_versions: [
      { id: "v1", fileId: FILE, version: 1, revision: "A" },
      { id: "v2", fileId: FILE, version: 2, revision: "A" },
      { id: "other", fileId: "another-file", version: 1, revision: "A" },
    ],
    approval_requests: [],
    audit_logs: [],
  });
});

describe("PUT /api/files/[fileId]/revision", () => {
  it("sets the letter on the file and on every version of it, and records the correction", async () => {
    const res = await put("R2");

    expect(res.status).toBe(200);
    expect(file().revision).toBe("R2");
    const versions = state.fake.tables.file_versions;
    expect(versions.filter((v) => v.fileId === FILE).map((v) => v.revision)).toEqual(["R2", "R2"]);
    expect(versions.find((v) => v.id === "other")?.revision).toBe("A");
    expect(state.fake.tables.audit_logs).toEqual([
      expect.objectContaining({
        action: "file.revision_corrected",
        entityId: FILE,
        details: expect.objectContaining({ fromRevision: "A", toRevision: "R2" }),
      }),
    ]);
  });

  it("refuses once the file has been released, in any state it is in now", async () => {
    file().lifecycleState = "Released";
    expect((await put("R3")).status).toBe(409);

    // Reopened after a release: work in progress again, but no longer never-released.
    Object.assign(file(), { lifecycleState: "WIP", releasedVersion: 2 });
    const res = await put("R3");
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/has been released/);
    expect(file().revision).toBe("A");
  });

  it("refuses a revision the sequence could not continue from", async () => {
    const res = await put("Rev-?");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/could not be worked out/);

    // Z is a reserved letter: a file left at Z could never be reopened.
    const reserved = await put("Z");
    expect(reserved.status).toBe(400);
    expect((await reserved.json()).error).toMatch(/uses a letter drawing standards reserve/);
    expect(file().revision).toBe("A");
  });

  it("refuses while the file is checked out or waiting for approval", async () => {
    file().isCheckedOut = true;
    expect((await put("R3")).status).toBe(409);

    file().isCheckedOut = false;
    state.fake.tables.approval_requests.push({
      id: "req-1",
      tenantId: "t1",
      entityType: "file",
      entityId: FILE,
      status: "PENDING",
      title: "Approve & Release: bracket-drawing.pdf",
    });
    expect((await put("R3")).status).toBe(409);
    expect(file().revision).toBe("A");
  });

  it("is for admins only", async () => {
    state.user = {
      id: "u-eng",
      tenantId: "t1",
      role: { permissions: ["file.edit", "file.upload"] },
    };
    expect((await put("R3")).status).toBe(403);
  });
});
