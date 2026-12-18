import { withTenant, badRequest } from "@/lib/api-route";
import { isTimeZone } from "@/lib/timezone";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { settingsChanges } from "@/lib/settings-changes";
import { z, nonEmptyString, formatZodError } from "@/lib/validation";
import { SECTION_SETTING_KEYS } from "@/lib/workspace-sections";
import { LEAD_TIME_OPTIONS_KEY } from "@/lib/lead-times";
import { MAX_UPLOAD_SIZE_MB_CEILING, parseExtensions } from "@/lib/upload-limits";
import {
  ISSUE_CUSTOM_FIELDS,
  ISSUE_FIELD_LABEL_MAX,
  ISSUE_SEVERITIES_MAX,
  ISSUE_SEVERITY_MAX,
} from "@/lib/issues";

/**
 * Settings another page owns and writes through its own route. This page does
 * not show them, so a save here carries the stored value forward rather than
 * wiping it — the save replaces the whole settings object.
 */
const KEPT_KEYS = [LEAD_TIME_OPTIONS_KEY] as const;

const SETTINGS_KEYS = [
  // Checked before every upload and new version (lib/upload-limits.ts).
  // Either may be absent: no limit beyond the platform's 5 GB, every type.
  // "requireCheckoutComment" and "autoReleasePrefix" were here, shown and
  // saved, and nothing read them: check-out takes no comment and releases are
  // not numbered. Both are gone rather than left to mislead.
  "maxUploadSizeMb",
  "allowedExtensions",
  // The two the email sender reads (src/lib/email/send.ts). `emailReplyTo`
  // was read there but never allow-listed here, and a save replaces the
  // whole settings object — so a value set any other way was wiped on the
  // next visit to this page. `digestFrequency` is gone from the list: it was
  // shown, saved, and read by nothing; every email goes out immediately.
  "emailNotifications",
  "emailReplyTo",
  "partNumberMode",
  "partNumberPrefix",
  "partNumberPadding",
  // Refuse an approval from the person who raised the request. Off by
  // default — see docs/decisions/self-approval.md for why a hard block is the
  // wrong default for a team this size.
  "blockSelfApproval",
  // A released file is reopened only on behalf of a draft ECO. Off by default.
  // Enforced in lib/file-transition.ts and files/bulk-transition (see
  // lib/file-reopen.ts).
  "reopenRequiresEco",
  // "OPEN" (default) or "LOCKED". When LOCKED, `parts.unitCost` is read-only
  // in the app so only a source of cost truth writes it; `estimatedCost` stays
  // open either way. See docs/decisions/erp-ownership.md.
  "costSource",
  // Issues: the severities a workspace ranks by, in order (none hides the
  // field), and whether reports ask for a customer (on unless false). Read by
  // lib/issues.ts; the issue routes check a severity against the list.
  "issueSeverities",
  "issueCustomerField",
  // The labels of a workspace's own issue fields, by slot (none hides it).
  "issueField1",
  "issueField2",
  // Projects, Updates and Lead Times, each on unless set to false
  // (lib/workspace-sections.ts).
  ...SECTION_SETTING_KEYS,
  // The workspace's clock: what counts as late, when scheduled email goes
  // out, and the zone for anyone whose browser has not said
  // (docs/plans/timezones.md). Checked with `isTimeZone` below.
  "timezone",
] as const;

const UpdateSettingsSchema = z.object({
  name: nonEmptyString,
  settings: z.record(z.string(), z.unknown()).optional(),
});

// The sender checks `emailNotifications === false` and passes `emailReplyTo`
// straight to the provider, so each has to be the shape it expects: a real
// boolean, not the string "false", and an address or nothing.
const EmailSettingsSchema = z.object({
  emailNotifications: z.boolean().optional(),
  emailReplyTo: z.string().trim().email().or(z.literal("")).optional(),
});

// An empty size box is "no limit", stored as nothing rather than 0.
const UploadSettingsSchema = z.object({
  maxUploadSizeMb: z
    .number()
    .int("Maximum upload size must be a whole number of MB")
    .min(1, "Maximum upload size must be at least 1 MB")
    .max(
      MAX_UPLOAD_SIZE_MB_CEILING,
      `Maximum upload size can be at most ${MAX_UPLOAD_SIZE_MB_CEILING} MB`
    )
    .nullable()
    .optional(),
  allowedExtensions: z.string().max(1000).optional(),
});

// The order typed is the order offered, so duplicates go and the rest keep
// their place. An empty list is stored as nothing: the field is hidden.
const IssueSettingsSchema = z.object({
  issueSeverities: z
    .array(
      z
        .string()
        .trim()
        .max(ISSUE_SEVERITY_MAX, `Keep each severity under ${ISSUE_SEVERITY_MAX} characters`)
    )
    .optional()
    .transform((list) => (list ? [...new Set(list.filter((value) => value.length > 0))] : list))
    .refine((list) => !list || list.length <= ISSUE_SEVERITIES_MAX, {
      message: `Use at most ${ISSUE_SEVERITIES_MAX} severities`,
    }),
  issueCustomerField: z.boolean().optional(),
  issueField1: z
    .string()
    .trim()
    .max(ISSUE_FIELD_LABEL_MAX, `Keep a field's name under ${ISSUE_FIELD_LABEL_MAX} characters`)
    .optional(),
  issueField2: z
    .string()
    .trim()
    .max(ISSUE_FIELD_LABEL_MAX, `Keep a field's name under ${ISSUE_FIELD_LABEL_MAX} characters`)
    .optional(),
});

export const GET = withTenant({}, async ({ db }) => {
  // `tenants` is scoped by its own primary key, so this reads the caller's
  // tenant and no other.
  const { data: tenant } = await db.from("tenants").select("name, settings").maybeSingle();

  return {
    name: tenant?.name ?? "",
    settings: (tenant?.settings as Record<string, unknown> | null) ?? {},
  };
});

export const PUT = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, body: UpdateSettingsSchema },
  async ({ db, tenantUser, body }) => {
    // Sanitize settings — only allow known keys to prevent setting arbitrary
    // attributes on the tenant row. The schema accepts any record; this
    // additional filter enforces the allow-list.
    const sanitized: Record<string, unknown> = {};
    if (body.settings) {
      for (const key of SETTINGS_KEYS) {
        if (key in body.settings) sanitized[key] = body.settings[key];
      }
      const email = EmailSettingsSchema.safeParse(sanitized);
      if (!email.success) {
        throw badRequest("Check the email settings", formatZodError(email.error));
      }
      const upload = UploadSettingsSchema.safeParse(sanitized);
      if (!upload.success) {
        throw badRequest("Check the file settings", formatZodError(upload.error));
      }
      if (upload.data.maxUploadSizeMb == null) delete sanitized.maxUploadSizeMb;
      if (upload.data.allowedExtensions !== undefined) {
        const list = parseExtensions(upload.data.allowedExtensions);
        if (list.length > 0) sanitized.allowedExtensions = list.join(", ");
        else delete sanitized.allowedExtensions;
      }
      const issues = IssueSettingsSchema.safeParse(sanitized);
      if (!issues.success) {
        throw badRequest("Check the issue settings", formatZodError(issues.error));
      }
      if (issues.data.issueSeverities?.length) {
        sanitized.issueSeverities = issues.data.issueSeverities;
      } else {
        delete sanitized.issueSeverities;
      }
      // A field with no name is stored as nothing: hidden, its values kept.
      for (const { setting } of ISSUE_CUSTOM_FIELDS) {
        const label = issues.data[setting];
        if (label) sanitized[setting] = label;
        else delete sanitized[setting];
      }
      // A zone `Intl` knows, or none. Never checked against
      // `Intl.supportedValuesOf`, which leaves out zones browsers report.
      if ("timezone" in sanitized) {
        const zone = typeof sanitized.timezone === "string" ? sanitized.timezone.trim() : "";
        if (zone === "") delete sanitized.timezone;
        else if (!isTimeZone(zone)) {
          throw badRequest("Check the timezone", {
            timezone: `"${zone}" is not a timezone. Use a name like America/Phoenix.`,
          });
        } else sanitized.timezone = zone;
      }
      // An empty reply-to is "none"; keep the row clean rather than storing "".
      if (email.data.emailReplyTo === "") delete sanitized.emailReplyTo;
      else if (email.data.emailReplyTo) sanitized.emailReplyTo = email.data.emailReplyTo;
    }

    const { data: current, error: readError } = await db
      .from("tenants")
      .select("name, settings")
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    const stored = (current?.settings as Record<string, unknown> | null) ?? {};
    for (const key of KEPT_KEYS) {
      if (key in stored) sanitized[key] = stored[key];
    }

    // `blockSelfApproval` lives in here, so a discarded failure means an
    // admin turns on a control, is told it saved, and every approval keeps
    // running without it.
    const { error } = await db.from("tenants").update({
      name: body.name,
      settings: sanitized,
      updatedAt: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "settings.update",
      entityType: "tenant",
      entityId: tenantUser.tenantId,
      // What changed, old and new: the page saves everything at once, so a
      // row without this cannot say what the admin did.
      details: {
        name: body.name,
        changes: settingsChanges(
          { name: (current?.name as string | undefined) ?? "", settings: stored },
          { name: body.name, settings: sanitized }
        ),
      },
    });

    return { success: true };
  }
);
