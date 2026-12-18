import { withTenant } from "@/lib/api-route";
import { loadFile } from "@/lib/folder-access-guards";
import { z, uuid } from "@/lib/validation";
import { selectAll } from "@/lib/paged-query";
import { releasedVersionInfo, type ReleasableFile } from "@/lib/released-version";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { projectRefs } from "@/lib/project-store";
import type { ScopedDb } from "@/lib/tenant-db";
import type { TenantUser } from "@/lib/api-route";

const ParamsSchema = z.object({ fileId: uuid });

export const GET = withTenant(
  { params: ParamsSchema },
  async ({ db, tenantUser, params, permissions }) => {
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

    const refs = await metadataRefs(
      db,
      tenantUser,
      hasPermission(permissions, PERMISSIONS.PROJECT_VIEW),
      metadata as Array<{ value: string; field: { fieldType: string } | null }>
    );

    return { ...file, versions, metadata, released, refs };
  }
);

/**
 * What the file's Vendor and Project values are called, keyed by id, so the
 * panel can name them without loading every vendor and project. A project is
 * only named to someone who can open the board; anyone else sees that one is
 * set. An id missing here was deleted since it was chosen.
 */
async function metadataRefs(
  db: ScopedDb,
  viewer: TenantUser,
  canSeeProjects: boolean,
  values: Array<{ value: string; field: { fieldType: string } | null }>
): Promise<Record<string, { name: string; kind: "vendor" | "project"; archived?: boolean }>> {
  const idsOf = (type: string) =>
    values.filter((v) => v.field?.fieldType === type && v.value).map((v) => v.value);
  const vendorIds = [...new Set(idsOf("VENDOR"))];
  const projectIds = canSeeProjects ? idsOf("PROJECT") : [];

  const [vendors, projects] = await Promise.all([
    vendorIds.length > 0
      ? db.from("vendors").select("id, name").in("id", vendorIds).limit(vendorIds.length)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    projectRefs(db, viewer, projectIds),
  ]);

  const refs: Record<string, { name: string; kind: "vendor" | "project"; archived?: boolean }> = {};
  for (const v of (vendors.data ?? []) as Array<{ id: string; name: string }>) {
    refs[v.id] = { name: v.name, kind: "vendor" };
  }
  for (const p of projects.values()) {
    refs[p.id] = { name: p.name, kind: "project", archived: !!p.archivedAt };
  }
  return refs;
}
