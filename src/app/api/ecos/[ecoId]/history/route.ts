import { withTenant, notFound } from "@/lib/api-route";
import { canViewFolder, getFolderAccessScope } from "@/lib/folder-access";
import { loadRecordHistory } from "@/lib/record-history";
import { HistoryQuerySchema } from "@/lib/record-history-query";
import { z, uuid } from "@/lib/validation";

const ParamsSchema = z.object({ ecoId: uuid });

/**
 * GET /api/ecos/[ecoId]/history: what happened to this ECO, newest first: its
 * status changes, its items, its approval decisions and its implementation.
 *
 * Needs a session and nothing more, like the ECO itself. The ECO is resolved
 * through the scoped client first, so another tenant's id is a 404. An item
 * that is a file in a folder the caller cannot view is not named.
 */
export const GET = withTenant(
  { params: ParamsSchema, query: HistoryQuerySchema },
  async ({ db, tenantUser, params, query }) => {
    const { data: eco } = await db
      .from("ecos")
      .select("id")
      .eq("id", params.ecoId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!eco) throw notFound("ECO not found");

    const scope = await getFolderAccessScope(tenantUser);
    return loadRecordHistory(
      db,
      { type: "eco", id: params.ecoId },
      {
        ...query,
        canSeeFile: (file) => file.folderId !== null && canViewFolder(scope, file.folderId),
      }
    );
  }
);
