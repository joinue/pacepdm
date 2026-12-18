/**
 * Finding files by their custom properties: "Material contains 6061",
 * "Vendor is Acme", "Weight between 1 and 5". The search page builds these,
 * the search route answers them, and saved searches keep them.
 *
 * One value column holds every type as text (see metadata-fields.ts), so a
 * condition is tested here in code, not by the database: "10" sorts before
 * "9" as text, and a number range has to compare numbers.
 */

import { z } from "zod";

export const PropertyConditionSchema = z.discriminatedUnion("op", [
  /** Text and links: the value contains this, any case. */
  z.object({ fieldId: z.string().min(1), op: z.literal("contains"), value: z.string().min(1) }),
  /** Dropdown, yes/no, vendor, project: the value is one of these (none yet while editing). */
  z.object({
    fieldId: z.string().min(1),
    op: z.literal("is"),
    values: z.array(z.string().min(1)).min(1).max(50),
    /**
     * What a vendor or project id was called when it was picked, so a saved
     * search can name it without reading every vendor. Display only.
     */
    labels: z.array(z.string()).optional(),
  }),
  /** Number or date: at least `min`, at most `max`, either may be open. */
  z.object({
    fieldId: z.string().min(1),
    op: z.literal("range"),
    min: z.string().optional(),
    max: z.string().optional(),
  }),
  /** Any value at all. */
  z.object({ fieldId: z.string().min(1), op: z.literal("set") }),
]);

export type PropertyCondition = z.infer<typeof PropertyConditionSchema>;

/** At most this many at once: each is a read of every value its field holds. */
export const MAX_PROPERTY_CONDITIONS = 8;

export const PropertyConditionsSchema = z
  .array(PropertyConditionSchema)
  .max(MAX_PROPERTY_CONDITIONS, `At most ${MAX_PROPERTY_CONDITIONS} property filters at once.`);

/** The conditions from a URL parameter, or why they cannot be read. */
export function parsePropertyConditions(
  raw: string | undefined | null
): { ok: true; conditions: PropertyCondition[] } | { ok: false; error: string } {
  if (!raw) return { ok: true, conditions: [] };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, error: "The property filters could not be read." };
  }
  const parsed = PropertyConditionsSchema.safeParse(json);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Bad property filter." };
  }
  return { ok: true, conditions: parsed.data.filter(isComplete) };
}

/** A condition with something to test: a range needs an end, a list a value. */
export function isComplete(condition: PropertyCondition): boolean {
  switch (condition.op) {
    case "contains":
      return condition.value.trim() !== "";
    case "is":
      return condition.values.length > 0;
    case "range":
      return !!condition.min?.trim() || !!condition.max?.trim();
    default:
      return true;
  }
}

/**
 * Whether a stored value meets a condition. `fieldType` decides how a range
 * compares: numbers as numbers, dates (YYYY-MM-DD) as text, which orders them.
 */
export function valueMatches(
  fieldType: string,
  condition: PropertyCondition,
  value: string
): boolean {
  if (value === "") return false;
  switch (condition.op) {
    case "set":
      return true;
    case "contains":
      return value.toLowerCase().includes(condition.value.trim().toLowerCase());
    case "is":
      return condition.values.includes(value);
    case "range": {
      const min = condition.min?.trim() || null;
      const max = condition.max?.trim() || null;
      if (fieldType === "NUMBER") {
        const n = Number(value);
        if (!Number.isFinite(n)) return false;
        if (min !== null && n < Number(min)) return false;
        if (max !== null && n > Number(max)) return false;
        return true;
      }
      if (min !== null && value < min) return false;
      if (max !== null && value > max) return false;
      return true;
    }
  }
}

/** Which conditions a field type can take, in the order the page offers them. */
export function conditionOpsFor(fieldType: string): PropertyCondition["op"][] {
  switch (fieldType) {
    case "NUMBER":
    case "DATE":
      return ["range", "set"];
    case "SELECT":
    case "BOOLEAN":
    case "VENDOR":
    case "PROJECT":
      return ["is", "set"];
    default:
      return ["contains", "set"];
  }
}

/** A short reading of a condition, for a chip or a saved search: "Weight 1–5 lb". */
export function describeCondition(
  field: { name: string; fieldType: string; unit?: string | null },
  condition: PropertyCondition,
  nameOf: (id: string) => string = (id) => id
): string {
  switch (condition.op) {
    case "set":
      return `${field.name} is set`;
    case "contains":
      return `${field.name} contains "${condition.value}"`;
    case "is": {
      const shown = condition.values.map((v, i) =>
        field.fieldType === "BOOLEAN"
          ? v === "true"
            ? "Yes"
            : "No"
          : field.fieldType === "VENDOR" || field.fieldType === "PROJECT"
            ? (condition.labels?.[i] ?? nameOf(v))
            : v
      );
      return `${field.name} is ${shown.join(" or ")}`;
    }
    case "range": {
      const unit = field.unit ? ` ${field.unit}` : "";
      const { min, max } = condition;
      if (min && max) return `${field.name} ${min}–${max}${unit}`;
      if (min) return `${field.name} ≥ ${min}${unit}`;
      return `${field.name} ≤ ${max}${unit}`;
    }
  }
}
