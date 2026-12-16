import { v4 as uuid } from "uuid";
import { withTenant, conflict } from "@/lib/api-route";
import { PERMISSIONS, hasPermission } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { notify, sideEffect } from "@/lib/notifications";
import { selectAll } from "@/lib/paged-query";
import { issueOpenForLinking, linkNewWorkToIssue } from "@/lib/issue-store";
import { z, nonEmptyString, optionalString, uuid as uuidSchema } from "@/lib/validation";

const CreateEcoSchema = z.object({
  title: nonEmptyString,
  description: optionalString,
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
  reason: optionalString,
  changeType: optionalString,
  /** The issue this ECO is being started from. It is linked as the work that answers it. */
  issueId: uuidSchema.optional(),
});

const ECO_NUMBER_PATTERN = /^ECO-(\d+)$/;
const ECO_NUMBER_ATTEMPTS = 5;

function formatEcoNumber(sequence: number): string {
  return `ECO-${String(sequence).padStart(4, "0")}`;
}

/**
 * Is this a unique violation on (tenantId, ecoNumber), as opposed to the
 * idempotency-key index? Both are 23505, and only this one means "pick
 * another number". Read from the constraint name in the message and the
 * column list in the details, never from the key values — those include the
 * client's idempotency key, which could contain any text.
 */
function isEcoNumberCollision(error: { code?: string; message?: string; details?: string }) {
  if (error.code !== "23505") return false;
  const constraint = /unique constraint "([^"]+)"/.exec(error.message ?? "")?.[1] ?? "";
  const columns = /^Key \(([^)]*)\)=/.exec(error.details ?? "")?.[1] ?? "";
  return constraint.includes("ecoNumber") || columns.includes("ecoNumber");
}

/**
 * GET /api/ecos: the tenant's ECOs, newest first.
 *
 * Includes the createdBy join so the list has the same shape as the
 * single-ECO GET, which lets the client use one data source for both the
 * sidebar list and the detail panel without a second fetch per row. Like
 * that GET it needs a session and nothing more: there is no ECO-view
 * permission, and every role can see the change orders in its tenant.
 */
export const GET = withTenant({}, async ({ db }) => {
  const { data: ecos, error } = await db
    .from("ecos")
    .select("*, createdBy:tenant_users!ecos_createdById_fkey(fullName, email)")
    .is("deletedAt", null)
    .order("createdAt", { ascending: false })
    .limit(500);
  if (error) throw new Error(error.message);
  return ecos ?? [];
});

/**
 * POST /api/ecos: open a new change order, numbered ECO-0001 upward per
 * tenant, and tell everyone who can approve one.
 *
 * Accepts an `idempotency-key` header: a retried create returns the ECO the
 * first attempt made.
 *
 * With an `issueId` the new ECO is linked to that issue as the work that
 * answers it (docs/plans/issues.md). The issue stays open.
 */
export const POST = withTenant(
  { permission: PERMISSIONS.ECO_CREATE, body: CreateEcoSchema },
  async ({ db, tenantUser, permissions, body, request }) => {
    const { title, description, priority, reason, changeType } = body;
    const now = new Date().toISOString();
    const idempotencyKey = request.headers.get("idempotency-key") || null;

    // Started from an issue: whether it may be linked is settled before
    // anything is created, so a refusal leaves no ECO behind. The link itself
    // is written once the ECO exists, on a replay too: a retry is how a first
    // attempt that made the ECO and then lost the link gets finished.
    const fromIssue = body.issueId
      ? await issueOpenForLinking(db, tenantUser, permissions, body.issueId)
      : null;
    const linked = async <T extends { id?: unknown; ecoNumber?: unknown }>(eco: T): Promise<T> => {
      if (fromIssue) {
        await linkNewWorkToIssue(
          db,
          tenantUser,
          permissions,
          fromIssue,
          { ecoId: String(eco.id) },
          String(eco.ecoNumber ?? "The ECO")
        );
      }
      return eco;
    };

    const existingForKey = async () => {
      if (!idempotencyKey) return null;
      const { data } = await db
        .from("ecos")
        .select("*")
        .eq("clientRequestKey", idempotencyKey)
        .maybeSingle();
      return data;
    };

    // Idempotency: return the existing ECO if a matching key exists.
    // Not filtered by deletedAt on purpose — ecos_tenant_idempotency_key
    // is unique across deleted rows too, so skipping them here would make
    // a retry-after-delete fall through to an insert that can only 23505.
    const replay = await existingForKey();
    if (replay) return linked(replay);

    // The next ECO number is one past the highest this tenant has ever
    // issued, soft-deleted rows included: ECO numbers appear on released
    // documentation, so a deleted ECO's number is never handed out again.
    //
    // This used to be the row count plus one, which assumed the numbers ran
    // 1..count with no gaps. Any gap (a row hard-deleted before soft delete
    // existed, or a number skipped by a concurrent create) made count + 1 an
    // existing number, and every create after it failed on the unique index
    // until someone intervened. Paged, because a tenant past a thousand ECOs
    // would otherwise reissue numbers it read past.
    const highestEcoSequence = async (): Promise<number> => {
      const rows = await selectAll((from, to) =>
        db.from("ecos").select("ecoNumber").order("id").range(from, to)
      );
      let highest = 0;
      for (const row of rows as Array<{ ecoNumber: string | null }>) {
        const match = ECO_NUMBER_PATTERN.exec(row.ecoNumber ?? "");
        if (match) highest = Math.max(highest, Number(match[1]));
      }
      return highest;
    };

    let sequence = (await highestEcoSequence()) + 1;
    let eco: Record<string, unknown> | null = null;

    for (let attempt = 1; ; attempt++) {
      const { data, error } = await db
        .from("ecos")
        .insert({
          id: uuid(),
          ecoNumber: formatEcoNumber(sequence),
          title,
          description: description ?? null,
          status: "DRAFT",
          priority: priority || "MEDIUM",
          reason: reason ?? null,
          changeType: changeType ?? null,
          costImpact: null,
          disposition: null,
          effectivity: null,
          createdById: tenantUser.id,
          clientRequestKey: idempotencyKey,
          createdAt: now,
          updatedAt: now,
        })
        .select()
        .single();

      if (!error) {
        eco = data as Record<string, unknown>;
        break;
      }

      // Two creates read the same highest number and both chose the next
      // one. The loser moves past whatever is there now and tries again.
      if (isEcoNumberCollision(error)) {
        if (attempt >= ECO_NUMBER_ATTEMPTS) {
          throw conflict("Could not allocate a unique ECO number. Please try again.");
        }
        sequence = Math.max(sequence, await highestEcoSequence()) + 1;
        continue;
      }

      // Race: another request with the same idempotency key landed first.
      if (error.code === "23505" && idempotencyKey) {
        const raced = await existingForKey();
        if (raced) return linked(raced);
      }
      throw new Error(error.message);
    }

    const ecoId = eco.id as string;
    const ecoNumber = eco.ecoNumber as string;

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "eco.create",
      entityType: "eco",
      entityId: ecoId,
      details: { ecoNumber, title },
    });

    // Tell everyone who can approve an ECO. Decided by the permission, never
    // by a role's name: tenants make their own roles.
    const { data: colleagues } = await db
      .from("tenant_users")
      .select("id, role:roles!inner(permissions)")
      .neq("id", tenantUser.id);

    type Colleague = { id: string; role: { permissions?: unknown } | null };
    const approverIds = ((colleagues ?? []) as unknown as Colleague[])
      .filter((u) => {
        const perms = Array.isArray(u.role?.permissions) ? (u.role.permissions as string[]) : [];
        return hasPermission(perms, PERMISSIONS.ECO_APPROVE);
      })
      .map((u) => u.id);

    if (approverIds.length > 0) {
      await sideEffect(
        notify({
          tenantId: tenantUser.tenantId,
          userIds: approverIds,
          title: "New ECO created",
          message: `${tenantUser.fullName} created ${ecoNumber}: ${title}`,
          type: "eco",
          link: `/ecos/${ecoId}`,
          refId: ecoId,
          actorId: tenantUser.id,
        }),
        `notify approvers about new ECO ${ecoNumber}`
      );
    }

    // Last: the ECO is complete by now, so if the link fails the person is
    // told the ECO exists and only the link is missing.
    return linked(eco);
  }
);
