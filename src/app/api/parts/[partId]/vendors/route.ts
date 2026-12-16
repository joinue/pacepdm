import { v4 as uuid } from "uuid";
import { withTenant, conflict, notFound } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { z, uuid as uuidSchema, nonEmptyString } from "@/lib/validation";
import type { ScopedDb } from "@/lib/tenant-db";

/**
 * /api/parts/[partId]/vendors: link a vendor to a part with its price and
 * lead time (POST), or remove the link (DELETE).
 *
 * Both resolve the part through the scoped client first. DELETE used not to:
 * it deleted by (link id, part id) alone, so anyone with file.edit in any
 * tenant who knew those two ids could remove another tenant's vendor link.
 */

const ParamsSchema = z.object({ partId: uuidSchema });

const AddVendorSchema = z.object({
  vendorId: nonEmptyString,
  vendorPartNumber: z.string().optional().nullable(),
  // Zero is a price and a lead time; only null means "not known".
  unitCost: z.number().nonnegative().nullable().optional(),
  currency: z.string().optional(),
  leadTimeDays: z.number().int().nonnegative().nullable().optional(),
  isPrimary: z.boolean().optional(),
  notes: z.string().optional().nullable(),
});

/** `vendorId` here is the part_vendors row id: legacy naming, kept for existing clients. */
const RemoveVendorSchema = z.object({ vendorId: nonEmptyString });

/** Resolves the part, and hands back its number for the audit row. */
async function requirePart(db: ScopedDb, partId: string): Promise<string> {
  const { data } = await db
    .from("parts")
    .select("id, partNumber")
    .eq("id", partId)
    .is("deletedAt", null)
    .maybeSingle();
  if (!data) throw notFound("Part not found");
  return (data as { partNumber: string }).partNumber;
}

export const POST = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, params: ParamsSchema, body: AddVendorSchema },
  async ({ db, tenantUser, params, body }) => {
    const { partId } = params;
    const partNumber = await requirePart(db, partId);

    // The scoped read refuses another tenant's vendor, whatever id is guessed.
    const { data: vendorRecord } = await db
      .from("vendors")
      .select("id, name")
      .eq("id", body.vendorId)
      .maybeSingle();
    if (!vendorRecord) throw notFound("Vendor not found");

    // One primary vendor per part: the BOM line's vendor resolves from it
    // (lib/bom-line-cost.ts), and two primaries would make that depend on
    // row order.
    if (body.isPrimary) {
      // lint-conventions-allow: child-table-direct-query — keyed by a part id
      // requirePart resolved through the scoped client.
      const { error: demoteError } = await db
        .from("part_vendors")
        .update({ isPrimary: false })
        .eq("partId", partId);
      if (demoteError) {
        throw new Error(`Could not demote the existing primary vendor: ${demoteError.message}`);
      }
    }

    const now = new Date().toISOString();
    // lint-conventions-allow: child-table-direct-query — as above.
    const { data: link, error } = await db
      .from("part_vendors")
      .insert({
        id: uuid(),
        partId,
        vendorId: body.vendorId,
        // vendorName is the legacy text column, kept in sync until migration
        // 010 drops it, so old code paths and external SQL keep working.
        vendorName: vendorRecord.name,
        vendorPartNumber: body.vendorPartNumber?.trim() || null,
        unitCost: body.unitCost ?? null,
        currency: body.currency || "USD",
        leadTimeDays: body.leadTimeDays ?? null,
        isPrimary: body.isPrimary || false,
        notes: body.notes?.trim() || null,
        createdAt: now,
        updatedAt: now,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "part.vendor_add",
      entityType: "part",
      entityId: partId,
      details: {
        partNumber,
        vendorId: body.vendorId,
        vendorName: vendorRecord.name,
        linkId: link.id,
      },
    });
    return link;
  }
);

export const DELETE = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, params: ParamsSchema, body: RemoveVendorSchema },
  async ({ db, tenantUser, params, body }) => {
    const { partId } = params;
    const linkId = body.vendorId;
    const partNumber = await requirePart(db, partId);

    // Snapshot the vendor label before the link row is deleted.
    // lint-conventions-allow: child-table-direct-query — keyed by a part id
    // requirePart resolved through the scoped client.
    const { data: existingLink } = await db
      .from("part_vendors")
      .select("vendorId, vendorName, vendorPartNumber")
      .eq("id", linkId)
      .eq("partId", partId)
      .maybeSingle();
    if (!existingLink) throw notFound("Vendor link not found");

    // lint-conventions-allow: child-table-direct-query — as above.
    const { error: removeError } = await db
      .from("part_vendors")
      .delete()
      .eq("id", linkId)
      .eq("partId", partId);
    if (removeError) throw conflict(`Could not remove vendor: ${removeError.message}`);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "part.vendor_remove",
      entityType: "part",
      entityId: partId,
      details: {
        partNumber,
        linkId,
        vendorId: existingLink.vendorId ?? null,
        vendorName: existingLink.vendorName ?? null,
        vendorPartNumber: existingLink.vendorPartNumber ?? null,
      },
    });
    return { success: true };
  }
);
