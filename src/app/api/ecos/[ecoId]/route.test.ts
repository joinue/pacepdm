import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * Deciding an ECO is separated from editing one.
 *
 * ECO_APPROVE existed in PERMISSION_INFO, was granted to Admin and Manager in
 * DEFAULT_ROLES, and was asserted in permissions.test.ts — while no route ever
 * read it. Combined with `findWorkflowForTrigger` falling through to a direct
 * status update when no workflow is assigned (and no tenant being seeded with
 * an ECO workflow), one Engineer could walk an ECO to APPROVED alone and then
 * implement it, releasing parts, files and BOM revisions.
 *
 * These are the tests that make the permission load-bearing, so it cannot
 * quietly go dead again.
 *
 * The Supabase mock honours `.eq()` filters — see the note in
 * files/[fileId]/checkout/route.test.ts for why that matters.
 */

const { tableResults, updateCalls, mockFrom } = vi.hoisted(() => {
  type QueryResult = { data: unknown; error: unknown };
  type Handler = QueryResult | ((filters: Record<string, unknown>) => QueryResult);
  const tableResults: Record<string, Handler> = {};
  const updateCalls: Array<{ table: string; data: unknown; filters: Record<string, unknown> }> = [];

  function makeChain(table: string) {
    const filters: Record<string, unknown> = {};
    const chain: Record<string, (...args: unknown[]) => unknown> = {};

    const resolvable = (): QueryResult => {
      const handler = tableResults[table];
      if (typeof handler === "function") return handler(filters);
      return handler ?? { data: null, error: null };
    };

    for (const m of ["select", "eq", "in", "neq", "is", "order", "limit", "match"] as const) {
      chain[m] = (...args: unknown[]) => {
        if (m === "eq" && args.length === 2) filters[args[0] as string] = args[1];
        return chain;
      };
    }
    chain.single = () => resolvable();
    chain.maybeSingle = () => resolvable();
    chain.update = (data: unknown) => {
      const entry = { table, data, filters: {} as Record<string, unknown> };
      updateCalls.push(entry);
      const u: Record<string, (...a: unknown[]) => unknown> = {};
      u.eq = (...a: unknown[]) => {
        entry.filters[a[0] as string] = a[1];
        return u;
      };
      u.select = () => u;
      u.single = () => resolvable();
      u.then = ((resolve: (v: unknown) => void) =>
        resolve({ data: null, error: null })) as unknown as (...a: unknown[]) => unknown;
      return u;
    };
    chain.then = ((resolve: (v: unknown) => void) => resolve(resolvable())) as unknown as (
      ...args: unknown[]
    ) => unknown;
    return chain;
  }

  return { tableResults, updateCalls, mockFrom: (table: string) => makeChain(table) };
});

const mockTenantUser = vi.hoisted(() => ({
  current: null as {
    id: string;
    tenantId: string;
    fullName: string;
    email: string;
    role: { permissions: string[] };
  } | null,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => ({ from: mockFrom }) }));
vi.mock("@/lib/auth", () => ({
  getApiTenantUser: () => Promise.resolve(mockTenantUser.current),
}));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({
  notify: vi.fn().mockResolvedValue(undefined),
  notifyPermissionHolders: vi.fn().mockResolvedValue(undefined),
  sideEffect: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/eco-release-check", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/eco-release-check")>("@/lib/eco-release-check");
  return {
    ...actual,
    checkEcoRelease: vi
      .fn()
      .mockResolvedValue({ blockers: [], filesToRelease: [], revisionsToFill: [] }),
    fillPartRevisions: vi.fn().mockResolvedValue(undefined),
  };
});
// No workflow assigned — the fall-through path that made this reachable.
vi.mock("@/lib/approval-engine", () => ({
  findWorkflowForTrigger: vi.fn().mockResolvedValue(null),
  findEcoApprovalWorkflow: vi.fn().mockResolvedValue(null),
  startWorkflow: vi.fn().mockResolvedValue({ success: true }),
}));

import { PUT, DELETE } from "./route";
import {
  findEcoApprovalWorkflow,
  findWorkflowForTrigger,
  startWorkflow,
} from "@/lib/approval-engine";
import { logAudit } from "@/lib/audit";
import { notify, notifyPermissionHolders } from "@/lib/notifications";
import { checkEcoRelease, fillPartRevisions } from "@/lib/eco-release-check";
import { fromDateInputValue } from "@/app/(dashboard)/ecos/effectivity";

const ECO_ID = "33333333-3333-4333-8333-333333333333";
const params = Promise.resolve({ ecoId: ECO_ID });

function req(body: unknown): NextRequest {
  return new NextRequest(`http://localhost/api/ecos/${ECO_ID}`, {
    method: "PUT",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

const engineer = {
  id: "user-1",
  tenantId: "tenant-1",
  fullName: "Alice",
  email: "alice@example.com",
  role: { permissions: ["eco.create", "eco.edit"] },
};

const manager = {
  id: "user-2",
  tenantId: "tenant-1",
  fullName: "Bob",
  email: "bob@example.com",
  role: { permissions: ["eco.create", "eco.edit", "eco.approve"] },
};

const inReviewEco = {
  id: ECO_ID,
  tenantId: "tenant-1",
  ecoNumber: "ECO-001",
  title: "Bracket change",
  status: "IN_REVIEW",
  createdById: "user-1",
  deletedAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  for (const k of Object.keys(tableResults)) delete tableResults[k];
  updateCalls.length = 0;
  tableResults.ecos = { data: inReviewEco, error: null };
  mockTenantUser.current = null;
});

describe("ECO decision transitions require ECO_APPROVE", () => {
  it("refuses APPROVED from a user with only eco.edit", async () => {
    mockTenantUser.current = engineer;
    const res = await PUT(req({ status: "APPROVED" }), { params });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: expect.stringContaining("Approve ECOs") });
  });

  it("refuses REJECTED from a user with only eco.edit", async () => {
    mockTenantUser.current = engineer;
    const res = await PUT(req({ status: "REJECTED" }), { params });
    expect(res.status).toBe(403);
  });

  it("allows APPROVED for a user holding eco.approve", async () => {
    mockTenantUser.current = manager;
    const res = await PUT(req({ status: "APPROVED" }), { params });
    expect(res.status).not.toBe(403);
  });

  it("still allows a non-decision transition with only eco.edit", async () => {
    // SUBMITTED → IN_REVIEW is triage, not a verdict. Gating it too would
    // stop an author moving their own ECO along, which is not the point.
    mockTenantUser.current = engineer;
    tableResults.ecos = { data: { ...inReviewEco, status: "SUBMITTED" }, error: null };
    const res = await PUT(req({ status: "IN_REVIEW" }), { params });
    expect(res.status).not.toBe(403);
  });

  /**
   * With no workflow, "Begin Review" decided nothing. An approver decides a
   * submitted ECO where it stands; someone who cannot approve still cannot.
   */
  it("lets an approver approve a submitted ECO directly", async () => {
    mockTenantUser.current = manager;
    tableResults.ecos = { data: { ...inReviewEco, status: "SUBMITTED" }, error: null };
    const res = await PUT(req({ status: "APPROVED" }), { params });
    expect(res.status).toBe(200);
  });

  it("refuses that approval to someone without eco.approve", async () => {
    mockTenantUser.current = engineer;
    tableResults.ecos = { data: { ...inReviewEco, status: "SUBMITTED" }, error: null };
    const res = await PUT(req({ status: "APPROVED" }), { params });
    expect(res.status).toBe(403);
  });

  it("links the creator's notification to the ECO, not the list", async () => {
    // Every ECO notification used to link to /ecos, so clicking one landed on
    // the whole list and left the reader to find which change it was about.
    mockTenantUser.current = manager;
    await PUT(req({ status: "APPROVED" }), { params });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ userIds: ["user-1"], link: `/ecos/${ECO_ID}` })
    );
  });

  it("rejects an invalid transition before checking the permission", async () => {
    // A bad transition is a 400 whoever asks, so the error names the real
    // problem rather than sending someone off to find an approver.
    mockTenantUser.current = engineer;
    tableResults.ecos = { data: { ...inReviewEco, status: "DRAFT" }, error: null };
    const res = await PUT(req({ status: "APPROVED" }), { params });
    expect(res.status).toBe(400);
  });
});

/**
 * Self-approval on the direct status path.
 *
 * This is the path that matters. `findWorkflowForTrigger` falls through to a
 * direct status update when no workflow is assigned, and no tenant is seeded
 * with an ECO workflow — so for most tenants an ECO is decided here and never
 * touches the approval engine. Gating only the engine would leave the setting
 * looking enforced while doing nothing on the path everyone uses, which is
 * finding 2 of the functional audit repeated exactly.
 */
describe("self-approval on the direct ECO status path", () => {
  /** An approver who also authored the ECO. */
  const authorApprover = {
    id: "user-1", // matches inReviewEco.createdById
    tenantId: "tenant-1",
    fullName: "Alice",
    email: "alice@example.com",
    role: { permissions: ["eco.create", "eco.edit", "eco.approve"] },
  };

  function givenSetting(blockSelfApproval: boolean) {
    tableResults.tenants = { data: { settings: { blockSelfApproval } }, error: null };
  }

  it("lets an author approve their own ECO by default", async () => {
    mockTenantUser.current = authorApprover;
    tableResults.tenants = { data: { settings: {} }, error: null };
    expect((await PUT(req({ status: "APPROVED" }), { params })).status).not.toBe(403);
  });

  it("refuses when the tenant has turned self-approval off", async () => {
    mockTenantUser.current = authorApprover;
    givenSetting(true);
    const res = await PUT(req({ status: "APPROVED" }), { params });
    expect(res.status).toBe(403);
    const { error } = await res.json();
    expect(error).toMatch(/raised this request/i);
    expect(error).toMatch(/Block self-approval/);
  });

  it("refuses a self-rejection on the same terms", async () => {
    mockTenantUser.current = authorApprover;
    givenSetting(true);
    expect((await PUT(req({ status: "REJECTED" }), { params })).status).toBe(403);
  });

  it("still lets a different approver decide it", async () => {
    mockTenantUser.current = manager; // user-2, not the author
    givenSetting(true);
    expect((await PUT(req({ status: "APPROVED" }), { params })).status).not.toBe(403);
  });

  /**
   * The setting governs deciding, not moving an ECO along. An author must
   * still be able to submit their own change order for review — that is the
   * normal way one starts.
   */
  it("does not block the author submitting their own ECO", async () => {
    mockTenantUser.current = authorApprover;
    givenSetting(true);
    tableResults.ecos = { data: { ...inReviewEco, status: "DRAFT" }, error: null };
    expect((await PUT(req({ status: "SUBMITTED" }), { params })).status).not.toBe(403);
  });

  /**
   * The permission is the more fundamental refusal and must win, or an
   * engineer without eco.approve would be told about a policy setting rather
   * than that they cannot approve at all.
   */
  it("reports the missing permission ahead of self-approval", async () => {
    mockTenantUser.current = engineer; // authored it, but has no eco.approve
    givenSetting(true);
    const res = await PUT(req({ status: "APPROVED" }), { params });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/Approve ECOs/);
  });

  it("permits the decision when the settings read fails", async () => {
    // Fails open: this is a process preference, not a security control.
    mockTenantUser.current = authorApprover;
    tableResults.tenants = { data: null, error: { message: "timeout" } };
    expect((await PUT(req({ status: "APPROVED" }), { params })).status).not.toBe(403);
  });
});

/**
 * While a workflow's approval request is out, that request is the decision.
 *
 * With a workflow on SUBMITTED, anyone with eco.edit could move the ECO to
 * IN_REVIEW and a Manager could approve or reject it directly, all with the
 * request still pending — its eventual outcome then landed on top of whatever
 * the ECO had become. And startWorkflow's one-pending-request-per-entity guard
 * handed a resubmitted ECO its stale old request.
 */
describe("direct status changes while an approval request is pending", () => {
  function givenPendingRequest() {
    tableResults.approval_requests = (filters) =>
      filters.entityType === "eco" && filters.entityId === ECO_ID && filters.status === "PENDING"
        ? { data: [{ id: "req-1" }], error: null }
        : { data: [], error: null };
  }

  it("refuses moving a submitted ECO into review", async () => {
    mockTenantUser.current = engineer;
    tableResults.ecos = { data: { ...inReviewEco, status: "SUBMITTED" }, error: null };
    givenPendingRequest();

    const res = await PUT(req({ status: "IN_REVIEW" }), { params });

    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/approval request in progress.*Approvals page/);
    expect(updateCalls).toHaveLength(0);
  });

  it("refuses a Manager approving it directly", async () => {
    mockTenantUser.current = manager;
    givenPendingRequest();

    const res = await PUT(req({ status: "APPROVED" }), { params });

    expect(res.status).toBe(409);
    expect(updateCalls).toHaveLength(0);
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("refuses a direct rejection too", async () => {
    mockTenantUser.current = manager;
    givenPendingRequest();
    expect((await PUT(req({ status: "REJECTED" }), { params })).status).toBe(409);
  });

  it("still allows the change once no request is pending", async () => {
    mockTenantUser.current = manager;
    tableResults.approval_requests = { data: [], error: null };
    const res = await PUT(req({ status: "APPROVED" }), { params });
    expect(res.status).toBe(200);
    expect(updateCalls[0].data).toMatchObject({ status: "APPROVED" });
  });
});

/**
 * A workflow that cannot start used to return 200 with the ECO already moved
 * to SUBMITTED and no request behind it, so it waited on an approval that did
 * not exist and nothing said so.
 */
/**
 * AUD-003 CHG-1. Once a request was recalled or sent back for rework, an ECO
 * sat in SUBMITTED or IN_REVIEW with nothing pending, and a Manager could
 * approve it here while the tenant's workflow never ran.
 */
/**
 * Submitting locks an ECO's files, so anything that would stop implement
 * releasing them has to be fixed before it is submitted (AUD-003 CHG-2).
 */
describe("submitting an ECO whose files implement could not release", () => {
  it("refuses, naming each problem, before any workflow starts", async () => {
    mockTenantUser.current = engineer;
    tableResults.ecos = { data: { ...inReviewEco, status: "DRAFT" }, error: null };
    vi.mocked(checkEcoRelease).mockResolvedValueOnce({
      blockers: ["bracket.SLDDRW is checked out by Bob. Check it in first."],
      filesToRelease: [],
      partsToRelease: [],
      bomsToRelease: [],
      filesUnchanged: [],
      toObsolete: { parts: [], files: [], boms: [] },
      revisionsToFill: [],
    });

    const res = await PUT(req({ status: "SUBMITTED" }), { params });
    const body = await res.json();

    expect(res.status).toBe(409);
    expect(body.error).toMatch(/ECO-001 cannot be submitted yet: bracket.SLDDRW is checked out/);
    expect(body.details.blockers).toHaveLength(1);
    expect(checkEcoRelease).toHaveBeenCalledWith("tenant-1", ECO_ID, "submit");
    expect(findWorkflowForTrigger).not.toHaveBeenCalled();
    expect(fillPartRevisions).not.toHaveBeenCalled();
    expect(updateCalls.filter((c) => c.table === "ecos")).toHaveLength(0);
  });

  it("submits when nothing blocks", async () => {
    mockTenantUser.current = engineer;
    tableResults.ecos = { data: { ...inReviewEco, status: "DRAFT" }, error: null };
    const res = await PUT(req({ status: "SUBMITTED" }), { params });
    expect(res.status).toBe(200);
  });

  it("writes the revision each part will become onto its item, for the approvers to see", async () => {
    // Implement used to invent it with chr(ascii + 1) (AUD-003 CHG-3).
    mockTenantUser.current = engineer;
    tableResults.ecos = { data: { ...inReviewEco, status: "DRAFT" }, error: null };
    const fills = [{ itemId: "item-1", partNumber: "PN-1042", toRevision: "J" }];
    vi.mocked(checkEcoRelease).mockResolvedValueOnce({
      blockers: [],
      filesToRelease: [],
      partsToRelease: [{ id: "part-1", partNumber: "PN-1042", toRevision: "J" }],
      bomsToRelease: [],
      filesUnchanged: [],
      toObsolete: { parts: [], files: [], boms: [] },
      revisionsToFill: fills,
    });

    const res = await PUT(req({ status: "SUBMITTED" }), { params });

    expect(res.status).toBe(200);
    expect(fillPartRevisions).toHaveBeenCalledWith(ECO_ID, fills);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "eco.status_change",
        details: expect.objectContaining({
          to: "SUBMITTED",
          revisionsSet: [{ partNumber: "PN-1042", toRevision: "J" }],
        }),
      })
    );
  });
});

/**
 * An approved ECO could only be implemented. When implement refused it — a
 * revision it could not bump, a BOM gone obsolete, and since CHG-2 a file it
 * cannot release — the ECO could not be edited or deleted either, and its
 * files stayed locked. Rejecting it is the way back (AUD-003 CHG-3).
 */
describe("rejecting an approved ECO", () => {
  const approvedEco = { ...inReviewEco, status: "APPROVED" };

  it("lets an approver reject it", async () => {
    mockTenantUser.current = manager;
    tableResults.ecos = { data: approvedEco, error: null };

    const res = await PUT(req({ status: "REJECTED", comment: "Wrong hole size" }), { params });

    expect(res.status).toBe(200);
    expect(updateCalls).toContainEqual(
      expect.objectContaining({
        table: "ecos",
        data: expect.objectContaining({ status: "REJECTED" }),
      })
    );
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({ from: "APPROVED", to: "REJECTED" }),
      })
    );
  });

  it("does not let someone who can only edit ECOs undo an approval", async () => {
    mockTenantUser.current = engineer;
    tableResults.ecos = { data: approvedEco, error: null };
    const res = await PUT(req({ status: "REJECTED" }), { params });
    expect(res.status).toBe(403);
  });

  it("is allowed while a workflow governs approvals, since it releases nothing", async () => {
    vi.mocked(findEcoApprovalWorkflow).mockResolvedValue({ id: "wf-1", name: "ECO Board" });
    try {
      mockTenantUser.current = manager;
      tableResults.ecos = { data: approvedEco, error: null };
      const res = await PUT(req({ status: "REJECTED", comment: "Wrong hole size" }), { params });
      expect(res.status).toBe(200);
    } finally {
      vi.mocked(findEcoApprovalWorkflow).mockResolvedValue(null);
    }
  });

  it("still cannot take it straight back to draft", async () => {
    mockTenantUser.current = manager;
    tableResults.ecos = { data: approvedEco, error: null };
    const res = await PUT(req({ status: "DRAFT" }), { params });
    expect(res.status).toBe(400);
  });
});

describe("direct approval while a workflow governs ECO approvals", () => {
  beforeEach(() => {
    vi.mocked(findEcoApprovalWorkflow).mockResolvedValue({ id: "wf-1", name: "ECO Board" });
  });

  it("refuses a Manager approving an ECO directly", async () => {
    mockTenantUser.current = manager;

    const res = await PUT(req({ status: "APPROVED" }), { params });

    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/go through the "ECO Board" workflow/);
    expect(updateCalls.filter((c) => c.table === "ecos")).toHaveLength(0);
  });

  it("still allows a direct rejection, which releases nothing", async () => {
    mockTenantUser.current = manager;
    const res = await PUT(req({ status: "REJECTED", comment: "Wrong hole size" }), { params });
    expect(res.status).toBe(200);
  });

  it("refuses rather than allows when the workflow lookup fails", async () => {
    mockTenantUser.current = manager;
    vi.mocked(findEcoApprovalWorkflow).mockRejectedValue(new Error("connection reset"));

    const res = await PUT(req({ status: "APPROVED" }), { params });

    expect(res.status).toBe(500);
    expect(updateCalls.filter((c) => c.table === "ecos")).toHaveLength(0);
  });

  it("still allows a direct approval for a tenant with no ECO workflow", async () => {
    vi.mocked(findEcoApprovalWorkflow).mockResolvedValue(null);
    mockTenantUser.current = manager;
    const res = await PUT(req({ status: "APPROVED" }), { params });
    expect(res.status).toBe(200);
  });
});

describe("submitting into a workflow that cannot start", () => {
  it("puts the ECO back and surfaces the reason", async () => {
    mockTenantUser.current = engineer;
    tableResults.ecos = { data: { ...inReviewEco, status: "DRAFT" }, error: null };
    vi.mocked(findWorkflowForTrigger).mockResolvedValueOnce({
      id: "wf-1",
      name: "ECO review",
      isActive: true,
    });
    vi.mocked(startWorkflow).mockResolvedValueOnce({
      success: false,
      error: "Workflow has no steps",
    } as Awaited<ReturnType<typeof startWorkflow>>);

    const res = await PUT(req({ status: "SUBMITTED" }), { params });

    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/stays in DRAFT.*Workflow has no steps/);
    expect(updateCalls.map((u) => u.data)).toMatchObject([
      { status: "SUBMITTED" },
      { status: "DRAFT" },
    ]);
    // The revert only undoes our own move, not a change that landed since.
    expect(updateCalls[1].filters).toMatchObject({ id: ECO_ID, status: "SUBMITTED" });
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("reports a started workflow as pending approval", async () => {
    mockTenantUser.current = engineer;
    tableResults.ecos = { data: { ...inReviewEco, status: "DRAFT" }, error: null };
    vi.mocked(findWorkflowForTrigger).mockResolvedValueOnce({
      id: "wf-1",
      name: "ECO review",
      isActive: true,
    });
    vi.mocked(startWorkflow).mockResolvedValueOnce({
      success: true,
      requestId: "req-1",
      pendingApproval: true,
      message: "Approval workflow started",
    } as Awaited<ReturnType<typeof startWorkflow>>);

    const res = await PUT(req({ status: "SUBMITTED" }), { params });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ pendingApproval: true });
    expect(updateCalls).toHaveLength(1);
  });
});

/**
 * Typed effectivity. The schema accepted `effectivityType`, `effectiveFrom`
 * and `effectiveSerial` and the handler never wrote them, so the form said
 * "ECO updated" and the choice was gone on refresh.
 */
describe("typed effectivity", () => {
  const draftEco = {
    ...inReviewEco,
    status: "DRAFT",
    effectivityType: null,
    effectiveFrom: null,
    effectiveSerial: null,
  };

  function saved() {
    return updateCalls.find((u) => u.table === "ecos")?.data as Record<string, unknown>;
  }

  beforeEach(() => {
    mockTenantUser.current = engineer;
    tableResults.ecos = { data: draftEco, error: null };
  });

  /** Built with the form's own converter, so the two cannot drift apart. */
  it("saves a date exactly as the ECO form sends it", async () => {
    const effectiveFrom = fromDateInputValue("2026-10-01");

    const res = await PUT(req({ effectivityType: "DATE", effectiveFrom, effectiveSerial: null }), {
      params,
    });

    expect(res.status).toBe(200);
    expect(saved()).toMatchObject({
      effectivityType: "DATE",
      effectiveFrom: "2026-10-01T00:00:00.000Z",
      effectiveSerial: null,
    });
  });

  it("saves a starting serial", async () => {
    await PUT(req({ effectivityType: "SERIAL", effectiveSerial: "SN-500" }), { params });
    expect(saved()).toMatchObject({
      effectivityType: "SERIAL",
      effectiveSerial: "SN-500",
      effectiveFrom: null,
    });
  });

  it("saves use-up effectivity", async () => {
    await PUT(req({ effectivityType: "USE_UP" }), { params });
    expect(saved()).toMatchObject({ effectivityType: "USE_UP" });
  });

  it("clears the date when the type moves off DATE", async () => {
    tableResults.ecos = {
      data: { ...draftEco, effectivityType: "DATE", effectiveFrom: "2026-10-01T00:00:00.000Z" },
      error: null,
    };
    await PUT(req({ effectivityType: "IMMEDIATE" }), { params });
    expect(saved()).toMatchObject({ effectivityType: "IMMEDIATE", effectiveFrom: null });
  });

  it("clears the serial when the type moves off SERIAL", async () => {
    tableResults.ecos = {
      data: { ...draftEco, effectivityType: "SERIAL", effectiveSerial: "SN-500" },
      error: null,
    };
    await PUT(req({ effectivityType: "DATE", effectiveFrom: "2026-10-01T00:00:00.000Z" }), {
      params,
    });
    expect(saved()).toMatchObject({ effectiveSerial: null });
  });

  it("keeps the stored date when the body only restates the type", async () => {
    tableResults.ecos = {
      data: { ...draftEco, effectivityType: "DATE", effectiveFrom: "2026-10-01T00:00:00.000Z" },
      error: null,
    };
    await PUT(req({ effectivityType: "DATE" }), { params });
    expect(saved()).toMatchObject({ effectiveFrom: "2026-10-01T00:00:00.000Z" });
  });

  it("refuses date effectivity with no date sent or stored", async () => {
    const res = await PUT(req({ effectivityType: "DATE" }), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/needs a date/);
    expect(updateCalls).toHaveLength(0);
  });

  it("refuses a date sent for a type that does not use one", async () => {
    const res = await PUT(
      req({ effectivityType: "IMMEDIATE", effectiveFrom: "2026-10-01T00:00:00.000Z" }),
      { params }
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/only applies to date effectivity/);
    expect(updateCalls).toHaveLength(0);
  });

  it("is refused once the ECO has left DRAFT, like every other field", async () => {
    tableResults.ecos = { data: { ...draftEco, status: "SUBMITTED" }, error: null };
    const res = await PUT(req({ effectivityType: "IMMEDIATE" }), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/only edit fields when ECO is in DRAFT/);
    expect(updateCalls).toHaveLength(0);
  });
});

/**
 * A workspace with no workflow on ECOs decides them here, with status buttons.
 * That path recorded nothing a person could read: the Approval tab said "No
 * approval request" before and after, and the approvers were told when an ECO
 * was created, not when it was ready to decide.
 *
 * The record is the audit row (lib/eco-sign-off.ts): who, when, and the
 * comment. Self-approval stays allowed (docs/decisions/self-approval.md).
 */
describe("deciding an ECO directly leaves a record", () => {
  const decisionAudit = () =>
    vi
      .mocked(logAudit)
      .mock.calls.map(([row]) => row)
      .find((row) => row.action === "eco.status_change")!;

  it("records the approver's comment on the audit row", async () => {
    mockTenantUser.current = manager;

    const res = await PUT(req({ status: "APPROVED", comment: "Checked against the stack-up" }), {
      params,
    });

    expect(res.status).toBe(200);
    expect(decisionAudit()).toMatchObject({
      userId: "user-2",
      entityId: ECO_ID,
      details: { from: "IN_REVIEW", to: "APPROVED", comment: "Checked against the stack-up" },
    });
  });

  it("lets an approval go without a comment", async () => {
    mockTenantUser.current = manager;
    const res = await PUT(req({ status: "APPROVED" }), { params });
    expect(res.status).toBe(200);
    expect(decisionAudit().details).not.toHaveProperty("comment");
  });

  it("refuses a rejection with no reason, and changes nothing", async () => {
    mockTenantUser.current = manager;

    const res = await PUT(req({ status: "REJECTED", comment: "   " }), { params });

    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Say why the ECO is rejected/);
    expect(updateCalls.filter((c) => c.table === "ecos")).toHaveLength(0);
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("records why it was rejected", async () => {
    mockTenantUser.current = manager;
    await PUT(req({ status: "REJECTED", comment: "Tolerance missing on the bore" }), { params });
    expect(decisionAudit().details).toMatchObject({
      to: "REJECTED",
      comment: "Tolerance missing on the bore",
    });
  });

  /** Recorded, not refused: the author may approve their own ECO by default. */
  it("lets the author approve their own ECO, and the row names them", async () => {
    mockTenantUser.current = { ...manager, id: "user-1" };
    const res = await PUT(req({ status: "APPROVED" }), { params });
    expect(res.status).toBe(200);
    expect(decisionAudit().userId).toBe("user-1");
  });

  it("does not put a comment on a status change that decides nothing", async () => {
    mockTenantUser.current = engineer;
    tableResults.ecos = { data: { ...inReviewEco, status: "DRAFT" }, error: null };
    await PUT(req({ status: "SUBMITTED", comment: "please look" }), { params });
    expect(decisionAudit().details).not.toHaveProperty("comment");
  });
});

describe("submitting an ECO tells the people who can decide it", () => {
  const draft = { ...inReviewEco, status: "DRAFT" };

  it("notifies everyone holding Approve ECOs, with a link to the ECO, and not the submitter", async () => {
    mockTenantUser.current = engineer;
    tableResults.ecos = { data: draft, error: null };

    const res = await PUT(req({ status: "SUBMITTED" }), { params });

    expect(res.status).toBe(200);
    expect(notifyPermissionHolders).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      permission: "eco.approve",
      title: "ECO ECO-001 is waiting for approval",
      message: "Alice submitted ECO-001: Bracket change",
      type: "approval",
      link: `/ecos/${ECO_ID}`,
      refId: ECO_ID,
      actorId: "user-1",
    });
  });

  it("leaves it to the workflow when one routes the ECO", async () => {
    vi.mocked(findWorkflowForTrigger).mockResolvedValueOnce({
      id: "wf-1",
      name: "ECO Board",
    } as never);
    mockTenantUser.current = engineer;
    tableResults.ecos = { data: draft, error: null };

    await PUT(req({ status: "SUBMITTED" }), { params });

    expect(startWorkflow).toHaveBeenCalled();
    expect(notifyPermissionHolders).not.toHaveBeenCalled();
  });

  it("says nothing more when the ECO only moves on to review", async () => {
    mockTenantUser.current = engineer;
    tableResults.ecos = { data: { ...inReviewEco, status: "SUBMITTED" }, error: null };
    await PUT(req({ status: "IN_REVIEW" }), { params });
    expect(notifyPermissionHolders).not.toHaveBeenCalled();
  });
});

describe("deleting an ECO", () => {
  const del = () =>
    DELETE(new NextRequest(`http://localhost/api/ecos/${ECO_ID}`, { method: "DELETE" }), {
      params,
    });
  const withEco = (patch: Record<string, unknown>) => {
    tableResults.ecos = { data: { ...inReviewEco, implementedAt: null, ...patch }, error: null };
  };
  const softDeletes = () =>
    updateCalls.filter(
      (c) => c.table === "ecos" && (c.data as Record<string, unknown>).deletedAt !== undefined
    );

  beforeEach(() => {
    mockTenantUser.current = engineer;
  });

  /**
   * AUD-003 CHG-6: CLOSED was deletable, and CLOSED is only reached through
   * IMPLEMENTED, so the change record behind a release could be deleted.
   */
  it.each(["IMPLEMENTED", "CLOSED"])(
    "refuses an ECO that is %s, and changes nothing",
    async (status) => {
      withEco({ status, implementedAt: "2026-12-01T10:00:00Z" });
      const res = await del();
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe(
        "ECO-001 was implemented, so it stays: it is the change record behind what it released. Close it instead."
      );
      expect(softDeletes()).toEqual([]);
      expect(logAudit).not.toHaveBeenCalled();
    }
  );

  it("refuses any ECO stamped as implemented, whatever its status says", async () => {
    withEco({ status: "DRAFT", implementedAt: "2026-12-01T10:00:00Z" });
    expect((await del()).status).toBe(409);
    expect(softDeletes()).toEqual([]);
  });

  it("refuses an ECO still in review, and says which ones can go", async () => {
    withEco({ status: "IN_REVIEW" });
    const res = await del();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(
      "ECO-001 cannot be deleted while it is in review. Only a draft or rejected ECO can be deleted."
    );
  });

  it.each(["DRAFT", "REJECTED"])("deletes a %s ECO, softly, and records it", async (status) => {
    withEco({ status });
    const res = await del();
    expect(res.status).toBe(200);
    expect(softDeletes()).toHaveLength(1);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "eco.delete", entityId: ECO_ID })
    );
  });
});
