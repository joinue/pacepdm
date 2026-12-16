import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * Recording a decision. The approval engine decides who may decide what; the
 * route's own rules are about the request: rework needs a reason, a decision
 * needs a status, and an engine refusal reaches the person as a 400 in the
 * engine's words.
 */

const engine = vi.hoisted(() => ({
  processDecision: vi.fn(),
  rejectForRework: vi.fn(),
}));
const user = vi.hoisted(() => ({ current: null as unknown }));

vi.mock("@/lib/db", () => ({ getServiceClient: () => ({ from: () => ({}) }) }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(user.current) }));
vi.mock("@/lib/approval-engine", () => engine);
vi.mock("@/lib/mentions", () => ({ processMentions: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({ sideEffect: vi.fn().mockResolvedValue(undefined) }));

import { PUT } from "./route";

const DECISION = "11111111-1111-4111-8111-111111111111";
const put = (body: unknown) =>
  PUT(
    new NextRequest(`http://localhost/api/approvals/${DECISION}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ decisionId: DECISION }) }
  );

beforeEach(() => {
  vi.clearAllMocks();
  user.current = {
    id: "u1",
    tenantId: "t1",
    fullName: null,
    email: "a@b.co",
    role: { permissions: [] },
  };
  engine.processDecision.mockResolvedValue({ success: true, requestStatus: "APPROVED" });
  engine.rejectForRework.mockResolvedValue({ success: true });
});

describe("PUT /api/approvals/[decisionId]", () => {
  it("records an approval through the engine, as the caller", async () => {
    const res = await put({ status: "APPROVED", comment: "ok" });
    expect(res.status).toBe(200);
    expect(engine.processDecision).toHaveBeenCalledWith(
      expect.objectContaining({
        decisionId: DECISION,
        tenantId: "t1",
        userId: "u1",
        status: "APPROVED",
      })
    );
  });

  it("names a caller with no full name by their email", async () => {
    await put({ status: "APPROVED" });
    expect(engine.processDecision).toHaveBeenCalledWith(
      expect.objectContaining({ userFullName: "a@b.co" })
    );
  });

  it("refuses rework without a reason", async () => {
    const res = await put({ rework: true, comment: "  " });
    expect(res.status).toBe(400);
    expect(engine.rejectForRework).not.toHaveBeenCalled();
  });

  it("refuses a decision with no status", async () => {
    expect((await put({ comment: "hm" })).status).toBe(400);
  });

  it("passes the engine's refusal on as a 400 in its own words", async () => {
    engine.processDecision.mockResolvedValue({ error: "You are not an approver on this step" });
    const res = await put({ status: "REJECTED" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("You are not an approver on this step");
  });

  it("is a 401 without a session", async () => {
    user.current = null;
    expect((await put({ status: "APPROVED" })).status).toBe(401);
  });
});
