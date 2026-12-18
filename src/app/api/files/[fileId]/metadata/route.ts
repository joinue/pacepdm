import { v4 as uuid } from "uuid";
import {
  withTenant,
  ApiFailure,
  badRequest,
  conflict,
  notFound,
  serverError,
} from "@/lib/api-route";
import type { ScopedDb } from "@/lib/tenant-db";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { fieldChanges, type AuditChanges } from "@/lib/audit-changes";
import { z, uuid as uuidSchema, optionalString } from "@/lib/validation";
import { loadFile } from "@/lib/folder-access-guards";
import { fileChangeRefusal } from "@/lib/eco-content-lock";
import { normalizeMetadataValue } from "@/lib/metadata-fields";

const ParamsSchema = z.object({ fileId: uuidSchema });

const MetadataSchema = z.object({
  partNumber: optionalString,
  description: optionalString,
  category: z.string().optional(),
  metadata: z
    .array(
      z.object({
        fieldId: z.string(),
        value: z.union([z.string(), z.number(), z.boolean()]),
      })
    )
    .optional(),
});

/**
 * PUT /api/files/[fileId]/metadata: a file's part number, description,
 * category and custom field values.
 *
 * `loadFile` applies the tenant filter, the soft-delete exclusion and the
 * folder ACL (edit). Then, in order: a frozen file is admin-only; a file
 * awaiting approval is locked (lib/eco-content-lock.ts), again with the admin
 * exception; and a file checked out by someone else is locked for everyone.
 */
export const PUT = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, params: ParamsSchema, body: MetadataSchema },
  async ({ db, tenantUser, params, body, permissions }) => {
    const { fileId } = params;
    const { metadata, partNumber, description, category } = body;
    const isAdmin = permissions.includes("*");

    const file = (await loadFile(db, tenantUser, fileId, "edit")) as {
      name: string;
      partNumber: string | null;
      description: string | null;
      category: string | null;
      isFrozen: boolean;
      isCheckedOut: boolean;
      checkedOutById: string | null;
    };

    if (file.isFrozen && !isAdmin) {
      throw conflict("Cannot edit a frozen/released file. Revise it first.");
    }

    // Part number, description and custom fields are released with the file,
    // so they lock while it is under review, with the same admin exception as
    // the frozen check above — an admin can edit them once released anyway.
    if (!isAdmin) {
      const refusal = await fileChangeRefusal(tenantUser.tenantId, fileId, "edited");
      if (refusal) throw conflict(refusal);
    }

    // Checked-out files can only be edited by the checkout owner — no exceptions.
    if (file.isCheckedOut && file.checkedOutById !== tenantUser.id) {
      throw new ApiFailure("File is checked out by another user", 423);
    }

    // Every custom field must be this tenant's before anything is written;
    // otherwise metadata_values could reference another tenant's fields.
    // Each value is then checked against its field's type, and a vendor or
    // project against this workspace, so a bad value is refused before any is
    // stored. Their names label the audit row's changes.
    const fieldNames = new Map<string, string>();
    const values: Array<{ fieldId: string; value: string }> = [];
    // Vendor and project ids, by name, so the audit row reads "Acme", not an id.
    const refNames = new Map<string, string>();
    if (metadata && metadata.length > 0) {
      const fieldIds = Array.from(new Set(metadata.map((m) => m.fieldId)));
      const { data: ownedFields } = await db
        .from("metadata_fields")
        .select("id, name, fieldType, options")
        .in("id", fieldIds);
      const fields = new Map(
        (
          (ownedFields ?? []) as Array<{
            id: string;
            name: string;
            fieldType: string;
            options: string[] | null;
          }>
        ).map((f) => [f.id, f])
      );
      for (const f of fields.values()) fieldNames.set(f.id, f.name);
      if (fieldIds.some((id) => !fields.has(id))) {
        throw notFound("One or more metadata fields not found");
      }

      const refs = { VENDOR: new Set<string>(), PROJECT: new Set<string>() };
      for (const { fieldId, value } of metadata) {
        const field = fields.get(fieldId)!;
        const result = normalizeMetadataValue(field, value);
        if (!result.ok) throw badRequest(result.error);
        values.push({ fieldId, value: result.value });
        if (result.value && (field.fieldType === "VENDOR" || field.fieldType === "PROJECT")) {
          refs[field.fieldType].add(result.value);
        }
      }
      for (const [id, name] of [
        ...(await requireOwned(
          db,
          "vendors",
          refs.VENDOR,
          "That vendor is not in this workspace."
        )),
        ...(await requireOwned(
          db,
          "projects",
          refs.PROJECT,
          "That project is not in this workspace."
        )),
      ]) {
        refNames.set(id, name);
      }
    }

    const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    if (partNumber !== undefined) updates.partNumber = partNumber;
    if (description !== undefined) updates.description = description;
    if (category) updates.category = category;

    const { error: fileError } = await db.from("files").update(updates).eq("id", fileId);
    if (fileError) throw serverError("Could not update the file.", fileError);

    // Fields that could not be written. Collected rather than thrown on the
    // first one, so a single bad field does not silently abandon the rest —
    // and reported, because the alternative is `{ success: true }` over a
    // value the user watches disappear on their next refresh.
    const unsaved: string[] = [];
    const changes: AuditChanges = fieldChanges(file, updates, [
      "partNumber",
      "description",
      "category",
    ]);
    for (const { fieldId, value } of values) {
      // lint-conventions-allow: child-table-direct-query — keyed on the file
      // loadFile resolved, and on a field checked against the tenant above.
      const { data: existing } = await db
        .from("metadata_values")
        .select("id, value")
        .eq("fileId", fileId)
        .eq("fieldId", fieldId)
        .maybeSingle();
      const label = fieldNames.get(fieldId) ?? fieldId;
      const shown = (v: string | null) => (v ? (refNames.get(v) ?? v) : null);
      Object.assign(
        changes,
        fieldChanges({ [label]: shown(existing?.value ?? null) }, { [label]: shown(value) })
      );

      if (value === "") {
        // Cleared: the row goes, so an empty field reads as never set.
        if (existing) {
          // lint-conventions-allow: child-table-direct-query — the row just read.
          const { error } = await db.from("metadata_values").delete().eq("id", existing.id);
          if (error) unsaved.push(fieldId);
        }
      } else if (existing) {
        // lint-conventions-allow: child-table-direct-query — the row just read.
        const { error } = await db.from("metadata_values").update({ value }).eq("id", existing.id);
        if (error) unsaved.push(fieldId);
      } else {
        // lint-conventions-allow: child-table-direct-query — as above.
        const { error } = await db.from("metadata_values").insert({
          id: uuid(),
          fileId,
          fieldId,
          value,
        });
        if (error) unsaved.push(fieldId);
      }
    }

    if (unsaved.length > 0) {
      throw new ApiFailure(`${unsaved.length} metadata field(s) could not be saved`, 500, {
        fieldIds: unsaved,
      });
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "file.metadata_update",
      entityType: "file",
      entityId: fileId,
      details: { name: file.name, changes },
    });

    return { success: true };
  }
);

/**
 * The names of these vendors or projects, refusing the request if any is not
 * in the caller's workspace (the scoped client filters to it).
 */
async function requireOwned(
  db: ScopedDb,
  table: "vendors" | "projects",
  ids: ReadonlySet<string>,
  refusal: string
): Promise<Map<string, string>> {
  if (ids.size === 0) return new Map();
  const { data } = await db
    .from(table)
    .select("id, name")
    .in("id", [...ids])
    .limit(ids.size);
  const found = new Map(
    ((data ?? []) as Array<{ id: string; name: string }>).map((row) => [row.id, row.name])
  );
  if ([...ids].some((id) => !found.has(id))) throw badRequest(refusal);
  return found;
}
