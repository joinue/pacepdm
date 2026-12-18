import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Mock setup (vi.hoisted so variables are available in vi.mock factories) ──

const { tableResults, insertCalls, updateCalls, deleteCalls, claimResult, insertError, mockFrom } =
  vi.hoisted(() => {
    type QueryResult = { data: unknown; error: unknown };
    /**
     * A table's result may be a fixed value or a function of the filters the
     * query applied. `processDecision` hits `approval_decisions` five times in
     * one call — by id, by (requestId, stepId, deciderId), by (requestId,
     * stepId), and by requestId — and each wants a different answer, so a fixed
     * value per table cannot express the flow.
     */
    type Handler = QueryResult | ((filters: Record<string, unknown>) => QueryResult);

    const tableResults: Record<string, Handler> = {};
    const insertCalls: Array<{ table: string; data: unknown }> = [];
    const updateCalls: Array<{ table: string; data: unknown; filters: Record<string, unknown> }> =
      [];
    const deleteCalls: Array<{ table: string; filters: Record<string, unknown> }> = [];
    /**
     * What a conditional update's `.select().maybeSingle()` returns — the seat
     * claim, the request's compare-and-swap, and the file and ECO writes. A
     * function answers per table, so one of them can lose its race while the
     * others land.
     */
    type ClaimHandler =
      QueryResult | ((table: string, filters: Record<string, unknown>) => QueryResult);
    const claimResult = {
      current: { data: { id: "dec-1" }, error: null } as ClaimHandler,
    };
    /**
     * Error returned by the next insert into `table`, which defaults to
     * `approval_requests` for the 23505 race. Point it at another table to
     * make that table's write fail instead.
     */
    const insertError = {
      current: null as { code?: string; message?: string } | null,
      table: "approval_requests",
    };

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
          if ((m === "eq" || m === "in") && args.length === 2) {
            filters[args[0] as string] = args[1];
          }
          return chain;
        };
      }

      chain.single = () => resolvable();
      chain.maybeSingle = () => resolvable();

      chain.insert = (data: unknown) => {
        insertCalls.push({ table, data });
        const error = table === insertError.table ? insertError.current : null;
        return Promise.resolve({ data: null, error });
      };

      chain.update = (data: unknown) => {
        const entry = { table, data, filters: { ...filters } };
        updateCalls.push(entry);
        const updateChain: Record<string, (...args: unknown[]) => unknown> = {};
        for (const m of ["eq", "in", "is", "select"] as const) {
          updateChain[m] = (...args: unknown[]) => {
            if (m !== "select" && args.length === 2) entry.filters[args[0] as string] = args[1];
            return updateChain;
          };
        }
        const claim = () => {
          const handler = claimResult.current;
          return typeof handler === "function" ? handler(table, entry.filters) : handler;
        };
        updateChain.maybeSingle = claim;
        updateChain.single = claim;
        updateChain.then = ((resolve: (v: unknown) => void) =>
          resolve({ data: null, error: null })) as unknown as (...args: unknown[]) => unknown;
        return updateChain;
      };

      chain.delete = () => {
        const entry = { table, filters: {} as Record<string, unknown> };
        deleteCalls.push(entry);
        const deleteChain: Record<string, (...args: unknown[]) => unknown> = {};
        deleteChain.eq = (...args: unknown[]) => {
          entry.filters[args[0] as string] = args[1];
          return deleteChain;
        };
        deleteChain.then = ((resolve: (v: unknown) => void) =>
          resolve({ data: null, error: null })) as unknown as (...args: unknown[]) => unknown;
        return deleteChain;
      };

      chain.then = ((resolve: (v: unknown) => void) => resolve(resolvable())) as unknown as (
        ...args: unknown[]
      ) => unknown;

      return chain;
    }

    const mockFrom = (table: string) => makeChain(table);

    return {
      tableResults,
      insertCalls,
      updateCalls,
      deleteCalls,
      claimResult,
      insertError,
      mockFrom,
    };
  });

vi.mock("@/lib/db", () => ({
  getServiceClient: () => ({ from: mockFrom }),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/notifications", () => ({
  notify: vi.fn().mockResolvedValue(undefined),
  notifyApprovalGroupMembers: vi.fn().mockResolvedValue(undefined),
  notifyFileTransition: vi.fn().mockResolvedValue(undefined),
  notifyPermissionHolders: vi.fn().mockResolvedValue(undefined),
  markNotificationsReadByRef: vi.fn().mockResolvedValue(undefined),
  clearNotificationsByRef: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("uuid", () => ({ v4: () => "mock-uuid" }));

import {
  startWorkflow,
  recallRequest,
  findWorkflowForTrigger,
  findTransitionWorkflow,
  processDecision,
  rejectForRework,
  resubmitAfterRework,
  getRequestTimeline,
} from "./approval-engine";
import { logAudit } from "./audit";
import {
  notify,
  notifyApprovalGroupMembers,
  notifyFileTransition,
  notifyPermissionHolders,
  markNotificationsReadByRef,
  clearNotificationsByRef,
} from "./notifications";

// ── Helpers ─────────────────────────────────────────────────────────────────

function resetMockState() {
  vi.clearAllMocks();
  insertCalls.length = 0;
  updateCalls.length = 0;
  deleteCalls.length = 0;
  claimResult.current = { data: { id: "dec-1" }, error: null };
  insertError.current = null;
  insertError.table = "approval_requests";
  for (const key of Object.keys(tableResults)) delete tableResults[key];
  // Seats are counted over the group's *active* members. Unless a test says
  // otherwise, everyone the engine asks about is one.
  tableResults["tenant_users"] = activeMembers();
}

/** Answer the active-member check with these ids — all of them by default. */
function activeMembers(active?: string[]) {
  return (filters: Record<string, unknown>) => {
    if (filters.isActive === true && Array.isArray(filters.id)) {
      const asked = filters.id as string[];
      const ids = active ? asked.filter((id) => active.includes(id)) : asked;
      return { data: ids.map((id) => ({ id })), error: null };
    }
    return { data: null, error: null };
  };
}

const baseParams = {
  tenantId: "tenant-1",
  userId: "user-1",
  userFullName: "John Doe",
  workflowId: "wf-1",
  type: "FILE_TRANSITION",
  entityType: "file",
  entityId: "file-1",
  transitionId: "trans-1",
  title: "Release bracket.sldprt",
  description: "Moving to Released state",
};

// ── Tests ───────────────────────────────────────────────────────────────────

describe("startWorkflow", () => {
  beforeEach(resetMockState);

  it("returns error when workflow has no steps", async () => {
    tableResults["approval_workflow_steps"] = { data: [], error: null };
    const result = await startWorkflow(baseParams);
    expect(result.success).toBe(false);
    expect(result.error).toBe("Workflow has no steps");
  });

  it("returns error when steps query returns null", async () => {
    tableResults["approval_workflow_steps"] = { data: null, error: null };
    const result = await startWorkflow(baseParams);
    expect(result.success).toBe(false);
  });

  it("creates request and decisions for a single-step workflow", async () => {
    tableResults["approval_workflow_steps"] = {
      data: [
        {
          id: "step-1",
          groupId: "group-1",
          stepOrder: 1,
          approvalMode: "ANY",
          signatureLabel: "Engineering Approval",
          deadlineHours: 48,
          group: { id: "group-1", name: "Engineering" },
        },
      ],
      error: null,
    };

    const result = await startWorkflow(baseParams);

    expect(result.success).toBe(true);
    expect(result.pendingApproval).toBe(true);
    // Shown to the person who asked: it names who they are now waiting on.
    expect(result.message).toBe("Sent for approval to Engineering");

    // Should have inserted an approval_request
    const reqInsert = insertCalls.find((c) => c.table === "approval_requests");
    expect(reqInsert).toBeDefined();
    expect(reqInsert!.data).toMatchObject({
      tenantId: "tenant-1",
      type: "FILE_TRANSITION",
      entityType: "file",
      entityId: "file-1",
      status: "PENDING",
      currentStepOrder: 1,
    });

    // Should have inserted a decision for step 1 with PENDING status
    const decInsert = insertCalls.find((c) => c.table === "approval_decisions");
    expect(decInsert).toBeDefined();
    expect(decInsert!.data).toMatchObject({
      groupId: "group-1",
      stepId: "step-1",
      status: "PENDING",
      approvalMode: "ANY",
    });
    // Deadline should be set for step 1 (48 hours)
    expect((decInsert!.data as Record<string, unknown>).deadlineAt).toBeTruthy();
  });

  it("sets step 2+ decisions to WAITING status", async () => {
    tableResults["approval_workflow_steps"] = {
      data: [
        {
          id: "step-1",
          groupId: "group-1",
          stepOrder: 1,
          approvalMode: "ANY",
          signatureLabel: "Design",
          deadlineHours: null,
          group: { id: "group-1", name: "Design Team" },
        },
        {
          id: "step-2",
          groupId: "group-2",
          stepOrder: 2,
          approvalMode: "ALL",
          signatureLabel: "QA",
          deadlineHours: 24,
          group: { id: "group-2", name: "QA Team" },
        },
      ],
      error: null,
    };

    // Step 2 is an ALL step, so it gets one decision row per group member.
    // A single member keeps this test's arithmetic at one row per step.
    tableResults["approval_group_members"] = { data: [{ userId: "qa-1" }], error: null };

    await startWorkflow(baseParams);

    const decisions = insertCalls.filter((c) => c.table === "approval_decisions");
    expect(decisions).toHaveLength(2);

    const step1 = decisions.find((d) => (d.data as Record<string, unknown>).stepId === "step-1");
    const step2 = decisions.find((d) => (d.data as Record<string, unknown>).stepId === "step-2");

    expect((step1!.data as Record<string, unknown>).status).toBe("PENDING");
    expect((step2!.data as Record<string, unknown>).status).toBe("WAITING");
    expect((step2!.data as Record<string, unknown>).deadlineAt).toBeNull();
  });

  /**
   * A request holding fewer decision rows than its step has seats can never
   * satisfy ALL or MAJORITY — the first approver claims the only row, the
   * "everyone approved" test never sees a second decider, and the request
   * sits PENDING with no exit but a recall. That is finding 4 of
   * docs/plans/functional-audit.md, and a discarded insert error reintroduces
   * it one seat at a time.
   */
  it("fails the whole workflow when a decision seat cannot be created", async () => {
    tableResults["approval_workflow_steps"] = {
      data: [
        {
          id: "step-1",
          groupId: "group-1",
          stepOrder: 1,
          approvalMode: "ALL",
          signatureLabel: "Review",
          deadlineHours: null,
          group: { id: "group-1", name: "Reviewers" },
        },
      ],
      error: null,
    };
    tableResults["approval_group_members"] = {
      data: [{ userId: "u-1" }, { userId: "u-2" }],
      error: null,
    };
    insertError.table = "approval_decisions";
    insertError.current = { message: "deadlock detected" };

    const result = await startWorkflow(baseParams);

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/seat 1 of 2/);
    expect(result.error).toMatch(/deadlock detected/);

    // It stops at the first failed seat rather than writing the rest around
    // the gap — a request half-populated with seats is the deadlock.
    expect(insertCalls.filter((c) => c.table === "approval_decisions")).toHaveLength(1);
  });

  /**
   * A failed start used to leave its PENDING request row behind. The entity
   * guard then handed that husk back to every retry as "already started", and
   * the ECO route refuses direct status changes while a request is pending —
   * so the entity could neither be approved nor moved.
   */
  it("removes the half-created request when a seat cannot be created", async () => {
    tableResults["approval_workflow_steps"] = {
      data: [
        {
          id: "step-1",
          groupId: "group-1",
          stepOrder: 1,
          approvalMode: "ANY",
          signatureLabel: "Review",
          deadlineHours: null,
          group: { id: "group-1", name: "Reviewers" },
        },
      ],
      error: null,
    };
    insertError.table = "approval_decisions";
    insertError.current = { message: "deadlock detected" };

    expect((await startWorkflow(baseParams)).success).toBe(false);

    expect(deleteCalls).toEqual([
      { table: "approval_decisions", filters: { requestId: "mock-uuid" } },
      { table: "approval_requests", filters: { id: "mock-uuid" } },
    ]);
  });

  it("writes nothing when a later step's group is empty", async () => {
    tableResults["approval_workflow_steps"] = {
      data: [
        {
          id: "step-1",
          groupId: "group-1",
          stepOrder: 1,
          approvalMode: "ANY",
          signatureLabel: "Design",
          deadlineHours: null,
          group: { id: "group-1", name: "Design" },
        },
        {
          id: "step-2",
          groupId: "group-2",
          stepOrder: 2,
          approvalMode: "ALL",
          signatureLabel: "QA",
          deadlineHours: null,
          group: { id: "group-2", name: "QA" },
        },
      ],
      error: null,
    };
    tableResults["approval_group_members"] = { data: [], error: null };

    const result = await startWorkflow(baseParams);

    expect(result.success).toBe(false);
    expect(result.error).toContain("no members");
    // Not the request, and not step 1's seat.
    expect(insertCalls).toHaveLength(0);
  });

  it("fails instead of seating a request whose insert was rejected", async () => {
    tableResults["approval_workflow_steps"] = {
      data: [
        {
          id: "step-1",
          groupId: "group-1",
          stepOrder: 1,
          approvalMode: "ANY",
          signatureLabel: "Review",
          deadlineHours: null,
          group: { id: "group-1", name: "Reviewers" },
        },
      ],
      error: null,
    };
    insertError.current = { code: "42501", message: "permission denied" };

    const result = await startWorkflow(baseParams);

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/permission denied/);
    expect(insertCalls.filter((c) => c.table === "approval_decisions")).toHaveLength(0);
  });

  it("notifies step 1 approval group members", async () => {
    tableResults["approval_workflow_steps"] = {
      data: [
        {
          id: "step-1",
          groupId: "group-1",
          stepOrder: 1,
          approvalMode: "ANY",
          signatureLabel: "Review",
          deadlineHours: null,
          group: { id: "group-1", name: "Reviewers" },
        },
      ],
      error: null,
    };

    await startWorkflow(baseParams);

    expect(notifyApprovalGroupMembers).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "tenant-1",
        groupIds: ["group-1"],
        title: "Approval Required",
      })
    );
  });

  it("creates audit log entry", async () => {
    tableResults["approval_workflow_steps"] = {
      data: [
        {
          id: "step-1",
          groupId: "group-1",
          stepOrder: 1,
          approvalMode: "ANY",
          signatureLabel: "OK",
          deadlineHours: null,
          group: { id: "group-1", name: "Team" },
        },
      ],
      error: null,
    };

    await startWorkflow(baseParams);

    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "tenant-1",
        userId: "user-1",
        action: "file.approval.requested",
        entityType: "file",
        entityId: "file-1",
      })
    );
  });

  it("logs CREATED and STEP_ACTIVATED history events", async () => {
    tableResults["approval_workflow_steps"] = {
      data: [
        {
          id: "step-1",
          groupId: "group-1",
          stepOrder: 1,
          approvalMode: "ANY",
          signatureLabel: "Approve",
          deadlineHours: null,
          group: { id: "group-1", name: "Engineers" },
        },
      ],
      error: null,
    };

    await startWorkflow(baseParams);

    const historyInserts = insertCalls.filter((c) => c.table === "approval_history");
    expect(historyInserts.length).toBeGreaterThanOrEqual(2);

    const events = historyInserts.map((h) => (h.data as Record<string, unknown>).event);
    expect(events).toContain("CREATED");
    expect(events).toContain("STEP_ACTIVATED");
  });
});

/**
 * Duplicate suppression. A double-clicked Transition button must not put the
 * same file in front of an approval group twice, and there are three guards
 * for it: the caller's idempotency key, an entity-level check for a request
 * already pending on the same (entity, transition), and the unique index that
 * catches a race between the pre-check and the insert.
 */
describe("startWorkflow — duplicate suppression", () => {
  beforeEach(resetMockState);

  const oneStep = {
    data: [
      {
        id: "step-1",
        groupId: "group-1",
        stepOrder: 1,
        approvalMode: "ANY",
        signatureLabel: "Approve",
        deadlineHours: null,
        group: { id: "group-1", name: "Engineers" },
      },
    ],
    error: null,
  };

  it("returns the existing request when the idempotency key has been seen", async () => {
    tableResults["approval_workflow_steps"] = oneStep;
    tableResults["approval_requests"] = (filters) =>
      filters.clientRequestKey === "key-abc"
        ? { data: { id: "req-existing" }, error: null }
        : { data: null, error: null };

    const result = await startWorkflow({ ...baseParams, clientRequestKey: "key-abc" });

    expect(result).toMatchObject({
      success: true,
      requestId: "req-existing",
      pendingApproval: true,
    });
    // Nothing was created — that is the whole point of the key.
    expect(insertCalls).toHaveLength(0);
  });

  /**
   * Not every caller sends a key, so the entity-level guard has to stand on
   * its own: one PENDING request per (entity, transition).
   */
  it("returns the in-flight request when one is already pending for the entity", async () => {
    tableResults["approval_workflow_steps"] = oneStep;
    tableResults["approval_requests"] = (filters) =>
      filters.entityId === "file-1" && filters.status === "PENDING"
        ? { data: { id: "req-inflight" }, error: null }
        : { data: null, error: null };

    const result = await startWorkflow(baseParams);

    expect(result).toMatchObject({ requestId: "req-inflight", pendingApproval: true });
    expect(insertCalls).toHaveLength(0);
  });

  /**
   * The pre-check and the insert are not atomic. When another caller lands in
   * between, the unique index rejects with 23505 and we adopt their request
   * rather than surfacing a database error to someone who just clicked twice.
   */
  it("adopts the winner's request when the insert loses a 23505 race", async () => {
    tableResults["approval_workflow_steps"] = oneStep;
    let seenPreCheck = false;
    tableResults["approval_requests"] = (filters) => {
      if (filters.clientRequestKey !== "key-abc") return { data: null, error: null };
      // Empty on the pre-check, occupied by the time we re-read after 23505.
      if (!seenPreCheck) {
        seenPreCheck = true;
        return { data: null, error: null };
      }
      return { data: { id: "req-winner" }, error: null };
    };
    insertError.current = { code: "23505" };

    const result = await startWorkflow({ ...baseParams, clientRequestKey: "key-abc" });

    expect(result).toMatchObject({ requestId: "req-winner", pendingApproval: true });
    // No decisions were created for the request that lost.
    expect(insertCalls.filter((c) => c.table === "approval_decisions")).toHaveLength(0);
  });

  it("stores the idempotency key so a later retry can find the request", async () => {
    tableResults["approval_workflow_steps"] = oneStep;
    tableResults["approval_requests"] = { data: null, error: null };
    await startWorkflow({ ...baseParams, clientRequestKey: "key-xyz" });
    const insert = insertCalls.find((c) => c.table === "approval_requests")!;
    expect(insert.data).toMatchObject({ clientRequestKey: "key-xyz" });
  });

  it("stores a null key when the caller sent none", async () => {
    tableResults["approval_workflow_steps"] = oneStep;
    tableResults["approval_requests"] = { data: null, error: null };
    await startWorkflow(baseParams);
    const insert = insertCalls.find((c) => c.table === "approval_requests")!;
    expect((insert.data as Record<string, unknown>).clientRequestKey).toBeNull();
  });
});

describe("recallRequest", () => {
  beforeEach(resetMockState);

  it("returns error when request not found", async () => {
    tableResults["approval_requests"] = { data: null, error: null };
    const result = await recallRequest({
      requestId: "req-1",
      tenantId: "tenant-1",
      userId: "user-1",
      userFullName: "John Doe",
    });
    expect(result.error).toBe("Request not found");
  });

  it("returns error when non-requester tries to recall", async () => {
    tableResults["approval_requests"] = {
      data: { id: "req-1", requestedById: "user-2", status: "PENDING" },
      error: null,
    };
    const result = await recallRequest({
      requestId: "req-1",
      tenantId: "tenant-1",
      userId: "user-1",
      userFullName: "John Doe",
    });
    expect(result.error).toBe("Only the requester can recall");
  });

  it("returns error when request is not pending", async () => {
    tableResults["approval_requests"] = {
      data: { id: "req-1", requestedById: "user-1", status: "APPROVED" },
      error: null,
    };
    const result = await recallRequest({
      requestId: "req-1",
      tenantId: "tenant-1",
      userId: "user-1",
      userFullName: "John Doe",
    });
    expect(result.error).toBe(
      "Only a pending request, or one sent back for rework, can be recalled"
    );
  });

  it("succeeds when requester recalls their pending request", async () => {
    tableResults["approval_requests"] = {
      data: { id: "req-1", requestedById: "user-1", status: "PENDING" },
      error: null,
    };

    const result = await recallRequest({
      requestId: "req-1",
      tenantId: "tenant-1",
      userId: "user-1",
      userFullName: "John Doe",
    });

    expect(result.success).toBe(true);

    // Should update request to RECALLED
    const reqUpdate = updateCalls.find((c) => c.table === "approval_requests");
    expect(reqUpdate).toBeDefined();
    expect(reqUpdate!.data).toMatchObject({ status: "RECALLED" });

    // Should update decisions to RECALLED
    const decUpdate = updateCalls.find((c) => c.table === "approval_decisions");
    expect(decUpdate).toBeDefined();
    expect(decUpdate!.data).toMatchObject({ status: "RECALLED" });

    // Should log history
    const historyInsert = insertCalls.find((c) => c.table === "approval_history");
    expect(historyInsert).toBeDefined();
    expect((historyInsert!.data as Record<string, unknown>).event).toBe("RECALLED");

    // The approvers' "Approval Required" is withdrawn with the request.
    expect(clearNotificationsByRef).toHaveBeenCalledWith({ tenantId: "tenant-1", refId: "req-1" });
  });
});

describe("findWorkflowForTrigger", () => {
  beforeEach(resetMockState);

  it("returns null when no transitionId or ecoTrigger provided", async () => {
    const result = await findWorkflowForTrigger({ tenantId: "tenant-1" });
    expect(result).toBeNull();
  });

  it("returns null when no assignment found", async () => {
    tableResults["approval_workflow_assignments"] = { data: [], error: null };
    const result = await findWorkflowForTrigger({ tenantId: "tenant-1", transitionId: "trans-1" });
    expect(result).toBeNull();
  });

  it("returns null when workflow is inactive", async () => {
    tableResults["approval_workflow_assignments"] = {
      data: [{ id: "a-1", workflow: { id: "wf-1", name: "Old", isActive: false } }],
      error: null,
    };
    const result = await findWorkflowForTrigger({ tenantId: "tenant-1", transitionId: "trans-1" });
    expect(result).toBeNull();
  });

  it("returns workflow when active assignment found for transition", async () => {
    tableResults["approval_workflow_assignments"] = {
      data: [{ id: "a-1", workflow: { id: "wf-1", name: "Release Approval", isActive: true } }],
      error: null,
    };
    const result = await findWorkflowForTrigger({ tenantId: "tenant-1", transitionId: "trans-1" });
    expect(result).toEqual({ id: "wf-1", name: "Release Approval", isActive: true });
  });

  it("queries by ecoTrigger when transitionId not provided", async () => {
    tableResults["approval_workflow_assignments"] = {
      data: [{ id: "a-2", workflow: { id: "wf-2", name: "ECO Review", isActive: true } }],
      error: null,
    };
    const result = await findWorkflowForTrigger({ tenantId: "tenant-1", ecoTrigger: "SUBMITTED" });
    expect(result).toEqual({ id: "wf-2", name: "ECO Review", isActive: true });
  });
});

describe("findTransitionWorkflow", () => {
  beforeEach(resetMockState);

  it("returns an inactive workflow rather than reading it as none", async () => {
    tableResults["approval_workflow_assignments"] = {
      data: [{ workflow: { id: "wf-1", name: "Old", isActive: false } }],
      error: null,
    };
    const result = await findTransitionWorkflow({ tenantId: "tenant-1", transitionId: "trans-1" });
    expect(result).toEqual({ id: "wf-1", name: "Old", isActive: false });
  });

  it("returns null when nothing is assigned", async () => {
    tableResults["approval_workflow_assignments"] = { data: [], error: null };
    expect(
      await findTransitionWorkflow({ tenantId: "tenant-1", transitionId: "trans-1" })
    ).toBeNull();
  });

  it("throws on a read error instead of reading it as no workflow", async () => {
    tableResults["approval_workflow_assignments"] = {
      data: null,
      error: { message: "connection reset" },
    };
    await expect(
      findTransitionWorkflow({ tenantId: "tenant-1", transitionId: "trans-1" })
    ).rejects.toThrow(/Could not read the approval workflow/);
  });
});

// ── Multi-tenant defense-in-depth guards ──────────────────────────────────
//
// processDecision and rejectForRework take a `tenantId` parameter from the
// caller (the API route uses tenantUser.tenantId). They must verify that the
// fetched decision actually belongs to that tenant before mutating anything.
// Group-membership checks would also block cross-tenant calls in practice,
// but tenant scoping should be enforced explicitly so future refactors don't
// silently drop the only line of defense.

describe("processDecision — tenant guard", () => {
  beforeEach(resetMockState);

  it("returns 'Decision not found' when the decision belongs to another tenant", async () => {
    tableResults["approval_decisions"] = {
      data: {
        id: "dec-1",
        groupId: "group-1",
        stepId: "step-1",
        status: "PENDING",
        approvalMode: "ANY",
        request: {
          id: "req-1",
          tenantId: "tenant-2", // ← belongs to a DIFFERENT tenant
          entityType: "file",
          entityId: "file-1",
          requestedById: "user-99",
          title: "Cross-tenant target",
        },
      },
      error: null,
    };

    const result = await processDecision({
      decisionId: "dec-1",
      tenantId: "tenant-1", // caller is in tenant-1
      userId: "user-1",
      userFullName: "Alice",
      status: "APPROVED",
    });

    expect(result).toEqual({ error: "Decision not found" });

    // Critical: NO updates should have been issued. If the guard fired late,
    // we'd see an update on approval_decisions or approval_requests here.
    expect(updateCalls).toHaveLength(0);
  });
});

describe("rejectForRework — tenant guard", () => {
  beforeEach(resetMockState);

  it("returns 'Decision not found' when the decision belongs to another tenant", async () => {
    tableResults["approval_decisions"] = {
      data: {
        id: "dec-1",
        groupId: "group-1",
        status: "PENDING",
        request: {
          id: "req-1",
          tenantId: "tenant-2",
          requestedById: "user-99",
          title: "Cross-tenant target",
        },
      },
      error: null,
    };

    const result = await rejectForRework({
      decisionId: "dec-1",
      tenantId: "tenant-1",
      userId: "user-1",
      userFullName: "Alice",
      comment: "should never be applied",
    });

    expect(result).toEqual({ error: "Decision not found" });
    expect(updateCalls).toHaveLength(0);
  });
});

/**
 * Multi-approver modes.
 *
 * A decision row records exactly one decider — `processDecision` claims it
 * with a compare-and-swap on `status = 'PENDING'` and stamps a single
 * `deciderId`. So a step needing several approvers needs several rows.
 *
 * With one row per step regardless of mode, ALL deadlocked at two or more
 * members and MAJORITY at three or more: the row was claimed by the first
 * approver, the "everyone approved" test could never see a second decider,
 * and nobody else could act because the row was no longer PENDING. The
 * request sat PENDING with no exit but a recall. Both modes are selectable
 * in Admin → Workflows, so it was reachable configuration rather than a
 * theoretical shape.
 */
describe("startWorkflow — seats per approval mode", () => {
  beforeEach(resetMockState);

  function stepsWithMode(approvalMode: string) {
    tableResults["approval_workflow_steps"] = {
      data: [
        {
          id: "step-1",
          groupId: "group-1",
          stepOrder: 1,
          approvalMode,
          signatureLabel: "Review",
          deadlineHours: null,
          group: { id: "group-1", name: "Reviewers" },
        },
      ],
      error: null,
    };
  }

  it("gives an ANY step one seat regardless of group size", async () => {
    stepsWithMode("ANY");
    tableResults["approval_group_members"] = {
      data: [{ userId: "u1" }, { userId: "u2" }, { userId: "u3" }],
      error: null,
    };

    await startWorkflow(baseParams);

    expect(insertCalls.filter((c) => c.table === "approval_decisions")).toHaveLength(1);
  });

  it("gives an ALL step one seat per group member", async () => {
    stepsWithMode("ALL");
    tableResults["approval_group_members"] = {
      data: [{ userId: "u1" }, { userId: "u2" }, { userId: "u3" }],
      error: null,
    };

    await startWorkflow(baseParams);

    const decisions = insertCalls.filter((c) => c.table === "approval_decisions");
    expect(decisions).toHaveLength(3);
    // All three are live immediately — this is one step, not three.
    for (const d of decisions) {
      expect((d.data as Record<string, unknown>).status).toBe("PENDING");
      expect((d.data as Record<string, unknown>).stepId).toBe("step-1");
    }
  });

  it("gives a MAJORITY step one seat per group member", async () => {
    stepsWithMode("MAJORITY");
    tableResults["approval_group_members"] = {
      data: [{ userId: "u1" }, { userId: "u2" }, { userId: "u3" }],
      error: null,
    };

    await startWorkflow(baseParams);

    expect(insertCalls.filter((c) => c.table === "approval_decisions")).toHaveLength(3);
  });

  it("refuses to start an ALL step whose group is empty", async () => {
    // Better to fail here than to create a request nobody can ever finish,
    // leaving the file or ECO stranded mid-transition.
    stepsWithMode("ALL");
    tableResults["approval_group_members"] = { data: [], error: null };

    const result = await startWorkflow(baseParams);

    expect(result.success).toBe(false);
    expect(result.error).toContain("no members");
    expect(insertCalls.filter((c) => c.table === "approval_decisions")).toHaveLength(0);
  });

  /**
   * A deactivated member kept a seat, and in ALL mode that seat could never
   * be filled — the request sat PENDING one approval short, for good.
   */
  it("gives no seat to a member who has been deactivated", async () => {
    stepsWithMode("ALL");
    tableResults["approval_group_members"] = {
      data: [{ userId: "u1" }, { userId: "u2" }, { userId: "u3" }],
      error: null,
    };
    tableResults["tenant_users"] = activeMembers(["u1", "u3"]);

    await startWorkflow(baseParams);

    expect(insertCalls.filter((c) => c.table === "approval_decisions")).toHaveLength(2);
  });

  it("treats a group of only deactivated members as empty", async () => {
    stepsWithMode("ALL");
    tableResults["approval_group_members"] = { data: [{ userId: "u1" }], error: null };
    tableResults["tenant_users"] = activeMembers([]);

    const result = await startWorkflow(baseParams);

    expect(result.success).toBe(false);
    expect(result.error).toContain("no members");
  });

  /**
   * With self-approval blocked, the requester's vote is refused, so a seat
   * held for them could never be filled: an ALL step sat PENDING for good.
   */
  describe("when the workspace blocks self-approval", () => {
    const blockSelfApproval = (on: boolean) => {
      tableResults["tenants"] = { data: { settings: { blockSelfApproval: on } }, error: null };
    };

    it("gives the requester no seat on an ALL step", async () => {
      blockSelfApproval(true);
      stepsWithMode("ALL");
      tableResults["approval_group_members"] = {
        data: [{ userId: baseParams.userId }, { userId: "u2" }, { userId: "u3" }],
        error: null,
      };

      const result = await startWorkflow(baseParams);

      expect(result.success).toBe(true);
      expect(insertCalls.filter((c) => c.table === "approval_decisions")).toHaveLength(2);
    });

    it("gives the requester no seat on a MAJORITY step either", async () => {
      blockSelfApproval(true);
      stepsWithMode("MAJORITY");
      tableResults["approval_group_members"] = {
        data: [{ userId: baseParams.userId }, { userId: "u2" }, { userId: "u3" }],
        error: null,
      };

      await startWorkflow(baseParams);

      expect(insertCalls.filter((c) => c.table === "approval_decisions")).toHaveLength(2);
    });

    it("still seats the requester when self-approval is allowed", async () => {
      blockSelfApproval(false);
      stepsWithMode("ALL");
      tableResults["approval_group_members"] = {
        data: [{ userId: baseParams.userId }, { userId: "u2" }],
        error: null,
      };

      await startWorkflow(baseParams);

      expect(insertCalls.filter((c) => c.table === "approval_decisions")).toHaveLength(2);
    });

    it("refuses, saying why, when the requester is the group's only member", async () => {
      blockSelfApproval(true);
      stepsWithMode("ALL");
      tableResults["approval_group_members"] = {
        data: [{ userId: baseParams.userId }],
        error: null,
      };

      const result = await startWorkflow(baseParams);

      expect(result.success).toBe(false);
      expect(result.error).toContain("someone other than you");
      expect(insertCalls.filter((c) => c.table === "approval_requests")).toHaveLength(0);
    });
  });
});

// ── processDecision ────────────────────────────────────────────────────────
//
// The engine's centre of gravity: it claims a seat, evaluates the step against
// its approval mode, and either advances, rejects, or completes the request.
// Everything below drives that path with a mock that answers each of the five
// `approval_decisions` queries separately — see the Handler type at the top.

interface DecisionScenario {
  approvalMode?: string;
  /** Status of the decision row being acted on. */
  status?: string;
  /** Every seat on the step, as they look *after* the claim lands. */
  stepDecisions?: Array<{ status: string; deciderId: string | null }>;
  /** Every decision on the request, used to find the next step. */
  allDecisions?: Array<{ id: string; stepId: string; step: { stepOrder: number } }>;
  request?: Record<string, unknown>;
  /** False makes the actor a non-member of the approval group. */
  member?: boolean;
  /** True means this actor already voted on this step. */
  alreadyDecided?: boolean;
  /**
   * Order of the step the seat sits on. Defaults to the request's current
   * step; null means the step was deleted from the workflow.
   */
  seatStepOrder?: number | null;
}

function givenDecision(scenario: DecisionScenario = {}) {
  const request = {
    id: "req-1",
    tenantId: "tenant-1",
    entityType: "file",
    entityId: "file-1",
    transitionId: null,
    requestedById: "user-9",
    title: "Release bracket.sldprt",
    status: "PENDING",
    currentStepOrder: 1,
    ...scenario.request,
  };
  const decision = {
    id: "dec-1",
    requestId: "req-1",
    stepId: "step-1",
    groupId: "group-1",
    status: scenario.status ?? "PENDING",
    approvalMode: scenario.approvalMode ?? "ANY",
    signatureLabel: "Engineering Approval",
    step:
      scenario.seatStepOrder === null
        ? null
        : { stepOrder: scenario.seatStepOrder ?? (request.currentStepOrder as number) },
    request,
  };

  tableResults["approval_decisions"] = (filters) => {
    // 1. Fetch the decision by id, with its request joined.
    if (filters.id && !filters.requestId) return { data: decision, error: null };
    // 2. One-vote-per-person guard.
    if (filters.deciderId) {
      return { data: scenario.alreadyDecided ? { id: "dec-prior" } : null, error: null };
    }
    // 3. Every seat on this step.
    if (filters.stepId) {
      return {
        data: scenario.stepDecisions ?? [{ status: "APPROVED", deciderId: "user-1" }],
        error: null,
      };
    }
    // 4. Every decision on the request, for the next-step lookup.
    return {
      data: scenario.allDecisions ?? [{ id: "dec-1", stepId: "step-1", step: { stepOrder: 1 } }],
      error: null,
    };
  };

  tableResults["approval_group_members"] = {
    data: scenario.member === false ? null : { id: "m-1" },
    error: null,
  };

  return { request, decision };
}

const approve = {
  decisionId: "dec-1",
  tenantId: "tenant-1",
  userId: "user-1",
  userFullName: "Alice",
  status: "APPROVED" as const,
};

/** The most recent update issued against `table`. */
function lastUpdate(table: string) {
  return [...updateCalls].reverse().find((c) => c.table === table);
}

describe("processDecision — refusals", () => {
  beforeEach(resetMockState);

  it("refuses when the decision does not exist", async () => {
    tableResults["approval_decisions"] = { data: null, error: null };
    expect(await processDecision(approve)).toEqual({ error: "Decision not found" });
  });

  it("refuses a decision that is no longer pending", async () => {
    givenDecision({ status: "APPROVED" });
    expect(await processDecision(approve)).toEqual({
      error: "This step has already been decided",
    });
    expect(updateCalls).toHaveLength(0);
  });

  it("refuses an actor who is not in the approval group", async () => {
    givenDecision({ member: false });
    expect(await processDecision(approve)).toEqual({
      error: "You are not a member of this approval group",
    });
    expect(updateCalls).toHaveLength(0);
  });

  /**
   * ALL and MAJORITY steps hold one seat per group member and any member can
   * claim any pending seat. Without this guard one approver could take two
   * seats and satisfy a step alone — the exact thing those modes exist to
   * prevent.
   */
  it("refuses a second vote from someone who already decided this step", async () => {
    givenDecision({ approvalMode: "ALL", alreadyDecided: true });
    expect(await processDecision(approve)).toEqual({
      error: "You have already recorded a decision on this step",
    });
    expect(updateCalls).toHaveLength(0);
  });

  /**
   * Two approvers clicking at once: Postgres serialises the UPDATEs, so the
   * loser's compare-and-swap matches zero rows. It must bail rather than run
   * the side effects a second time.
   */
  it("bails when the compare-and-swap claim loses the race", async () => {
    givenDecision();
    claimResult.current = { data: null, error: null };
    expect(await processDecision(approve)).toEqual({
      error: "This step has already been decided",
    });
    // The claim itself is the only write; nothing downstream ran.
    expect(updateCalls.filter((c) => c.table === "approval_requests")).toHaveLength(0);
  });
});

describe("processDecision — claiming a seat", () => {
  beforeEach(resetMockState);

  it("stamps the decider, comment and timestamp on the claimed row", async () => {
    givenDecision();
    await processDecision({ ...approve, comment: "Looks good" });
    const claim = updateCalls.find((c) => c.table === "approval_decisions")!;
    expect(claim.data).toMatchObject({
      status: "APPROVED",
      deciderId: "user-1",
      comment: "Looks good",
    });
    expect((claim.data as Record<string, unknown>).decidedAt).toBeTruthy();
    // The compare-and-swap is what makes concurrent clicks safe.
    expect(claim.filters).toMatchObject({ id: "dec-1", status: "PENDING" });
  });

  it("stores a null comment rather than an empty string", async () => {
    givenDecision();
    await processDecision({ ...approve, comment: "" });
    const claim = updateCalls.find((c) => c.table === "approval_decisions")!;
    expect((claim.data as Record<string, unknown>).comment).toBeNull();
  });

  it("clears the decider's own stale approval notification", async () => {
    givenDecision();
    await processDecision(approve);
    expect(markNotificationsReadByRef).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      userId: "user-1",
      refId: "req-1",
    });
  });

  it("records the decision in the request history", async () => {
    givenDecision();
    await processDecision({ ...approve, comment: "Ship it" });
    const entry = insertCalls.find(
      (c) =>
        c.table === "approval_history" && (c.data as Record<string, unknown>).event === "APPROVED"
    );
    expect(entry).toBeDefined();
    expect((entry!.data as Record<string, unknown>).details).toContain("Ship it");
  });
});

describe("processDecision — ANY mode", () => {
  beforeEach(resetMockState);

  it("completes the request on a single approval when it is the only step", async () => {
    givenDecision({ approvalMode: "ANY" });
    expect(await processDecision(approve)).toMatchObject({
      success: true,
      requestComplete: true,
      requestStatus: "APPROVED",
    });
    expect(lastUpdate("approval_requests")!.data).toMatchObject({ status: "APPROVED" });
  });

  it("notifies the requester and audits the completion", async () => {
    givenDecision({ approvalMode: "ANY" });
    await processDecision(approve);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ userIds: ["user-9"], title: "Approval Complete" })
    );
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "approval.completed", entityId: "file-1" })
    );
  });
});

describe("processDecision — ALL mode", () => {
  beforeEach(resetMockState);

  /**
   * Three seats, one approver: the step is not resolved and the request stays
   * PENDING. The regression this guards is the deadlock — a step that could
   * never see a second approver because a single row had already been claimed.
   */
  it("holds the request open until every seat has approved", async () => {
    givenDecision({
      approvalMode: "ALL",
      stepDecisions: [
        { status: "APPROVED", deciderId: "user-1" },
        { status: "PENDING", deciderId: null },
        { status: "PENDING", deciderId: null },
      ],
    });
    expect(await processDecision(approve)).toMatchObject({
      success: true,
      requestComplete: false,
      requestStatus: "PENDING",
      stepResolved: false,
    });
    expect(updateCalls.filter((c) => c.table === "approval_requests")).toHaveLength(0);
  });

  it("resolves the step once the last seat approves", async () => {
    givenDecision({
      approvalMode: "ALL",
      stepDecisions: [
        { status: "APPROVED", deciderId: "user-1" },
        { status: "APPROVED", deciderId: "user-2" },
        { status: "APPROVED", deciderId: "user-3" },
      ],
    });
    expect(await processDecision(approve)).toMatchObject({
      requestComplete: true,
      requestStatus: "APPROVED",
    });
  });

  /**
   * Counted by distinct `deciderId`, not by row. Nothing in the schema ties a
   * seat to a person, so counting rows would let one approver's two claims
   * satisfy a three-member step.
   */
  it("counts distinct approvers, not approved rows", async () => {
    givenDecision({
      approvalMode: "ALL",
      stepDecisions: [
        { status: "APPROVED", deciderId: "user-1" },
        { status: "APPROVED", deciderId: "user-1" },
        { status: "APPROVED", deciderId: "user-2" },
      ],
    });
    expect(await processDecision(approve)).toMatchObject({ stepResolved: false });
  });

  it("ignores approved rows with no decider", async () => {
    givenDecision({
      approvalMode: "ALL",
      stepDecisions: [
        { status: "APPROVED", deciderId: "user-1" },
        { status: "APPROVED", deciderId: null },
      ],
    });
    expect(await processDecision(approve)).toMatchObject({ stepResolved: false });
  });
});

describe("processDecision — MAJORITY mode", () => {
  beforeEach(resetMockState);

  it("resolves at two of three", async () => {
    givenDecision({
      approvalMode: "MAJORITY",
      stepDecisions: [
        { status: "APPROVED", deciderId: "user-1" },
        { status: "APPROVED", deciderId: "user-2" },
        { status: "PENDING", deciderId: null },
      ],
    });
    expect(await processDecision(approve)).toMatchObject({ requestStatus: "APPROVED" });
  });

  it("does not resolve at one of three", async () => {
    givenDecision({
      approvalMode: "MAJORITY",
      stepDecisions: [
        { status: "APPROVED", deciderId: "user-1" },
        { status: "PENDING", deciderId: null },
        { status: "PENDING", deciderId: null },
      ],
    });
    expect(await processDecision(approve)).toMatchObject({ stepResolved: false });
  });

  /** Four seats need ceil(4/2) = 2 — a tie counts as a majority here. */
  it("needs half, rounded up, on an even number of seats", async () => {
    givenDecision({
      approvalMode: "MAJORITY",
      stepDecisions: [
        { status: "APPROVED", deciderId: "user-1" },
        { status: "APPROVED", deciderId: "user-2" },
        { status: "PENDING", deciderId: null },
        { status: "PENDING", deciderId: null },
      ],
    });
    expect(await processDecision(approve)).toMatchObject({ requestStatus: "APPROVED" });
  });
});

describe("processDecision — rejection", () => {
  beforeEach(resetMockState);

  const reject = { ...approve, status: "REJECTED" as const, comment: "Wall thickness is wrong" };

  /**
   * One rejection sinks the whole request, whatever the mode. An ALL step
   * waiting on two more approvals does not get to average them out.
   */
  it("rejects the entire request on a single rejection, even in ALL mode", async () => {
    givenDecision({
      approvalMode: "ALL",
      stepDecisions: [
        { status: "REJECTED", deciderId: "user-1" },
        { status: "PENDING", deciderId: null },
        { status: "PENDING", deciderId: null },
      ],
    });
    expect(await processDecision(reject)).toMatchObject({
      requestComplete: true,
      requestStatus: "REJECTED",
    });
    expect(lastUpdate("approval_requests")!.data).toMatchObject({ status: "REJECTED" });
  });

  it("tells the requester why", async () => {
    givenDecision();
    await processDecision(reject);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ["user-9"],
        title: "Approval Rejected",
        message: expect.stringContaining("Wall thickness is wrong"),
      })
    );
  });

  it("clears the other approvers' nag before telling the requester", async () => {
    givenDecision();
    await processDecision(reject);
    expect(clearNotificationsByRef).toHaveBeenCalledWith({ tenantId: "tenant-1", refId: "req-1" });
    const cleared = (clearNotificationsByRef as ReturnType<typeof vi.fn>).mock
      .invocationCallOrder[0];
    const told = (notify as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0];
    expect(cleared).toBeLessThan(told);
  });

  it("audits the rejection with its comment", async () => {
    givenDecision();
    await processDecision(reject);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "approval.rejected",
        details: expect.objectContaining({ comment: "Wall thickness is wrong" }),
      })
    );
  });
});

describe("processDecision — advancing to the next step", () => {
  beforeEach(resetMockState);

  const twoSteps = [
    { id: "dec-1", stepId: "step-1", step: { stepOrder: 1 } },
    { id: "dec-2", stepId: "step-2", step: { stepOrder: 2 } },
  ];

  function givenNextStep(deadlineHours: number | null = null) {
    tableResults["approval_workflow_steps"] = {
      data: {
        id: "step-2",
        groupId: "group-2",
        signatureLabel: "QA Approval",
        deadlineHours,
        group: { id: "group-2", name: "QA Team" },
      },
      error: null,
    };
  }

  it("activates the next step's seats instead of completing the request", async () => {
    givenDecision({ allDecisions: twoSteps });
    givenNextStep();
    expect(await processDecision(approve)).toMatchObject({
      requestComplete: false,
      requestStatus: "PENDING",
      stepResolved: true,
      nextStep: 2,
    });
    // The waiting seat flips to PENDING…
    const activation = updateCalls.find(
      (c) => c.table === "approval_decisions" && c.filters.id === "dec-2"
    );
    expect(activation!.data).toMatchObject({ status: "PENDING" });
    // …and the request's cursor moves with it.
    expect(lastUpdate("approval_requests")!.data).toMatchObject({ currentStepOrder: 2 });
  });

  it("puts the next step on the clock when it has a deadline", async () => {
    givenDecision({ allDecisions: twoSteps });
    givenNextStep(24);
    await processDecision(approve);
    const deadlineUpdate = updateCalls.find(
      (c) =>
        c.table === "approval_decisions" &&
        (c.data as Record<string, unknown>).deadlineAt !== undefined
    );
    expect(deadlineUpdate).toBeDefined();
    expect((deadlineUpdate!.data as Record<string, unknown>).deadlineAt).toBeTruthy();
  });

  it("leaves the deadline alone when the next step has none", async () => {
    givenDecision({ allDecisions: twoSteps });
    givenNextStep(null);
    await processDecision(approve);
    expect(
      updateCalls.some(
        (c) =>
          c.table === "approval_decisions" &&
          (c.data as Record<string, unknown>).deadlineAt !== undefined
      )
    ).toBe(false);
  });

  it("notifies the next step's group, not the one that just approved", async () => {
    givenDecision({ allDecisions: twoSteps });
    givenNextStep();
    await processDecision(approve);
    expect(notifyApprovalGroupMembers).toHaveBeenCalledWith(
      expect.objectContaining({ groupIds: ["group-2"], title: "Approval Required" })
    );
  });

  it("does not tell the requester the request is complete", async () => {
    givenDecision({ allDecisions: twoSteps });
    givenNextStep();
    await processDecision(approve);
    expect(notify).not.toHaveBeenCalled();
  });

  it("clears the finished step's nags before asking the next group", async () => {
    givenDecision({ allDecisions: twoSteps });
    givenNextStep();
    await processDecision(approve);
    expect(clearNotificationsByRef).toHaveBeenCalledWith({ tenantId: "tenant-1", refId: "req-1" });
    const cleared = (clearNotificationsByRef as ReturnType<typeof vi.fn>).mock
      .invocationCallOrder[0];
    const asked = (notifyApprovalGroupMembers as ReturnType<typeof vi.fn>).mock
      .invocationCallOrder[0];
    expect(cleared).toBeLessThan(asked);
  });

  /**
   * The next step is found relative to the request's own cursor, not by
   * assuming step 1. A request already on step 2 must advance to step 3.
   */
  it("advances relative to the request's current step, not from the start", async () => {
    givenDecision({
      request: { currentStepOrder: 2 },
      allDecisions: [
        { id: "dec-1", stepId: "step-1", step: { stepOrder: 1 } },
        { id: "dec-2", stepId: "step-2", step: { stepOrder: 2 } },
        { id: "dec-3", stepId: "step-3", step: { stepOrder: 3 } },
      ],
    });
    tableResults["approval_workflow_steps"] = {
      data: {
        id: "step-3",
        groupId: "group-3",
        signatureLabel: "Final",
        deadlineHours: null,
        group: { id: "group-3", name: "Management" },
      },
      error: null,
    };
    expect(await processDecision(approve)).toMatchObject({ nextStep: 3 });
  });
});

describe("processDecision — file transition side effects", () => {
  beforeEach(resetMockState);

  function givenTransition(
    from: string,
    to: string,
    file: Record<string, unknown> = {},
    /** What the request carried besides its target: the reason, in its description. */
    request: Record<string, unknown> = {}
  ) {
    givenDecision({ request: { entityType: "file", transitionId: "trans-1", ...request } });
    tableResults["lifecycle_transitions"] = {
      data: {
        id: "trans-1",
        name: `${from} to ${to}`,
        toState: { name: to },
        fromState: { name: from },
      },
      error: null,
    };
    tableResults["files"] = {
      data: {
        name: "bracket.sldprt",
        revision: "A",
        createdById: "user-9",
        lifecycleState: from,
        isCheckedOut: false,
        deletedAt: null,
        ...file,
      },
      error: null,
    };
    tableResults["tenant_users"] = { data: { fullName: "Alice" }, error: null };
  }

  it("moves the file into the transition's target state", async () => {
    givenTransition("WIP", "In Review");
    await processDecision(approve);
    expect(lastUpdate("files")!.data).toMatchObject({ lifecycleState: "In Review" });
  });

  it("freezes a file on release", async () => {
    givenTransition("In Review", "Released");
    await processDecision(approve);
    expect(lastUpdate("files")!.data).toMatchObject({
      lifecycleState: "Released",
      isFrozen: true,
    });
  });

  it("freezes a file made obsolete", async () => {
    givenTransition("Released", "Obsolete");
    await processDecision(approve);
    expect(lastUpdate("files")!.data).toMatchObject({ isFrozen: true });
  });

  /**
   * Reopening a released file is for its next revision, and the letter moves
   * when the first new version is checked in (lib/file-revision.ts), not
   * here: until then the file holds exactly what was released as A.
   */
  it("thaws the file when a release is reopened, and leaves its letter for the check-in", async () => {
    givenTransition("Released", "WIP", { revision: "A" });
    await processDecision(approve);
    const data = lastUpdate("files")!.data as Record<string, unknown>;
    expect(data).toMatchObject({ lifecycleState: "WIP", isFrozen: false });
    expect(data).not.toHaveProperty("revision");
  });

  /**
   * `src/lib/revision.ts` replaced `charCodeAt(0) + 1` because it corrupted
   * rather than failed — R2 became "S", dropping the digit entirely.
   *
   * The fix reached `/api/files/[fileId]/transition` and not this path, so a
   * reopen that required approval went on writing the wrong value while the
   * same reopen done directly was correct. The A → B case both versions get
   * right, which is why the existing test above never caught it.
   */
  it("writes no letter at all for a prefixed revision either", async () => {
    givenTransition("Released", "WIP", { revision: "R2" });
    await processDecision(approve);
    // The old arithmetic wrote "S" here; the letter is now the check-in's to
    // move, by the rules in src/lib/revision.ts (R2 → R3).
    const data = lastUpdate("files")!.data as Record<string, unknown>;
    expect(data).toMatchObject({ isFrozen: false });
    expect(data).not.toHaveProperty("revision");
  });

  /**
   * Z has no successor under ASME Y14.35. Unlike the direct route, this path
   * cannot refuse — the approval has already happened — so it thaws the file
   * and leaves the revision alone rather than writing "[".
   */
  it("thaws but leaves an unsequenceable revision alone, and says so", async () => {
    givenTransition("Released", "WIP", { revision: "Z" });
    const result = await processDecision(approve);

    const data = lastUpdate("files")!.data as Record<string, unknown>;
    expect(data.isFrozen).toBe(false);
    expect(data.lifecycleState).toBe("WIP");
    expect(data.revision).toBeUndefined();

    // The approval itself succeeded; only the revision needs a human.
    expect(result).toMatchObject({ success: true, requestStatus: "APPROVED" });
    expect(result.warning).toMatch(/"Z"/);
    expect(result.warning).toMatch(/its next check-in will stay at that revision/);
  });

  /**
   * A reopen or an obsolete says why (lib/file-reopen.ts). When the transition
   * needs approval the reason was given days earlier, at the request, and
   * rides in the request's description. This is the third place a released
   * file is reopened; it records and announces the same things the direct
   * route does.
   */
  it("puts the reason given at the request on the audit row, with the revisions", async () => {
    givenTransition(
      "Released",
      "WIP",
      { revision: "R2" },
      {
        description:
          'Transition "bracket.sldprt" from Released to WIP\nReason: Customer changed the hole pattern',
      }
    );

    await processDecision(approve);

    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "file.transition.approved",
        details: expect.objectContaining({
          newState: "WIP",
          reason: "Customer changed the hole pattern",
          fromRevision: "R2",
          toRevision: "R3",
        }),
      })
    );
  });

  it("tells everyone who can see the file that it was reopened, and why", async () => {
    givenTransition(
      "Released",
      "WIP",
      { revision: "R2", folderId: "folder-1" },
      {
        description:
          'Transition "bracket.sldprt" from Released to WIP\nReason: Customer changed the hole pattern',
      }
    );

    await processDecision(approve);

    expect(notifyFileTransition).toHaveBeenCalledWith(
      expect.objectContaining({
        fileName: "bracket.sldprt",
        reason: "Customer changed the hole pattern",
        reopened: { releasedRevision: "R2", nextRevision: "R3" },
      })
    );
  });

  it("carries the reason for an obsolete, and no revisions", async () => {
    givenTransition(
      "Released",
      "Obsolete",
      { revision: "R2" },
      {
        description:
          'Transition "bracket.sldprt" from Released to Obsolete\nReason: Superseded by 1002',
      }
    );

    await processDecision(approve);

    const audit = vi
      .mocked(logAudit)
      .mock.calls.map(([row]) => row)
      .find((row) => row.action === "file.transition.approved")!;
    expect(audit.details).toMatchObject({ newState: "Obsolete", reason: "Superseded by 1002" });
    expect(audit.details).not.toHaveProperty("toRevision");
    expect(notifyFileTransition).toHaveBeenCalledWith(
      expect.objectContaining({ toStateName: "Obsolete", reason: "Superseded by 1002" })
    );
  });

  it("records no reason for a transition that does not need one", async () => {
    givenTransition(
      "In Review",
      "Released",
      {},
      { description: "Transition x\nReason: not for this one" }
    );

    await processDecision(approve);

    const audit = vi
      .mocked(logAudit)
      .mock.calls.map(([row]) => row)
      .find((row) => row.action === "file.transition.approved")!;
    expect(audit.details).not.toHaveProperty("reason");
  });

  it("thaws without a revision bump when the file has no revision recorded", async () => {
    givenTransition("Released", "WIP", { revision: null });
    await processDecision(approve);
    const data = lastUpdate("files")!.data as Record<string, unknown>;
    expect(data.isFrozen).toBe(false);
    expect(data.revision).toBeUndefined();
  });

  it("announces the transition under the decider's name", async () => {
    givenTransition("WIP", "Released");
    await processDecision(approve);
    expect(notifyFileTransition).toHaveBeenCalledWith(
      expect.objectContaining({
        fileId: "file-1",
        fileName: "bracket.sldprt",
        toStateName: "Released",
        actorId: "user-1",
        actorFullName: "Alice",
      })
    );
  });

  /**
   * The requester is told "Approval Complete" and then, as the file's creator
   * or as one of everyone on a release, that the file moved — the same event
   * twice, in two rows and two emails.
   */
  it("does not tell the requester about the transition twice", async () => {
    givenTransition("WIP", "Released");
    await processDecision(approve);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ userIds: ["user-9"], title: "Approval Complete" })
    );
    expect(notifyFileTransition).toHaveBeenCalledWith(
      expect.objectContaining({ excludeUserIds: ["user-9"] })
    );
  });

  /**
   * Whoever else was asked — the rest of an ANY-mode group — had their
   * "Approval Required" left unread for good once the request completed.
   */
  it("clears everyone's nag for the request before announcing the outcome", async () => {
    givenTransition("WIP", "Released");
    await processDecision(approve);
    expect(clearNotificationsByRef).toHaveBeenCalledWith({ tenantId: "tenant-1", refId: "req-1" });
    const cleared = (clearNotificationsByRef as ReturnType<typeof vi.fn>).mock
      .invocationCallOrder[0];
    const announced = (notify as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0];
    expect(cleared).toBeLessThan(announced);
  });

  it("falls back to a generic actor name when the decider cannot be resolved", async () => {
    givenTransition("WIP", "Released");
    tableResults["tenant_users"] = { data: null, error: null };
    await processDecision(approve);
    expect(notifyFileTransition).toHaveBeenCalledWith(
      expect.objectContaining({ actorFullName: "A reviewer" })
    );
  });

  it("audits the state change with the new state", async () => {
    givenTransition("WIP", "Released");
    await processDecision(approve);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "file.transition.approved",
        details: expect.objectContaining({ newState: "Released" }),
      })
    );
  });

  /** A rejection must not move the file. */
  it("leaves the file untouched when the request is rejected", async () => {
    givenTransition("WIP", "Released");
    await processDecision({ ...approve, status: "REJECTED" });
    expect(updateCalls.filter((c) => c.table === "files")).toHaveLength(0);
    expect(notifyFileTransition).not.toHaveBeenCalled();
  });

  /**
   * These two used to be silent. A transition that could not be read, or had
   * been deleted while the request was pending, skipped the whole move and
   * reported success: the request was approved, the file stayed where it was,
   * and neither the approver nor the audit row said so.
   */
  it("says so when the transition row has gone missing, and moves nothing", async () => {
    givenTransition("WIP", "Released");
    tableResults["lifecycle_transitions"] = { data: null, error: null };
    const result = await processDecision(approve);
    expect(updateCalls.filter((c) => c.table === "files")).toHaveLength(0);
    expect(result).toMatchObject({ requestStatus: "APPROVED" });
    expect((result as { warning?: string }).warning).toContain("no longer exists");
  });

  it("says so when the transition cannot be read, and moves nothing", async () => {
    givenTransition("WIP", "Released");
    tableResults["lifecycle_transitions"] = { data: null, error: { message: "connection reset" } };
    const result = await processDecision(approve);
    expect(updateCalls.filter((c) => c.table === "files")).toHaveLength(0);
    expect((result as { warning?: string }).warning).toContain("connection reset");
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "approval.completed",
        details: expect.objectContaining({
          effectNotApplied: expect.stringContaining("connection reset"),
        }),
      })
    );
  });

  /** A failed file read used to be reported as "the file no longer exists". */
  it("reports a file that could not be read as a failure, not as a missing file", async () => {
    givenTransition("WIP", "Released");
    tableResults["files"] = { data: null, error: { message: "timeout" } };
    const result = await processDecision(approve);
    const warning = (result as { warning?: string }).warning;
    expect(warning).toContain("could not be read (timeout)");
    expect(warning).not.toContain("no longer exists");
  });

  /** A request with no transition attached has nothing to apply. */
  it("does nothing for a file request with no transition", async () => {
    givenDecision({ request: { entityType: "file", transitionId: null } });
    await processDecision(approve);
    expect(updateCalls.filter((c) => c.table === "files")).toHaveLength(0);
  });
});

describe("processDecision — ECO side effects", () => {
  beforeEach(resetMockState);

  function givenEco(status: string, extra: Record<string, unknown> = {}) {
    givenDecision({ request: { entityType: "eco", entityId: "eco-1", transitionId: null } });
    tableResults["ecos"] = {
      data: { ecoNumber: "ECO-0042", status, deletedAt: null, ...extra },
      error: null,
    };
  }

  it("approves the ECO when the request completes", async () => {
    givenEco("SUBMITTED");
    await processDecision(approve);
    expect(lastUpdate("ecos")).toMatchObject({
      data: { status: "APPROVED" },
      filters: { id: "eco-1" },
    });
  });

  it("rejects the ECO when the request is rejected", async () => {
    givenEco("IN_REVIEW");
    await processDecision({ ...approve, status: "REJECTED" });
    expect(lastUpdate("ecos")!.data).toMatchObject({ status: "REJECTED" });
  });
});

// ── Leftover seats ─────────────────────────────────────────────────────────
//
// A MAJORITY step resolves before every seat has voted. Those seats used to
// stay PENDING, and `processDecision` only checked the seat — never the
// request or which step the seat was on. So a leftover seat approved after
// step 2 had started was evaluated as the last step and completed the
// request with step 2 undecided; rejected after completion, it rejected the
// request and wrote REJECTED onto an ECO that might already be implemented.

describe("processDecision — seats a resolved step left behind", () => {
  beforeEach(resetMockState);

  it("refuses a seat on a step the request has already moved past", async () => {
    givenDecision({
      approvalMode: "MAJORITY",
      request: { currentStepOrder: 2 },
      seatStepOrder: 1,
    });

    const result = await processDecision(approve);

    expect(result.error).toMatch(/belongs to step 1, but the request is at step 2/);
    // Refused before the claim, so nothing at all was written.
    expect(updateCalls).toHaveLength(0);
    expect(notify).not.toHaveBeenCalled();
  });

  it("refuses a late rejection on a request that is already approved", async () => {
    givenDecision({
      request: { status: "APPROVED", entityType: "eco", entityId: "eco-1" },
    });
    tableResults["ecos"] = {
      data: { ecoNumber: "ECO-0042", status: "IMPLEMENTED", deletedAt: null },
      error: null,
    };

    const result = await processDecision({ ...approve, status: "REJECTED" });

    expect(result.error).toMatch(/already approved/);
    expect(updateCalls).toHaveLength(0);
  });

  it("refuses a decision on a recalled request", async () => {
    givenDecision({ request: { status: "RECALLED" } });
    expect((await processDecision(approve)).error).toMatch(/already recalled/);
    expect(updateCalls).toHaveLength(0);
  });

  it("refuses a seat whose step was deleted from the workflow", async () => {
    givenDecision({ seatStepOrder: null });
    expect((await processDecision(approve)).error).toMatch(/step has been removed/);
    expect(updateCalls).toHaveLength(0);
  });

  /**
   * Rework on a leftover seat is the same hole by another door: the request
   * goes to REWORK, the requester resubmits, and an approved request is
   * reopened and applied a second time.
   */
  it("refuses rework from a seat on a finished request", async () => {
    givenDecision({ request: { status: "APPROVED" } });
    const result = await rejectForRework({
      decisionId: "dec-1",
      tenantId: "tenant-1",
      userId: "user-1",
      userFullName: "Alice",
      comment: "one more thing",
    });
    expect(result.error).toMatch(/already approved/);
    expect(updateCalls).toHaveLength(0);
  });
});

describe("processDecision — closing the seats a resolved step no longer needs", () => {
  beforeEach(resetMockState);

  const closures = () =>
    updateCalls.filter(
      (c) =>
        c.table === "approval_decisions" &&
        (c.data as Record<string, unknown>).status === "NOT_NEEDED"
    );

  it("closes the unvoted MAJORITY seat when the step completes the request", async () => {
    givenDecision({
      approvalMode: "MAJORITY",
      stepDecisions: [
        { status: "APPROVED", deciderId: "user-1" },
        { status: "APPROVED", deciderId: "user-2" },
        { status: "PENDING", deciderId: null },
      ],
    });

    await processDecision(approve);

    expect(closures()).toHaveLength(1);
    expect(closures()[0].filters).toEqual({
      requestId: "req-1",
      status: ["PENDING", "WAITING"],
    });
  });

  it("closes only the resolved step's open seats when the request advances", async () => {
    givenDecision({
      approvalMode: "MAJORITY",
      stepDecisions: [
        { status: "APPROVED", deciderId: "user-1" },
        { status: "APPROVED", deciderId: "user-2" },
        { status: "PENDING", deciderId: null },
      ],
      allDecisions: [
        { id: "dec-1", stepId: "step-1", step: { stepOrder: 1 } },
        { id: "dec-2", stepId: "step-2", step: { stepOrder: 2 } },
      ],
    });
    tableResults["approval_workflow_steps"] = {
      data: { id: "step-2", groupId: "group-2", signatureLabel: "QA", deadlineHours: null },
      error: null,
    };

    await processDecision(approve);

    // Step 1's leftovers only — step 2's seats are the ones being activated.
    expect(closures()).toHaveLength(1);
    expect(closures()[0].filters).toEqual({
      requestId: "req-1",
      stepId: "step-1",
      status: ["PENDING"],
    });
    const activation = updateCalls.find(
      (c) => c.table === "approval_decisions" && c.filters.id === "dec-2"
    );
    expect(activation!.data).toMatchObject({ status: "PENDING" });
  });

  it("closes open and waiting seats when the request is rejected", async () => {
    givenDecision({
      approvalMode: "ALL",
      stepDecisions: [
        { status: "REJECTED", deciderId: "user-1" },
        { status: "PENDING", deciderId: null },
      ],
    });

    await processDecision({ ...approve, status: "REJECTED" });

    expect(closures()).toHaveLength(1);
    expect(closures()[0].filters).toEqual({
      requestId: "req-1",
      status: ["PENDING", "WAITING"],
    });
  });

  it("closes nothing while the step is still collecting votes", async () => {
    givenDecision({
      approvalMode: "ALL",
      stepDecisions: [
        { status: "APPROVED", deciderId: "user-1" },
        { status: "PENDING", deciderId: null },
      ],
    });
    await processDecision(approve);
    expect(closures()).toHaveLength(0);
  });
});

/**
 * Resolving a step is a compare-and-swap on the request still being PENDING at
 * that step. Two deciding votes can land together, and a recall can land
 * between a seat's claim and the step's resolution; only one writer may run
 * the side effects.
 */
describe("processDecision — resolving the request is a compare-and-swap", () => {
  beforeEach(resetMockState);

  /** Every conditional write lands except the one against approval_requests. */
  function requestAlreadySettled() {
    claimResult.current = (table) =>
      table === "approval_requests"
        ? { data: null, error: null }
        : { data: { id: "row-1" }, error: null };
  }

  it("completes a request only while it is still pending at this step", async () => {
    givenDecision();
    await processDecision(approve);
    expect(lastUpdate("approval_requests")!.filters).toMatchObject({
      id: "req-1",
      status: "PENDING",
      currentStepOrder: 1,
    });
  });

  it("applies nothing when another decision already completed the request", async () => {
    givenDecision({ request: { entityType: "eco", entityId: "eco-1" } });
    tableResults["ecos"] = {
      data: { ecoNumber: "ECO-0042", status: "IN_REVIEW", deletedAt: null },
      error: null,
    };
    requestAlreadySettled();

    const result = await processDecision(approve);

    expect(result).toMatchObject({ success: true });
    expect(result.warning).toMatch(/already been settled/);
    expect(updateCalls.filter((c) => c.table === "ecos")).toHaveLength(0);
    expect(notify).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalledWith(
      expect.objectContaining({ action: "approval.completed" })
    );
  });

  it("does not reject an ECO when the request was settled first", async () => {
    givenDecision({ request: { entityType: "eco", entityId: "eco-1" } });
    tableResults["ecos"] = {
      data: { ecoNumber: "ECO-0042", status: "IN_REVIEW", deletedAt: null },
      error: null,
    };
    requestAlreadySettled();

    await processDecision({ ...approve, status: "REJECTED" });

    expect(updateCalls.filter((c) => c.table === "ecos")).toHaveLength(0);
    expect(notify).not.toHaveBeenCalled();
  });

  it("does not activate the next step twice when two deciding votes land together", async () => {
    givenDecision({
      allDecisions: [
        { id: "dec-1", stepId: "step-1", step: { stepOrder: 1 } },
        { id: "dec-2", stepId: "step-2", step: { stepOrder: 2 } },
      ],
    });
    requestAlreadySettled();

    await processDecision(approve);

    expect(
      updateCalls.find((c) => c.table === "approval_decisions" && c.filters.id === "dec-2")
    ).toBeUndefined();
    expect(notifyApprovalGroupMembers).not.toHaveBeenCalled();
  });
});

/**
 * Approval can take days and nothing holds the file still meanwhile. The
 * transition route refuses a checked-out file and one not in the transition's
 * from-state; the approval path applied the move regardless, so a release
 * approved while someone had the file checked out froze it with the lock still
 * held. The approval stands; the move is skipped and the approver is told why.
 */
describe("processDecision — the file must still be where the approval found it", () => {
  beforeEach(resetMockState);

  function givenFile(from: string, to: string, file: Record<string, unknown>) {
    givenDecision({ request: { entityType: "file", transitionId: "trans-1" } });
    tableResults["lifecycle_transitions"] = {
      data: { id: "trans-1", name: "Release", toState: { name: to }, fromState: { name: from } },
      error: null,
    };
    tableResults["files"] = {
      data: {
        name: "bracket.sldprt",
        revision: "A",
        createdById: "user-9",
        lifecycleState: from,
        isCheckedOut: false,
        deletedAt: null,
        checkedOutBy: null,
        ...file,
      },
      error: null,
    };
    tableResults["tenant_users"] = { data: { fullName: "Alice" }, error: null };
  }

  function expectFileUntouched() {
    expect(updateCalls.filter((c) => c.table === "files")).toHaveLength(0);
    expect(notifyFileTransition).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalledWith(
      expect.objectContaining({ action: "file.transition.approved" })
    );
  }

  it("does not release a file that is checked out", async () => {
    givenFile("In Review", "Released", {
      isCheckedOut: true,
      checkedOutBy: { fullName: "Bob" },
    });

    const result = await processDecision(approve);

    expectFileUntouched();
    expect(result).toMatchObject({ success: true, requestStatus: "APPROVED" });
    expect(result.warning).toMatch(/not moved to Released/);
    expect(result.warning).toMatch(/checked out by Bob/);
  });

  it("does not move a file whose state changed while awaiting approval", async () => {
    givenFile("In Review", "Released", { lifecycleState: "WIP" });

    const result = await processDecision(approve);

    expectFileUntouched();
    expect(result.warning).toMatch(/changed state to WIP while awaiting approval/);
  });

  it("does not move a file that was deleted while awaiting approval", async () => {
    givenFile("In Review", "Released", { deletedAt: "2026-09-01T00:00:00.000Z" });
    const result = await processDecision(approve);
    expectFileUntouched();
    expect(result.warning).toMatch(/was deleted/);
  });

  it("says so when the file no longer exists", async () => {
    givenFile("In Review", "Released", {});
    tableResults["files"] = { data: null, error: null };
    const result = await processDecision(approve);
    expectFileUntouched();
    expect(result.warning).toMatch(/no longer exists/);
  });

  it("makes the write conditional on the state it just checked", async () => {
    givenFile("In Review", "Released", {});
    await processDecision(approve);
    expect(lastUpdate("files")!.filters).toMatchObject({
      id: "file-1",
      tenantId: "tenant-1",
      lifecycleState: "In Review",
      isCheckedOut: false,
      deletedAt: null,
    });
  });

  it("does not announce a move that a concurrent check-out beat", async () => {
    givenFile("In Review", "Released", {});
    claimResult.current = (table) =>
      table === "files" ? { data: null, error: null } : { data: { id: "row-1" }, error: null };

    const result = await processDecision(approve);

    expect(result.warning).toMatch(/changed while the approval was being applied/);
    expect(notifyFileTransition).not.toHaveBeenCalled();
  });

  it("records the skipped move on the completion audit row", async () => {
    givenFile("In Review", "Released", { isCheckedOut: true });
    await processDecision(approve);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "approval.completed",
        details: expect.objectContaining({
          effectNotApplied: expect.stringMatching(/checked out/),
        }),
      })
    );
  });
});

describe("processDecision — the ECO must still be awaiting the approval", () => {
  beforeEach(resetMockState);

  function givenEco(status: string, extra: Record<string, unknown> = {}) {
    givenDecision({ request: { entityType: "eco", entityId: "eco-1", transitionId: null } });
    tableResults["ecos"] = {
      data: { ecoNumber: "ECO-0042", status, deletedAt: null, ...extra },
      error: null,
    };
  }

  it("does not turn an implemented ECO back into REJECTED", async () => {
    givenEco("IMPLEMENTED");

    const result = await processDecision({ ...approve, status: "REJECTED" });

    expect(updateCalls.filter((c) => c.table === "ecos")).toHaveLength(0);
    expect(result).toMatchObject({ success: true, requestStatus: "REJECTED" });
    expect(result.warning).toMatch(/ECO-0042 is now Implemented/);
  });

  it("does not approve an ECO that has gone back to draft", async () => {
    givenEco("DRAFT");
    const result = await processDecision(approve);
    expect(updateCalls.filter((c) => c.table === "ecos")).toHaveLength(0);
    expect(result.warning).toMatch(/is now Draft/);
  });

  it("does not write onto a deleted ECO", async () => {
    givenEco("IN_REVIEW", { deletedAt: "2026-09-01T00:00:00.000Z" });
    const result = await processDecision(approve);
    expect(updateCalls.filter((c) => c.table === "ecos")).toHaveLength(0);
    expect(result.warning).toMatch(/no longer exists/);
  });

  it("makes the status write conditional on the ECO still awaiting approval", async () => {
    givenEco("SUBMITTED");
    await processDecision(approve);
    expect(lastUpdate("ecos")!.filters).toMatchObject({
      id: "eco-1",
      tenantId: "tenant-1",
      status: ["SUBMITTED", "IN_REVIEW"],
    });
  });
});

/**
 * An approved request whose file or ECO did not move used to be visible to
 * exactly one person, once: the approver, as a toast. The requester had
 * already been told "fully approved", before the move was even attempted, and
 * nobody else was told anything.
 *
 * Now the outcome is applied first and the news follows it. When the move was
 * refused on purpose (the file is checked out, the ECO moved on) the requester
 * is told and can put it right. When it failed on an error, nobody involved
 * can, so the people who run the approval setup are told as well.
 */
describe("processDecision — who is told when the outcome does not land", () => {
  beforeEach(resetMockState);

  function givenFile(from: string, to: string, file: Record<string, unknown> = {}) {
    givenDecision({ request: { entityType: "file", transitionId: "trans-1" } });
    tableResults["lifecycle_transitions"] = {
      data: {
        id: "trans-1",
        name: `${from} to ${to}`,
        toState: { name: to },
        fromState: { name: from },
      },
      error: null,
    };
    tableResults["files"] = {
      data: {
        name: "bracket.sldprt",
        revision: "A",
        createdById: "user-9",
        lifecycleState: from,
        isCheckedOut: false,
        deletedAt: null,
        ...file,
      },
      error: null,
    };
    tableResults["tenant_users"] = { data: { fullName: "Alice" }, error: null };
  }

  function givenEco(status: string) {
    givenDecision({ request: { entityType: "eco", entityId: "eco-1", transitionId: null } });
    tableResults["ecos"] = {
      data: { ecoNumber: "ECO-0042", status, deletedAt: null },
      error: null,
    };
  }

  /** Fail the conditional write on one table and let every other one land. */
  function failWriteOn(table: string, message: string) {
    claimResult.current = (written) =>
      written === table
        ? { data: null, error: { message } }
        : { data: { id: "dec-1" }, error: null };
  }

  /** The notification sent to the requester, who is user-9 in every fixture. */
  function toldRequester() {
    const calls = (notify as ReturnType<typeof vi.fn>).mock.calls.map(
      (call) => call[0] as { userIds: string[]; title: string; message: string }
    );
    return calls.find((sent) => sent.userIds.includes("user-9"));
  }

  it("tells the requester it is complete only after the file has moved", async () => {
    givenFile("WIP", "Released");
    await processDecision(approve);

    expect(toldRequester()).toMatchObject({ title: "Approval Complete" });
    const moved = (notifyFileTransition as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0];
    const told = (notify as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0];
    expect(moved).toBeLessThan(told);
    expect(notifyPermissionHolders).not.toHaveBeenCalled();
  });

  it("tells the requester why a checked-out file did not move, and leaves admins out of it", async () => {
    givenFile("WIP", "Released", { isCheckedOut: true, checkedOutBy: { fullName: "Bob" } });
    await processDecision(approve);

    const sent = toldRequester()!;
    expect(sent.title).toBe("Approved, but not applied");
    expect(sent.message).toContain("has not taken effect");
    expect(sent.message).toContain("checked out by Bob");
    expect(notifyPermissionHolders).not.toHaveBeenCalled();
  });

  it("alerts settings admins when the file move fails on an error", async () => {
    givenFile("WIP", "Released");
    failWriteOn("files", "deadlock detected");
    await processDecision(approve);

    expect(toldRequester()).toMatchObject({ title: "Approved, but not applied" });
    expect(notifyPermissionHolders).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "tenant-1",
        permission: "admin.settings",
        refId: "req-1",
        message: expect.stringContaining("deadlock detected"),
      })
    );
  });

  it("alerts settings admins when an approved ECO's status cannot be written", async () => {
    givenEco("IN_REVIEW");
    failWriteOn("ecos", "deadlock detected");
    await processDecision(approve);

    expect(toldRequester()).toMatchObject({ title: "Approved, but not applied" });
    expect(notifyPermissionHolders).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining("was approved, but") })
    );
  });

  it("tells the requester when a rejection did not reach the ECO", async () => {
    givenEco("IN_REVIEW");
    failWriteOn("ecos", "deadlock detected");
    await processDecision({ ...approve, status: "REJECTED" });

    const sent = toldRequester()!;
    expect(sent.title).toBe("Approval Rejected");
    expect(sent.message).toContain("was rejected");
    expect(sent.message).toContain("the ECO's status did not change");
    expect(notifyPermissionHolders).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining("was rejected, but") })
    );
  });

  it("does not alert admins when the ECO had simply moved on", async () => {
    givenEco("IMPLEMENTED");
    await processDecision({ ...approve, status: "REJECTED" });
    expect(notifyPermissionHolders).not.toHaveBeenCalled();
  });

  /** The file did move. The note is about its revision, so this is a success. */
  it("passes a note about an applied outcome on to the requester", async () => {
    givenFile("Released", "WIP", { revision: "??" });
    await processDecision(approve);

    const sent = toldRequester()!;
    expect(sent.title).toBe("Approval Complete");
    expect(sent.message).toContain("its next check-in will stay at that revision");
    expect(notifyPermissionHolders).not.toHaveBeenCalled();
  });
});

// ── rejectForRework ────────────────────────────────────────────────────────

describe("rejectForRework", () => {
  beforeEach(resetMockState);

  const rework = {
    decisionId: "dec-1",
    tenantId: "tenant-1",
    userId: "user-1",
    userFullName: "Alice",
    comment: "Add a chamfer to the mounting face",
  };

  it("refuses when the decision does not exist", async () => {
    tableResults["approval_decisions"] = { data: null, error: null };
    expect(await rejectForRework(rework)).toEqual({ error: "Decision not found" });
  });

  it("refuses a decision that is already decided", async () => {
    givenDecision({ status: "APPROVED" });
    expect(await rejectForRework(rework)).toEqual({ error: "Step already decided" });
    expect(updateCalls).toHaveLength(0);
  });

  it("refuses an actor outside the approval group", async () => {
    givenDecision({ member: false });
    expect(await rejectForRework(rework)).toEqual({ error: "Not in approval group" });
    expect(updateCalls).toHaveLength(0);
  });

  /**
   * Rework is not rejection: the request goes back to the requester and can be
   * resubmitted, so it must land in REWORK rather than the terminal REJECTED.
   */
  it("marks the decision and the request as REWORK, not REJECTED", async () => {
    givenDecision();
    expect(await rejectForRework(rework)).toEqual({ success: true });
    const seat = updateCalls.find(
      (c) => c.table === "approval_decisions" && c.filters.id === "dec-1"
    );
    expect(seat!.data).toMatchObject({
      status: "REWORK",
      deciderId: "user-1",
      comment: rework.comment,
    });
    expect(lastUpdate("approval_requests")!.data).toMatchObject({ status: "REWORK" });
  });

  /**
   * The other seats on the step used to stay PENDING while the request sat in
   * REWORK: shown to nobody, but chased by the reminder cron. Everyone's
   * "Approval Required" stayed unread too, not just the reviewer's.
   */
  it("closes the step's other seats and clears everyone's nag", async () => {
    givenDecision();
    await rejectForRework(rework);
    expect(lastUpdate("approval_decisions")).toMatchObject({
      data: { status: "NOT_NEEDED" },
      filters: { requestId: "req-1", status: ["PENDING"] },
    });
    expect(clearNotificationsByRef).toHaveBeenCalledWith({ tenantId: "tenant-1", refId: "req-1" });
    // Cleared before the requester is told, or that row would be cleared too.
    const clearOrder = (clearNotificationsByRef as ReturnType<typeof vi.fn>).mock
      .invocationCallOrder[0];
    const notifyOrder = (notify as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0];
    expect(clearOrder).toBeLessThan(notifyOrder);
  });

  it("tells the requester what to change, naming the reviewer", async () => {
    givenDecision();
    await rejectForRework(rework);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ["user-9"],
        title: "Rework Requested",
        message: expect.stringContaining("Add a chamfer"),
      })
    );
    expect((notify as ReturnType<typeof vi.fn>).mock.calls[0][0].message).toContain("Alice");
  });

  it("records the request in history", async () => {
    givenDecision();
    await rejectForRework(rework);
    const history = insertCalls.find(
      (c) =>
        c.table === "approval_history" &&
        (c.data as Record<string, unknown>).event === "REWORK_REQUESTED"
    );
    expect(history).toBeDefined();
  });
});

// ── resubmitAfterRework ────────────────────────────────────────────────────

describe("resubmitAfterRework", () => {
  beforeEach(resetMockState);

  const resubmit = {
    requestId: "req-1",
    tenantId: "tenant-1",
    userId: "user-1",
    userFullName: "Alice",
  };

  function givenRequest(overrides: Record<string, unknown> = {}) {
    tableResults["approval_requests"] = {
      data: {
        id: "req-1",
        tenantId: "tenant-1",
        requestedById: "user-1",
        status: "REWORK",
        title: "Release bracket.sldprt",
        ...overrides,
      },
      error: null,
    };
  }

  function givenDecisions(step1DeadlineHours: number | null = null) {
    tableResults["approval_decisions"] = {
      data: [
        {
          id: "dec-1",
          step: { stepOrder: 1, deadlineHours: step1DeadlineHours, groupId: "group-1" },
        },
        { id: "dec-2", step: { stepOrder: 2, deadlineHours: 12, groupId: "group-2" } },
      ],
      error: null,
    };
  }

  it("refuses when the request does not exist", async () => {
    tableResults["approval_requests"] = { data: null, error: null };
    expect(await resubmitAfterRework(resubmit)).toEqual({ error: "Request not found" });
  });

  it("refuses anyone but the requester", async () => {
    givenRequest({ requestedById: "user-2" });
    expect(await resubmitAfterRework(resubmit)).toEqual({
      error: "Only the requester can resubmit",
    });
  });

  it("refuses a request that is not in rework", async () => {
    givenRequest({ status: "PENDING" });
    expect(await resubmitAfterRework(resubmit)).toEqual({
      error: "Request must be in rework status",
    });
    expect(updateCalls).toHaveLength(0);
  });

  /**
   * Resubmitting rewinds the whole workflow: step 1 goes live again and every
   * later step returns to WAITING. Prior deciders and comments are cleared so
   * the second pass is a fresh review, not an amended first one.
   */
  it("rewinds step 1 to PENDING and later steps to WAITING", async () => {
    givenRequest();
    givenDecisions();
    expect(await resubmitAfterRework(resubmit)).toEqual({ success: true });

    const step1 = updateCalls.find(
      (c) => c.table === "approval_decisions" && c.filters.id === "dec-1"
    )!;
    const step2 = updateCalls.find(
      (c) => c.table === "approval_decisions" && c.filters.id === "dec-2"
    )!;
    expect(step1.data).toMatchObject({ status: "PENDING", deciderId: null, comment: null });
    expect(step2.data).toMatchObject({ status: "WAITING", deciderId: null, comment: null });
  });

  it("restarts the clock on step 1 only", async () => {
    givenRequest();
    givenDecisions(48);
    await resubmitAfterRework(resubmit);
    const step1 = updateCalls.find(
      (c) => c.table === "approval_decisions" && c.filters.id === "dec-1"
    )!;
    const step2 = updateCalls.find(
      (c) => c.table === "approval_decisions" && c.filters.id === "dec-2"
    )!;
    expect((step1.data as Record<string, unknown>).deadlineAt).toBeTruthy();
    // Step 2 has a deadline configured, but it is not on the clock yet.
    expect((step2.data as Record<string, unknown>).deadlineAt).toBeNull();
  });

  it("returns the request to PENDING at step 1 and clears its completion", async () => {
    givenRequest();
    givenDecisions();
    await resubmitAfterRework(resubmit);
    expect(lastUpdate("approval_requests")!.data).toMatchObject({
      status: "PENDING",
      currentStepOrder: 1,
      completedAt: null,
    });
  });

  it("re-notifies step 1's group and records the resubmission", async () => {
    givenRequest();
    givenDecisions();
    await resubmitAfterRework(resubmit);
    expect(notifyApprovalGroupMembers).toHaveBeenCalledWith(
      expect.objectContaining({ groupIds: ["group-1"], title: "Approval Re-Requested" })
    );
    const history = insertCalls.find(
      (c) =>
        c.table === "approval_history" &&
        (c.data as Record<string, unknown>).event === "RESUBMITTED"
    );
    expect(history).toBeDefined();
  });

  it("clears the requester's own rework notification", async () => {
    givenRequest();
    givenDecisions();
    await resubmitAfterRework(resubmit);
    expect(markNotificationsReadByRef).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      userId: "user-1",
      refId: "req-1",
    });
  });
});

// ── Recall and rework return an ECO to its author (AUD-003 CHG-1) ───────────

/**
 * Recalling or reworking an ECO's request used to leave the ECO in SUBMITTED
 * or IN_REVIEW with nothing pending. Its fields and items are read-only there,
 * so the author could not make the changes asked for — and a Manager could
 * approve it directly from the ECO page, so the multi-step workflow never ran.
 */
describe("recall and rework send an ECO back to DRAFT", () => {
  beforeEach(resetMockState);

  const recall = {
    requestId: "req-1",
    tenantId: "tenant-1",
    userId: "user-1",
    userFullName: "Alice",
  };

  function givenEcoRequest(status: "PENDING" | "REWORK", ecoStatus = "IN_REVIEW") {
    tableResults["approval_requests"] = {
      data: {
        id: "req-1",
        tenantId: "tenant-1",
        requestedById: "user-1",
        entityType: "eco",
        entityId: "eco-1",
        status,
      },
      error: null,
    };
    tableResults["ecos"] = { data: { ecoNumber: "ECO-0042", status: ecoStatus }, error: null };
  }

  it("moves a recalled ECO back to DRAFT, conditionally, and audits it", async () => {
    givenEcoRequest("PENDING", "IN_REVIEW");

    expect(await recallRequest(recall)).toEqual({ success: true });

    const move = lastUpdate("ecos")!;
    expect(move.data).toMatchObject({ status: "DRAFT" });
    expect(move.filters).toMatchObject({ id: "eco-1", tenantId: "tenant-1", status: "IN_REVIEW" });
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "eco.status_change",
        entityId: "eco-1",
        details: expect.objectContaining({
          from: "IN_REVIEW",
          to: "DRAFT",
          reason: "approval_request_recalled",
        }),
      })
    );
  });

  it("recalls a request that was sent back for rework", async () => {
    givenEcoRequest("REWORK", "SUBMITTED");
    expect(await recallRequest(recall)).toEqual({ success: true });
    expect(lastUpdate("approval_requests")!.filters).toMatchObject({ status: "REWORK" });
  });

  it("does not record a recall that lost its race with a decision", async () => {
    givenEcoRequest("PENDING");
    claimResult.current = (table) =>
      table === "approval_requests"
        ? { data: null, error: null }
        : { data: { id: "x" }, error: null };

    const result = await recallRequest(recall);

    expect(result).toEqual({ error: "The request was decided before it could be recalled" });
    expect(updateCalls.filter((c) => c.table === "ecos")).toHaveLength(0);
    expect(insertCalls.filter((c) => c.table === "approval_history")).toHaveLength(0);
  });

  it("leaves an ECO alone that has already moved on", async () => {
    givenEcoRequest("REWORK", "DRAFT");
    expect(await recallRequest(recall)).toEqual({ success: true });
    expect(updateCalls.filter((c) => c.table === "ecos")).toHaveLength(0);
  });

  it("reports, without undoing the recall, an ECO that could not be moved", async () => {
    givenEcoRequest("PENDING", "SUBMITTED");
    claimResult.current = (table) =>
      table === "ecos"
        ? { data: null, error: { message: "connection reset" } }
        : { data: { id: "req-1" }, error: null };

    const result = await recallRequest(recall);

    expect(result).toMatchObject({
      success: true,
      warning: expect.stringMatching(/ECO-0042.*Draft/),
    });
  });

  it("does not touch ECOs when a file request is recalled", async () => {
    tableResults["approval_requests"] = {
      data: {
        id: "req-1",
        requestedById: "user-1",
        entityType: "file",
        entityId: "f-1",
        status: "PENDING",
      },
      error: null,
    };
    await recallRequest(recall);
    expect(updateCalls.filter((c) => c.table === "ecos")).toHaveLength(0);
  });

  it("sends a reworked ECO back to DRAFT and points its author at the ECO", async () => {
    givenDecision({ request: { entityType: "eco", entityId: "eco-1" } });
    tableResults["ecos"] = { data: { ecoNumber: "ECO-0042", status: "SUBMITTED" }, error: null };

    const result = await rejectForRework({
      decisionId: "dec-1",
      tenantId: "tenant-1",
      userId: "user-1",
      userFullName: "Alice",
      comment: "Add the drawing revision",
    });

    expect(result).toEqual({ success: true });
    expect(lastUpdate("ecos")!.data).toMatchObject({ status: "DRAFT" });
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ details: expect.objectContaining({ reason: "rework_requested" }) })
    );
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        link: "/ecos/eco-1",
        message: expect.stringContaining("back in Draft"),
      })
    );
  });

  it("refuses to resubmit an ECO request from the Approvals page", async () => {
    tableResults["approval_requests"] = {
      data: {
        id: "req-1",
        requestedById: "user-1",
        status: "REWORK",
        entityType: "eco",
        entityId: "eco-1",
      },
      error: null,
    };

    const result = await resubmitAfterRework(recall);

    expect(result.error).toMatch(/resubmitted from the ECO itself/);
    expect(updateCalls).toHaveLength(0);
  });
});

/**
 * Submitting a reworked ECO starts a fresh request. The old one used to stay
 * in REWORK with a Resubmit button that would put a second request for the
 * same ECO into PENDING beside the new one.
 */
describe("startWorkflow closes the rework requests a new request replaces", () => {
  beforeEach(resetMockState);

  const ecoParams = {
    ...baseParams,
    type: "ECO",
    entityType: "eco",
    entityId: "eco-1",
    transitionId: undefined,
    title: "ECO ECO-0042: Bracket change",
  };

  function oneStepWorkflow() {
    tableResults["approval_workflow_steps"] = {
      data: [
        {
          id: "step-1",
          groupId: "group-1",
          stepOrder: 1,
          approvalMode: "ANY",
          signatureLabel: "Approval",
          deadlineHours: null,
          group: { id: "group-1", name: "Engineering" },
        },
      ],
      error: null,
    };
  }

  it("marks the old rework request RECALLED once the new request exists", async () => {
    oneStepWorkflow();
    tableResults["approval_requests"] = (filters) =>
      filters.status === "REWORK"
        ? { data: [{ id: "req-old" }], error: null }
        : { data: null, error: null };

    const result = await startWorkflow(ecoParams);

    expect(result.success).toBe(true);
    const closed = updateCalls.find(
      (c) => c.table === "approval_requests" && c.filters.id === "req-old"
    )!;
    expect(closed.data).toMatchObject({ status: "RECALLED" });
    expect(closed.filters).toMatchObject({ status: "REWORK" });
    expect(
      insertCalls.find(
        (c) =>
          c.table === "approval_history" &&
          (c.data as Record<string, unknown>).requestId === "req-old" &&
          (c.data as Record<string, unknown>).event === "SUPERSEDED"
      )
    ).toBeDefined();
  });

  it("leaves the rework request alone when the new request fails to start", async () => {
    tableResults["approval_workflow_steps"] = { data: [], error: null };
    tableResults["approval_requests"] = (filters) =>
      filters.status === "REWORK"
        ? { data: [{ id: "req-old" }], error: null }
        : { data: null, error: null };

    const result = await startWorkflow(ecoParams);

    expect(result.success).toBe(false);
    expect(updateCalls.filter((c) => c.table === "approval_requests")).toHaveLength(0);
  });
});

// ── getRequestTimeline ─────────────────────────────────────────────────────

describe("getRequestTimeline", () => {
  beforeEach(resetMockState);

  it("returns the history rows for a request", async () => {
    tableResults["approval_history"] = {
      data: [{ id: "h-1", event: "CREATED", user: { fullName: "Alice" } }],
      error: null,
    };
    const rows = await getRequestTimeline("req-1");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ event: "CREATED" });
  });

  it("returns an empty array rather than null when there is no history", async () => {
    tableResults["approval_history"] = { data: null, error: null };
    expect(await getRequestTimeline("req-1")).toEqual([]);
  });
});

// ── Self-approval ──────────────────────────────────────────────────────────
//
// Permitted by default; a tenant admin can turn it off. See
// docs/decisions/self-approval.md. The setting lives on the tenant row, so the
// mock has to serve `tenants` for these.

describe("self-approval", () => {
  beforeEach(resetMockState);

  /** requestedById is user-9 by default, so user-9 deciding is self-approval. */
  const selfApprove = { ...approve, userId: "user-9" };

  function givenSetting(blockSelfApproval: boolean) {
    tableResults["tenants"] = { data: { settings: { blockSelfApproval } }, error: null };
  }

  it("is permitted by default, with no setting stored at all", async () => {
    givenDecision();
    tableResults["tenants"] = { data: { settings: {} }, error: null };
    expect(await processDecision(selfApprove)).toMatchObject({ success: true });
  });

  it("is permitted when the tenant row has no settings object", async () => {
    givenDecision();
    tableResults["tenants"] = { data: { settings: null }, error: null };
    expect(await processDecision(selfApprove)).toMatchObject({ success: true });
  });

  it("is permitted when the setting is explicitly off", async () => {
    givenDecision();
    givenSetting(false);
    expect(await processDecision(selfApprove)).toMatchObject({ success: true });
  });

  it("is refused when the tenant has turned it on", async () => {
    givenDecision();
    givenSetting(true);
    const result = await processDecision(selfApprove);
    expect(result.error).toMatch(/raised this request/i);
    // The message has to name the setting, or a user who holds the permission
    // and sits in the group reads the refusal as a bug.
    expect(result.error).toMatch(/Block self-approval/);
  });

  /**
   * The refusal must land before the compare-and-swap. A refused attempt that
   * had already claimed the row would burn a seat on an ALL step and leave the
   * request one approval short forever.
   */
  it("does not consume a seat when refused", async () => {
    givenDecision();
    givenSetting(true);
    await processDecision(selfApprove);
    expect(updateCalls).toHaveLength(0);
  });

  it("never blocks somebody approving another person's request", async () => {
    givenDecision();
    givenSetting(true);
    // approve is user-1; the request was raised by user-9.
    expect(await processDecision(approve)).toMatchObject({ success: true });
  });

  /**
   * Membership is the more fundamental refusal, so it wins. Otherwise someone
   * outside the group would be told about a policy setting rather than that
   * they are not an approver.
   */
  it("reports non-membership ahead of self-approval", async () => {
    givenDecision({ member: false });
    givenSetting(true);
    expect(await processDecision(selfApprove)).toEqual({
      error: "You are not a member of this approval group",
    });
  });

  it("blocks rework on your own request too", async () => {
    givenDecision();
    givenSetting(true);
    const result = await rejectForRework({
      decisionId: "dec-1",
      tenantId: "tenant-1",
      userId: "user-9",
      userFullName: "Author",
      comment: "changing my mind",
    });
    expect(result.error).toMatch(/raised this request/i);
    expect(updateCalls).toHaveLength(0);
  });

  it("allows rework on somebody else's request", async () => {
    givenDecision();
    givenSetting(true);
    const result = await rejectForRework({
      decisionId: "dec-1",
      tenantId: "tenant-1",
      userId: "user-1",
      userFullName: "Alice",
      comment: "add a chamfer",
    });
    expect(result).toEqual({ success: true });
  });

  /**
   * Fails open, deliberately. This is a process preference, not a security
   * control — the permission, the group membership and the one-vote
   * compare-and-swap are all enforced separately and are unaffected by it. A
   * database blip should not stop a legitimate approver working.
   */
  it("permits self-approval when the settings read fails", async () => {
    givenDecision();
    tableResults["tenants"] = { data: null, error: { message: "timeout" } };
    expect(await processDecision(selfApprove)).toMatchObject({ success: true });
  });
});
