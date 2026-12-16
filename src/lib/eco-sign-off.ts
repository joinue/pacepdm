import type { ScopedDb } from "@/lib/tenant-db";
import { findEcoApprovalWorkflow } from "@/lib/approval-engine";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { ECO_STATUSES_AWAITING_APPROVAL } from "@/lib/status-flows";

/**
 * Who signed off an ECO that no workflow governs, and who can.
 *
 * A workspace with no approval workflow assigned to ECOs decides them on the
 * ECO itself: someone holding "Approve ECOs" presses Approve. That path left
 * nothing behind. The Approval tab said "No approval request" before and
 * after, the Approvals page stayed "All caught up", and approvers heard about
 * an ECO when it was created, not when it was ready to decide.
 *
 * **The record is the audit log.** Every direct decision already writes an
 * `eco.status_change` row: who, when, and now the comment they gave. This
 * reads those rows, so an ECO approved years ago shows its approver exactly
 * as one approved today does, and nothing is stored twice. A workflow's
 * decisions never write that action (they are `approval.*` rows and live on
 * the approval request), so the two cannot be confused.
 *
 * Self-approval stays allowed (docs/decisions/self-approval.md). The record
 * says when the approver is also the author; it does not refuse.
 */

export interface EcoDirectDecision {
  id: string;
  status: "APPROVED" | "REJECTED";
  /** Who decided. Null for someone since removed from the workspace. */
  by: string | null;
  /** The person who decided is the person who raised the ECO. */
  byAuthor: boolean;
  at: string;
  comment: string | null;
}

export interface EcoSignOff {
  /**
   * The workflow ECO approvals go through, when one is assigned. With one,
   * the ECO cannot be approved directly and the request is the record.
   */
  workflow: { name: string } | null;
  /** Decisions made directly on the ECO, newest first. */
  decisions: EcoDirectDecision[];
  /** The people who can approve an ECO directly: holders of "Approve ECOs". */
  approvers: { id: string; name: string }[];
}

/** More than any ECO has, and a bound for the read. */
const MAX_DECISIONS = 20;
const MAX_APPROVERS = 50;

type AuditDecisionRow = {
  id: string;
  userId: string | null;
  details: { to?: string; comment?: string | null } | null;
  createdAt: string;
};

/** The active members whose role holds `permission`. Found by permission, never by role name. */
export async function membersHolding(
  db: ScopedDb,
  permission: string
): Promise<{ id: string; name: string }[]> {
  const { data: roles, error: rolesError } = await db
    .from("roles")
    .select("id, permissions")
    .limit(200);
  if (rolesError) throw new Error(`Could not read roles: ${rolesError.message}`);
  const roleIds = ((roles ?? []) as { id: string; permissions: string[] | null }[])
    .filter((role) => hasPermission(role.permissions ?? [], permission))
    .map((role) => role.id);
  if (roleIds.length === 0) return [];

  const { data: members, error } = await db
    .from("tenant_users")
    .select("id, fullName, email")
    .eq("isActive", true)
    .in("roleId", roleIds)
    .order("fullName")
    .limit(MAX_APPROVERS);
  if (error) throw new Error(`Could not read members: ${error.message}`);
  return ((members ?? []) as { id: string; fullName: string | null; email: string | null }[]).map(
    (m) => ({ id: m.id, name: m.fullName || m.email || "Someone" })
  );
}

/** What the Approval tab shows for an ECO with no workflow request behind it. */
export async function loadEcoSignOff(
  db: ScopedDb,
  eco: { id: string; createdById: string | null }
): Promise<EcoSignOff> {
  const [workflow, audit, approvers] = await Promise.all([
    findEcoApprovalWorkflow(db.tenantId),
    db
      .from("audit_logs")
      .select("id, userId, details, createdAt")
      .eq("entityType", "eco")
      .eq("entityId", eco.id)
      .eq("action", "eco.status_change")
      .in("details->>to", ["APPROVED", "REJECTED"])
      .order("createdAt", { ascending: false })
      .limit(MAX_DECISIONS),
    membersHolding(db, PERMISSIONS.ECO_APPROVE),
  ]);
  if (audit.error) throw new Error(`Could not read the ECO's decisions: ${audit.error.message}`);

  const rows = (audit.data ?? []) as AuditDecisionRow[];
  const names = new Map(approvers.map((a) => [a.id, a.name]));
  // Someone who decided and has since lost the permission, or left.
  const unknown = [...new Set(rows.map((r) => r.userId).filter((id): id is string => !!id))].filter(
    (id) => !names.has(id)
  );
  if (unknown.length > 0) {
    const { data: people } = await db
      .from("tenant_users")
      .select("id, fullName, email")
      .in("id", unknown)
      .limit(unknown.length);
    for (const p of (people ?? []) as {
      id: string;
      fullName: string | null;
      email: string | null;
    }[]) {
      names.set(p.id, p.fullName || p.email || "Someone");
    }
  }

  return {
    workflow: workflow ? { name: workflow.name } : null,
    decisions: rows.map((row) => ({
      id: row.id,
      status: row.details?.to === "REJECTED" ? "REJECTED" : "APPROVED",
      by: row.userId ? (names.get(row.userId) ?? null) : null,
      byAuthor: !!row.userId && row.userId === eco.createdById,
      at: row.createdAt,
      comment: typeof row.details?.comment === "string" ? row.details.comment : null,
    })),
    approvers,
  };
}

export interface EcoAwaitingDecision {
  id: string;
  ecoNumber: string;
  title: string;
  status: string;
  priority: string | null;
  updatedAt: string;
  createdBy: { fullName: string | null } | null;
}

/**
 * Does the caller decide ECOs directly? Only someone holding "Approve ECOs",
 * and only while no workflow governs ECO approval: with one, the ECOs waiting
 * on them are approval requests and already in their inbox.
 */
async function decidesEcosDirectly(db: ScopedDb, permissions: string[]): Promise<boolean> {
  if (!hasPermission(permissions, PERMISSIONS.ECO_APPROVE)) return false;
  return (await findEcoApprovalWorkflow(db.tenantId)) === null;
}

/**
 * ECOs waiting for a direct decision the caller can make: submitted or in
 * review, in a workspace with no ECO workflow. This is what puts them under
 * "Needs My Review".
 */
export async function ecosAwaitingDirectDecision(
  db: ScopedDb,
  permissions: string[]
): Promise<EcoAwaitingDecision[]> {
  if (!(await decidesEcosDirectly(db, permissions))) return [];
  const { data, error } = await db
    .from("ecos")
    .select(
      "id, ecoNumber, title, status, priority, updatedAt, createdBy:tenant_users!ecos_createdById_fkey(fullName)"
    )
    .is("deletedAt", null)
    .in("status", [...ECO_STATUSES_AWAITING_APPROVAL])
    .order("updatedAt", { ascending: true })
    .limit(100);
  if (error) throw new Error(`Could not read ECOs awaiting a decision: ${error.message}`);
  return (data ?? []) as unknown as EcoAwaitingDecision[];
}

/** The same question as a number, for the sidebar badge. Never fetches the rows. */
export async function countEcosAwaitingDirectDecision(
  db: ScopedDb,
  permissions: string[]
): Promise<number> {
  if (!(await decidesEcosDirectly(db, permissions))) return 0;
  const { count, error } = await db
    .from("ecos")
    .select("id", { count: "exact", head: true })
    .is("deletedAt", null)
    .in("status", [...ECO_STATUSES_AWAITING_APPROVAL]);
  if (error) throw new Error(`Could not count ECOs awaiting a decision: ${error.message}`);
  return count ?? 0;
}
