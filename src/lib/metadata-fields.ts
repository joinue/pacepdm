/**
 * Metadata fields: the custom properties every file carries, defined per
 * workspace under Admin → Metadata and filled in on a file's Properties tab.
 *
 * One `metadata_values.value` text column holds every type, so this module is
 * where a value is checked against its field before it is stored, and where
 * the admin screen and the file panel agree on what each type is called.
 */

export const METADATA_FIELD_TYPES = [
  "TEXT",
  "NUMBER",
  "DATE",
  "BOOLEAN",
  "SELECT",
  "URL",
  "VENDOR",
  "PROJECT",
] as const;

export type MetadataFieldType = (typeof METADATA_FIELD_TYPES)[number];

/** What the admin screen calls each type, in the order it offers them. */
export const METADATA_FIELD_TYPE_LABELS: Record<MetadataFieldType, string> = {
  TEXT: "Text",
  NUMBER: "Number",
  DATE: "Date",
  BOOLEAN: "Yes/No",
  SELECT: "Dropdown",
  URL: "Link",
  VENDOR: "Vendor",
  PROJECT: "Project",
};

/** One line under each type in the admin's type picker. */
export const METADATA_FIELD_TYPE_HINTS: Record<MetadataFieldType, string> = {
  TEXT: "Any text",
  NUMBER: "A number, with an optional unit such as kg or mm",
  DATE: "A calendar date",
  BOOLEAN: "Yes or no",
  SELECT: "One of a list you set",
  URL: "A web address, opened from the file",
  VENDOR: "A vendor from the Vendors list; new ones can be added as you pick",
  PROJECT: "A project on the project board",
};

export function isMetadataFieldType(value: string): value is MetadataFieldType {
  return (METADATA_FIELD_TYPES as readonly string[]).includes(value);
}

export function metadataFieldTypeLabel(type: string): string {
  return isMetadataFieldType(type) ? METADATA_FIELD_TYPE_LABELS[type] : type;
}

/**
 * Units offered for a Number field, by what they measure. A unit is a label
 * shown beside the value ("0.35 kg"); nothing is converted, so a field holds
 * one unit and an admin picks it once. Anything not listed can be typed.
 */
export const UNIT_GROUPS: ReadonlyArray<{ label: string; units: readonly string[] }> = [
  { label: "Mass", units: ["g", "kg", "oz", "lb"] },
  { label: "Length", units: ["µm", "mm", "cm", "m", "in", "ft"] },
  { label: "Area", units: ["mm²", "cm²", "m²", "in²", "ft²"] },
  { label: "Volume", units: ["mm³", "cm³", "L", "in³", "ft³", "gal"] },
  { label: "Time", units: ["s", "min", "h", "days", "weeks"] },
  { label: "Temperature", units: ["°C", "°F"] },
  { label: "Pressure", units: ["kPa", "MPa", "bar", "psi"] },
  { label: "Force and torque", units: ["N", "kN", "lbf", "N·m", "lbf·ft"] },
  { label: "Electrical", units: ["V", "A", "W", "kW", "Ω"] },
  { label: "Hardness", units: ["HRC", "HRB", "HV", "HB"] },
  { label: "Surface roughness", units: ["Ra µm", "Ra µin"] },
  { label: "Money", units: ["USD", "EUR", "GBP", "CAD", "JPY", "CNY"] },
  { label: "Count", units: ["pcs", "%"] },
];

/** The longest unit an admin may type. Units are short labels, not notes. */
export const MAX_UNIT_LENGTH = 16;

export interface MetadataFieldDef {
  id: string;
  name: string;
  fieldType: string;
  options: string[] | null;
  isRequired: boolean;
  unit?: string | null;
}

/**
 * A value as it is stored, or why it cannot be. Empty means "clear the
 * field". Vendor and project ids are only checked for shape here; the route
 * checks they belong to the caller's workspace.
 */
export function normalizeMetadataValue(
  field: Pick<MetadataFieldDef, "name" | "fieldType" | "options">,
  raw: string | number | boolean
): { ok: true; value: string } | { ok: false; error: string } {
  const value = typeof raw === "string" ? raw.trim() : String(raw);
  if (value === "") return { ok: true, value: "" };

  switch (field.fieldType) {
    case "NUMBER": {
      const n = Number(value);
      if (!Number.isFinite(n)) return { ok: false, error: `${field.name} must be a number.` };
      return { ok: true, value: String(n) };
    }
    case "DATE":
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
        return { ok: false, error: `${field.name} must be a date.` };
      }
      return { ok: true, value };
    case "BOOLEAN":
      if (value !== "true" && value !== "false") {
        return { ok: false, error: `${field.name} must be yes or no.` };
      }
      return { ok: true, value };
    case "SELECT":
      if (!(field.options ?? []).includes(value)) {
        return { ok: false, error: `"${value}" is not one of ${field.name}'s options.` };
      }
      return { ok: true, value };
    case "URL": {
      const href = linkHref(value);
      if (!href) return { ok: false, error: `${field.name} must be a web address.` };
      return { ok: true, value };
    }
    default:
      return { ok: true, value };
  }
}

/**
 * Where a Link field's value goes when opened, or null if it is not a web
 * address. "acme.com/spec" is taken as https; any scheme but http(s) is
 * refused, so a value cannot become a `javascript:` link.
 */
export function linkHref(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname.includes(".") && url.hostname !== "localhost") return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** A Number value with its field's unit: "0.35 kg", or "0.35" with none. */
export function withUnit(value: string, unit: string | null | undefined): string {
  return unit ? `${value} ${unit}` : value;
}

/**
 * A dropdown's options after an edit, and which stored values must follow a
 * renamed option. `edits` is the list as the admin left it, each row naming
 * the option it started as (null for a new one).
 */
export function planOptionEdit(
  edits: ReadonlyArray<{ from: string | null; to: string }>
):
  | { ok: true; options: string[]; renames: Array<{ from: string; to: string }> }
  | { ok: false; error: string } {
  const options: string[] = [];
  const renames: Array<{ from: string; to: string }> = [];
  const seen = new Set<string>();
  for (const { from, to } of edits) {
    const name = to.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) return { ok: false, error: `"${name}" is listed twice.` };
    seen.add(key);
    options.push(name);
    if (from !== null && from !== name) renames.push({ from, to: name });
  }
  if (options.length === 0) return { ok: false, error: "A dropdown needs at least one option." };
  return { ok: true, options, renames };
}
