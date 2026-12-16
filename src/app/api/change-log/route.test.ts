import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The change log. Engineering changes something, sales hears about it from a
 * customer — so a post tells everyone, and who has read it is recorded.
 *
 * The rule worth pinning: a post is a notice. Sales reads and acknowledges it
 * with no permission beyond a session, and posting is gated. Nothing here
 * approves anything.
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
import { PATCH, DELETE } from "./[postId]/route";
import { POST as MARK_READ } from "./[postId]/read/route";
import { notify } from "@/lib/notifications";

const TENANT = "tenant-1";
const POST_ID = "11111111-1111-4111-8111-111111111111";
const PROJECT_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_PROJECT_ID = "33333333-3333-4333-8333-333333333333";
const postParams = { params: Promise.resolve({ postId: POST_ID }) };
const noParams = { params: Promise.resolve({}) };

const engineer = {
  id: "user-1",
  tenantId: TENANT,
  fullName: "Alice",
  roleId: "role-eng",
  role: { permissions: ["changelog.post"] },
};
/** Sales: read-only everywhere, which still reads and acknowledges the feed. */
const salesperson = {
  ...engineer,
  id: "user-2",
  fullName: "Sam",
  roleId: "role-sales",
  role: { permissions: ["file.view"] },
};
const admin = { ...engineer, id: "user-5", fullName: "Ada", role: { permissions: ["*"] } };
/** An engineer in a workspace that lets them see the project board. */
const boardEngineer = { ...engineer, role: { permissions: ["changelog.post", "project.view"] } };

function req(method: string, body?: unknown, search = "") {
  return new NextRequest(`http://localhost/api/change-log${search}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const posts = () => state.fake.rows("change_log_posts");
const reads = () => state.fake.rows("change_log_reads");

function seed(extra: Record<string, Record<string, unknown>[]> = {}) {
  state.fake = createFakeSupabase({
    change_log_posts: [],
    change_log_reads: [],
    change_log_files: [],
    change_log_comments: [],
    projects: [
      { id: PROJECT_ID, tenantId: TENANT, name: "TR-40 bracket redesign", archivedAt: null },
      { id: OTHER_PROJECT_ID, tenantId: "tenant-OTHER", name: "Theirs", archivedAt: null },
    ],
    tenant_users: [
      { id: "user-1", tenantId: TENANT, fullName: "Alice", isActive: true },
      { id: "user-2", tenantId: TENANT, fullName: "Sam", isActive: true },
      { id: "user-3", tenantId: TENANT, fullName: "Gone", isActive: false },
      { id: "user-9", tenantId: "tenant-OTHER", fullName: "Elsewhere", isActive: true },
    ],
    ...extra,
  });
}

/** A post already in the feed. */
function existingPost(overrides: Record<string, unknown> = {}) {
  return {
    id: POST_ID,
    tenantId: TENANT,
    body: "Bracket now needs the longer screw",
    category: "DESIGN",
    authorId: "user-1",
    partId: null,
    fileId: null,
    ecoId: null,
    releaseId: null,
    createdAt: "2026-09-20T10:00:00Z",
    editedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.user = engineer;
  seed();
});

describe("POST /api/change-log", () => {
  it("posts, and tells everyone active in the workspace", async () => {
    const res = await POST(
      req("POST", { body: "Bracket now needs the longer screw", category: "DESIGN" }),
      noParams
    );

    expect(res.status).toBe(200);
    expect(posts()[0]).toMatchObject({ category: "DESIGN", authorId: "user-1" });

    const sent = vi.mocked(notify).mock.calls[0][0];
    expect(sent.userIds.sort()).toEqual(["user-1", "user-2"]);
    expect(sent).toMatchObject({ type: "changelog", link: "/updates" });
    expect(sent.title).toMatch(/Design change: Bracket now needs the longer screw/);
  });

  it("refuses someone who can only read the feed", async () => {
    state.user = salesperson;
    const res = await POST(req("POST", { body: "..." }), noParams);
    expect(res.status).toBe(403);
    expect(posts()).toHaveLength(0);
  });

  it("refuses a category the feed does not have", async () => {
    const res = await POST(req("POST", { body: "x", category: "RUMOUR" }), noParams);
    expect(res.status).toBe(400);
  });

  it("refuses a post with nothing in it", async () => {
    const res = await POST(req("POST", { body: "   \n  " }), noParams);
    expect(res.status).toBe(400);
  });

  it("defaults the category when none is given", async () => {
    await POST(req("POST", { body: "Shop floor moved the paint booth" }), noParams);
    expect(posts()[0].category).toBe("GENERAL");
  });
});

describe("GET /api/change-log", () => {
  beforeEach(() => {
    seed({
      change_log_posts: [existingPost()],
      change_log_reads: [
        { postId: POST_ID, userId: "user-2", tenantId: TENANT, readAt: "2026-09-20T12:00:00Z" },
      ],
      change_log_files: [
        {
          id: "file-1",
          tenantId: TENANT,
          postId: POST_ID,
          storageKey: "change-log/x.pdf",
          fileName: "spec.pdf",
          sizeBytes: 1024,
        },
      ],
    });
  });

  it("gives sales the feed, its attachments and who has read each post", async () => {
    state.user = salesperson;
    const body = await (await GET(req("GET"), noParams)).json();

    expect(body.posts).toHaveLength(1);
    expect(body.posts[0].attachments[0]).toMatchObject({ fileName: "spec.pdf" });
    expect(body.posts[0].readBy).toHaveLength(1);
    // Sam has read it; Alice would see readByMe false.
    expect(body.posts[0].readByMe).toBe(true);
  });

  it("hides a withdrawn post", async () => {
    state.fake.tables.change_log_posts[0].deletedAt = "2026-09-21T00:00:00Z";
    const body = await (await GET(req("GET"), noParams)).json();
    expect(body.posts).toHaveLength(0);
  });

  it("does not show another workspace's feed", async () => {
    state.fake.tables.change_log_posts[0].tenantId = "tenant-OTHER";
    const body = await (await GET(req("GET"), noParams)).json();
    expect(body.posts).toHaveLength(0);
  });
});

describe("marking a post read", () => {
  beforeEach(() => seed({ change_log_posts: [existingPost()] }));

  it("records the receipt for someone with no permissions at all", async () => {
    state.user = salesperson;
    const res = await MARK_READ(req("POST"), postParams);

    expect(res.status).toBe(200);
    expect(reads()[0]).toMatchObject({ postId: POST_ID, userId: "user-2" });
  });

  it("writes one row however many times it is clicked", async () => {
    state.user = salesperson;
    await MARK_READ(req("POST"), postParams);
    await MARK_READ(req("POST"), postParams);
    expect(reads()).toHaveLength(1);
  });
});

describe("editing and withdrawing", () => {
  beforeEach(() => seed({ change_log_posts: [existingPost()] }));

  it("marks an edit, because people argue from this feed", async () => {
    const res = await PATCH(
      req("PATCH", { body: "Bracket needs the M4x20, not the M4x16" }),
      postParams
    );

    expect(res.status).toBe(200);
    expect(posts()[0].body).toBe("Bracket needs the M4x20, not the M4x16");
    expect(posts()[0].editedAt).toBeTruthy();
  });

  it("lets nobody else edit someone's words", async () => {
    state.user = { ...admin, role: { permissions: ["changelog.post"] } };
    const res = await PATCH(req("PATCH", { body: "different" }), postParams);
    expect(res.status).toBe(403);
    expect(posts()[0].body).toBe("Bracket now needs the longer screw");
  });

  it("withdraws a post without destroying what was said", async () => {
    const res = await DELETE(req("DELETE"), postParams);
    expect(res.status).toBe(200);
    expect(posts()).toHaveLength(1);
    expect(posts()[0].deletedAt).toBeTruthy();
  });

  it("lets an admin withdraw someone else's post", async () => {
    state.user = admin;
    expect((await DELETE(req("DELETE"), postParams)).status).toBe(200);
  });
});

/**
 * A post can say which project it is about. The post itself is for everyone;
 * the project's name is for people who can see the board, which is the same
 * line the board draws.
 */
describe("naming a project", () => {
  beforeEach(() => {
    state.user = boardEngineer;
    seed({ change_log_posts: [existingPost({ projectId: PROJECT_ID })] });
  });

  it("posts about a project the author can see", async () => {
    const res = await POST(
      req("POST", { body: "Hinge pin moved 4 mm outboard", projectId: PROJECT_ID }),
      noParams
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      projectId: PROJECT_ID,
      project: { id: PROJECT_ID, name: "TR-40 bracket redesign" },
    });
    expect(posts().at(-1)).toMatchObject({ projectId: PROJECT_ID });
  });

  it("keeps the project out of the notification, which goes to people who cannot see the board", async () => {
    await POST(req("POST", { body: "Hinge pin moved", projectId: PROJECT_ID }), noParams);
    const sent = vi.mocked(notify).mock.calls[0][0];
    expect(`${sent.title} ${sent.message}`).not.toMatch(/TR-40/);
  });

  it("refuses to name a project for someone who cannot see the board", async () => {
    state.user = engineer;
    const res = await POST(req("POST", { body: "x", projectId: PROJECT_ID }), noParams);
    expect(res.status).toBe(403);
    expect(posts()).toHaveLength(1);
  });

  it("refuses another workspace's project", async () => {
    const res = await POST(req("POST", { body: "x", projectId: OTHER_PROJECT_ID }), noParams);
    expect(res.status).toBe(400);
    expect(posts()).toHaveLength(1);
  });

  it("shows the project on the post to someone who can see the board", async () => {
    const body = await (await GET(req("GET"), noParams)).json();
    expect(body.posts[0]).toMatchObject({
      projectId: PROJECT_ID,
      project: { name: "TR-40 bracket redesign" },
    });
  });

  it("shows the post, but not its project, to someone who cannot", async () => {
    state.user = salesperson;
    const body = await (await GET(req("GET"), noParams)).json();
    expect(body.posts).toHaveLength(1);
    expect(body.posts[0].projectId).toBeNull();
    expect(body.posts[0].project).toBeNull();
    expect(JSON.stringify(body)).not.toMatch(/TR-40|22222222/);
  });

  it("narrows the feed to one project's posts, and says which project", async () => {
    state.fake.tables.change_log_posts.push(
      existingPost({ id: "44444444-4444-4444-8444-444444444444", projectId: null })
    );
    const body = await (
      await GET(req("GET", undefined, `?project=${PROJECT_ID}`), noParams)
    ).json();

    expect(body.posts.map((p: { id: string }) => p.id)).toEqual([POST_ID]);
    expect(body.project).toMatchObject({ id: PROJECT_ID, name: "TR-40 bracket redesign" });
  });

  it("names the project even when nothing has been posted about it", async () => {
    state.fake.tables.change_log_posts[0].projectId = null;
    const body = await (
      await GET(req("GET", undefined, `?project=${PROJECT_ID}`), noParams)
    ).json();
    expect(body.posts).toEqual([]);
    expect(body.project).toMatchObject({ name: "TR-40 bracket redesign" });
  });

  it("will not narrow to a project for someone who cannot see the board", async () => {
    state.user = salesperson;
    const res = await GET(req("GET", undefined, `?project=${PROJECT_ID}`), noParams);
    expect(res.status).toBe(403);
  });

  it("says so when the project is not in this workspace", async () => {
    const res = await GET(req("GET", undefined, `?project=${OTHER_PROJECT_ID}`), noParams);
    expect(res.status).toBe(404);
  });

  it("lets the author change or remove the project without marking the post edited", async () => {
    state.fake.tables.change_log_posts[0].projectId = null;

    const named = await PATCH(req("PATCH", { projectId: PROJECT_ID }), postParams);
    expect(named.status).toBe(200);
    expect(await named.json()).toMatchObject({ project: { name: "TR-40 bracket redesign" } });
    expect(posts()[0]).toMatchObject({ projectId: PROJECT_ID, editedAt: null });

    const cleared = await PATCH(req("PATCH", { projectId: null }), postParams);
    expect(await cleared.json()).toMatchObject({ projectId: null, project: null });
    expect(posts()[0].projectId).toBeNull();
    expect(posts()[0].body).toBe("Bracket now needs the longer screw");
  });

  it("refuses an edit that changes nothing", async () => {
    expect((await PATCH(req("PATCH", {}), postParams)).status).toBe(400);
  });

  it("does not send the project back for an edit to the words alone", async () => {
    const res = await PATCH(req("PATCH", { body: "Bracket needs the M5 screw" }), postParams);
    const body = await res.json();
    expect(body.body).toBe("Bracket needs the M5 screw");
    expect(body).not.toHaveProperty("projectId");
    expect(posts()[0].projectId).toBe(PROJECT_ID);
  });
});

describe("the record a post is about", () => {
  const PART_ID = "44444444-4444-4444-8444-444444444444";
  const THEIR_PART_ID = "55555555-5555-4555-8555-555555555555";
  const FILE_ID = "66666666-6666-4666-8666-666666666666";

  beforeEach(() => {
    seed({
      parts: [
        { id: PART_ID, tenantId: TENANT, partNumber: "P-100", name: "Bracket", deletedAt: null },
        {
          id: THEIR_PART_ID,
          tenantId: "tenant-OTHER",
          partNumber: "X-1",
          name: "Theirs",
          deletedAt: null,
        },
      ],
      files: [
        {
          id: FILE_ID,
          tenantId: TENANT,
          name: "costing.xlsx",
          folderId: "folder-locked",
          deletedAt: null,
        },
      ],
    });
  });

  it("names the part in the feed, for everyone", async () => {
    const res = await POST(
      req("POST", { body: "Bracket is 2 mm thicker", partId: PART_ID }),
      noParams
    );
    expect(res.status).toBe(200);
    expect((await res.json()).about).toEqual([
      { kind: "part", id: PART_ID, label: "P-100 Bracket", href: `/parts?partId=${PART_ID}` },
    ]);

    state.user = salesperson;
    const feed = await (await GET(req("GET"), noParams)).json();
    expect(feed.posts[0].about).toMatchObject([{ kind: "part", label: "P-100 Bracket" }]);
  });

  it("refuses an id from another workspace, which it used to store as sent", async () => {
    const res = await POST(req("POST", { body: "x", partId: THEIR_PART_ID }), noParams);
    expect(res.status).toBe(400);
    expect(posts()).toHaveLength(0);
  });

  it("keeps a file's name from a reader who cannot open its folder", async () => {
    await POST(req("POST", { body: "New costing sheet", fileId: FILE_ID }), noParams);

    state.user = salesperson;
    state.fake.rpcResults.get_folder_access_scope = {
      data: { restrictedAny: true, allowed: [] },
      error: null,
    };
    const feed = await (await GET(req("GET"), noParams)).json();
    expect(feed.posts[0].about).toEqual([{ kind: "file", id: FILE_ID, label: null, href: null }]);
  });
});
