import { withTenant, badRequest, conflict, forbidden, notFound } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { getCostSource, unitCostWouldChange, UNIT_COST_LOCKED_MESSAGE } from "@/lib/cost-source";
import { z, uuid, optionalString } from "@/lib/validation";
import { partEditRefusal, changedFields, PART_REVISION_REFUSAL } from "@/lib/part-lock";
import { attachThumbnailUrl } from "@/lib/thumbnails";
import { selectAll, selectAllIn } from "@/lib/paged-query";
import { releasedVersionOf } from "@/lib/released-version";
import { FILE_ROLES } from "@/lib/file-roles";
import type { ScopedDb } from "@/lib/tenant-db";
import { canViewFolder, getFolderAccessScope } from "@/lib/folder-access";

// Update is partial — any of these fields can be supplied. The schema
// keeps the route from blindly trusting arbitrary keys.
const UpdatePartSchema = z.object({
  partNumber: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1).optional(),
  description: optionalString,
  category: z.string().optional(),
  /**
   * Accepted only to be refused: both are the release record, set by
   * implementing an ECO (lib/part-lock.ts). Dropping them from the schema
   * would let a client send one and hear "part updated" while nothing
   * happened, which is how the old behaviour would come back unnoticed.
   */
  revision: z.string().optional(),
  lifecycleState: z.string().optional(),
  material: optionalString,
  weight: z.number().nullable().optional(),
  weightUnit: z.string().optional(),
  unitCost: z.number().nullable().optional(),
  /** Engineering estimate. Always writable — see lib/cost-source.ts. */
  estimatedCost: z.number().nullable().optional(),
  currency: z.string().optional(),
  unit: z.string().optional(),
  notes: optionalString,
  /**
   * Designates the part as something sold or shipped on its own. Independent
   * of where it sits in any BOM — see docs/decisions/bom-structure.md.
   */
  isEndItem: z.boolean().optional(),
});

const ParamsSchema = z.object({ partId: uuid });

/** A joined row as PostgREST returns it; each use narrows what it reads. */
type Row = Record<string, unknown>;

/**
 * GET /api/parts/[partId]: one part, with its vendors, files, where-used
 * and ECO history. Needs a session and nothing more, like the parts list.
 */
export const GET = withTenant({ params: ParamsSchema }, async ({ db, tenantUser, params }) => {
  const { partId } = params;

  const { data: part } = await db
    .from("parts")
    .select("*")
    .eq("id", partId)
    .is("deletedAt", null)
    .maybeSingle();
  if (!part) throw notFound("Part not found");

  // Fetch vendors, files, where-used, and ECO history in parallel.
  // ECO history comes from `eco_items` rows linked to this part (added in
  // migration-017) joined to the parent ECO — one row per time the part
  // was touched by an ECO, in reverse chronological order.
  //
  // Each list is paged (src/lib/paged-query.ts): a common part is on more
  // BOM lines than one PostgREST response carries, and the where-used list
  // would end at 1,000 with nothing to say so.
  const [vendors, partFiles, bomItems, ecoItems] = await Promise.all([
    // Join the canonical vendors row so we get a stable name even if the
    // legacy `vendorName` text column is later dropped. Order by isPrimary
    // first so the primary vendor lands at index 0.
    selectAll<Row>((from, to) =>
      // lint-conventions-allow: child-table-direct-query — read by a part
      // id the scoped read above just resolved.
      db
        .from("part_vendors")
        .select(
          "*, vendor:vendors!part_vendors_vendorId_fkey(id, name, website, contactName, contactEmail, contactPhone)"
        )
        .eq("partId", partId)
        .order("isPrimary", { ascending: false })
        .order("id")
        .range(from, to)
    ),
    selectAll<Row>((from, to) =>
      // lint-conventions-allow: child-table-direct-query — as above.
      db
        .from("part_files")
        .select(
          "*, file:files!part_files_fileId_fkey(id, name, partNumber, revision, lifecycleState, fileType, currentVersion, releasedVersion, deletedAt, folderId)"
        )
        .eq("partId", partId)
        .order("id")
        .range(from, to)
    ),
    selectAll<Row>((from, to) =>
      // lint-conventions-allow: child-table-direct-query — read by the
      // resolved part id, and each row's BOM is checked against the
      // caller's tenant below.
      db
        .from("bom_items")
        .select(
          "id, itemNumber, name, quantity, unit, bomId, bom:boms!bom_items_bomId_fkey(id, name, revision, status, tenantId, deletedAt, supersededById)"
        )
        .eq("partId", partId)
        .order("id")
        .range(from, to)
    ),
    selectAll<Row>((from, to) =>
      // lint-conventions-allow: child-table-direct-query — read by the
      // resolved part id; each row's ECO is checked against the tenant below.
      db
        .from("eco_items")
        .select(
          "id, fromRevision, toRevision, eco:ecos!eco_items_ecoId_fkey(id, ecoNumber, title, status, implementedAt, createdAt, tenantId, deletedAt)"
        )
        .eq("partId", partId)
        .order("id")
        .range(from, to)
    ),
  ]);

  // Where-used: this tenant's BOMs in effect. A superseded revision is
  // the record of what was built, not where the part is used now; listing
  // it beside its successor showed every assembly once per revision.
  const whereUsed = (bomItems || [])
    .filter((item) => {
      const bom = item.bom as unknown as {
        tenantId: string;
        deletedAt: string | null;
        supersededById: string | null;
      } | null;
      return bom && bom.tenantId === tenantUser.tenantId && !bom.deletedAt && !bom.supersededById;
    })
    .map((item) => {
      const bom = item.bom as unknown as {
        id: string;
        name: string;
        revision: string;
        status: string;
      };
      return {
        bomId: bom.id,
        bomName: bom.name,
        bomRevision: bom.revision,
        bomStatus: bom.status,
        quantity: item.quantity,
        unit: item.unit,
      };
    });

  // Shape ECO history. Filter cross-tenant rows defensively even though
  // eco_items is already tenant-scoped via its parent ECO. Sort by
  // implementedAt desc (nulls last) so in-flight ECOs float to the top.
  const ecoHistory = (ecoItems || [])
    .map((row) => {
      const eco = row.eco as unknown as {
        id: string;
        ecoNumber: string;
        title: string;
        status: string;
        implementedAt: string | null;
        createdAt: string;
        tenantId: string;
        deletedAt: string | null;
      } | null;
      if (!eco || eco.tenantId !== tenantUser.tenantId || eco.deletedAt) return null;
      return {
        ecoId: eco.id,
        ecoNumber: eco.ecoNumber,
        title: eco.title,
        status: eco.status,
        implementedAt: eco.implementedAt,
        createdAt: eco.createdAt,
        fromRevision: row.fromRevision as string | null,
        toRevision: row.toRevision as string | null,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null)
    .sort((a, b) => {
      const aT = a.implementedAt ?? a.createdAt;
      const bT = b.implementedAt ?? b.createdAt;
      return bT.localeCompare(aT);
    });

  // A part is the whole workspace's to see; its documents are not. One in a
  // folder the caller cannot open is left out by name and counted instead:
  // the sheet used to list every linked file, whatever the folder's rules.
  const linked = (partFiles as Row[]).filter((pf) => {
    const file = pf.file as LinkedFile | null;
    return file && !file.deletedAt;
  });
  const scope = linked.length > 0 ? await getFolderAccessScope(tenantUser) : null;
  const visible = linked.filter(
    (pf) => scope && canViewFolder(scope, (pf.file as LinkedFile).folderId ?? "")
  );
  const files = await linkedDocuments(db, visible);

  // Resolve the storage key into a short-lived signed URL so the frontend
  // can read `thumbnailUrl` directly. Shared with BOMs and vendors — see
  // lib/thumbnails.ts.
  return {
    ...(await attachThumbnailUrl(db.storage, part as { thumbnailKey?: string | null })),
    vendors: vendors || [],
    files,
    /** Documents linked to the part that this person may not open. */
    hiddenFiles: linked.length - visible.length,
    whereUsed,
    ecoHistory,
  };
});

type LinkedFile = {
  id: string;
  name: string;
  partNumber: string | null;
  revision: string;
  lifecycleState: string;
  fileType: string;
  currentVersion: number;
  releasedVersion?: number | null;
  deletedAt?: string | null;
  folderId?: string | null;
};

/**
 * The part's documents as its sheet shows them: each with its revision, its
 * state, and the version that is the released one.
 *
 * This is the path someone building the part takes. The rows used to carry a
 * name and a role, and clicking one handed over the newest check-in, released
 * or not. `releasedRevision` is the letter of the released version's own row;
 * `file.revision` has already moved on once the file is reopened.
 *
 * Primary first, then role in the order the app lists roles, then name.
 * A file in the trash is not one of the part's documents.
 */
async function linkedDocuments(db: ScopedDb, partFiles: Row[]) {
  const rows = partFiles.filter((pf) => {
    const file = pf.file as LinkedFile | null;
    return file && !file.deletedAt;
  });

  const withReleased = rows
    .map((pf) => pf.file as LinkedFile)
    .filter((file) => releasedVersionOf(file) !== null);
  // lint-conventions-allow: child-table-direct-query — `file_versions` has no
  // tenantId; every id here is a file joined to a part the scoped read
  // resolved.
  const versions = await selectAllIn<{ fileId: string; version: number; revision: string | null }>(
    withReleased.map((file) => file.id),
    (chunk, from, to) =>
      db
        .from("file_versions")
        .select("fileId, version, revision")
        .in("fileId", chunk)
        .order("fileId")
        .order("version")
        .range(from, to)
  );
  const releasedRevision = new Map<string, string | null>();
  for (const file of withReleased) {
    const row = versions.find((v) => v.fileId === file.id && v.version === releasedVersionOf(file));
    releasedRevision.set(file.id, row?.revision ?? null);
  }

  const roleOrder = (role: unknown) => {
    const index = (FILE_ROLES as readonly string[]).indexOf(String(role));
    return index === -1 ? FILE_ROLES.length : index;
  };

  return rows
    .map((pf) => {
      const file = pf.file as LinkedFile;
      return {
        ...pf,
        role: String(pf.role ?? "OTHER"),
        isPrimary: pf.isPrimary === true,
        file: {
          id: file.id,
          name: file.name,
          partNumber: file.partNumber,
          revision: file.revision,
          lifecycleState: file.lifecycleState,
          fileType: file.fileType,
          currentVersion: file.currentVersion,
          releasedVersion: releasedVersionOf(file),
          releasedRevision: releasedRevision.get(file.id) ?? null,
        },
      };
    })
    .sort((a, b) => {
      if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
      if (a.role !== b.role) return roleOrder(a.role) - roleOrder(b.role);
      return a.file.name.localeCompare(b.file.name);
    });
}

export const PUT = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, params: ParamsSchema, body: UpdatePartSchema },
  async ({ db, tenantUser, params, body, permissions }) => {
    const { partId } = params;

    const { data: existing } = await db
      .from("parts")
      .select("*")
      .eq("id", partId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!existing) throw notFound("Part not found");

    // The release record: only implement_eco writes these (AUD-003 CHG-4).
    if (body.revision !== undefined || body.lifecycleState !== undefined) {
      throw badRequest(PART_REVISION_REFUSAL);
    }

    // `unitCost` is the authoritative figure. When the tenant has locked it,
    // only a connected cost system writes it — an estimate typed into a form
    // must not be able to overwrite what Finance believes. `estimatedCost` is
    // always writable, and the refusal says so, because otherwise the answer to
    // "then where do I put my number" is nowhere.
    //
    // Refused only when the figure would actually change. This used to refuse
    // any body that named `unitCost`, and the part form always sends it, so
    // locking cost made every part in the tenant uneditable.
    // Neither revision nor lifecycleState can be in here: the refusal above
    // returns before this, and an absent field is skipped by the loop below.
    const { unitCost, ...rest } = body;
    const costChanges = unitCostWouldChange(existing.unitCost, unitCost);
    if (costChanges) {
      const costSource = await getCostSource(db, tenantUser.tenantId);
      if (costSource === "LOCKED") throw forbidden(UNIT_COST_LOCKED_MESSAGE);
    }

    const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    for (const [key, value] of Object.entries(rest)) {
      if (value !== undefined) updates[key] = value;
    }
    // An unchanged cost is not rewritten, locked or not.
    if (costChanges) updates.unitCost = unitCost;

    // A part that has left WIP was released as it stands, so the fields the
    // release recorded are locked. Cost, currency and notes stay editable.
    const refusal = partEditRefusal(existing, updates, permissions.includes("*"));
    if (refusal) throw conflict(refusal);

    const changes = changedFields(existing, updates);

    const { data: part, error } = await db
      .from("parts")
      .update(updates)
      .eq("id", partId)
      .select()
      .single();
    if (error) {
      if (error.code === "23505") throw conflict("A part with this number already exists");
      throw new Error(error.message);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "part.update",
      entityType: "part",
      entityId: partId,
      // What changed, and what it was. The row used to carry only the part
      // number, so the log could not answer "who changed this, from what".
      details: { partNumber: part.partNumber, changes },
    });

    return part;
  }
);

export const DELETE = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    const { partId } = params;

    const { data: existing } = await db
      .from("parts")
      .select("partNumber, name, deletedAt")
      .eq("id", partId)
      .maybeSingle();
    if (!existing || existing.deletedAt) throw notFound("Part not found");

    // Refused while any BOM line still uses it: the line would point at a
    // part in the trash, and the BOM could never be released.
    // lint-conventions-allow: child-table-direct-query — a count by a part id
    // the scoped read above resolved.
    const { count } = await db
      .from("bom_items")
      .select("*", { count: "exact", head: true })
      .eq("partId", partId);
    if (count && count > 0) {
      throw badRequest(
        `This part is used in ${count} BOM item(s), so it cannot be deleted. Remove it from those BOMs first.`
      );
    }

    // Soft-delete: mark as deleted instead of removing the row.
    const { error } = await db
      .from("parts")
      .update({ deletedAt: new Date().toISOString() })
      .eq("id", partId);
    if (error) throw new Error(error.message);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "part.delete",
      entityType: "part",
      entityId: partId,
      details: { partNumber: existing.partNumber, name: existing.name },
    });

    return { success: true };
  }
);
