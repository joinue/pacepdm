import { withTenant, notFound, conflict, serverError } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { createReleaseFromEco, getReleaseForEco, hideReleaseFiles } from "@/lib/releases";
import { folderFilter, getFolderAccessScope } from "@/lib/folder-access";
import { auditReleaseCreated } from "@/lib/release-audit";
import { z, uuid } from "@/lib/validation";

const ParamsSchema = z.object({ ecoId: uuid });

/**
 * GET /api/ecos/[ecoId]/release
 *
 * Returns the release for a given ECO, or 404 if the ECO hasn't been
 * implemented yet. Used by the ECO detail page to surface a "View release"
 * link once implementation has happened.
 */
export const GET = withTenant({ params: ParamsSchema }, async ({ db, tenantUser, params }) => {
  const raw = db.unscoped(
    "releases helper takes a raw client and scopes by the tenantId passed in"
  );
  const loaded = await getReleaseForEco(raw, tenantUser.tenantId, params.ecoId);
  if (!loaded) throw notFound("No release for this ECO");
  // Files in folders the caller cannot open are left out (AUD-003 ACL-1).
  const { release, filesHidden } = await hideReleaseFiles(
    raw,
    tenantUser.tenantId,
    loaded,
    folderFilter(await getFolderAccessScope(tenantUser))
  );
  return { ...release, filesHidden };
});

/**
 * POST /api/ecos/[ecoId]/release
 *
 * Builds the release for an implemented ECO that has none, because capturing
 * it failed at implement time (AUD-003 AUD-5). Before this there was no way
 * back: the ECO was IMPLEMENTED, so implement could not run again, and the
 * release record simply did not exist.
 *
 * The manifest is marked `rebuiltAt`: it holds the versions current now, which
 * are those implement released unless a file has been revised since. Only
 * Released files go in, so a file reopened since is left out and named.
 * Same permission as implementing.
 */
export const POST = withTenant(
  { permission: PERMISSIONS.ECO_EDIT, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    const { ecoId } = params;
    const { data: eco, error } = await db
      .from("ecos")
      .select("id, status, ecoNumber")
      .eq("id", ecoId)
      .is("deletedAt", null)
      .maybeSingle();
    if (error) throw error;
    if (!eco) throw notFound("ECO not found");
    if (eco.status !== "IMPLEMENTED" && eco.status !== "CLOSED") {
      throw conflict(`Only an implemented ECO has a release, and this one is ${eco.status}.`);
    }

    const raw = db.unscoped(
      "releases helpers take a raw client and scope by the tenantId passed in"
    );
    const existing = await getReleaseForEco(raw, tenantUser.tenantId, ecoId);
    if (existing) throw conflict(`${eco.ecoNumber} already has its release.`);

    let release;
    try {
      release = await createReleaseFromEco({
        db: raw,
        tenantId: tenantUser.tenantId,
        ecoId,
        userId: tenantUser.id,
        rebuilt: true,
      });
    } catch (err) {
      throw serverError(
        `Could not build the release for ${eco.ecoNumber}. Try again; if it keeps failing, the server log has the reason.`,
        err
      );
    }
    if (!release) throw serverError(`Could not build the release for ${eco.ecoNumber}.`, null);

    await auditReleaseCreated(tenantUser, eco.ecoNumber as string, release);
    return release;
  }
);
