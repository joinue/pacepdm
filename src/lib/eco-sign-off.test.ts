import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ScopedDb } from "./tenant-db";

/**
 * An ECO decided without a workflow left no record a person could read, and
 * nobody was shown it was waiting. This reads the decision back out of the
 * audit log, and lists the ECOs that are waiting on someone who can decide.
 */

const engine = vi.hoisted(() => ({ findEcoApprovalWorkflow: vi.fn() }));
vi.mock("@/lib/approval-engine", () => engine);

import {
  countEcosAwaitingDirectDecision,
  ecosAwaitingDirectDecision,
  loadEcoSignOff,
  membersHolding,
} from "./eco-sign-off";

type Row = Record<string, unknown>;
interface Query {
  table: string;
  eq: Record<string, unknown>;
  in: Record<string, unknown[]>;
  head: boolean;
}

function makeDb(tables: Record<string, Row[]>) {
  const queries: Query[] = [];
  function from(table: string) {
    const q: Query = { table, eq: {}, in: {}, head: false };
    queries.push(q);
    const rows = () => {
      let out = [...(tables[table] ?? [])];
      for (const [col, val] of Object.entries(q.eq)) out = out.filter((r) => r[col] === val);
      for (const [col, vals] of Object.entries(q.in)) {
        // `details->>to` reads a key of the jsonb column.
        const read = (r: Row) =>
          col.includes("->>")
            ? (r[col.split("->>")[0]] as Row | null)?.[col.split("->>")[1]]
            : r[col];
        out = out.filter((r) => vals.includes(read(r)));
      }
      return out;
    };
    const chain: Record<string, (...args: never[]) => unknown> = {
      select: (_cols: string, opts?: { head?: boolean }) => ((q.head = !!opts?.head), chain),
      order: () => chain,
      limit: () => chain,
      is: () => chain,
      eq: (col: string, val: unknown) => ((q.eq[col] = val), chain),
      in: (col: string, vals: unknown[]) => ((q.in[col] = vals), chain),
      then: (resolve: (v: unknown) => unknown) =>
        resolve(
          q.head ? { data: null, count: rows().length, error: null } : { data: rows(), error: null }
        ),
    };
    return chain;
  }
  return { db: { from, tenantId: "tenant-1" } as unknown as ScopedDb, queries };
}

const roles = [
  { id: "r-admin", permissions: ["*"] },
  { id: "r-manager", permissions: ["eco.edit", "eco.approve"] },
  { id: "r-engineer", permissions: ["eco.create", "eco.edit"] },
];
const people = [
  { id: "u-ana", fullName: "Ana Ruiz", email: "ana@x.test", roleId: "r-admin", isActive: true },
  { id: "u-ben", fullName: "Ben Okafor", email: "ben@x.test", roleId: "r-manager", isActive: true },
  { id: "u-cy", fullName: "Cy Engineer", email: "cy@x.test", roleId: "r-engineer", isActive: true },
  { id: "u-old", fullName: "Dee Left", email: "dee@x.test", roleId: "r-manager", isActive: false },
];

beforeEach(() => {
  vi.clearAllMocks();
  engine.findEcoApprovalWorkflow.mockResolvedValue(null);
});

describe("membersHolding", () => {
  it("finds people by what their role may do, not by its name, and only active ones", async () => {
    const { db } = makeDb({ roles, tenant_users: people });
    const holders = await membersHolding(db, "eco.approve");
    expect(holders.map((h) => h.name).sort()).toEqual(["Ana Ruiz", "Ben Okafor"]);
  });
});

describe("loadEcoSignOff", () => {
  const audit = (id: string, userId: string, details: Row, createdAt: string) => ({
    id,
    entityType: "eco",
    entityId: "eco-1",
    action: "eco.status_change",
    userId,
    details,
    createdAt,
  });
  const eco = { id: "eco-1", createdById: "u-cy" };

  it("reads who approved, when and their comment out of the audit log", async () => {
    const { db } = makeDb({
      roles,
      tenant_users: people,
      audit_logs: [
        audit(
          "a3",
          "u-ben",
          { from: "IN_REVIEW", to: "APPROVED", comment: "Checked the stack-up" },
          "2026-12-16T16:34:15"
        ),
        audit("a2", "u-cy", { from: "SUBMITTED", to: "IN_REVIEW" }, "2026-12-16T16:34:00"),
        audit("a1", "u-cy", { from: "DRAFT", to: "SUBMITTED" }, "2026-12-16T16:33:12"),
      ],
    });

    const signOff = await loadEcoSignOff(db, eco);

    expect(signOff.decisions).toEqual([
      {
        id: "a3",
        status: "APPROVED",
        by: "Ben Okafor",
        byAuthor: false,
        at: "2026-12-16T16:34:15",
        comment: "Checked the stack-up",
      },
    ]);
    expect(signOff.workflow).toBeNull();
    expect(signOff.approvers.map((a) => a.name).sort()).toEqual(["Ana Ruiz", "Ben Okafor"]);
  });

  /** Recorded, not refused: docs/decisions/self-approval.md. */
  it("says when the approver is the person who raised the ECO", async () => {
    const { db } = makeDb({
      roles,
      tenant_users: people,
      audit_logs: [audit("a1", "u-ben", { to: "APPROVED" }, "2026-12-16T16:34:15")],
    });
    const signOff = await loadEcoSignOff(db, { id: "eco-1", createdById: "u-ben" });
    expect(signOff.decisions[0]).toMatchObject({ by: "Ben Okafor", byAuthor: true, comment: null });
  });

  it("shows a decision made before comments existed, and one by someone since deactivated", async () => {
    const { db } = makeDb({
      roles,
      tenant_users: people,
      audit_logs: [
        audit("a1", "u-old", { from: "IN_REVIEW", to: "REJECTED" }, "2026-01-05T10:00:00"),
      ],
    });
    const signOff = await loadEcoSignOff(db, eco);
    expect(signOff.decisions).toEqual([
      expect.objectContaining({ status: "REJECTED", by: "Dee Left", comment: null }),
    ]);
  });

  it("names the workflow when one governs ECO approval", async () => {
    engine.findEcoApprovalWorkflow.mockResolvedValue({ id: "wf-1", name: "Standard ECO Approval" });
    const { db } = makeDb({ roles, tenant_users: people, audit_logs: [] });
    const signOff = await loadEcoSignOff(db, eco);
    expect(signOff.workflow).toEqual({ name: "Standard ECO Approval" });
    expect(signOff.decisions).toEqual([]);
  });
});

describe("ECOs waiting for a direct decision", () => {
  const ecos = [
    { id: "e1", ecoNumber: "ECO-0001", status: "SUBMITTED" },
    { id: "e2", ecoNumber: "ECO-0002", status: "IN_REVIEW" },
    { id: "e3", ecoNumber: "ECO-0003", status: "DRAFT" },
    { id: "e4", ecoNumber: "ECO-0004", status: "APPROVED" },
  ];

  it("lists the submitted and in-review ECOs for someone who can approve", async () => {
    const { db } = makeDb({ ecos });
    const waiting = await ecosAwaitingDirectDecision(db, ["eco.approve"]);
    expect(waiting.map((e) => e.ecoNumber)).toEqual(["ECO-0001", "ECO-0002"]);
    expect(await countEcosAwaitingDirectDecision(db, ["eco.approve"])).toBe(2);
  });

  it("is empty for someone who cannot approve, without reading any ECO", async () => {
    const { db, queries } = makeDb({ ecos });
    expect(await ecosAwaitingDirectDecision(db, ["eco.edit"])).toEqual([]);
    expect(await countEcosAwaitingDirectDecision(db, ["eco.edit"])).toBe(0);
    expect(queries).toHaveLength(0);
  });

  /** With a workflow those ECOs are approval requests, already in the inbox. */
  it("is empty while a workflow governs ECO approval, so nothing is counted twice", async () => {
    engine.findEcoApprovalWorkflow.mockResolvedValue({ id: "wf-1", name: "Standard ECO Approval" });
    const { db } = makeDb({ ecos });
    expect(await ecosAwaitingDirectDecision(db, ["*"])).toEqual([]);
    expect(await countEcosAwaitingDirectDecision(db, ["*"])).toBe(0);
  });

  it("counts with a head query, never by fetching the rows", async () => {
    const { db, queries } = makeDb({ ecos });
    await countEcosAwaitingDirectDecision(db, ["eco.approve"]);
    expect(queries.find((q) => q.table === "ecos")!.head).toBe(true);
  });
});
