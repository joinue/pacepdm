import { withTenant, notFound } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { folderFilter, getFolderAccessScope } from "@/lib/folder-access";
import { z, nonEmptyString } from "@/lib/validation";
import {
  getReleaseById,
  hideReleaseFiles,
  buildReleaseZipStream,
  loadReleaseBomLines,
  releaseZipFilename,
} from "@/lib/releases";

/**
 * GET /api/releases/[releaseId]/zip
 *
 * Streams a zip of the release's files plus a manifest.json. Authenticated
 * only — the matching public endpoint lives at
 * /api/public/share/[token]/zip and uses the share token as its auth.
 */

// Next reads segment config statically; keep in step with
// ZIP_MAX_DURATION_SECONDS in src/lib/vault-zip.ts.
export const maxDuration = 300;

const ParamsSchema = z.object({ releaseId: nonEmptyString });

export const GET = withTenant(
  { permission: PERMISSIONS.FILE_VIEW, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    // getReleaseById takes a raw client and filters by the tenantId it is
    // handed — the caller's own.
    const raw = db.unscoped(
      "getReleaseById takes a raw client and scopes by the tenantId passed in"
    );
    const loaded = await getReleaseById(raw, tenantUser.tenantId, params.releaseId);
    if (!loaded) throw notFound("Release not found");
    // Files in folders the caller cannot open are left out (AUD-003 ACL-1).
    const { release } = await hideReleaseFiles(
      raw,
      tenantUser.tenantId,
      loaded,
      folderFilter(await getFolderAccessScope(tenantUser))
    );

    const bomLines = await loadReleaseBomLines(
      db.unscoped("loadReleaseBomLines takes a raw client and scopes by the tenantId passed in"),
      tenantUser.tenantId,
      release
    );
    return new Response(buildReleaseZipStream(release, db, { bomLines }), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${releaseZipFilename(release)}"`,
        // Zip streams have no reliable length up front and we can't reuse
        // the response, so disable caching. Each download is fresh.
        "Cache-Control": "no-store",
      },
    });
  }
);
