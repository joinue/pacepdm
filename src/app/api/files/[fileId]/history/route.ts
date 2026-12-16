import { withTenant } from "@/lib/api-route";
import { loadFile } from "@/lib/folder-access-guards";
import { loadRecordHistory } from "@/lib/record-history";
import { HistoryQuerySchema } from "@/lib/record-history-query";
import { z, uuid } from "@/lib/validation";

const ParamsSchema = z.object({ fileId: uuid });

/**
 * GET /api/files/[fileId]/history: what happened to this file, newest first.
 *
 * Gated by the right to view the file and nothing more. `loadFile` applies
 * the tenant filter, the soft-delete exclusion and the folder ACL (view), so
 * another tenant's file, or one in a folder the caller cannot see, is a 404.
 * Deliberately not behind `audit.view`: that permission is for the
 * tenant-wide log, and the person working on a drawing needs to see who
 * released it and why it was reopened.
 */
export const GET = withTenant(
  { params: ParamsSchema, query: HistoryQuerySchema },
  async ({ db, tenantUser, params, query }) => {
    await loadFile(db, tenantUser, params.fileId, "view", "id, folderId, deletedAt");
    return loadRecordHistory(db, { type: "file", id: params.fileId }, query);
  }
);
