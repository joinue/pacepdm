import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Product lines and stages — the project board's two editable lists.
 *
 * Both are tenant data: a workspace names its own columns and its own stages,
 * and nothing in the code knows what any company's are. They are archived,
 * never deleted, because old cards and the audit log still point at them.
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
import { PATCH, DELETE } from "./[lineId]/route";
import { GET as STAGES, POST as ADD_STAGE } from "../project-stages/route";
import { PATCH as EDIT_STAGE, DELETE as ARCHIVE_STAGE } from "../project-stages/[stageId]/route";
import { logAudit } from "@/lib/audit";
import { CUSTOM_COLOUR_START } from "@/lib/projects";

const TENANT = "tenant-1";
const CUTTING = "11111111-1111-4111-8111-111111111111";
const MOUNTING = "22222222-2222-4222-8222-222222222222";
const RETIRED = "33333333-3333-4333-8333-333333333333";
const OTHERS = "44444444-4444-4444-8444-444444444444";
const DESIGN = "55555555-5555-4555-8555-555555555555";
const LAUNCHED = "66666666-6666-4666-8666-666666666666";
const UNKNOWN = "99999999-9999-4999-8999-999999999999";
// Project types: a stage belongs to one, and is named and ordered within it.
const PRODUCT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DOCS = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const RETIRED_TYPE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const OTHERS_TYPE = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const manager = {
  id: "user-mgr",
  tenantId: TENANT,
  fullName: "Rae",
  roleId: "role-mgr",
  role: { permissions: ["project.view", "project.edit", "project.configure"] },
};
const engineer = {
  ...manager,
  id: "user-eng",
  fullName: "Ana",
  roleId: "role-eng",
  role: { permissions: ["project.view", "project.edit"] },
};
const salesperson = {
  ...manager,
  id: "user-sales",
  fullName: "Sam",
  roleId: "role-sales",
  role: { permissions: ["file.view"] },
};

function req(method: string, body?: unknown, query = "") {
  return new NextRequest(`http://localhost/api/product-lines${query}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const none = { params: Promise.resolve({}) };
const line = (lineId: string) => ({ params: Promise.resolve({ lineId }) });
const stage = (stageId: string) => ({ params: Promise.resolve({ stageId }) });

const lines = () => state.fake.rows("product_lines");
const stages = () => state.fake.rows("project_stages");

beforeEach(() => {
  vi.clearAllMocks();
  state.user = manager;
  state.fake = createFakeSupabase({
    product_lines: [
      {
        id: MOUNTING,
        tenantId: TENANT,
        name: "Mounting",
        tone: "info",
        sortOrder: 1,
        archivedAt: null,
      },
      {
        id: CUTTING,
        tenantId: TENANT,
        name: "Cutting",
        tone: "default",
        sortOrder: 0,
        archivedAt: null,
      },
      {
        id: RETIRED,
        tenantId: TENANT,
        name: "Hardness",
        tone: "muted",
        sortOrder: 2,
        archivedAt: "2026-11-01T00:00:00.000Z",
      },
      {
        id: OTHERS,
        tenantId: "tenant-OTHER",
        name: "Widgets",
        tone: "default",
        sortOrder: 0,
        archivedAt: null,
      },
    ],
    project_types: [
      { id: PRODUCT, tenantId: TENANT, name: "Product", sortOrder: 0, archivedAt: null },
      { id: DOCS, tenantId: TENANT, name: "Documentation", sortOrder: 1, archivedAt: null },
      {
        id: RETIRED_TYPE,
        tenantId: TENANT,
        name: "Tooling",
        sortOrder: 2,
        archivedAt: "2026-11-01T00:00:00.000Z",
      },
      {
        id: OTHERS_TYPE,
        tenantId: "tenant-OTHER",
        name: "Product",
        sortOrder: 0,
        archivedAt: null,
      },
    ],
    project_stages: [
      {
        id: DESIGN,
        tenantId: TENANT,
        projectTypeId: PRODUCT,
        name: "Design",
        exitCriteria: null,
        tone: "info",
        sortOrder: 0,
        isDone: false,
        archivedAt: null,
      },
      {
        id: LAUNCHED,
        tenantId: TENANT,
        projectTypeId: PRODUCT,
        name: "Launched",
        exitCriteria: null,
        tone: "success",
        sortOrder: 1,
        isDone: true,
        archivedAt: null,
      },
    ],
    projects: [],
  });
});

describe("GET /api/product-lines", () => {
  it("lists the live lines in board order", async () => {
    const res = await GET(req("GET"), none);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.lines.map((l: { name: string }) => l.name)).toEqual(["Cutting", "Mounting"]);
  });

  it("includes archived lines only when asked, for the settings page", async () => {
    const body = await (await GET(req("GET", undefined, "?archived=1"), none)).json();
    expect(body.lines.map((l: { name: string }) => l.name)).toEqual([
      "Cutting",
      "Mounting",
      "Hardness",
    ]);
  });

  it("never shows another workspace's lines", async () => {
    const body = await (await GET(req("GET", undefined, "?archived=1"), none)).json();
    expect(body.lines.map((l: { name: string }) => l.name)).not.toContain("Widgets");
  });

  it("is closed to someone who cannot see the board", async () => {
    state.user = salesperson;
    expect((await GET(req("GET"), none)).status).toBe(403);
  });

  it("401s without a session", async () => {
    state.user = null;
    expect((await GET(req("GET"), none)).status).toBe(401);
  });
});

describe("POST /api/product-lines", () => {
  it("adds a line at the end of the board", async () => {
    const res = await POST(req("POST", { name: "  Instruments ", tone: "purple" }), none);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ name: "Instruments", tone: "purple", sortOrder: 2 });
    expect(lines().find((l) => l.name === "Instruments")).toMatchObject({ tenantId: TENANT });
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "projectline.add", entityType: "product_line" })
    );
  });

  it("refuses a second live line with the same name, whatever its case", async () => {
    const res = await POST(req("POST", { name: "cutting" }), none);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/already a product line called cutting/);
    expect(lines()).toHaveLength(4);
  });

  it("lets an archived line's name be used again", async () => {
    expect((await POST(req("POST", { name: "Hardness" }), none)).status).toBe(200);
  });

  it("reports the race the name check cannot see as a conflict, not a 500", async () => {
    state.fake.failNext.insert.product_lines = { code: "23505", message: "duplicate key" };
    expect((await POST(req("POST", { name: "Instruments" }), none)).status).toBe(409);
  });

  it("takes a colour of the workspace's own, and stores it in lower case", async () => {
    const res = await POST(
      req("POST", { name: "Instruments", tone: CUSTOM_COLOUR_START.toUpperCase() }),
      none
    );

    expect(res.status).toBe(200);
    expect((await res.json()).tone).toBe(CUSTOM_COLOUR_START);
    expect(lines().find((l) => l.name === "Instruments")).toMatchObject({
      tone: CUSTOM_COLOUR_START,
    });
  });

  it.each([
    ["a colour name the board does not have", "teal"],
    ["a hex that is too short", "#12"],
    ["a hex with a letter that is not one", "#12345g"],
    ["a colour with something after it", `${CUSTOM_COLOUR_START}; background: red`],
    ["an empty colour", ""],
  ])("refuses %s, and writes nothing", async (_what, tone) => {
    const res = await POST(req("POST", { name: "Instruments", tone }), none);

    expect(res.status).toBe(400);
    expect((await res.json()).details.field).toBe("tone");
    expect(lines()).toHaveLength(4);
  });

  it("refuses an empty name", async () => {
    expect((await POST(req("POST", { name: "   " }), none)).status).toBe(400);
  });

  it("needs the permission to set up the board, which an engineer does not hold", async () => {
    state.user = engineer;
    expect((await POST(req("POST", { name: "Instruments" }), none)).status).toBe(403);
    expect(lines()).toHaveLength(4);
  });
});

describe("PATCH /api/product-lines/[lineId]", () => {
  it("renames, recolours and reorders a line", async () => {
    const res = await PATCH(
      req("PATCH", { name: "Sectioning", tone: "orange", sortOrder: 5 }),
      line(CUTTING)
    );

    expect(res.status).toBe(200);
    expect(lines().find((l) => l.id === CUTTING)).toMatchObject({
      name: "Sectioning",
      tone: "orange",
      sortOrder: 5,
    });
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "projectline.edit" }));
  });

  it("recolours a line with a colour of the workspace's own, and back to a named one", async () => {
    expect(
      (await PATCH(req("PATCH", { tone: CUSTOM_COLOUR_START.toUpperCase() }), line(CUTTING))).status
    ).toBe(200);
    expect(lines().find((l) => l.id === CUTTING)).toMatchObject({ tone: CUSTOM_COLOUR_START });

    expect((await PATCH(req("PATCH", { tone: "success" }), line(CUTTING))).status).toBe(200);
    expect(lines().find((l) => l.id === CUTTING)).toMatchObject({ tone: "success" });
  });

  it("refuses a recolour that is not a colour, and leaves the line as it was", async () => {
    const res = await PATCH(req("PATCH", { tone: "#12345g" }), line(CUTTING));

    expect(res.status).toBe(400);
    expect((await res.json()).details.field).toBe("tone");
    expect(lines().find((l) => l.id === CUTTING)).toMatchObject({ tone: "default" });
  });

  it("refuses a rename onto another live line's name", async () => {
    expect((await PATCH(req("PATCH", { name: "MOUNTING" }), line(CUTTING))).status).toBe(409);
    expect(lines().find((l) => l.id === CUTTING)?.name).toBe("Cutting");
  });

  it("lets a line change the case of its own name", async () => {
    expect((await PATCH(req("PATCH", { name: "CUTTING" }), line(CUTTING))).status).toBe(200);
  });

  it("404s for a line that does not exist, is archived, or is another workspace's", async () => {
    expect((await PATCH(req("PATCH", { name: "X" }), line(UNKNOWN))).status).toBe(404);
    expect((await PATCH(req("PATCH", { name: "X" }), line(RETIRED))).status).toBe(404);
    expect((await PATCH(req("PATCH", { name: "X" }), line(OTHERS))).status).toBe(404);
    expect(lines().find((l) => l.id === OTHERS)?.name).toBe("Widgets");
  });

  it("refuses an empty change", async () => {
    expect((await PATCH(req("PATCH", {}), line(CUTTING))).status).toBe(400);
  });
});

describe("DELETE /api/product-lines/[lineId]", () => {
  it("archives the line and keeps the row", async () => {
    const res = await DELETE(req("DELETE"), line(MOUNTING));

    expect(res.status).toBe(204);
    expect(lines()).toHaveLength(4);
    expect(lines().find((l) => l.id === MOUNTING)?.archivedAt).toEqual(expect.any(String));
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "projectline.archive" })
    );
  });

  it("refuses while live cards are still in it, and says how many", async () => {
    state.fake.tables.projects = [
      { id: "p1", tenantId: TENANT, productLineId: CUTTING, archivedAt: null },
      { id: "p2", tenantId: TENANT, productLineId: CUTTING, archivedAt: null },
    ];
    const res = await DELETE(req("DELETE"), line(CUTTING));
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.error).toMatch(/2 projects are still in Cutting/);
    expect(body.details.projects).toBe(2);
    expect(lines().find((l) => l.id === CUTTING)?.archivedAt).toBeNull();
  });

  it("is not held up by archived cards, or by another workspace's", async () => {
    state.fake.tables.projects = [
      { id: "p1", tenantId: TENANT, productLineId: CUTTING, archivedAt: "2026-12-01T00:00:00Z" },
      { id: "p2", tenantId: "tenant-OTHER", productLineId: CUTTING, archivedAt: null },
    ];
    expect((await DELETE(req("DELETE"), line(CUTTING))).status).toBe(204);
  });

  it("does nothing, and logs nothing, for a line already archived", async () => {
    expect((await DELETE(req("DELETE"), line(RETIRED))).status).toBe(204);
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("404s for a line that does not exist", async () => {
    expect((await DELETE(req("DELETE"), line(UNKNOWN))).status).toBe(404);
  });
});

describe("stages", () => {
  it("lists them in order, to anyone who can see the board", async () => {
    state.user = engineer;
    const body = await (await STAGES(req("GET"), none)).json();
    expect(body.stages.map((s: { name: string }) => s.name)).toEqual(["Design", "Launched"]);
  });

  it("adds a stage to a project type, with what leaving it takes", async () => {
    const res = await ADD_STAGE(
      req("POST", {
        name: "Testing",
        tone: "orange",
        exitCriteria: "  Test report signed.  ",
        projectTypeId: PRODUCT,
      }),
      none
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({
      name: "Testing",
      exitCriteria: "Test report signed.",
      isDone: false,
      sortOrder: 2,
      projectTypeId: PRODUCT,
    });
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "projectstage.add", entityType: "project_stage" })
    );
  });

  it("will not add a stage that belongs to no type, and says which field is missing", async () => {
    const res = await ADD_STAGE(req("POST", { name: "Testing" }), none);

    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toMatch(/projectTypeId/);
    expect(stages()).toHaveLength(2);
  });

  it.each([
    ["an archived type", RETIRED_TYPE],
    ["a type that does not exist", UNKNOWN],
    ["another workspace's type", OTHERS_TYPE],
  ])("will not add a stage to %s", async (_what, projectTypeId) => {
    const res = await ADD_STAGE(req("POST", { name: "Testing", projectTypeId }), none);

    expect(res.status).toBe(400);
    expect((await res.json()).details.field).toBe("projectTypeId");
    expect(stages()).toHaveLength(2);
  });

  it("puts a type's first stage first, whatever other types hold", async () => {
    const res = await ADD_STAGE(req("POST", { name: "Draft", projectTypeId: DOCS }), none);

    expect(await res.json()).toMatchObject({ name: "Draft", sortOrder: 0, projectTypeId: DOCS });
  });

  it("lets two types each have a stage of the same name, and one type only one", async () => {
    const other = await ADD_STAGE(req("POST", { name: "Design", projectTypeId: DOCS }), none);
    expect(other.status).toBe(200);

    const same = await ADD_STAGE(req("POST", { name: "design", projectTypeId: PRODUCT }), none);
    expect(same.status).toBe(409);
    expect((await same.json()).error).toMatch(/already has a stage called design/);
  });

  it("checks a rename against the stage's own type only", async () => {
    await ADD_STAGE(req("POST", { name: "Review", projectTypeId: DOCS }), none);

    // "Review" is taken in Documentation, not in Product.
    expect((await EDIT_STAGE(req("PATCH", { name: "Review" }), stage(DESIGN))).status).toBe(200);
    // "Launched" is taken in Product, which is this stage's type now.
    const taken = await EDIT_STAGE(req("PATCH", { name: "launched" }), stage(DESIGN));
    expect(taken.status).toBe(409);
  });

  it("gives a stage a colour of the workspace's own too", async () => {
    const res = await EDIT_STAGE(req("PATCH", { tone: CUSTOM_COLOUR_START }), stage(DESIGN));

    expect(res.status).toBe(200);
    expect(stages().find((s) => s.id === DESIGN)).toMatchObject({ tone: CUSTOM_COLOUR_START });
  });

  it("edits the exit criteria and whether cards there still report", async () => {
    await EDIT_STAGE(req("PATCH", { exitCriteria: "   ", isDone: true }), stage(DESIGN));
    expect(stages().find((s) => s.id === DESIGN)).toMatchObject({
      exitCriteria: null,
      isDone: true,
    });
  });

  it("refuses to archive a stage live cards are in", async () => {
    state.fake.tables.projects = [
      { id: "p1", tenantId: TENANT, stageId: DESIGN, archivedAt: null },
    ];
    const res = await ARCHIVE_STAGE(req("DELETE"), stage(DESIGN));

    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/1 project is still in Design/);
  });

  it("refuses to archive the board's last stage, because a card cannot be without one", async () => {
    expect((await ARCHIVE_STAGE(req("DELETE"), stage(LAUNCHED))).status).toBe(204);

    const res = await ARCHIVE_STAGE(req("DELETE"), stage(DESIGN));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/at least one stage/);
    expect(stages().find((s) => s.id === DESIGN)?.archivedAt).toBeNull();
  });

  it("is closed for changes to someone who cannot set up the board", async () => {
    state.user = engineer;
    expect((await ADD_STAGE(req("POST", { name: "Testing" }), none)).status).toBe(403);
    expect((await EDIT_STAGE(req("PATCH", { name: "Sketch" }), stage(DESIGN))).status).toBe(403);
    expect((await ARCHIVE_STAGE(req("DELETE"), stage(DESIGN))).status).toBe(403);
  });
});
