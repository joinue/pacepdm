import { withTenant, badRequest, conflict, notFound, serverError } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { v4 as uuid } from "uuid";
import { logAudit } from "@/lib/audit";
import { z, nonEmptyString } from "@/lib/validation";
import { MAX_UNIT_LENGTH, METADATA_FIELD_TYPES, planOptionEdit } from "@/lib/metadata-fields";

const CreateFieldSchema = z.object({
  name: nonEmptyString,
  fieldType: z.enum(METADATA_FIELD_TYPES).optional(),
  options: z.array(z.string()).nullable().optional(),
  unit: z.string().trim().max(MAX_UNIT_LENGTH).nullable().optional(),
  isRequired: z.boolean().optional(),
});

const DeleteFieldSchema = z.object({ fieldId: nonEmptyString });

/** A workspace has a handful of fields; this bounds the read all the same. */
const MAX_FIELDS = 500;

/**
 * GET /api/metadata-fields: the workspace's fields, in their order. Any
 * member: the search page filters by them and the vault shows them as
 * columns, and every file's Properties tab already lists them.
 */
export const GET = withTenant({}, async ({ db }) => {
  const { data, error } = await db
    .from("metadata_fields")
    .select("id, name, fieldType, options, unit, sortOrder")
    .order("sortOrder")
    .order("id")
    .limit(MAX_FIELDS);
  if (error) throw serverError("Could not read the workspace's fields.", error);
  return data ?? [];
});

/**
 * POST /api/metadata-fields: a new custom property for every file.
 *
 * A dropdown needs its options; a unit belongs only to a Number field and is
 * dropped from any other. Edits after creation go through
 * /api/metadata-fields/[fieldId].
 */
export const POST = withTenant(
  { permission: PERMISSIONS.ADMIN_METADATA, body: CreateFieldSchema },
  async ({ db, tenantUser, body }) => {
    const now = new Date().toISOString();
    const fieldType = body.fieldType || "TEXT";

    let options: string[] | null = null;
    if (fieldType === "SELECT") {
      const plan = planOptionEdit((body.options ?? []).map((to) => ({ from: null, to })));
      if (!plan.ok) throw badRequest(plan.error);
      options = plan.options;
    }
    const unit = fieldType === "NUMBER" ? body.unit?.trim() || null : null;

    // Get next sort order
    const { data: existing } = await db
      .from("metadata_fields")
      .select("sortOrder")
      .order("sortOrder", { ascending: false })
      .limit(1);

    const nextSort = existing && existing.length > 0 ? existing[0].sortOrder + 1 : 0;

    const { data: field, error } = await db
      .from("metadata_fields")
      .insert({
        id: uuid(),
        name: body.name,
        fieldType,
        options,
        unit,
        isRequired: body.isRequired || false,
        isSystem: false,
        sortOrder: nextSort,
        appliesTo: [],
        createdAt: now,
        updatedAt: now,
      })
      .select()
      .single();

    if (error) {
      if (error.code === "23505") throw conflict("A field with this name already exists");
      throw serverError("Could not create the field.", error);
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "metadata_field.create",
      entityType: "metadata_field",
      entityId: field.id,
      details: { name: body.name, fieldType, ...(unit ? { unit } : {}) },
    });

    return field;
  }
);

export const DELETE = withTenant(
  { permission: PERMISSIONS.ADMIN_METADATA, body: DeleteFieldSchema },
  async ({ db, tenantUser, body }) => {
    const { data: field } = await db
      .from("metadata_fields")
      .select("*")
      .eq("id", body.fieldId)
      .maybeSingle();

    if (!field) throw notFound("Field not found");

    // lint-conventions-allow: child-table-direct-query — parent resolved above through
    // the scoped client, which 404s on another tenant's fieldId before we reach here.
    //
    // Values first, because they are RESTRICT against the field. Both results
    // are checked: a discarded error here would report a deleted field that is
    // still on every form, and audit-log the deletion besides.
    const { error: valuesError } = await db
      .from("metadata_values")
      .delete()
      .eq("fieldId", body.fieldId);
    if (valuesError)
      throw serverError("Could not delete the field's values. Nothing was deleted.", valuesError);

    const { error: fieldError } = await db.from("metadata_fields").delete().eq("id", body.fieldId);
    if (fieldError) throw serverError("Could not delete the field.", fieldError);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "metadata_field.delete",
      entityType: "metadata_field",
      entityId: body.fieldId,
      details: { name: field.name },
    });

    return { success: true };
  }
);
