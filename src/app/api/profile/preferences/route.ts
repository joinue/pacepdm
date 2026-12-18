import { withTenant } from "@/lib/api-route";
import { NOTIFICATION_TYPES } from "@/lib/notification-types";
import { GETTING_STARTED_STEPS, readPreferences, storedPreferences } from "@/lib/user-preferences";
import { z } from "@/lib/validation";
import { isTimeZone } from "@/lib/timezone";
import { HOME_SECTION_IDS } from "@/lib/home-sections";

/**
 * The signed-in person's own preferences (`tenant_users.preferences`).
 *
 * No permission and no id: the only row either method can touch is the
 * caller's. Not audited: these are choices about what one person sees, and
 * nobody else can tell they were made.
 */

// Every key optional, so a client sends only what it changed. The muted list
// is checked against the same list of types the sender reads.
const PatchSchema = z.object({
  mutedInApp: z.array(z.enum(NOTIFICATION_TYPES)).max(NOTIFICATION_TYPES.length).optional(),
  gettingStartedDismissed: z.boolean().optional(),
  gettingStartedSkipped: z
    .array(z.enum(GETTING_STARTED_STEPS))
    .max(GETTING_STARTED_STEPS.length)
    .optional(),
  sectionsReviewed: z.boolean().optional(),
  // A zone `Intl` knows, or null for Automatic (docs/plans/timezones.md).
  // Checked with `isTimeZone`, never against `Intl.supportedValuesOf`, which
  // leaves out zones browsers report.
  timezone: z
    .string()
    .trim()
    .refine(isTimeZone, "Use a timezone name like America/Phoenix")
    .nullable()
    .optional(),
  // Customize Home. Section ids only; empty puts Home back as it came.
  homeOrder: z.array(z.enum(HOME_SECTION_IDS)).max(HOME_SECTION_IDS.length).optional(),
  homeHidden: z.array(z.enum(HOME_SECTION_IDS)).max(HOME_SECTION_IDS.length).optional(),
});

export const GET = withTenant({}, async ({ db, tenantUser }) => {
  const { data } = await db
    .from("tenant_users")
    .select("preferences")
    .eq("id", tenantUser.id)
    .maybeSingle();

  return { preferences: readPreferences(data?.preferences) };
});

export const PATCH = withTenant({ body: PatchSchema }, async ({ db, tenantUser, body }) => {
  // Merged over what is stored, as it is stored: a key this build does not
  // know (written by a newer one) survives a save from this one.
  const { data: current } = await db
    .from("tenant_users")
    .select("preferences")
    .eq("id", tenantUser.id)
    .maybeSingle();

  const patch = Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined));
  const next = { ...storedPreferences(current?.preferences), ...patch };

  const { error } = await db
    .from("tenant_users")
    .update({ preferences: next, updatedAt: new Date().toISOString() })
    .eq("id", tenantUser.id);
  if (error) throw new Error(error.message);

  return { preferences: readPreferences(next) };
});
