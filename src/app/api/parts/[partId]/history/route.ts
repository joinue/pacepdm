import { withTenant, notFound } from "@/lib/api-route";
import { canViewFolder, getFolderAccessScope } from "@/lib/folder-access";
import { loadRecordHistory } from "@/lib/record-history";
import { HistoryQuerySchema } from "@/lib/record-history-query";
import { z, uuid } from "@/lib/validation";

const ParamsSchema = z.object({ partId: uuid });

/**
 * GET /api/parts/[partId]/history: what happened to this part, newest first:
 * its own changes, the ECOs that carried it, and the releases of its
 * documents.
 *
 * Needs a session and nothing more, like the part itself. The part is
 * resolved through the scoped client first, so another tenant's id is a 404.
 * A document in a folder the caller cannot view is neither followed nor named.
 */
export const GET = withTenant(
  { params: ParamsSchema, query: HistoryQuerySchema },
  async ({ db, tenantUser, params, query }) => {
    const { data: part } = await db
      .from("parts")
      .select("id")
      .eq("id", params.partId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!part) throw notFound("Part not found");

    const scope = await getFolderAccessScope(tenantUser);
    return loadRecordHistory(
      db,
      { type: "part", id: params.partId },
      {
        ...query,
        canSeeFile: (file) => file.folderId !== null && canViewFolder(scope, file.folderId),
      }
    );
  }
);
