import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Files on an issue.
 *
 * What is pinned: anyone with a session attaches to an open issue, not only
 * its reporter, and who did is recorded; the file is kept under `issues/` in
 * the workspace's own folder; a withdrawn issue hands out nothing it carried;
 * removing a file is its uploader's alone.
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

import { POST } from "./[issueId]/attachments/route";
import { GET as DOWNLOAD, DELETE as REMOVE } from "./attachments/[attachmentId]/route";
import { GET as PREVIEW } from "./attachments/[attachmentId]/preview/route";

const TENANT = "tenant-1";
const ISSUE_ID = "11111111-1111-4111-8111-111111111111";
const FILE_ID = "77777777-7777-4777-8777-777777777777";
const KEY = `issues/${TENANT}/${ISSUE_ID}/${FILE_ID}.jpg`;
const fileParams = { params: Promise.resolve({ attachmentId: FILE_ID }) };

const sam = { id: "sam", tenantId: TENANT, fullName: "Sam", role: { permissions: ["file.view"] } };
const sal = { ...sam, id: "sal", fullName: "Sal" };

function upload(name: string, type = "") {
  const form = new FormData();
  form.append("file", new File([new Uint8Array(64)], name, { type }));
  return POST(
    new NextRequest(`http://localhost/api/issues/${ISSUE_ID}/attachments`, {
      method: "POST",
      body: form,
    }),
    { params: Promise.resolve({ issueId: ISSUE_ID }) }
  );
}

const fileReq = (method: string, suffix = "") =>
  new NextRequest(`http://localhost/api/issues/attachments/${FILE_ID}${suffix}`, { method });

function seed(issue: Record<string, unknown> = {}, fileCount = 0) {
  state.fake = createFakeSupabase({
    issues: [
      {
        id: ISSUE_ID,
        tenantId: TENANT,
        number: 42,
        title: "Bracket cracks",
        status: "OPEN",
        reporterId: "sam",
        deletedAt: null,
        ...issue,
      },
    ],
    issue_files: Array.from({ length: fileCount }, (_, i) => ({
      id: `file-${i}`,
      tenantId: TENANT,
      issueId: ISSUE_ID,
      fileName: `photo-${i}.jpg`,
    })),
  });
}

/** An attachment already on the issue, with its bytes in storage. */
function seedWithFile(issue: Record<string, unknown> = {}, file: Record<string, unknown> = {}) {
  seed(issue);
  state.fake.rows("issue_files").push({
    id: FILE_ID,
    tenantId: TENANT,
    issueId: ISSUE_ID,
    storageKey: KEY,
    fileName: "crack.jpg",
    contentType: "image/jpeg",
    uploadedById: "sal",
    ...file,
  });
  state.fake.objects.set(KEY, { size: 64, contentType: "image/jpeg" });
}

beforeEach(() => {
  vi.clearAllMocks();
  state.user = sam;
  seed();
});

describe("POST /api/issues/[issueId]/attachments", () => {
  it("takes a photo from someone other than the reporter, and records who", async () => {
    state.user = sal;
    const res = await upload("crack.JPG");

    expect(res.status).toBe(200);
    const [row] = state.fake.rows("issue_files");
    expect(row).toMatchObject({
      issueId: ISSUE_ID,
      fileName: "crack.JPG",
      contentType: "image/jpeg",
      uploadedById: "sal",
    });
    // Under the workspace's own folder, and not named after the file.
    expect(row.storageKey).toMatch(new RegExp(`^issues/${TENANT}/${ISSUE_ID}/[0-9a-f-]+\\.jpg$`));
    expect(state.fake.objects.has(row.storageKey as string)).toBe(true);
  });

  it("refuses a file type it does not keep, and an empty file", async () => {
    expect((await upload("model.step")).status).toBe(422);
    const form = new FormData();
    form.append("file", new File([], "empty.pdf"));
    const res = await POST(
      new NextRequest(`http://localhost/api/issues/${ISSUE_ID}/attachments`, {
        method: "POST",
        body: form,
      }),
      { params: Promise.resolve({ issueId: ISSUE_ID }) }
    );
    expect(res.status).toBe(400);
    expect(state.fake.rows("issue_files")).toHaveLength(0);
  });

  it("stops at ten files", async () => {
    seed({}, 10);
    expect((await upload("eleventh.pdf")).status).toBe(422);
  });

  it("takes nothing more on a closed issue, or on one that is not there", async () => {
    seed({ status: "WONT_FIX" });
    expect((await upload("late.pdf")).status).toBe(409);

    seed({ tenantId: "tenant-OTHER" });
    expect((await upload("theirs.pdf")).status).toBe(404);
    expect(state.fake.objects.size).toBe(0);
  });

  it("does not leave the bytes behind when the row cannot be written", async () => {
    state.fake.failNext.insert.issue_files = { code: "XX000", message: "boom" };
    expect((await upload("crack.jpg")).status).toBe(500);
    expect(state.fake.objects.size).toBe(0);
  });
});

describe("opening and removing an attachment", () => {
  it("redirects anyone signed in to the file, and serves the picture", async () => {
    seedWithFile();
    const res = await DOWNLOAD(fileReq("GET"), fileParams);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain(KEY);

    const picture = await PREVIEW(fileReq("GET", "/preview?size=thumb"), fileParams);
    expect([200, 307]).toContain(picture.status);
  });

  it("hands out nothing a withdrawn issue carried", async () => {
    seedWithFile({ deletedAt: "2026-12-02T00:00:00Z" });
    expect((await DOWNLOAD(fileReq("GET"), fileParams)).status).toBe(404);
    expect((await PREVIEW(fileReq("GET", "/preview"), fileParams)).status).toBe(404);
  });

  it("lets only the uploader remove a file, and takes the bytes with it", async () => {
    seedWithFile();
    expect((await REMOVE(fileReq("DELETE"), fileParams)).status).toBe(403);

    state.user = sal;
    expect((await REMOVE(fileReq("DELETE"), fileParams)).status).toBe(200);
    expect(state.fake.rows("issue_files")).toHaveLength(0);
    expect(state.fake.objects.has(KEY)).toBe(false);
  });

  it("keeps what an issue was closed on", async () => {
    seedWithFile({ status: "RESOLVED" });
    state.user = sal;
    expect((await REMOVE(fileReq("DELETE"), fileParams)).status).toBe(409);
    expect(state.fake.rows("issue_files")).toHaveLength(1);
  });
});
