import { getServiceClient } from "@/lib/db";
import { log } from "@/lib/log";
import { v4 as uuid } from "uuid";

/**
 * Anything that survives a round trip through the `details` jsonb column.
 * Nested because a row that records a change carries what the value was:
 * `{ changes: { name: { from: "Bracket", to: "Bracket, left" } } }`.
 */
export type AuditValue =
  string | number | boolean | null | AuditValue[] | { [key: string]: AuditValue };

export async function logAudit({
  tenantId,
  userId,
  action,
  entityType,
  entityId,
  details,
  ipAddress,
}: {
  tenantId: string;
  userId?: string;
  action: string;
  entityType: string;
  entityId: string;
  details?: Record<string, AuditValue>;
  ipAddress?: string;
}) {
  const db = getServiceClient();
  const { error } = await db.from("audit_logs").insert({
    id: uuid(),
    tenantId,
    userId: userId ?? null,
    action,
    entityType,
    entityId,
    details: details ?? null,
    ipAddress: ipAddress ?? null,
    createdAt: new Date().toISOString(),
  });

  // Logged, deliberately not thrown. By the time this runs the mutation it
  // records has already happened, so throwing would fail a request that
  // succeeded and tell the caller to retry something they must not repeat.
  //
  // But silence is the wrong other extreme: the audit log is what the
  // compliance story rests on, and a trail that quietly stops recording looks
  // exactly like a period when nothing happened. This is the same shape as
  // finding 1 in docs/plans/functional-audit.md — a soft path needs something
  // that notices when it stops being rare.
  if (error) {
    log.error(`[audit] failed to record ${action} on ${entityType} ${entityId}`, error, {
      tenantId,
      userId,
      action,
      entityType,
      entityId,
    });
  }
}

export interface AuditEntry {
  tenantId: string;
  userId?: string;
  action: string;
  entityType: string;
  entityId: string;
  details?: Record<string, AuditValue>;
}

/** Rows per insert: well under PostgREST's request size for typical details. */
const AUDIT_BATCH = 500;

/**
 * Many audit rows at once, for a bulk operation that changes many records:
 * an import that touches 6,000 parts writes one row per part, so each part's
 * own history shows it (AUD-003 AUD-3), in a dozen inserts rather than 6,000.
 * Failures are logged, not thrown, for the same reason as `logAudit`.
 */
export async function logAuditMany(entries: readonly AuditEntry[]) {
  if (entries.length === 0) return;
  const db = getServiceClient();
  const createdAt = new Date().toISOString();
  for (let i = 0; i < entries.length; i += AUDIT_BATCH) {
    const batch = entries.slice(i, i + AUDIT_BATCH);
    const { error } = await db.from("audit_logs").insert(
      batch.map((e) => ({
        id: uuid(),
        tenantId: e.tenantId,
        userId: e.userId ?? null,
        action: e.action,
        entityType: e.entityType,
        entityId: e.entityId,
        details: e.details ?? null,
        ipAddress: null,
        createdAt,
      }))
    );
    if (error) {
      const first = batch[0];
      log.error(`[audit] failed to record ${batch.length} ${first.action} rows`, error, {
        tenantId: first.tenantId,
        userId: first.userId,
        action: first.action,
        entityType: first.entityType,
      });
    }
  }
}
