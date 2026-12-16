import { withTenant, badRequest } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { parseCsvRecords } from "@/lib/csv";
import { decodeCsv } from "@/lib/parts-csv-import";
import { MAX_VENDOR_ROWS, importVendors } from "@/lib/vendor-import";

/**
 * POST /api/vendors/import: load a vendor list from a CSV.
 *
 * The file is a FormData field `file` (the Vendors page) or the raw body.
 * Columns, rules and what is reported back: `src/lib/vendor-import.ts`. In
 * short, a new name is created and a known one only has its empty fields
 * filled, so the same file can be imported twice safely.
 *
 * Same permission as creating one vendor.
 */
export const POST = withTenant(
  { permission: PERMISSIONS.FILE_EDIT },
  async ({ db, tenantUser, request }) => {
    const contentType = request.headers.get("content-type") || "";
    let bytes: ArrayBuffer;
    if (contentType.includes("multipart/form-data")) {
      const file = (await request.formData()).get("file");
      if (!(file instanceof File)) throw badRequest("Choose a CSV file to import.");
      bytes = await file.arrayBuffer();
    } else {
      bytes = await request.arrayBuffer();
    }

    const { headers, rows } = parseCsvRecords(decodeCsv(bytes));
    if (rows.length === 0) throw badRequest("The file has no vendor rows.");
    if (rows.length > MAX_VENDOR_ROWS) {
      throw badRequest(
        `The file has ${rows.length} rows; an import takes at most ${MAX_VENDOR_ROWS}.`
      );
    }
    if (!headers.includes("name")) {
      throw badRequest('The file needs a "name" column: one vendor per row.');
    }

    const result = await importVendors(db, headers, rows);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "vendor.import",
      entityType: "vendor",
      entityId: "import",
      details: {
        created: result.created,
        filled: result.filled,
        unchanged: result.unchanged,
        skipped: result.skipped,
        failed: result.failed,
        createdNames: result.rows.filter((r) => r.outcome === "created").map((r) => r.name),
      },
    });

    return result;
  }
);
