import { withTenant } from "@/lib/api-route";
import { selectAllIn } from "@/lib/paged-query";
import { loadApprovalSubjects, withSubject, type SubjectRef } from "@/lib/approval-subject";
import { openSeatsFor } from "@/lib/approval-inbox";

/**
 * Pending approvals assigned to the current user.
 *
 * Scoping here runs through group membership rather than a tenantId column:
 * a user only belongs to groups in their own tenant, so the `groupIds` derived
 * below cannot reach another tenant's decisions. Both tables are child tables
 * with no tenantId of their own.
 *
 * Each request carries its `subject`: the file or ECO it is about, as a link,
 * with the revision and version under review (lib/approval-subject.ts). The
 * card used to be a title and three buttons, with nothing to open.
 */
export const GET = withTenant({}, async ({ db, tenantUser }) => {
  // lint-conventions-allow: child-table-direct-query — filtered by the caller's
  // own tenant_users.id, which the wrapper resolved from the session.
  const { data: memberships } = await db
    .from("approval_group_members")
    .select("groupId")
    .eq("userId", tenantUser.id);

  const groupIds = (memberships || []).map((m: { groupId: string }) => m.groupId);
  if (groupIds.length === 0) return [];

  // lint-conventions-allow: child-table-direct-query — `groupIds` comes from the
  // membership query above, never from the request, so it cannot name a group
  // outside the caller's tenant.
  //
  // Paged (src/lib/paged-query.ts): this is the approval inbox, and an
  // unpaged read would end it at 1,000 with nothing to say so.
  const decisions = await selectAllIn<Record<string, unknown>>(groupIds, (chunk, from, to) =>
    db
      .from("approval_decisions")
      .select(
        `
        *,
        group:approval_groups!approval_decisions_groupId_fkey(name),
        request:approval_requests!approval_decisions_requestId_fkey(
          id, type, entityType, entityId, title, description, status, createdAt,
          requestedBy:tenant_users!approval_requests_requestedById_fkey(fullName, email)
        )
      `
      )
      .in("groupId", chunk)
      .eq("status", "PENDING")
      .order("createdAt", { ascending: false })
      .order("id")
      .range(from, to)
  );

  // One card per open request the caller can still act on: an ALL or
  // MAJORITY step holds a seat per group member, and a step the caller has
  // already voted on keeps its other seats open (lib/approval-inbox.ts).
  type Inbox = Record<string, unknown> & {
    stepId?: string | null;
    request: SubjectRef & { id: string; status?: string };
  };
  const open = await openSeatsFor(db, tenantUser.id, decisions as Inbox[]);

  const subjects = await loadApprovalSubjects(
    db,
    tenantUser,
    open.map((d) => d.request)
  );
  return open.map((d) => ({ ...d, request: withSubject(d.request, subjects) }));
});
