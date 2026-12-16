import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The requests a person raised, and one request in detail. What is pinned:
 * each request says what it is about (the file or ECO, as a link), a request
 * about a file in a folder the caller cannot see is a 404 unless it is their
 * own, and a recall the engine refuses comes back as its sentence.
 */

const state: { fake: FakeSupabase; user: unknown; hidden: Set<string> } = {
  fake: createFakeSupabase(),
  user: null,
  hidden: new Set(),
};
const engine = vi.hoisted(() => ({
  recallRequest: vi.fn(),
  resubmitAfterRework: vi.fn(),
  getRequestTimeline: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/approval-engine", () => engine);
vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return {
    ...actual,
    getFolderAccessScope: vi.fn(async () => actual.openScope()),
    canViewFolder: (_scope: unknown, folderId: string) => !state.hidden.has(folderId),
  };
});

import { GET, POST } from "./route";

const T = "tenant-1";
const carol = { id: "u-carol", tenantId: T, fullName: "Carol", role: { permissions: [] } };
const dave = { id: "u-dave", tenantId: T, fullName: "Dave", role: { permissions: [] } };

const request = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  tenantId: T,
  type: "FILE_TRANSITION",
  entityType: "file",
  entityId: "file-1",
  title: `Release: ${id}`,
  status: "PENDING",
  requestedById: carol.id,
  createdAt: "2026-12-16T10:00:00Z",
  decisions: [],
  ...extra,
});

const get = (query = "") =>
  GET(new NextRequest(`http://localhost/api/approvals/requests${query}`), {
    params: Promise.resolve({}),
  });
const post = (body: unknown) =>
  POST(
    new NextRequest("http://localhost/api/approvals/requests", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({}) }
  );

beforeEach(() => {
  vi.clearAllMocks();
  state.user = carol;
  state.hidden = new Set();
  state.fake = createFakeSupabase({
    approval_requests: [
      request("req-file"),
      request("req-eco", { entityType: "eco", entityId: "eco-1" }),
      request("req-daves", { requestedById: dave.id }),
      request("req-theirs", { tenantId: "tenant-2", requestedById: carol.id }),
    ],
    files: [
      {
        id: "file-1",
        tenantId: T,
        name: "bracket-drawing.pdf",
        revision: "R2",
        currentVersion: 3,
        folderId: "folder-1",
        deletedAt: null,
      },
    ],
    ecos: [{ id: "eco-1", tenantId: T, ecoNumber: "ECO-0009" }],
  });
  engine.getRequestTimeline.mockResolvedValue([{ id: "h1", event: "CREATED" }]);
});

describe("GET /api/approvals/requests", () => {
  it("is a 401 without a session", async () => {
    state.user = null;
    expect((await get()).status).toBe(401);
  });

  it("lists the caller's own requests, each with what it is about", async () => {
    const body = await (await get()).json();

    expect(body.map((r: { id: string }) => r.id).sort()).toEqual(["req-eco", "req-file"]);
    const byId = Object.fromEntries(body.map((r: { id: string }) => [r.id, r]));
    expect(byId["req-file"].subject).toEqual({
      kind: "file",
      id: "file-1",
      href: "/vault?fileId=file-1",
      name: "bracket-drawing.pdf",
      revision: "R2",
      version: 3,
    });
    expect(byId["req-eco"].subject).toMatchObject({ href: "/ecos/eco-1", ecoNumber: "ECO-0009" });
  });

  it("gives one request with its timeline and its subject", async () => {
    const body = await (await get("?requestId=req-file")).json();

    expect(body.timeline).toEqual([{ id: "h1", event: "CREATED" }]);
    expect(body.subject.href).toBe("/vault?fileId=file-1");
  });

  it("is a 404 for someone else's request about a file the caller cannot see", async () => {
    state.hidden = new Set(["folder-1"]);

    expect((await get("?requestId=req-daves")).status).toBe(404);
    expect(engine.getRequestTimeline).not.toHaveBeenCalled();
  });

  it("still shows the caller their own request, without a link into the hidden folder", async () => {
    state.hidden = new Set(["folder-1"]);
    const res = await get("?requestId=req-file");

    expect(res.status).toBe(200);
    expect((await res.json()).subject).toBeNull();
  });

  it("shows a colleague's request about a file the caller can see", async () => {
    expect((await get("?requestId=req-daves")).status).toBe(200);
  });

  it("is a 404 for another tenant's request", async () => {
    expect((await get("?requestId=req-theirs")).status).toBe(404);
  });
});

describe("POST /api/approvals/requests", () => {
  it("recalls as the caller and passes the engine's warning through", async () => {
    engine.recallRequest.mockResolvedValue({ success: true, warning: "The ECO stayed Submitted." });
    const res = await post({ requestId: "req-file", action: "recall" });

    expect(await res.json()).toEqual({ success: true, warning: "The ECO stayed Submitted." });
    expect(engine.recallRequest).toHaveBeenCalledWith({
      requestId: "req-file",
      tenantId: T,
      userId: carol.id,
      userFullName: "Carol",
    });
  });

  it("answers 400 with the engine's sentence when it refuses", async () => {
    engine.resubmitAfterRework.mockResolvedValue({ error: "Only the requester can resubmit" });
    const res = await post({ requestId: "req-daves", action: "resubmit" });

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Only the requester can resubmit");
  });

  it("refuses an action it does not know", async () => {
    expect((await post({ requestId: "req-file", action: "approve" })).status).toBe(400);
    expect(engine.recallRequest).not.toHaveBeenCalled();
  });
});
