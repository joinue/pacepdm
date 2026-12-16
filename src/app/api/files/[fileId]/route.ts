import { withTenant } from "@/lib/api-route";
import { loadFile } from "@/lib/folder-access-guards";
import { z, uuid } from "@/lib/validation";
import { selectAll } from "@/lib/paged-query";
import { releasedVersionInfo, type ReleasableFile } from "@/lib/released-version";

const ParamsSchema = z.object({ fileId: uuid });

export const GET = withTenant({ params: ParamsSchema }, async ({ db, tenantUser, params }) => {
  const file = await loadFile(
    db,
    tenantUser,
    params.fileId,
    "view",
    `
      *,
      folder:folders!files_folderId_fkey(name, path),
      checkedOutBy:tenant_users!files_checkedOutById_fkey(fullName, email)
    `
  );

  // lint-conventions-allow: child-table-direct-query — both are keyed on the
  // file resolved through the scoped client above, which 404s on another
  // tenant's id before we get here.
  //
  // Paged (src/lib/paged-query.ts): a file checked in daily passes 1,000
  // versions in a few years, and the history would end there silently.
  const [versions, metadata] = await Promise.all([
    selectAll((from, to) =>
      db
        .from("file_versions")
        .select("*, uploadedBy:tenant_users!file_versions_uploadedById_fkey(fullName)")
        .eq("fileId", params.fileId)
        .order("version", { ascending: false })
        .order("id")
        .range(from, to)
    ),
    selectAll((from, to) =>
      db
        .from("metadata_values")
        .select("*, field:metadata_fields!metadata_values_fieldId_fkey(*)")
        .eq("fileId", params.fileId)
        .order("id")
        .range(from, to)
    ),
  ]);

  // Which version is the released one, with the letter it was checked in
  // under. `files.revision` has already moved on once the file is reopened, so
  // the panel cannot work this out from the file row alone.
  const released = releasedVersionInfo(
    file as unknown as ReleasableFile,
    versions as Array<{ version: number; revision?: string | null; createdAt?: string | null }>
  );

  return { ...file, versions, metadata, released };
});
