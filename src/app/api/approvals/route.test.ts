import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The approval inbox: the open decisions of the groups the caller sits in,
 * each saying what it is about so the approver can open it.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return { ...actual, getFolderAccessScope: vi.fn(async () => actual.openScope()) };
});

import { GET } from "./route";

const T = "tenant-1";
const approver = { id: "u-app", tenantId: T, role: { permissions: [] } };

const decision = (
  id: string,
  groupId: string,
  request: Record<string, unknown>,
  seat: Record<string, unknown> = {}
) => ({
  id,
  groupId,
  requestId: (request.id as string | undefined) ?? `req-${id}`,
  stepId: "step-1",
  deciderId: null,
  status: "PENDING",
  ...seat,
  createdAt: "2026-12-16T10:00:00Z",
  group: { name: "Approvers" },
  request: {
    id: `req-${id}`,
    entityType: "file",
    entityId: "file-1",
    status: "PENDING",
    ...request,
  },
});

const get = () =>
  GET(new NextRequest("http://localhost/api/approvals"), { params: Promise.resolve({}) });

beforeEach(() => {
  state.user = approver;
  state.fake = createFakeSupabase({
    approval_group_members: [{ groupId: "g-mine", userId: approver.id }],
    approval_decisions: [
      decision("d-file", "g-mine", {}),
      decision("d-eco", "g-mine", { entityType: "eco", entityId: "eco-1" }),
      decision("d-closed", "g-mine", { status: "RECALLED" }),
      decision("d-other-group", "g-other", {}),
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
});

describe("GET /api/approvals", () => {
  it("lists the open decisions of the caller's groups, with what each is about", async () => {
    const body = await (await get()).json();

    expect(body.map((d: { id: string }) => d.id).sort()).toEqual(["d-eco", "d-file"]);
    const byId = Object.fromEntries(body.map((d: { id: string }) => [d.id, d]));
    expect(byId["d-file"].request.subject).toEqual({
      kind: "file",
      id: "file-1",
      href: "/vault?fileId=file-1",
      name: "bracket-drawing.pdf",
      revision: "R2",
      version: 3,
    });
    expect(byId["d-eco"].request.subject.href).toBe("/ecos/eco-1");
  });

  it("shows one card for a request whose step holds a seat per member", async () => {
    state.fake = createFakeSupabase({
      approval_group_members: [{ groupId: "g-mine", userId: approver.id }],
      approval_decisions: [
        decision("seat-1", "g-mine", { id: "req-all" }),
        decision("seat-2", "g-mine", { id: "req-all" }),
        decision("seat-3", "g-mine", { id: "req-all" }),
      ],
    });

    const body = await (await get()).json();
    expect(body).toHaveLength(1);
    expect(body[0].request.id).toBe("req-all");
  });

  it("hides a step the caller has already voted on, though seats on it are open", async () => {
    state.fake = createFakeSupabase({
      approval_group_members: [{ groupId: "g-mine", userId: approver.id }],
      approval_decisions: [
        decision(
          "seat-mine",
          "g-mine",
          { id: "req-all" },
          { status: "APPROVED", deciderId: approver.id }
        ),
        decision("seat-2", "g-mine", { id: "req-all" }),
        decision("seat-3", "g-mine", { id: "req-all" }),
      ],
    });

    expect(await (await get()).json()).toEqual([]);
  });

  it("is empty for someone in no approval group", async () => {
    state.user = { ...approver, id: "u-nobody" };
    expect(await (await get()).json()).toEqual([]);
  });
});
