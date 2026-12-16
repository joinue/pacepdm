import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The thread on an issue.
 *
 * What is pinned: anyone with a session replies; a reply tells the reporter,
 * the owner and the people already in the thread, and nobody else; a closed
 * issue takes no more replies, because "it is still broken" is a reason to
 * reopen it; an edit is the author's alone and a withdrawal is a soft delete.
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
vi.mock("@/lib/mentions", () => ({ processMentions: vi.fn().mockResolvedValue(undefined) }));

import { POST as REPLY } from "./[issueId]/comments/route";
import { PATCH, DELETE } from "./[issueId]/comments/[commentId]/route";
import { notify } from "@/lib/notifications";
import { processMentions } from "@/lib/mentions";

const TENANT = "tenant-1";
const ISSUE_ID = "11111111-1111-4111-8111-111111111111";
const COMMENT_ID = "66666666-6666-4666-8666-666666666666";
const issueParams = { params: Promise.resolve({ issueId: ISSUE_ID }) };
const commentParams = { params: Promise.resolve({ issueId: ISSUE_ID, commentId: COMMENT_ID }) };

const erin = {
  id: "erin",
  tenantId: TENANT,
  fullName: "Erin",
  role: { permissions: ["issue.manage"] },
};
const sam = { id: "sam", tenantId: TENANT, fullName: "Sam", role: { permissions: ["file.view"] } };
const sal = { ...sam, id: "sal", fullName: "Sal" };
const admin = { ...erin, id: "ada", fullName: "Ada", role: { permissions: ["*"] } };

function req(method: string, body?: unknown) {
  return new NextRequest(`http://localhost/api/issues/${ISSUE_ID}/comments`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const comments = () => state.fake.rows("issue_comments");

function seed(issue: Record<string, unknown> = {}, existing: Record<string, unknown>[] = []) {
  state.fake = createFakeSupabase({
    issues: [
      {
        id: ISSUE_ID,
        tenantId: TENANT,
        number: 42,
        title: "Bracket cracks at the weld",
        status: "ACKNOWLEDGED",
        reporterId: "sam",
        ownerId: "erin",
        deletedAt: null,
        ...issue,
      },
    ],
    issue_comments: existing,
  });
}

const aReply = (overrides: Record<string, unknown> = {}) => ({
  id: COMMENT_ID,
  tenantId: TENANT,
  issueId: ISSUE_ID,
  authorId: "sal",
  body: "Same at my customer.",
  createdAt: "2026-12-02T10:00:00Z",
  editedAt: null,
  deletedAt: null,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  state.user = sam;
  seed();
});

describe("POST /api/issues/[issueId]/comments", () => {
  it("lets a read-only role reply, and tells the reporter, the owner and the thread", async () => {
    seed({}, [aReply()]);
    state.user = erin;
    const res = await REPLY(req("POST", { body: "Which serial numbers?" }), issueParams);

    expect(res.status).toBe(200);
    expect(comments()).toHaveLength(2);
    const sent = vi.mocked(notify).mock.calls[0][0];
    // notify() itself leaves out the person who replied.
    expect([...sent.userIds].sort()).toEqual(["erin", "sal", "sam"]);
    expect(sent).toMatchObject({ type: "issue", link: `/issues/${ISSUE_ID}` });
    expect(sent.title).toBe("Erin replied on ISS-0042: Bracket cracks at the weld");
  });

  it("hands @mentions to the mention pipeline, against the issue's address", async () => {
    await REPLY(req("POST", { body: "@Erin any news?" }), issueParams);
    expect(processMentions).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: "issue_comment",
        link: `/issues/${ISSUE_ID}`,
        comment: "@Erin any news?",
      })
    );
  });

  it("takes no reply on a closed issue, or on one that is not there", async () => {
    seed({ status: "RESOLVED" });
    expect((await REPLY(req("POST", { body: "Still broken" }), issueParams)).status).toBe(409);

    seed({ deletedAt: "2026-12-02T00:00:00Z" });
    expect((await REPLY(req("POST", { body: "Hello?" }), issueParams)).status).toBe(404);

    seed({ tenantId: "tenant-OTHER" });
    expect((await REPLY(req("POST", { body: "Hello?" }), issueParams)).status).toBe(404);
    expect(comments()).toHaveLength(0);
  });

  it("refuses an empty reply", async () => {
    expect((await REPLY(req("POST", { body: "  " }), issueParams)).status).toBe(400);
  });
});

describe("editing and withdrawing a reply", () => {
  beforeEach(() => seed({}, [aReply()]));

  it("lets only its author edit it, and marks the edit", async () => {
    state.user = erin;
    expect((await PATCH(req("PATCH", { body: "Rewritten" }), commentParams)).status).toBe(403);

    state.user = sal;
    expect(
      (await PATCH(req("PATCH", { body: "Same at two customers." }), commentParams)).status
    ).toBe(200);
    expect(comments()[0]).toMatchObject({ body: "Same at two customers." });
    expect(comments()[0].editedAt).toBeTruthy();
  });

  it("lets the author or an admin withdraw it, and keeps the row", async () => {
    state.user = sam;
    expect((await DELETE(req("DELETE"), commentParams)).status).toBe(403);

    state.user = admin;
    expect((await DELETE(req("DELETE"), commentParams)).status).toBe(200);
    expect(comments()).toHaveLength(1);
    expect(comments()[0].deletedAt).toBeTruthy();

    // Withdrawn already: there is nothing left to withdraw.
    expect((await DELETE(req("DELETE"), commentParams)).status).toBe(404);
  });
});
