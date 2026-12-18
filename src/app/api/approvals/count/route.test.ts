import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * The count has to agree with `/api/approvals` or the badge lies. The cases
 * that matter are the two filters that are easy to drop: membership scoping
 * (a user with no groups counts nothing) and the parent-request check (a
 * PENDING decision under a non-PENDING request must not count).
 *
 * The mock records the filters applied rather than returning a fixed number,
 * so a route that forgot one of them fails here.
 *
 * It counts requests, not seats: an ALL or MAJORITY step holds one seat per
 * group member, and a step the caller has voted on keeps its other seats
 * open (lib/approval-inbox.ts).
 */
const { tableResults, selectCalls, filterCalls, mockFrom } = vi.hoisted(() => {
  type QueryResult = { data?: unknown; count?: number | null; error: unknown };
  type Handler = QueryResult | ((filters: Record<string, unknown>) => QueryResult);

  const tableResults: Record<string, Handler> = {};
  const selectCalls: Array<{ table: string; columns: string; options: unknown }> = [];
  const filterCalls: Array<{ table: string; method: string; args: unknown[] }> = [];

  function makeChain(table: string) {
    const filters: Record<string, unknown> = {};
    const chain: Record<string, (...args: unknown[]) => unknown> = {};
    let rangeFrom = 0;

    const resolvable = (): QueryResult => {
      const handler = tableResults[table];
      const result =
        typeof handler === "function"
          ? handler(filters)
          : (handler ?? { data: null, count: null, error: null });
      // Paged reads stop on an empty page.
      return rangeFrom > 0 ? { ...result, data: [] } : result;
    };

    chain.range = (from: unknown) => {
      rangeFrom = from as number;
      return chain;
    };

    chain.select = (...args: unknown[]) => {
      selectCalls.push({ table, columns: String(args[0] ?? ""), options: args[1] });
      return chain;
    };

    for (const m of ["eq", "in", "neq", "is", "order", "limit"] as const) {
      chain[m] = (...args: unknown[]) => {
        filterCalls.push({ table, method: m, args });
        if (args.length === 2) filters[args[0] as string] = args[1];
        return chain;
      };
    }

    chain.single = () => resolvable();
    chain.maybeSingle = () => resolvable();
    chain.then = ((resolve: (v: unknown) => void) => resolve(resolvable())) as unknown as (
      ...args: unknown[]
    ) => unknown;

    return chain;
  }

  return {
    tableResults,
    selectCalls,
    filterCalls,
    mockFrom: (table: string) => makeChain(table),
  };
});

const mockTenantUser = vi.hoisted(() => ({
  current: null as {
    id: string;
    tenantId: string;
    role: { permissions: string[] };
  } | null,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => ({ from: mockFrom }) }));
vi.mock("@/lib/auth", () => ({
  getApiTenantUser: () => Promise.resolve(mockTenantUser.current),
}));

// No ECO approval workflow unless a test says so: ECOs are then decided
// directly, and the ones waiting are part of the count.
const engine = vi.hoisted(() => ({ findEcoApprovalWorkflow: vi.fn() }));
vi.mock("@/lib/approval-engine", () => engine);

import { GET } from "./route";

const reviewer = {
  id: "user-1",
  tenantId: "tenant-1",
  role: { permissions: [] },
};

function makeRequest(): NextRequest {
  return new NextRequest("http://localhost/api/approvals/count");
}

const ctx = { params: Promise.resolve({}) };

/** An open seat on step `stepId` of request `requestId`. */
const seat = (requestId: string, stepId: string) => ({
  stepId,
  request: { id: requestId, status: "PENDING" },
});

/**
 * The open seats in the caller's groups, and the steps (request, step) the
 * caller has already voted on. The route reads `approval_decisions` twice,
 * told apart here by the filter each applies.
 */
function givenSeats(seats: unknown[], decided: Array<[string, string]> = []) {
  tableResults["approval_decisions"] = (filters) =>
    "deciderId" in filters
      ? { data: decided.map(([requestId, stepId]) => ({ requestId, stepId })), error: null }
      : { data: seats, error: null };
}

beforeEach(() => {
  vi.clearAllMocks();
  selectCalls.length = 0;
  filterCalls.length = 0;
  for (const k of Object.keys(tableResults)) delete tableResults[k];
  mockTenantUser.current = reviewer;
  engine.findEcoApprovalWorkflow.mockResolvedValue(null);
});

describe("GET /api/approvals/count", () => {
  it("401s without a session", async () => {
    mockTenantUser.current = null;

    const res = await GET(makeRequest(), ctx);

    expect(res.status).toBe(401);
  });

  it("returns zero without querying decisions when the user is in no groups", async () => {
    tableResults["approval_group_members"] = { data: [], error: null };

    const res = await GET(makeRequest(), ctx);

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ count: 0 });
    expect(selectCalls.some((c) => c.table === "approval_decisions")).toBe(false);
  });

  it("counts only the caller's groups", async () => {
    tableResults["approval_group_members"] = {
      data: [{ groupId: "g1" }, { groupId: "g2" }],
      error: null,
    };
    givenSeats([seat("r1", "s1"), seat("r2", "s1"), seat("r3", "s1")]);

    const res = await GET(makeRequest(), ctx);

    await expect(res.json()).resolves.toEqual({ count: 3 });

    const groupFilter = filterCalls.find(
      (c) => c.table === "approval_decisions" && c.method === "in" && c.args[0] === "groupId"
    );
    expect(groupFilter?.args).toEqual(["groupId", ["g1", "g2"]]);
  });

  it("counts one request once, however many seats its step holds", async () => {
    tableResults["approval_group_members"] = { data: [{ groupId: "g1" }], error: null };
    givenSeats([seat("r1", "s1"), seat("r1", "s1"), seat("r1", "s1"), seat("r2", "s1")]);

    await expect((await GET(makeRequest(), ctx)).json()).resolves.toEqual({ count: 2 });
  });

  it("does not count a step the caller has already voted on", async () => {
    tableResults["approval_group_members"] = { data: [{ groupId: "g1" }], error: null };
    // r1's step has two seats left open after the caller approved the third.
    givenSeats([seat("r1", "s1"), seat("r1", "s1"), seat("r2", "s1")], [["r1", "s1"]]);

    await expect((await GET(makeRequest(), ctx)).json()).resolves.toEqual({ count: 1 });
    const decided = filterCalls.find(
      (c) => c.table === "approval_decisions" && c.method === "eq" && c.args[0] === "deciderId"
    );
    expect(decided?.args).toEqual(["deciderId", "user-1"]);
  });

  it("still counts a later step for someone who voted on an earlier one", async () => {
    tableResults["approval_group_members"] = { data: [{ groupId: "g1" }], error: null };
    givenSeats([seat("r1", "s2")], [["r1", "s1"]]);

    await expect((await GET(makeRequest(), ctx)).json()).resolves.toEqual({ count: 1 });
  });

  it("excludes decisions whose parent request is no longer pending", async () => {
    tableResults["approval_group_members"] = { data: [{ groupId: "g1" }], error: null };
    givenSeats([]);

    await GET(makeRequest(), ctx);

    const decisionFilters = filterCalls.filter((c) => c.table === "approval_decisions");
    // The decision itself must be pending...
    expect(decisionFilters).toContainEqual(
      expect.objectContaining({ method: "eq", args: ["status", "PENDING"] })
    );
    // ...and so must the request it hangs off, via the inner join.
    expect(decisionFilters).toContainEqual(
      expect.objectContaining({ method: "eq", args: ["request.status", "PENDING"] })
    );
    const call = selectCalls.find((c) => c.table === "approval_decisions");
    expect(call?.columns).toContain("!inner");
  });

  it("surfaces a database error rather than reporting zero", async () => {
    tableResults["approval_group_members"] = { data: [{ groupId: "g1" }], error: null };
    tableResults["approval_decisions"] = { data: null, error: { message: "boom" } };

    const res = await GET(makeRequest(), ctx);

    expect(res.status).toBe(500);
  });
});

/**
 * A workspace with no workflow on ECOs has no approval request for them, so
 * the badge said nothing was waiting while an ECO sat in Submitted.
 */
describe("GET /api/approvals/count — ECOs decided directly", () => {
  const approver = { ...reviewer, role: { permissions: ["eco.approve"] } };

  it("adds the ECOs waiting on someone who can approve them", async () => {
    mockTenantUser.current = approver;
    tableResults["approval_group_members"] = { data: [{ groupId: "g1" }], error: null };
    givenSeats([seat("r1", "s1")]);
    tableResults["ecos"] = { count: 2, error: null };

    const res = await GET(makeRequest(), ctx);

    await expect(res.json()).resolves.toEqual({ count: 3 });
    // Still a count: a head-only read of ECOs, never the rows.
    const ecoSelect = selectCalls.find((c) => c.table === "ecos");
    expect(ecoSelect?.options).toEqual({ count: "exact", head: true });
  });

  it("counts them for an approver who is in no approval group", async () => {
    mockTenantUser.current = approver;
    tableResults["approval_group_members"] = { data: [], error: null };
    tableResults["ecos"] = { count: 2, error: null };
    await expect((await GET(makeRequest(), ctx)).json()).resolves.toEqual({ count: 2 });
  });

  it("does not read ECOs for someone who cannot approve them", async () => {
    tableResults["approval_group_members"] = { data: [], error: null };
    tableResults["ecos"] = { count: 2, error: null };
    await expect((await GET(makeRequest(), ctx)).json()).resolves.toEqual({ count: 0 });
    expect(selectCalls.some((c) => c.table === "ecos")).toBe(false);
  });

  it("does not count them twice when a workflow routes ECOs through approval requests", async () => {
    mockTenantUser.current = approver;
    engine.findEcoApprovalWorkflow.mockResolvedValue({ id: "wf-1", name: "Standard ECO Approval" });
    tableResults["approval_group_members"] = { data: [{ groupId: "g1" }], error: null };
    givenSeats([seat("r1", "s1")]);
    tableResults["ecos"] = { count: 2, error: null };
    await expect((await GET(makeRequest(), ctx)).json()).resolves.toEqual({ count: 1 });
  });
});
