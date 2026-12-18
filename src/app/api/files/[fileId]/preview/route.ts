import { withTenant } from "@/lib/api-route";
import { loadFile } from "@/lib/folder-access-guards";
import { log } from "@/lib/log";
import { z, uuid } from "@/lib/validation";
import { isSolidWorks, previewKindFor, storedExtension } from "@/lib/file-preview";

const ParamsSchema = z.object({ fileId: uuid });
const QuerySchema = z.object({
  /** A version number; the file's current version when absent. */
  version: z.coerce.number().int().positive().optional(),
});

/**
 * GET /api/files/[fileId]/preview: how to show a file in the browser, and a
 * short-lived signed URL to show it from. `{ canPreview: false }` for a type
 * the viewer cannot render. `loadFile` applies the tenant filter, the
 * soft-delete exclusion and the folder ACL (view).
 *
 * `?version=N` previews that version instead of the current one. It is how
 * the released version of a file under revision is opened.
 */
export const GET = withTenant(
  { params: ParamsSchema, query: QuerySchema },
  async ({ db, tenantUser, params, query }) => {
    const { fileId } = params;
    const file = (await loadFile(db, tenantUser, fileId, "view")) as {
      name: string | null;
      fileType: string | null;
      thumbnailKey: string | null;
      currentVersion: number;
    };

    const ext = storedExtension(file);
    const version = query.version ?? file.currentVersion;

    // SOLIDWORKS files — use the extracted thumbnail if there is one. It is
    // extracted from the current version, so beside any other version it would
    // show the wrong geometry: an older version of a SolidWorks file has no
    // preview, and says why. (docs/decisions/supplier-access.md)
    if (isSolidWorks(ext) && version !== file.currentVersion) {
      return { canPreview: false, fileType: ext, reason: "thumbnail-is-current-version" };
    }
    if (isSolidWorks(ext) && file.thumbnailKey) {
      const { data, error } = await db.storage
        .from("vault")
        .createSignedUrl(file.thumbnailKey, 300);
      if (!error && data) {
        return { canPreview: true, previewType: "image", fileType: ext, url: data.signedUrl };
      }
    }

    const previewType = previewKindFor(ext);
    if (!previewType) return { canPreview: false, fileType: ext };

    // lint-conventions-allow: child-table-direct-query — keyed on the file
    // loadFile resolved through the scoped client.
    const { data: versionRow } = await db
      .from("file_versions")
      .select("*")
      .eq("fileId", fileId)
      .eq("version", version)
      .maybeSingle();
    if (!versionRow) return { canPreview: false, fileType: ext };

    const { data, error } = await db.storage
      .from("vault")
      .createSignedUrl(versionRow.storageKey, 300);
    if (error || !data) {
      log.warn("Could not sign a preview URL", {
        tenantId: tenantUser.tenantId,
        fileId,
        route: "GET /api/files/[fileId]/preview",
        error: error?.message,
      });
      return { canPreview: false, fileType: ext };
    }

    // A 3D model's saved picture: on a phone it stands in for the model until
    // someone asks for it. The picture is of the current version only.
    let posterUrl: string | null = null;
    if (previewType === "cad" && file.thumbnailKey && version === file.currentVersion) {
      const { data: poster } = await db.storage
        .from("vault")
        .createSignedUrl(file.thumbnailKey, 300);
      posterUrl = poster?.signedUrl ?? null;
    }

    return {
      canPreview: true,
      previewType,
      fileType: ext,
      url: data.signedUrl,
      fileSize: (versionRow.fileSize as number | null) ?? null,
      posterUrl,
    };
  }
);
