import { withTenant, notFound, unprocessable } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { z, uuid } from "@/lib/validation";
import { removeThumbnail, signThumbnailUrl, storeThumbnail } from "@/lib/thumbnails";
import { fetchVendorLogo } from "@/lib/vendor-logo";

/**
 * POST /api/vendors/[vendorId]/logo-from-website: set the vendor's logo from
 * the icon its own website publishes (`src/lib/vendor-logo.ts`).
 *
 * Asked for on one vendor, it replaces a logo already there: the person chose
 * to. Stored exactly as an uploaded logo is, through `storeThumbnail`.
 */

export const runtime = "nodejs";

const ParamsSchema = z.object({ vendorId: uuid });

export const POST = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, params: ParamsSchema },
  async ({ db, tenantUser, params }) => {
    const { data: vendor } = await db
      .from("vendors")
      .select("id, name, website, thumbnailKey")
      .eq("id", params.vendorId)
      .maybeSingle();
    if (!vendor) throw notFound("Vendor not found");
    if (!vendor.website) throw unprocessable("This vendor has no website to take a logo from.");

    const found = await fetchVendorLogo(vendor.website as string);
    if (!found.ok) throw unprocessable(found.reason);

    const key = await storeThumbnail({
      storage: db.storage,
      tenantId: tenantUser.tenantId,
      entity: "vendors",
      entityId: vendor.id as string,
      file: new File([new Uint8Array(found.png)], "logo.png", { type: "image/png" }),
      previousKey: vendor.thumbnailKey as string | null,
    });

    const { error } = await db
      .from("vendors")
      .update({ thumbnailKey: key, updatedAt: new Date().toISOString() })
      .eq("id", vendor.id);
    if (error) {
      await removeThumbnail(db.storage, key);
      throw new Error(error.message);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "vendor.thumbnail.update",
      entityType: "vendor",
      entityId: vendor.id as string,
      details: { name: vendor.name as string, source: found.source },
    });

    return { thumbnailUrl: await signThumbnailUrl(db.storage, key), source: found.source };
  }
);
