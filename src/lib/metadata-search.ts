import { badRequest } from "@/lib/api-route";
import { selectAll, selectAllIn } from "@/lib/paged-query";
import { projectRefs } from "@/lib/project-store";
import type { TenantUser } from "@/lib/api-route";
import type { ScopedDb } from "@/lib/tenant-db";
import { ilikeExact } from "@/lib/validation";
import { valueMatches, type PropertyCondition } from "@/lib/metadata-filters";

export interface SearchField {
  id: string;
  name: string;
  fieldType: string;
  unit: string | null;
}

export interface PropertyMatch {
  /** Every file that meets all the conditions, deleted ones included. */
  fileIds: Set<string>;
  /** The conditions' fields, by id. */
  fields: Map<string, SearchField>;
  /** Each condition field's value on each matching file. */
  values: Map<string, Map<string, string>>;
}

/**
 * The files whose custom properties meet every condition.
 *
 * Each condition reads its field's values (narrowed by the database where it
 * can be, by `value` for "is" and ILIKE for "contains") and is then checked in
 * code, which is what compares a number range as numbers. The fields are read
 * through the scoped client first, so a condition naming another workspace's
 * field is refused before any value is read.
 */
export async function filesMatchingProperties(
  db: ScopedDb,
  conditions: readonly PropertyCondition[]
): Promise<PropertyMatch> {
  const fieldIds = [...new Set(conditions.map((c) => c.fieldId))];
  const { data } = await db
    .from("metadata_fields")
    .select("id, name, fieldType, unit")
    .in("id", fieldIds)
    .limit(fieldIds.length);
  const fields = new Map(((data ?? []) as SearchField[]).map((f) => [f.id, f]));
  if (fieldIds.some((id) => !fields.has(id))) {
    throw badRequest("A property in this search no longer exists. Remove it and search again.");
  }

  let fileIds: Set<string> | null = null;
  const values = new Map<string, Map<string, string>>();
  for (const condition of conditions) {
    const field = fields.get(condition.fieldId)!;
    // lint-conventions-allow: child-table-direct-query — keyed on a field just
    // read through the scoped client, so it is this workspace's.
    const rows = await selectAll<{ fileId: string; value: string }>((from, to) => {
      let q = db.from("metadata_values").select("fileId, value").eq("fieldId", field.id);
      if (condition.op === "is") q = q.in("value", condition.values);
      if (condition.op === "contains")
        q = q.ilike("value", `%${ilikeExact(condition.value.trim())}%`);
      return q.order("id").range(from, to);
    });

    const matched = new Set<string>();
    const byFile = values.get(field.id) ?? new Map<string, string>();
    for (const row of rows) {
      if (!valueMatches(field.fieldType, condition, row.value)) continue;
      if (fileIds && !fileIds.has(row.fileId)) continue;
      matched.add(row.fileId);
      byFile.set(row.fileId, row.value);
    }
    values.set(field.id, byFile);
    fileIds = matched;
    if (fileIds.size === 0) break;
  }

  return { fileIds: fileIds ?? new Set(), fields, values };
}

/**
 * How each matched value reads on a result: a vendor or project by name, a
 * yes/no as words, a number with its unit. A project is named only to someone
 * who can open the board.
 */
export async function propertyLabels(
  db: ScopedDb,
  viewer: TenantUser,
  canSeeProjects: boolean,
  match: PropertyMatch,
  fileIds: readonly string[]
): Promise<Map<string, Array<{ fieldId: string; name: string; value: string }>>> {
  const wanted = new Set(fileIds);
  const idsOf = (type: string) => {
    const out = new Set<string>();
    for (const [fieldId, byFile] of match.values) {
      if (match.fields.get(fieldId)?.fieldType !== type) continue;
      for (const [fileId, value] of byFile) if (wanted.has(fileId)) out.add(value);
    }
    return [...out];
  };
  const names = await referenceNames(db, viewer, canSeeProjects, idsOf("VENDOR"), idsOf("PROJECT"));

  const labels = new Map<string, Array<{ fieldId: string; name: string; value: string }>>();
  for (const [fieldId, byFile] of match.values) {
    const field = match.fields.get(fieldId)!;
    for (const [fileId, raw] of byFile) {
      if (!wanted.has(fileId)) continue;
      let value = names.label(field.fieldType, raw);
      if (field.fieldType === "BOOLEAN") value = raw === "true" ? "Yes" : "No";
      else if (field.fieldType === "NUMBER" && field.unit) value = `${raw} ${field.unit}`;
      const list = labels.get(fileId) ?? [];
      list.push({ fieldId, name: field.name, value });
      labels.set(fileId, list);
    }
  }
  return labels;
}

/**
 * The names of the vendors and projects some property values point at, and
 * how such a value reads: the name, "Deleted vendor" for one since removed,
 * and "Set" for a project to someone who cannot open the board. Any other
 * type's value reads as stored.
 */
export async function referenceNames(
  db: ScopedDb,
  viewer: TenantUser,
  canSeeProjects: boolean,
  vendorIds: readonly string[],
  projectIds: readonly string[]
): Promise<{ label: (fieldType: string, value: string) => string }> {
  const [vendors, projects] = await Promise.all([
    selectAllIn<{ id: string; name: string }>([...new Set(vendorIds)], (chunk, from, to) =>
      db.from("vendors").select("id, name").in("id", chunk).order("id").range(from, to)
    ),
    canSeeProjects ? projectRefs(db, viewer, projectIds) : Promise.resolve(new Map()),
  ]);
  const vendorNames = new Map(vendors.map((v) => [v.id, v.name]));
  return {
    label(fieldType, value) {
      if (fieldType === "VENDOR") return vendorNames.get(value) ?? "Deleted vendor";
      if (fieldType === "PROJECT") {
        return canSeeProjects ? (projects.get(value)?.name ?? "Deleted project") : "Set";
      }
      return value;
    },
  };
}
