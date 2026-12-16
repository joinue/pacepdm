import { withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { AUDIT_MAX_PAGE_SIZE, loadAuditLog } from "@/lib/audit-log";
import { z } from "@/lib/validation";

const isoInstant = z.string().datetime({ offset: true });

const QuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  action: z.string().max(100).optional(),
  entityType: z.string().max(100).optional(),
  userId: z.string().max(64).optional(),
  from: isoInstant.optional(),
  to: isoInstant.optional(),
  before: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(AUDIT_MAX_PAGE_SIZE).optional(),
});

/**
 * GET /api/audit-log: the workspace's audit log, newest first, a page at a
 * time. Search and every filter run here, over the whole log, not over
 * whatever the browser happens to hold (lib/audit-log.ts).
 *
 * `audit.view` only. A record's own history is a different read, gated by
 * the right to see that record (docs/decisions/record-history.md).
 */
export const GET = withTenant(
  { permission: PERMISSIONS.AUDIT_VIEW, query: QuerySchema },
  async ({ db, query }) => loadAuditLog(db, query)
);
