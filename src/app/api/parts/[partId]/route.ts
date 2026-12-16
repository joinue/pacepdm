import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/db";
import { getApiTenantUser, hasPermission, PERMISSIONS } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { getCostSource, unitCostWouldChange, UNIT_COST_LOCKED_MESSAGE } from "@/lib/cost-source";
import { z, parseBody, optionalString } from "@/lib/validation";
import { partEditRefusal, changedFields, PART_REVISION_REFUSAL } from "@/lib/part-lock";
import { attachThumbnailUrl } from "@/lib/thumbnails";
import { selectAll } from "@/lib/paged-query";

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

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ partId: string }> }
) {
  try {
    const tenantUser = await getApiTenantUser();
    if (!tenantUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { partId } = await params;
    const db = getServiceClient();

    const { data: part } = await db
      .from("parts")
      .select("*")
      .eq("id", partId)
      .eq("tenantId", tenantUser.tenantId)
      .is("deletedAt", null)
      .single();

    if (!part) {
      return NextResponse.json({ error: "Part not found" }, { status: 404 });
    }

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
      selectAll((from, to) =>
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
      selectAll((from, to) =>
        db
          .from("part_files")
          .select(
            "*, file:files!part_files_fileId_fkey(id, name, partNumber, revision, lifecycleState, fileType)"
          )
          .eq("partId", partId)
          .order("id")
          .range(from, to)
      ),
      selectAll((from, to) =>
        db
          .from("bom_items")
          .select(
            "id, itemNumber, name, quantity, unit, bomId, bom:boms!bom_items_bomId_fkey(id, name, revision, status, tenantId, deletedAt)"
          )
          .eq("partId", partId)
          .order("id")
          .range(from, to)
      ),
      selectAll((from, to) =>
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

    // Filter where-used to current tenant
    const whereUsed = (bomItems || [])
      .filter((item) => {
        const bom = item.bom as unknown as { tenantId: string; deletedAt: string | null } | null;
        return bom && bom.tenantId === tenantUser.tenantId && !bom.deletedAt;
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

    // Resolve the storage key into a short-lived signed URL so the frontend
    // can read `thumbnailUrl` directly. Shared with BOMs and vendors — see
    // lib/thumbnails.ts.
    return NextResponse.json({
      ...(await attachThumbnailUrl(db.storage, part as { thumbnailKey?: string | null })),
      vendors: vendors || [],
      files: (partFiles || []).map((pf) => ({ ...pf, file: pf.file as unknown })),
      whereUsed,
      ecoHistory,
    });
  } catch (err) {
    console.error("Failed to fetch part:", err);
    const message = err instanceof Error ? err.message : "Failed to fetch part";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ partId: string }> }
) {
  try {
    const tenantUser = await getApiTenantUser();
    if (!tenantUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const permissions = tenantUser.role.permissions as string[];
    if (!hasPermission(permissions, PERMISSIONS.FILE_EDIT)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const parsed = await parseBody(request, UpdatePartSchema);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;

    const { partId } = await params;
    const db = getServiceClient();

    const { data: existing } = await db
      .from("parts")
      .select("*")
      .eq("id", partId)
      .eq("tenantId", tenantUser.tenantId)
      .is("deletedAt", null)
      .single();
    if (!existing) {
      return NextResponse.json({ error: "Part not found" }, { status: 404 });
    }

    // The release record: only implement_eco writes these (AUD-003 CHG-4).
    if (body.revision !== undefined || body.lifecycleState !== undefined) {
      return NextResponse.json({ error: PART_REVISION_REFUSAL }, { status: 400 });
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
      if (costSource === "LOCKED") {
        return NextResponse.json({ error: UNIT_COST_LOCKED_MESSAGE }, { status: 403 });
      }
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
    if (refusal) return NextResponse.json({ error: refusal }, { status: 409 });

    const changes = changedFields(existing, updates);

    const { data: part, error } = await db
      .from("parts")
      .update(updates)
      .eq("id", partId)
      .select()
      .single();
    if (error) {
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "A part with this number already exists" },
          { status: 409 }
        );
      }
      throw error;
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

    return NextResponse.json(part);
  } catch (err) {
    console.error("Failed to update part:", err);
    const message = err instanceof Error ? err.message : "Failed to update part";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ partId: string }> }
) {
  try {
    const tenantUser = await getApiTenantUser();
    if (!tenantUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const permissions = tenantUser.role.permissions as string[];
    if (!hasPermission(permissions, PERMISSIONS.FILE_EDIT)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { partId } = await params;
    const db = getServiceClient();

    const { data: existing } = await db
      .from("parts")
      .select("partNumber, name, deletedAt")
      .eq("id", partId)
      .eq("tenantId", tenantUser.tenantId)
      .single();
    if (!existing || existing.deletedAt) {
      return NextResponse.json({ error: "Part not found" }, { status: 404 });
    }

    // Check if used in any BOMs
    const { count } = await db
      .from("bom_items")
      .select("*", { count: "exact", head: true })
      .eq("partId", partId);
    if (count && count > 0) {
      return NextResponse.json(
        {
          error: `Cannot delete — part is used in ${count} BOM item(s). Remove it from all BOMs first.`,
        },
        { status: 400 }
      );
    }

    // Soft-delete: mark as deleted instead of removing the row.
    const { error } = await db
      .from("parts")
      .update({ deletedAt: new Date().toISOString() })
      .eq("id", partId);
    if (error) throw error;

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "part.delete",
      entityType: "part",
      entityId: partId,
      details: { partNumber: existing.partNumber, name: existing.name },
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Failed to delete part:", err);
    const message = err instanceof Error ? err.message : "Failed to delete part";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
