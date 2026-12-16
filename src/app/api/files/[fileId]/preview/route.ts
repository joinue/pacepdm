import { withTenant } from "@/lib/api-route";
import { loadFile } from "@/lib/folder-access-guards";
import { log } from "@/lib/log";
import { z, uuid } from "@/lib/validation";

const PREVIEWABLE_IMAGES = ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"];
const PREVIEWABLE_TEXT = ["txt", "csv", "md", "json", "xml"];
// Formats the in-browser CAD viewer can render. STL and OBJ are
// handled by three.js's built-in loaders; STEP / STP / IGES / IGS go
// through occt-import-js (WASM port of OpenCascade) which is lazy-
// loaded client-side only when the user actually opens a CAD file.
const PREVIEWABLE_CAD = ["stl", "obj", "step", "stp", "iges", "igs"];
const PREVIEWABLE_TYPES = ["pdf", ...PREVIEWABLE_IMAGES, ...PREVIEWABLE_TEXT, ...PREVIEWABLE_CAD];
const SW_EXTENSIONS = ["sldprt", "sldasm", "slddrw"];

const ParamsSchema = z.object({ fileId: uuid });

/**
 * GET /api/files/[fileId]/preview: how to show a file in the browser, and a
 * short-lived signed URL to show it from. `{ canPreview: false }` for a type
 * the viewer cannot render. `loadFile` applies the tenant filter, the
 * soft-delete exclusion and the folder ACL (view).
 */
export const GET = withTenant({ params: ParamsSchema }, async ({ db, tenantUser, params }) => {
  const { fileId } = params;
  const file = (await loadFile(db, tenantUser, fileId, "view")) as {
    name: string | null;
    fileType: string | null;
    thumbnailKey: string | null;
    currentVersion: number;
  };

  const ext = (file.fileType || file.name?.split(".").pop() || "").toLowerCase();

  // SOLIDWORKS files — use the extracted thumbnail if there is one.
  if (SW_EXTENSIONS.includes(ext) && file.thumbnailKey) {
    const { data, error } = await db.storage.from("vault").createSignedUrl(file.thumbnailKey, 300);
    if (!error && data) {
      return { canPreview: true, previewType: "image", fileType: ext, url: data.signedUrl };
    }
  }

  if (!PREVIEWABLE_TYPES.includes(ext)) return { canPreview: false, fileType: ext };

  // lint-conventions-allow: child-table-direct-query — keyed on the file
  // loadFile resolved through the scoped client.
  const { data: version } = await db
    .from("file_versions")
    .select("*")
    .eq("fileId", fileId)
    .eq("version", file.currentVersion)
    .maybeSingle();
  if (!version) return { canPreview: false, fileType: ext };

  const { data, error } = await db.storage.from("vault").createSignedUrl(version.storageKey, 300);
  if (error || !data) {
    log.warn("Could not sign a preview URL", {
      tenantId: tenantUser.tenantId,
      fileId,
      route: "GET /api/files/[fileId]/preview",
      error: error?.message,
    });
    return { canPreview: false, fileType: ext };
  }

  let previewType: string;
  if (ext === "pdf") previewType = "pdf";
  else if (PREVIEWABLE_IMAGES.includes(ext)) previewType = "image";
  else if (PREVIEWABLE_TEXT.includes(ext)) previewType = "text";
  else if (PREVIEWABLE_CAD.includes(ext)) previewType = "cad";
  else previewType = "download";

  return { canPreview: true, previewType, fileType: ext, url: data.signedUrl };
});
