import type { AuditValue } from "@/lib/audit";
import { describeChanges, type AuditChanges } from "@/lib/audit-changes";
import { SECTION_IDS, WORKSPACE_SECTIONS } from "@/lib/workspace-sections";

/**
 * What a save on Admin → Settings changed, for its audit row.
 *
 * The page saves every setting at once, so "settings were saved" says
 * nothing: the row records each value that differs, old and new, and the
 * audit log reads it back as a sentence ("Maximum upload size: none → 200 MB").
 */
export type SettingsChanges = AuditChanges;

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
  timezone: "Timezone",
  ...Object.fromEntries(
    SECTION_IDS.map((id) => [
      WORKSPACE_SECTIONS[id].setting,
      `${WORKSPACE_SECTIONS[id].label} section`,
    ])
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

/** "Maximum upload size: none → 200 MB. Issues section: on → off." */
export function describeSettingsChanges(changes: unknown): string | null {
  return describeChanges(changes, {
    labels: LABELS,
    show: (key, value) =>
      key === "maxUploadSizeMb" && typeof value === "number" ? `${value} MB` : null,
  });
}
