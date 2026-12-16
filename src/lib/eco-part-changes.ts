/**
 * The design fields an ECO changes on a part.
 *
 * A released part's name, description, category, material, weight and unit
 * are locked: they are what was released (lib/part-lock.ts). The lock said
 * "raise an ECO", and an ECO had nowhere to put the change, so the only way
 * to correct a released part's material was an admin editing it by hand,
 * with no approval behind it.
 *
 * A part item on an ECO now carries the new values
 * (`eco_items.proposedChanges`, migration 083). They are reviewed with the
 * ECO and applied by `implement_eco` when it is released, with the part's
 * next revision.
 *
 * The part number is not here: it is the part's identity, and an ECO that
 * renumbered a part would break every link made by number. Neither are
 * revision and state, which the release itself sets.
 *
 * No server imports: safe in client components. The same seven keys are the
 * only ones `implement_eco` reads.
 */

export const ECO_CHANGE_FIELDS = [
  "name",
  "description",
  "category",
  "material",
  "weight",
  "weightUnit",
  "unit",
] as const;
export type EcoChangeField = (typeof ECO_CHANGE_FIELDS)[number];

/** New values by field. `null` clears a field that may be empty. */
export type PartChanges = Partial<Record<EcoChangeField, string | number | null>>;

export const ECO_CHANGE_LABELS: Record<EcoChangeField, string> = {
  name: "Name",
  description: "Description",
  category: "Category",
  material: "Material",
  weight: "Weight",
  weightUnit: "Weight unit",
  unit: "Unit",
};

/** A part cannot be without these, so an ECO cannot clear them. */
const REQUIRED: ReadonlySet<EcoChangeField> = new Set(["name", "category", "unit"]);

/**
 * What a stored `proposedChanges` value holds, with anything that is not one
 * of the seven fields, or not a value such a field can take, dropped. Never
 * throws: the column is jsonb and could hold anything.
 */
export function readPartChanges(stored: unknown): PartChanges {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};
  const out: PartChanges = {};
  for (const field of ECO_CHANGE_FIELDS) {
    if (!(field in stored)) continue;
    const value = (stored as Record<string, unknown>)[field];
    if (field === "weight") {
      if (value === null || (typeof value === "number" && Number.isFinite(value)))
        out.weight = value;
      continue;
    }
    if (value === null) {
      if (!REQUIRED.has(field)) out[field] = null;
    } else if (typeof value === "string") {
      const text = value.trim();
      if (text) out[field] = text;
      else if (!REQUIRED.has(field)) out[field] = null;
    }
  }
  return out;
}

/**
 * The changes worth storing: what was asked for, less every field whose new
 * value is the one the part already has. An item that changes nothing stores
 * nothing, so "Rev B, no field changes" does not read as a change.
 */
export function partChangesFrom(
  part: Partial<Record<EcoChangeField, unknown>>,
  asked: unknown
): PartChanges {
  const changes = readPartChanges(asked);
  const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);
  for (const field of ECO_CHANGE_FIELDS) {
    if (field in changes && same(changes[field], part[field])) delete changes[field];
  }
  return changes;
}

/**
 * One line per changed field, for a person: "Material: AL6061 → AL7075" when
 * the values being replaced are known, "Material: AL7075" when they are not.
 */
export function describePartChanges(
  changes: PartChanges,
  previous?: Partial<Record<EcoChangeField, unknown>>
): string[] {
  const show = (value: unknown) =>
    value === null || value === undefined || value === "" ? "none" : String(value);
  return ECO_CHANGE_FIELDS.filter((field) => field in changes).map((field) =>
    previous
      ? `${ECO_CHANGE_LABELS[field]}: ${show(previous[field])} → ${show(changes[field])}`
      : `${ECO_CHANGE_LABELS[field]}: ${show(changes[field])}`
  );
}
