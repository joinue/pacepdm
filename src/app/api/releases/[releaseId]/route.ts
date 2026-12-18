import { withTenant, notFound } from "@/lib/api-route";
import { getReleaseById, hideReleaseFiles } from "@/lib/releases";
import { folderFilter, getFolderAccessScope } from "@/lib/folder-access";
import { z, uuid } from "@/lib/validation";

const ParamsSchema = z.object({ releaseId: uuid });

export const GET = withTenant({ params: ParamsSchema }, async ({ db, tenantUser, params }) => {
  // getReleaseById takes a raw client and scopes by the tenantId it is given,
  // which is the caller's own.
  const raw = db.unscoped(
    "releases helper takes a raw client and scopes by the tenantId passed in"
  );
  const loaded = await getReleaseById(raw, tenantUser.tenantId, params.releaseId);
  if (!loaded) throw notFound("Release not found");
  // Files in folders the caller cannot open are left out (AUD-003 ACL-1).
  const { release, filesHidden } = await hideReleaseFiles(
    raw,
    tenantUser.tenantId,
    loaded,
    folderFilter(await getFolderAccessScope(tenantUser))
  );
  return { ...release, filesHidden };
});
