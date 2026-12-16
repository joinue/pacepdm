import { describe, it, expect, vi, beforeEach } from "vitest";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * `loadBoardLists` is where a stage with no project type is given one.
 *
 * Such a stage can only come from the app that was deployed before migration
 * 068, which is safe to paste ahead of the code: that app adds a stage, and
 * seeds a new workspace's five, without a type. These tests are the two
 * being out of step. The repair must cost a healthy workspace nothing, must
 * not reach into another workspace, and must leave a board that works when
 * a workspace has stages and no type at all.
 */

const state = vi.hoisted(() => ({ fake: null as unknown as FakeSupabase }));
const warn = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({
  notify: vi.fn().mockResolvedValue(undefined),
  sideEffect: (p: Promise<unknown>) => p,
}));
vi.mock("@/lib/log", () => ({ log: { warn, error: vi.fn() } }));

import { createScopedDb } from "@/lib/tenant-db";
import { DEFAULT_PROJECT_TYPE } from "@/lib/projects";
import { loadBoardLists } from "./project-store";

const TENANT = "tenant-1";
const OTHER = "tenant-OTHER";

const type = (id: string, name: string, sortOrder: number, over = {}) => ({
  id,
  tenantId: TENANT,
  name,
  tone: "muted",
  sortOrder,
  stageApproval: false,
  archivedAt: null,
  ...over,
});
const stage = (id: string, projectTypeId: string | null, over = {}) => ({
  id,
  tenantId: TENANT,
  projectTypeId,
  name: id,
  exitCriteria: null,
  tone: "muted",
  sortOrder: 0,
  isDone: false,
  archivedAt: null,
  ...over,
});

const load = (includeArchived = false) => loadBoardLists(createScopedDb(TENANT), includeArchived);
const stages = () => state.fake.rows("project_stages");
const types = () => state.fake.rows("project_types");
const typeOf = (id: string) => stages().find((row) => row.id === id)?.projectTypeId;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("loadBoardLists", () => {
  it("returns the three lists and writes nothing when every stage has a type", async () => {
    state.fake = createFakeSupabase({
      product_lines: [
        { id: "cutting", tenantId: TENANT, name: "Cutting", sortOrder: 0, archivedAt: null },
      ],
      project_types: [type("docs", "Documentation", 1), type("product", "Product", 0)],
      project_stages: [stage("design", "product"), stage("draft", "docs")],
    });
    const before = JSON.stringify(state.fake.tables);

    const lists = await load();

    expect(lists.lines.map((line) => line.name)).toEqual(["Cutting"]);
    expect(lists.types.map((t) => t.name)).toEqual(["Product", "Documentation"]);
    expect(lists.stages.map((s) => [s.id, s.projectTypeId])).toEqual([
      ["design", "product"],
      ["draft", "docs"],
    ]);
    expect(JSON.stringify(state.fake.tables)).toBe(before);
    expect(warn).not.toHaveBeenCalled();
  });

  it("puts a stage that has no type into the workspace's first live type, and says so", async () => {
    state.fake = createFakeSupabase({
      product_lines: [],
      project_types: [
        type("docs", "Documentation", 1),
        type("product", "Product", 0),
        type("old", "Tooling", -1, { archivedAt: "2026-11-01T00:00:00Z" }),
      ],
      project_stages: [
        stage("design", "product"),
        stage("pilot", null),
        stage("theirs", null, { tenantId: OTHER }),
      ],
    });

    const lists = await load();

    expect(typeOf("pilot")).toBe("product");
    expect(lists.stages.find((s) => s.id === "pilot")?.projectTypeId).toBe("product");
    // Another workspace's stage is not this workspace's to adopt.
    expect(typeOf("theirs")).toBeNull();
    expect(lists.stages.map((s) => s.id)).not.toContain("theirs");
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("without a project type"),
      expect.objectContaining({ tenantId: TENANT, typeId: "product", stages: 1 })
    );
  });

  it("gives a workspace with stages and no type its first type, then puts the stages in it", async () => {
    state.fake = createFakeSupabase({
      product_lines: [],
      project_types: [type("theirs", "Product", 0, { tenantId: OTHER })],
      project_stages: [stage("concept", null), stage("design", null, { sortOrder: 1 })],
    });

    const lists = await load();

    const made = types().find((row) => row.tenantId === TENANT);
    expect(made).toMatchObject({ ...DEFAULT_PROJECT_TYPE, sortOrder: 0 });
    expect(lists.types.map((t) => t.id)).toEqual([made!.id]);
    expect(lists.stages.map((s) => s.projectTypeId)).toEqual([made!.id, made!.id]);
    expect(stages().map((row) => row.projectTypeId)).toEqual([made!.id, made!.id]);
  });

  it("makes a new type rather than reviving an archived one", async () => {
    state.fake = createFakeSupabase({
      product_lines: [],
      project_types: [type("old", "Tooling", 0, { archivedAt: "2026-11-01T00:00:00Z" })],
      project_stages: [stage("concept", null)],
    });

    await load(true);

    expect(typeOf("concept")).not.toBe("old");
    // The fake database fills in no column defaults, so a new row has no
    // archivedAt at all rather than a null one.
    expect(types().filter((row) => !row.archivedAt)).toHaveLength(1);
  });

  it("does the repair once: the second load finds nothing to do", async () => {
    state.fake = createFakeSupabase({
      product_lines: [],
      project_types: [],
      project_stages: [stage("concept", null)],
    });

    await load();
    const after = JSON.stringify(state.fake.tables);
    warn.mockClear();
    await load();

    expect(JSON.stringify(state.fake.tables)).toBe(after);
    expect(types()).toHaveLength(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it("fails loudly, and moves nothing, if the stages cannot be written", async () => {
    state.fake = createFakeSupabase({
      product_lines: [],
      project_types: [type("product", "Product", 0)],
      project_stages: [stage("pilot", null)],
    });
    state.fake.failNext.update.project_stages = { code: "XX000", message: "boom" };

    await expect(load()).rejects.toThrow(/Could not give the board's stages a type: boom/);
    expect(typeOf("pilot")).toBeNull();
  });
});
