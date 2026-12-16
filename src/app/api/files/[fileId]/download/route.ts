import { downloadName } from "@/lib/download-name";
import { withTenant, notFound } from "@/lib/api-route";
import { logAudit } from "@/lib/audit";
import { loadFile } from "@/lib/folder-access-guards";
import { z, uuid } from "@/lib/validation";

const ParamsSchema = z.object({ fileId: uuid });
const QuerySchema = z.object({
  /** A version number; the file's current version when absent. */
  version: z.coerce.number().int().positive().optional(),
});

/**
 * GET /api/files/[fileId]/download?version=N: a short-lived signed URL for
 * one version of a file. `loadFile` applies the tenant filter, the
 * soft-delete exclusion and the folder ACL (view) in one call.
 */
export const GET = withTenant(
  { params: ParamsSchema, query: QuerySchema },
  async ({ db, tenantUser, params, query }) => {
    const file = (await loadFile(db, tenantUser, params.fileId, "view")) as {
      id: string;
      name: string;
      currentVersion: number;
    };

    // lint-conventions-allow: child-table-direct-query — keyed on the file
    // loadFile resolved through the scoped client.
    const { data: version } = await db
      .from("file_versions")
      .select("*")
      .eq("fileId", params.fileId)
      .eq("version", query.version ?? file.currentVersion)
      .maybeSingle();
    if (!version) throw notFound("Version not found");

    // `download` makes storage answer with Content-Disposition: attachment and
    // the file's real name. Without it the browser named the file after its
    // storage key — `1726…-Bracket.SLDPRT` — so parts downloaded one at a time
    // no longer matched the names their assemblies reference.
    const { data, error } = await db.storage
      .from("vault")
      // A document also carries the revision of the version being downloaded
      // ("drawing_RevB.pdf"); a native CAD file keeps its name exactly, for
      // the reason above (lib/download-name.ts).
      .createSignedUrl(version.storageKey, 60, {
        download: downloadName(file.name, version.revision as string | null),
      });
    if (error || !data) throw new Error("Failed to generate download URL");

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "file.download",
      entityType: "file",
      entityId: params.fileId,
      details: { name: file.name, version: version.version },
    });

    return { url: data.signedUrl };
  }
);
