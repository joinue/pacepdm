import { withTenant } from "@/lib/api-route";
import { z, uuid } from "@/lib/validation";
import { loadFile } from "@/lib/folder-access-guards";
import { loadReopenFacts, reopenConsequence } from "@/lib/file-reopen";
import { OBSOLETE_STATE, WORK_IN_PROGRESS_STATE } from "@/lib/lifecycle-states";

const ParamsSchema = z.object({ fileId: uuid });

/**
 * GET /api/files/[fileId]/reopen-facts: what reopening or obsoleting this
 * file will do, for the confirmation that asks why.
 *
 * The consequence is built from facts (the revision that starts, the one that
 * stays released, the parts it is a document of, the share links that serve
 * it) so the dialog states it instead of a generic "are you sure". `loadFile`
 * applies the tenant filter and the folder ACL (view).
 */
export const GET = withTenant({ params: ParamsSchema }, async ({ db, tenantUser, params }) => {
  const file = (await loadFile(
    db,
    tenantUser,
    params.fileId,
    "view",
    "id, name, revision, folderId, deletedAt"
  )) as { id: string; name: string; revision: string | null };

  const facts = await loadReopenFacts(db, file);
  return {
    ...facts,
    reopen: reopenConsequence(facts, WORK_IN_PROGRESS_STATE),
    obsolete: reopenConsequence(facts, OBSOLETE_STATE),
  };
});
