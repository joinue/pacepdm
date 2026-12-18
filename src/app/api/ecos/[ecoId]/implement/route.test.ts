import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Implementing an ECO. `implement_eco` skipped, without a word, files it did
 * not find in WIP or found checked out, and released files and parts from the
 * trash — while the ECO went to IMPLEMENTED, the toast counted what it did,
 * and every file on the ECO was announced as released (AUD-003 CHG-2).
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as null | {
    id: string;
    tenantId: string;
    fullName: string;
    roleId: string;
    role: { permissions: string[] };
  },
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/releases", () => ({
  createReleaseFromEco: vi.fn().mockResolvedValue({
    id: "rel-1",
    manifest: { parts: [], files: [], boms: [] },
  }),
}));
vi.mock("@/lib/notifications", () => ({
  notify: vi.fn().mockResolvedValue(undefined),
  sideEffect: (p: Promise<unknown>) => p,
}));

import { GET, POST } from "./route";
import { notify } from "@/lib/notifications";
import { createReleaseFromEco } from "@/lib/releases";

const TENANT = "tenant-a";
const ECO_ID = "e0e0e0e0-1111-4111-8111-000000000001";
const params = { params: Promise.resolve({ ecoId: ECO_ID }) };

function file(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    tenantId: TENANT,
    name: `${id}.SLDDRW`,
    lifecycleState: "WIP",
    isCheckedOut: false,
    deletedAt: null,
    createdById: "user-9",
    checkedOutBy: null,
    ...extra,
  };
}

/** Calls to the function that does the releasing, leaving out lookups made around it. */
const releaseCalls = () => state.fake.rpcCalls.filter((call) => call.fn === "implement_eco");

const implement = () =>
  POST(
    new NextRequest(`http://localhost/api/ecos/${ECO_ID}/implement`, { method: "POST" }),
    params
  );

beforeEach(() => {
  vi.clearAllMocks();
  state.user = {
    id: "user-1",
    tenantId: TENANT,
    fullName: "Alice",
    roleId: "role-eng",
    role: { permissions: ["eco.edit"] },
  };
  state.fake = createFakeSupabase({
    ecos: [
      {
        id: ECO_ID,
        tenantId: TENANT,
        ecoNumber: "ECO-0042",
        title: "Bracket change",
        status: "APPROVED",
        createdById: "user-9",
        deletedAt: null,
      },
    ],
    eco_items: [
      { id: "i-1", ecoId: ECO_ID, fileId: "bracket", partId: null, toRevision: null },
      { id: "i-2", ecoId: ECO_ID, fileId: "released-already", partId: null, toRevision: null },
    ],
    files: [file("bracket"), file("released-already", { lifecycleState: "Released" })],
    tenant_users: [
      { id: "user-1", tenantId: TENANT, isActive: true },
      { id: "user-9", tenantId: TENANT, isActive: true },
      { id: "user-gone", tenantId: TENANT, isActive: false },
      { id: "user-other", tenantId: "tenant-b", isActive: true },
    ],
  });
  state.fake.rpcResults.implement_eco = {
    data: { success: true, filesTransitioned: 1, partsReleased: 0, bomsReleased: 0 },
    error: null,
  };
});

/**
 * "Release changes" lists what it will release before it does. The list comes
 * from the plan the POST acts on, so it cannot say one thing and do another.
 */
describe("GET /api/ecos/[ecoId]/implement", () => {
  const preview = () =>
    GET(new NextRequest(`http://localhost/api/ecos/${ECO_ID}/implement`), params);

  it("lists what will be released and what will be left alone, and changes nothing", async () => {
    const body = await (await preview()).json();

    expect(body).toMatchObject({
      ecoNumber: "ECO-0042",
      files: [{ id: "bracket", name: "bracket.SLDDRW" }],
      unchanged: [{ id: "released-already", name: "released-already.SLDDRW" }],
      parts: [],
      boms: [],
      blockers: [],
    });
    expect(releaseCalls()).toHaveLength(0);
  });

  it("names what would stop it", async () => {
    Object.assign(state.fake.tables.files[0], {
      isCheckedOut: true,
      checkedOutBy: { fullName: "Bob" },
    });
    const body = await (await preview()).json();
    expect(body.blockers).toEqual([expect.stringMatching(/bracket.SLDDRW is checked out by Bob/)]);
  });

  it("404s an ECO in another tenant, and needs the permission to release", async () => {
    state.fake.tables.ecos[0].tenantId = "tenant-b";
    expect((await preview()).status).toBe(404);

    state.fake.tables.ecos[0].tenantId = TENANT;
    state.user!.role.permissions = ["eco.view"];
    expect((await preview()).status).toBe(403);
  });
});

/**
 * An ECO that releases a BOM shows the same thing a BOM released by hand
 * does: the lines on it that are not released, and are not being released by
 * this ECO. The record on the BOM says it was released knowing.
 */
describe("an ECO releasing a BOM with lines that are not released", () => {
  beforeEach(() => {
    state.fake.tables.eco_items.push({
      id: "i-bom",
      ecoId: ECO_ID,
      fileId: null,
      partId: null,
      bomId: "bom-1",
      toRevision: null,
    });
    state.fake.tables.boms = [
      {
        id: "bom-1",
        tenantId: TENANT,
        name: "Frame assembly",
        status: "APPROVED",
        deletedAt: null,
      },
    ];
    state.fake.tables.bom_items = [
      { id: "bi-1", bomId: "bom-1", itemNumber: "002", partId: "part-wip", linkedBomId: null },
    ];
    state.fake.tables.parts = [
      { id: "part-wip", tenantId: TENANT, partNumber: "PRT-00001", lifecycleState: "WIP" },
    ];
  });

  it("lists them before the release", async () => {
    const res = await GET(new NextRequest(`http://localhost/api/ecos/${ECO_ID}/implement`), params);
    const body = await res.json();

    expect(body.boms).toEqual([{ id: "bom-1", name: "Frame assembly" }]);
    expect(body.bomWarnings).toEqual([
      { id: "bom-1", name: "Frame assembly", lines: ["002 PRT-00001 (WIP)"] },
    ]);
  });

  it("records them on the BOM when the changes are released", async () => {
    expect((await implement()).status).toBe(200);

    expect(state.fake.tables.audit_logs.filter((row) => row.entityType === "bom")).toEqual([
      expect.objectContaining({
        action: "bom.released_with_unreleased_lines",
        entityType: "bom",
        entityId: "bom-1",
        details: expect.objectContaining({
          lines: ["002 PRT-00001 (WIP)"],
          ecoNumber: "ECO-0042",
        }),
      }),
    ]);
  });
});

/**
 * The person who built a BOM heard nothing when a part on it was released at a
 * new revision, which is what makes their BOM out of date.
 */
describe("an ECO releasing a part that is on someone's BOM", () => {
  beforeEach(() => {
    state.fake.tables.eco_items.push({
      id: "i-part",
      ecoId: ECO_ID,
      fileId: null,
      partId: "part-1",
      bomId: null,
      toRevision: "Z",
    });
    state.fake.tables.parts = [
      { id: "part-1", tenantId: TENANT, partNumber: "PN-1042", revision: "R2", deletedAt: null },
    ];
    state.fake.tables.boms = [
      {
        id: "bom-9",
        tenantId: TENANT,
        name: "Frame assembly",
        revision: "R2",
        status: "RELEASED",
        createdById: "user-9",
        supersededById: null,
        deletedAt: null,
      },
    ];
    state.fake.tables.bom_items = [{ id: "bi-9", bomId: "bom-9", partId: "part-1" }];
  });

  it("tells the BOM's creator once, naming the BOM and the part's new revision", async () => {
    expect((await implement()).status).toBe(200);

    const toCreator = vi
      .mocked(notify)
      .mock.calls.map(([n]) => n)
      .filter((n) => n.link === "/boms/bom-9");
    expect(toCreator).toHaveLength(1);
    expect(toCreator[0]).toMatchObject({
      userIds: ["user-9"],
      title: "A part on Frame assembly has a new revision",
      message:
        "PN-1042 at Rev Z was released by ECO-0042. It is on your BOM Frame assembly Rev R2.",
      actorId: "user-1",
    });
  });

  it("names the part and its revision in the workspace's notice too", async () => {
    await implement();
    const general = vi
      .mocked(notify)
      .mock.calls.map(([n]) => n)
      .find((n) => n.link === `/ecos/${ECO_ID}`)!;
    expect(general.message).toBe(
      "Alice implemented ECO-0042: Bracket change. Released PN-1042 at Rev Z and bracket.SLDDRW."
    );
  });
});

/**
 * A share link is live, so a supplier who opens it tomorrow sees the new
 * revision. The one who saved the drawing last week does not, and the person
 * who sent it is the one who can tell them.
 */
describe("an ECO releasing something that has been shared outside", () => {
  const link = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    tenantId: TENANT,
    resourceType: "file",
    resourceId: "bracket",
    createdById: "user-9",
    expiresAt: null,
    revokedAt: null,
    accessCount: 0,
    ...extra,
  });
  const shareNotices = () =>
    vi
      .mocked(notify)
      .mock.calls.map(([n]) => n)
      .filter((n) => n.link === "/shared?view=attention");

  it("tells whoever shared it, and says whether the link had been opened", async () => {
    state.fake.tables.share_tokens = [link("l-1", { accessCount: 2 })];
    expect((await implement()).status).toBe(200);
    expect(shareNotices()).toHaveLength(1);
    expect(shareNotices()[0]).toMatchObject({
      userIds: ["user-9"],
      title: "Something you shared has a new revision",
      message:
        "ECO-0042 released bracket.SLDDRW. A share link you made now shows the new version. " +
        "It had already been opened, so whoever has it may be working from the old one.",
    });
  });

  /** Releasing a part does not tell the person doing it that a supplier holds the old one. */
  it("tells the person releasing too, when the link is theirs", async () => {
    state.fake.tables.share_tokens = [link("l-1", { createdById: "user-1" })];
    await implement();
    expect(shareNotices()[0]).toMatchObject({ userIds: ["user-1"] });
    expect(shareNotices()[0].actorId).toBeUndefined();
  });

  it("says nothing about a link that has been revoked, or to a file it left alone", async () => {
    state.fake.tables.share_tokens = [
      link("l-1", { revokedAt: "2026-12-01T00:00:00.000Z" }),
      link("l-2", { resourceId: "released-already" }),
    ];
    await implement();
    expect(
      vi
        .mocked(notify)
        .mock.calls.map(([n]) => n)
        .filter((n) => n.link === "/shared?view=attention")
    ).toEqual([]);
  });
});

describe("POST /api/ecos/[ecoId]/implement", () => {
  it("implements, and tells the workspace once, counting only the files that moved", async () => {
    const res = await implement();

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ filesTransitioned: 1, releaseId: "rel-1" });
    expect(releaseCalls()).toEqual([
      { fn: "implement_eco", args: { p_eco_id: ECO_ID, p_user_id: "user-1" } },
    ]);
    // One notification for the whole implementation, not one per released
    // file through the Released broadcast. Active members of this tenant
    // only; notify() drops the actor itself.
    expect(notify).toHaveBeenCalledTimes(1); // nobody's BOM carries a part this ECO released
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "eco",
        userIds: ["user-1", "user-9"],
        actorId: "user-1",
        refId: ECO_ID,
        link: `/ecos/${ECO_ID}`,
        // It names what was released: a count could not be acted on.
        message: "Alice implemented ECO-0042: Bracket change. Released bracket.SLDDRW.",
      })
    );
  });

  it("refuses, without implementing, while a file it would release is checked out", async () => {
    Object.assign(state.fake.tables.files[0], {
      isCheckedOut: true,
      checkedOutBy: { fullName: "Bob" },
    });

    const res = await implement();
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.error).toMatch(
      /ECO-0042 cannot release its changes yet: bracket.SLDDRW is checked out by Bob/
    );
    expect(body.details.blockers).toHaveLength(1);
    expect(releaseCalls()).toHaveLength(0);
  });

  it("refuses a file in the trash instead of releasing it from there", async () => {
    state.fake.tables.files[0].deletedAt = "2026-09-01T00:00:00Z";
    const res = await implement();
    expect(res.status).toBe(409);
    expect(releaseCalls()).toHaveLength(0);
  });

  it("refuses an ECO that is not approved", async () => {
    state.fake.tables.ecos[0].status = "IN_REVIEW";
    expect((await implement()).status).toBe(400);
  });

  it("404s an ECO in another tenant", async () => {
    state.fake.tables.ecos[0].tenantId = "tenant-b";
    expect((await implement()).status).toBe(404);
    expect(releaseCalls()).toHaveLength(0);
  });

  it("writes the revision a part becomes before implementing, for an ECO submitted without one", async () => {
    state.fake.tables.eco_items.push({
      id: "i-3",
      ecoId: ECO_ID,
      fileId: null,
      partId: "part-1",
      toRevision: null,
    });
    state.fake.tables.parts = [
      { id: "part-1", tenantId: TENANT, partNumber: "PN-1042", revision: "R3", deletedAt: null },
    ];

    const res = await implement();

    expect(res.status).toBe(200);
    // R3 made the old bump raise, leaving the ECO stuck (AUD-003 CHG-3).
    expect(state.fake.tables.eco_items.find((i) => i.id === "i-3")?.toRevision).toBe("R4");
    expect(releaseCalls()).toHaveLength(1);
  });

  it("refuses a part whose revision cannot be followed on from, pointing at the way back", async () => {
    state.fake.tables.eco_items.push({
      id: "i-3",
      ecoId: ECO_ID,
      fileId: null,
      partId: "part-1",
      toRevision: null,
    });
    state.fake.tables.parts = [
      { id: "part-1", tenantId: TENANT, partNumber: "PN-1042", revision: "Z", deletedAt: null },
    ];

    const res = await implement();

    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/Have an approver reject the ECO/);
    expect(releaseCalls()).toHaveLength(0);
  });

  it("surfaces the database function's own refusal", async () => {
    state.fake.rpcResults.implement_eco = {
      data: null,
      error: {
        message: "ECO ECO-0042 would release part PN-1 as revision C, which it is already at.",
      },
    };
    const res = await implement();
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/which it is already at/);
  });
});

/**
 * A release that failed to build reached only the server log, while the page
 * said the ECO was implemented (AUD-003 AUD-5). The ECO's history now says
 * either way, and the response says when it failed.
 */
describe("POST /api/ecos/[ecoId]/implement — the release record", () => {
  const audits = (action: string) =>
    state.fake.rows("audit_logs").filter((row) => row.action === action);

  beforeEach(() => {
    state.fake.tables.files = [
      file("bracket"),
      file("released-already", { lifecycleState: "Released" }),
    ];
  });

  it("records the release on the ECO's history", async () => {
    const res = await implement();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ releaseId: "rel-1", releaseFailed: false });
    expect(audits("release.create")).toEqual([
      expect.objectContaining({
        entityType: "eco",
        details: expect.objectContaining({ releaseId: "rel-1", ecoNumber: "ECO-0042" }),
      }),
    ]);
  });

  it("says when the release could not be built, and records that too", async () => {
    vi.mocked(createReleaseFromEco).mockRejectedValueOnce(new Error("storage down"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await implement();

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ releaseId: null, releaseFailed: true });
    expect(audits("release.failed")).toHaveLength(1);
    expect(audits("release.create")).toHaveLength(0);
  });
});
