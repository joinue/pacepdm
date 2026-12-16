import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Project types — the kinds of work a board tracks, each with its own stages.
 *
 * Tenant data, like the board's other two lists: a workspace names its own.
 * What is particular to a type is what it owns. Its stages go with it when
 * it is archived, and the projects that count as "in" it are the ones in
 * those stages, because a project has no type of its own.
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as null | Record<string, unknown>,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({
  notify: vi.fn().mockResolvedValue(undefined),
  sideEffect: (p: Promise<unknown>) => p,
}));

import { GET, POST } from "./route";
import { PATCH, DELETE } from "./[typeId]/route";
import { logAudit } from "@/lib/audit";

const TENANT = "tenant-1";
const PRODUCT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DOCS = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const RETIRED = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const OTHERS = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const UNKNOWN = "99999999-9999-4999-8999-999999999999";

const manager = {
  id: "user-mgr",
  tenantId: TENANT,
  fullName: "Rae",
  roleId: "role-mgr",
  role: { permissions: ["project.view", "project.edit", "project.configure"] },
};
const engineer = { ...manager, id: "user-eng", role: { permissions: ["project.view"] } };
const salesperson = { ...manager, id: "user-sales", role: { permissions: ["file.view"] } };

function req(method: string, body?: unknown, query = "") {
  return new NextRequest(`http://localhost/api/project-types${query}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const none = { params: Promise.resolve({}) };
const type = (typeId: string) => ({ params: Promise.resolve({ typeId }) });

const types = () => state.fake.rows("project_types");
const stages = () => state.fake.rows("project_stages");
const typeRow = (id: string) => types().find((row) => row.id === id);

const stageRow = (id: string, projectTypeId: string, name: string, over = {}) => ({
  id,
  tenantId: TENANT,
  projectTypeId,
  name,
  sortOrder: 0,
  isDone: false,
  archivedAt: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  state.user = manager;
  state.fake = createFakeSupabase({
    project_types: [
      {
        id: DOCS,
        tenantId: TENANT,
        name: "Documentation",
        tone: "info",
        sortOrder: 1,
        stageApproval: false,
        archivedAt: null,
      },
      {
        id: PRODUCT,
        tenantId: TENANT,
        name: "Product development",
        tone: "muted",
        sortOrder: 0,
        stageApproval: true,
        archivedAt: null,
      },
      {
        id: RETIRED,
        tenantId: TENANT,
        name: "Tooling",
        tone: "muted",
        sortOrder: 2,
        stageApproval: false,
        archivedAt: "2026-11-01T00:00:00.000Z",
      },
      {
        id: OTHERS,
        tenantId: "tenant-OTHER",
        name: "Widgets",
        tone: "muted",
        sortOrder: 0,
        stageApproval: false,
        archivedAt: null,
      },
    ],
    project_stages: [
      stageRow("s-design", PRODUCT, "Design"),
      stageRow("s-launched", PRODUCT, "Launched", { sortOrder: 1, isDone: true }),
      stageRow("s-draft", DOCS, "Draft"),
      stageRow("s-old", DOCS, "Outline", { archivedAt: "2026-10-01T00:00:00.000Z" }),
    ],
    projects: [],
  });
});

describe("GET /api/project-types", () => {
  it("lists the live types in order, with whether each asks for an approver", async () => {
    const body = await (await GET(req("GET"), none)).json();

    expect(body.types.map((t: { name: string }) => t.name)).toEqual([
      "Product development",
      "Documentation",
    ]);
    expect(body.types.map((t: { stageApproval: boolean }) => t.stageApproval)).toEqual([
      true,
      false,
    ]);
  });

  it("includes archived types only when asked", async () => {
    const body = await (await GET(req("GET", undefined, "?archived=1"), none)).json();
    expect(body.types.map((t: { name: string }) => t.name)).toContain("Tooling");
  });

  it("never shows another workspace's types", async () => {
    const body = await (await GET(req("GET", undefined, "?archived=1"), none)).json();
    expect(body.types.map((t: { name: string }) => t.name)).not.toContain("Widgets");
  });

  it("is open to anyone who can see the board, and closed to anyone who cannot", async () => {
    state.user = engineer;
    expect((await GET(req("GET"), none)).status).toBe(200);
    state.user = salesperson;
    expect((await GET(req("GET"), none)).status).toBe(403);
    state.user = null;
    expect((await GET(req("GET"), none)).status).toBe(401);
  });
});

describe("POST /api/project-types", () => {
  it("adds a type at the end, asking for no approver unless told to", async () => {
    const res = await POST(req("POST", { name: "  Quality improvement " }), none);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({
      name: "Quality improvement",
      tone: "muted",
      sortOrder: 2,
      stageApproval: false,
    });
    expect(typeRow(body.id)).toMatchObject({ tenantId: TENANT });
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "projecttype.add", entityType: "project_type" })
    );
  });

  it("adds a type whose stage moves name an approver", async () => {
    const res = await POST(req("POST", { name: "Design change", stageApproval: true }), none);
    expect(await res.json()).toMatchObject({ stageApproval: true });
  });

  it("refuses a second live type of the same name, whatever its case", async () => {
    const res = await POST(req("POST", { name: "documentation" }), none);

    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/already a project type called documentation/);
  });

  it("lets an archived type's name be used again", async () => {
    expect((await POST(req("POST", { name: "Tooling" }), none)).status).toBe(200);
  });

  it("refuses an empty name", async () => {
    expect((await POST(req("POST", { name: "  " }), none)).status).toBe(400);
  });

  it("needs the permission to set up the board", async () => {
    state.user = engineer;
    expect((await POST(req("POST", { name: "Quality" }), none)).status).toBe(403);
    expect(types()).toHaveLength(4);
  });
});

describe("PATCH /api/project-types/[typeId]", () => {
  it("renames, recolours, reorders and changes whether moves name an approver", async () => {
    const res = await PATCH(
      req("PATCH", { name: "Manuals", tone: "purple", sortOrder: 4, stageApproval: true }),
      type(DOCS)
    );

    expect(res.status).toBe(200);
    expect(typeRow(DOCS)).toMatchObject({
      name: "Manuals",
      tone: "purple",
      sortOrder: 4,
      stageApproval: true,
    });
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "projecttype.edit" }));
  });

  it("refuses a rename onto another live type's name", async () => {
    const res = await PATCH(req("PATCH", { name: "product development" }), type(DOCS));
    expect(res.status).toBe(409);
  });

  it("404s for a type that does not exist, is archived, or is another workspace's", async () => {
    for (const id of [UNKNOWN, RETIRED, OTHERS]) {
      expect((await PATCH(req("PATCH", { name: "X" }), type(id))).status).toBe(404);
    }
    expect(typeRow(OTHERS)).toMatchObject({ name: "Widgets" });
  });
});

describe("DELETE /api/project-types/[typeId]", () => {
  it("archives the type and the stages it owns, and leaves the other type's alone", async () => {
    expect((await DELETE(req("DELETE"), type(DOCS))).status).toBe(204);

    expect(typeRow(DOCS)?.archivedAt).not.toBeNull();
    expect(stages().find((s) => s.id === "s-draft")?.archivedAt).not.toBeNull();
    expect(stages().find((s) => s.id === "s-design")?.archivedAt).toBeNull();
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "projecttype.archive", entityId: DOCS })
    );
  });

  it("refuses while a live project is in one of its stages, and says how many", async () => {
    state.fake.tables.projects = [
      { id: "p1", tenantId: TENANT, stageId: "s-draft", archivedAt: null },
      { id: "p2", tenantId: TENANT, stageId: "s-draft", archivedAt: null },
    ];
    const res = await DELETE(req("DELETE"), type(DOCS));

    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/2 projects are still in Documentation/);
    expect(typeRow(DOCS)?.archivedAt).toBeNull();
    expect(stages().find((s) => s.id === "s-draft")?.archivedAt).toBeNull();
  });

  it("is not held up by archived projects, another type's, or another workspace's", async () => {
    state.fake.tables.projects = [
      { id: "p1", tenantId: TENANT, stageId: "s-draft", archivedAt: "2026-12-01T00:00:00Z" },
      { id: "p2", tenantId: TENANT, stageId: "s-design", archivedAt: null },
      { id: "p3", tenantId: "tenant-OTHER", stageId: "s-draft", archivedAt: null },
    ];
    expect((await DELETE(req("DELETE"), type(DOCS))).status).toBe(204);
  });

  it("refuses to archive the workspace's last type", async () => {
    expect((await DELETE(req("DELETE"), type(DOCS))).status).toBe(204);

    const res = await DELETE(req("DELETE"), type(PRODUCT));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/at least one project type/);
    expect(typeRow(PRODUCT)?.archivedAt).toBeNull();
  });

  it("does nothing, and logs nothing, for a type already archived", async () => {
    expect((await DELETE(req("DELETE"), type(RETIRED))).status).toBe(204);
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("404s for a type that does not exist or is another workspace's", async () => {
    expect((await DELETE(req("DELETE"), type(UNKNOWN))).status).toBe(404);
    expect((await DELETE(req("DELETE"), type(OTHERS))).status).toBe(404);
    expect(typeRow(OTHERS)?.archivedAt).toBeNull();
  });
});
