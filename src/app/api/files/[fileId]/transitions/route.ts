import { withTenant } from "@/lib/api-route";
import { loadFile } from "@/lib/folder-access-guards";
import { loadFileLifecycle } from "@/lib/file-lifecycle";
import { z, uuid } from "@/lib/validation";

const ParamsSchema = z.object({ fileId: uuid });

/**
 * GET /api/files/[fileId]/transitions: where this file can go next, and what
 * it is waiting on.
 *
 * `{ fromState, transitions, pending }`. Each transition says whether it
 * takes the file toward release and whether it needs approval, and from which
 * groups; `pending` is the open approval request, with who asked and who it
 * is waiting on. The file panel draws its buttons and its banner from this.
 *
 * Gated by the right to view the file: `loadFile` applies the tenant filter,
 * the soft-delete exclusion and the folder ACL. Making a move is
 * `POST /api/files/[fileId]/transition`, which checks `file.transition`.
 */
export const GET = withTenant({ params: ParamsSchema }, async ({ db, tenantUser, params }) => {
  const file = (await loadFile(
    db,
    tenantUser,
    params.fileId,
    "view",
    "id, folderId, deletedAt, lifecycleId, lifecycleState"
  )) as { id: string; lifecycleId: string | null; lifecycleState: string };
  return loadFileLifecycle(db, file);
});
