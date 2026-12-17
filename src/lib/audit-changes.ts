import type { AuditValue } from "@/lib/audit";

/**
 * What an edit changed, for its audit row: each field that differs, old and
 * new. An edit row that records only the record's name says nothing about
 * what the person did, so every edit route records `changes` in this shape:
 * `{ changes: { website: { from: null, to: "acme.com" } } }`. The audit log
 * reads it back with `describeChanges`.
 */
export type AuditChanges = Record<string, { from: AuditValue; to: AuditValue }>;

const toAudit = (value: unknown): AuditValue =>
  value === undefined ? null : (JSON.parse(JSON.stringify(value)) as AuditValue);

/** "" and absent are both "nothing": a field cleared from null to "" did not change. */
const blank = (value: unknown) => (value === undefined || value === "" ? null : value);

/**
 * The fields of `keys` (all of either side's when omitted) whose value differs
 * between `before` and `after`. A key `after` does not carry is not compared:
 * a partial update leaves it as it was.
 */
export function fieldChanges(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  keys: readonly string[] = [...new Set([...Object.keys(before), ...Object.keys(after)])]
): AuditChanges {
  const changes: AuditChanges = {};
  for (const key of keys) {
    if (!(key in after)) continue;
    const from = blank(before[key]);
    const to = blank(after[key]);
    if (JSON.stringify(from) !== JSON.stringify(to)) {
      changes[key] = { from: toAudit(from), to: toAudit(to) };
    }
  }
  return changes;
}

/** Fields whose key, put into words, would read badly ("Is active"). */
const COMMON_LABELS: Record<string, string> = {
  isActive: "Active",
  isDefault: "Default",
  isInitial: "Initial state",
  isFinal: "Final state",
};

/** `unitCost` → "Unit cost". */
function fieldLabel(field: string): string {
  if (COMMON_LABELS[field]) return COMMON_LABELS[field];
  const words = field
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const LONG = 80;

function showValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "none";
  if (typeof value === "boolean") return value ? "on" : "off";
  if (Array.isArray(value)) return value.length ? value.map(showValue).join(", ") : "none";
  const shown = typeof value === "object" ? JSON.stringify(value) : String(value);
  return shown.length > LONG ? `${shown.slice(0, LONG - 1)}…` : shown;
}

export type DescribeOptions = {
  /** A field's name as a person knows it; the key in words otherwise. */
  labels?: Record<string, string>;
  /** A value in words, for a field whose raw value needs a unit or a lookup. */
  show?: (key: string, value: unknown) => string | null;
};

/**
 * "Website: none → acme.com. Permissions: added Edit files; removed Delete files."
 * Null when the row carries no `changes`, so an older row falls through to
 * whatever the caller shows for it.
 */
export function describeChanges(changes: unknown, options: DescribeOptions = {}): string | null {
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) return null;
  const entries = Object.entries(changes as Record<string, { from?: unknown; to?: unknown }>);
  if (entries.length === 0) return "Saved with no changes.";
  const show = (key: string, value: unknown) => options.show?.(key, value) ?? showValue(value);
  return entries
    .map(([key, change]) => {
      const label = options.labels?.[key] ?? fieldLabel(key);
      const { from, to } = change ?? {};
      if (Array.isArray(from) && Array.isArray(to)) {
        const added = to.filter((v) => !from.includes(v));
        const removed = from.filter((v) => !to.includes(v));
        const said = [
          added.length ? `added ${added.map((v) => show(key, v)).join(", ")}` : "",
          removed.length ? `removed ${removed.map((v) => show(key, v)).join(", ")}` : "",
        ].filter(Boolean);
        if (said.length) return `${label}: ${said.join("; ")}.`;
      }
      return `${label}: ${show(key, from)} → ${show(key, to)}.`;
    })
    .join(" ");
}
