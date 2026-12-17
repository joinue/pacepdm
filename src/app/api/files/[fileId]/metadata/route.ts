import { v4 as uuid } from "uuid";
import { withTenant, ApiFailure, conflict, notFound, serverError } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { fieldChanges, type AuditChanges } from "@/lib/audit-changes";
import { z, uuid as uuidSchema, optionalString } from "@/lib/validation";
import { loadFile } from "@/lib/folder-access-guards";
import { fileChangeRefusal } from "@/lib/eco-content-lock";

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
    // Their names label the audit row's changes.
    const fieldNames = new Map<string, string>();
    if (metadata && metadata.length > 0) {
      const fieldIds = Array.from(new Set(metadata.map((m) => m.fieldId)));
      const { data: ownedFields } = await db
        .from("metadata_fields")
        .select("id, name")
        .in("id", fieldIds);
      for (const f of (ownedFields ?? []) as Array<{ id: string; name: string }>) {
        fieldNames.set(f.id, f.name);
      }
      const ownedIds = new Set(fieldNames.keys());
      if (fieldIds.some((id) => !ownedIds.has(id))) {
        throw notFound("One or more metadata fields not found");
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
    for (const { fieldId, value } of metadata ?? []) {
      // lint-conventions-allow: child-table-direct-query — keyed on the file
      // loadFile resolved, and on a field checked against the tenant above.
      const { data: existing } = await db
        .from("metadata_values")
        .select("id, value")
        .eq("fileId", fileId)
        .eq("fieldId", fieldId)
        .maybeSingle();
      Object.assign(
        changes,
        fieldChanges(
          { [fieldNames.get(fieldId) ?? fieldId]: existing?.value ?? null },
          { [fieldNames.get(fieldId) ?? fieldId]: String(value) }
        )
      );

      if (existing) {
        // lint-conventions-allow: child-table-direct-query — the row just read.
        const { error } = await db
          .from("metadata_values")
          .update({ value: String(value) })
          .eq("id", existing.id);
        if (error) unsaved.push(fieldId);
      } else {
        // lint-conventions-allow: child-table-direct-query — as above.
        const { error } = await db.from("metadata_values").insert({
          id: uuid(),
          fileId,
          fieldId,
          value: String(value),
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
