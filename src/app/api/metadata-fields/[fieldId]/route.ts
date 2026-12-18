import { withTenant, badRequest, conflict, notFound, serverError } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { fieldChanges } from "@/lib/audit-changes";
import { z, uuid as uuidSchema } from "@/lib/validation";
import { IN_FILTER_CHUNK, selectAllIn } from "@/lib/paged-query";
import { MAX_UNIT_LENGTH, planOptionEdit } from "@/lib/metadata-fields";

const ParamsSchema = z.object({ fieldId: uuidSchema });

const UpdateFieldSchema = z.object({
  name: z.string().trim().min(1, "Must not be empty").optional(),
  /**
   * A dropdown's options as the admin left them, each naming the option it
   * started as (null for one added). A renamed option carries the files that
   * chose it; a removed one stays on those files until someone changes it.
   */
  options: z.array(z.object({ from: z.string().nullable(), to: z.string() })).optional(),
  unit: z.string().trim().max(MAX_UNIT_LENGTH).nullable().optional(),
});

interface FieldRow {
  id: string;
  name: string;
  fieldType: string;
  options: string[] | null;
  unit: string | null;
}

/**
 * PATCH /api/metadata-fields/[fieldId]: rename a field, edit a dropdown's
 * options, or set a Number field's unit. A unit can be named while there is
 * none, but not changed once any file holds a value in it.
 *
 * The type is fixed once a field exists: every file's value was written for
 * it, and a Number turned Vendor would leave them all meaningless. To change
 * type, delete the field and add it again.
 */
export const PATCH = withTenant(
  { permission: PERMISSIONS.ADMIN_METADATA, params: ParamsSchema, body: UpdateFieldSchema },
  async ({ db, tenantUser, params, body }) => {
    const { data: found } = await db
      .from("metadata_fields")
      .select("id, name, fieldType, options, unit")
      .eq("id", params.fieldId)
      .maybeSingle();
    const field = found as FieldRow | null;
    if (!field) throw notFound("Field not found");

    const updates: Partial<FieldRow> & { updatedAt?: string } = {};
    if (body.name !== undefined && body.name !== field.name) updates.name = body.name;

    let renames: Array<{ from: string; to: string }> = [];
    if (body.options !== undefined) {
      if (field.fieldType !== "SELECT") throw badRequest("Only a dropdown has options.");
      const plan = planOptionEdit(body.options);
      if (!plan.ok) throw badRequest(plan.error);
      // Only an option the field really had can be renamed.
      const had = new Set(field.options ?? []);
      renames = plan.renames.filter((r) => had.has(r.from));
      updates.options = plan.options;
    }

    if (body.unit !== undefined) {
      if (field.fieldType !== "NUMBER") throw badRequest("Only a number field has a unit.");
      const unit = body.unit?.trim() || null;
      // Naming the unit of bare numbers is fine; changing "kg" to "lb" under
      // values already entered would silently make each one mean something
      // else. Same rule as part fields (docs/plans/process-products.md).
      if (field.unit && unit !== field.unit) {
        // lint-conventions-allow: child-table-direct-query — keyed on the field
        // resolved through the scoped client above.
        const { count } = await db
          .from("metadata_values")
          .select("id", { count: "exact", head: true })
          .eq("fieldId", field.id);
        if ((count ?? 0) > 0) {
          throw conflict(
            `${count} file${count === 1 ? " has" : "s have"} a ${field.name} in ${field.unit}, so its unit cannot change. Add a new field in the new unit instead.`
          );
        }
      }
      updates.unit = unit;
    }

    if (Object.keys(updates).length === 0) return field;

    // Files that chose a renamed option move with it. The rows are read
    // before any is written, so swapping two names does not merge them.
    if (renames.length > 0) {
      // lint-conventions-allow: child-table-direct-query — keyed on the field
      // resolved through the scoped client above.
      const rows = await selectAllIn<{ id: string; value: string }>(
        renames.map((r) => r.from),
        (chunk, from, to) =>
          db
            .from("metadata_values")
            .select("id, value")
            .eq("fieldId", field.id)
            .in("value", chunk)
            .order("id")
            .range(from, to)
      );
      for (const { from, to } of renames) {
        const ids = rows.filter((row) => row.value === from).map((row) => row.id);
        for (let i = 0; i < ids.length; i += IN_FILTER_CHUNK) {
          // lint-conventions-allow: child-table-direct-query — rows read above.
          const { error } = await db
            .from("metadata_values")
            .update({ value: to })
            .eq("fieldId", field.id)
            .in("id", ids.slice(i, i + IN_FILTER_CHUNK));
          if (error) {
            throw serverError(
              `Could not move files from "${from}" to "${to}". The field was not changed.`,
              error
            );
          }
        }
      }
    }

    const { data: saved, error } = await db
      .from("metadata_fields")
      .update({ ...updates, updatedAt: new Date().toISOString() })
      .eq("id", field.id)
      .select("*")
      .single();
    if (error) {
      if (error.code === "23505") throw conflict("A field with this name already exists");
      throw serverError("Could not save the field.", error);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "metadata_field.update",
      entityType: "metadata_field",
      entityId: field.id,
      details: {
        name: saved.name,
        changes: fieldChanges(
          {
            name: field.name,
            options: field.options?.join(", ") ?? null,
            unit: field.unit,
          },
          {
            ...(updates.name !== undefined ? { name: updates.name } : {}),
            ...(updates.options !== undefined ? { options: updates.options?.join(", ") } : {}),
            ...(updates.unit !== undefined ? { unit: updates.unit } : {}),
          },
          ["name", "options", "unit"]
        ),
        ...(renames.length > 0 ? { renamedOptions: renames } : {}),
      },
    });

    return saved;
  }
);
