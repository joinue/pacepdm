import type { AuditValue } from "@/lib/audit";
import { SECTION_IDS, WORKSPACE_SECTIONS } from "@/lib/workspace-sections";

/**
 * What a save on Admin → Settings changed, for its audit row.
 *
 * The page saves every setting at once, so "settings were saved" says
 * nothing: the row records each value that differs, old and new, and the
 * audit log reads it back as a sentence ("Maximum upload size: none → 200 MB").
 */
export type SettingsChanges = Record<string, { from: AuditValue; to: AuditValue }>;

const LABELS: Record<string, string> = {
  name: "Workspace name",
  maxUploadSizeMb: "Maximum upload size",
  allowedExtensions: "Allowed file types",
  emailNotifications: "Email notifications",
  emailReplyTo: "Reply-to address",
  partNumberMode: "Part numbering",
  partNumberPrefix: "Part number prefix",
  partNumberPadding: "Part number digits",
  blockSelfApproval: "Block self-approval",
  reopenRequiresEco: "Reopening needs an ECO",
  costSource: "Unit cost source",
  issueSeverities: "Issue severities",
  issueCustomerField: "Issue customer field",
  issueField1: "Issue field 1",
  issueField2: "Issue field 2",
  ...Object.fromEntries(
    SECTION_IDS.map((id) => [WORKSPACE_SECTIONS[id].setting, `${WORKSPACE_SECTIONS[id].label} section`])
  ),
};

/** Settings a workspace treats as on when they are absent. */
const ON_WHEN_ABSENT = new Set<string>([
  "emailNotifications",
  "issueCustomerField",
  ...SECTION_IDS.map((id) => WORKSPACE_SECTIONS[id].setting),
]);

const toAudit = (value: unknown): AuditValue =>
  value === undefined ? null : (JSON.parse(JSON.stringify(value)) as AuditValue);

/** Every key whose value differs between the two, old and new. */
export function settingsChanges(
  before: { name: string; settings: Record<string, unknown> },
  after: { name: string; settings: Record<string, unknown> }
): SettingsChanges {
  const changes: SettingsChanges = {};
  if (before.name !== after.name) changes.name = { from: before.name, to: after.name };
  const keys = new Set([...Object.keys(before.settings), ...Object.keys(after.settings)]);
  for (const key of keys) {
    const effective = (value: unknown) =>
      value === undefined && ON_WHEN_ABSENT.has(key) ? true : value;
    const from = effective(before.settings[key]);
    const to = effective(after.settings[key]);
    if (JSON.stringify(from) !== JSON.stringify(to)) {
      changes[key] = { from: toAudit(from), to: toAudit(to) };
    }
  }
  return changes;
}

function show(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "none";
  if (typeof value === "boolean") return value ? "on" : "off";
  if (Array.isArray(value)) return value.length ? value.join(", ") : "none";
  if (key === "maxUploadSizeMb" && typeof value === "number") return `${value} MB`;
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** "Maximum upload size: none → 200 MB. Issues section: on → off." */
export function describeSettingsChanges(changes: unknown): string | null {
  if (!changes || typeof changes !== "object") return null;
  const parts = Object.entries(changes as Record<string, { from?: unknown; to?: unknown }>).map(
    ([key, change]) =>
      `${LABELS[key] ?? key}: ${show(key, change?.from)} → ${show(key, change?.to)}.`
  );
  return parts.length ? parts.join(" ") : "Saved with no changes.";
}
