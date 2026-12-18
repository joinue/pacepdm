import { withTenant, badRequest } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { previewForTenant } from "@/lib/project-notices";
import { minutesOf } from "@/lib/project-reminders";
import { isTimeZone, onWorkspaceClock, zonedInstant } from "@/lib/timezone";
import { isIsoDate } from "@/lib/projects";
import { z } from "@/lib/validation";

/**
 * GET /api/project-settings/preview — what the reminder job would send for
 * this workspace at a given moment, without sending or claiming anything.
 *
 * The settings page's "Preview" uses it to check the recipients before
 * reporting is switched on, which used to need the cron secret. It reads the
 * saved settings, not the form: what is previewed is what would run.
 *
 * `date` and `time` are a wall-clock moment on the workspace's own clock
 * ("Monday 09:00 in Phoenix"), not the browser's. Without them it is now.
 * Same permission as the settings: the answer names who is chased and told.
 */

const QuerySchema = z
  .object({
    // A real calendar date: "2027-02-31" would otherwise roll over to March.
    date: z.string().refine(isIsoDate, "Use a date like 2027-01-04").optional(),
    time: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a 24-hour time like 09:00")
      .optional(),
  })
  .refine((q) => (q.date === undefined) === (q.time === undefined), {
    message: "Give both a date and a time, or neither",
  });

export const GET = withTenant(
  { permission: PERMISSIONS.PROJECT_CONFIGURE, query: QuerySchema },
  async ({ db, query }) => {
    const [stored, tenant] = await Promise.all([
      db.from("project_settings").select("*").maybeSingle(),
      db.from("tenants").select("settings").maybeSingle(),
    ]);
    if (stored.error)
      throw new Error(`Could not load the reporting settings: ${stored.error.message}`);
    if (tenant.error)
      throw new Error(`Could not load the workspace's timezone: ${tenant.error.message}`);
    if (!stored.data) throw badRequest("Save the reporting settings first, then preview them.");
    // On the workspace's clock: its own zone once it has one.
    const row = onWorkspaceClock(
      stored.data as Record<string, unknown>,
      (tenant.data as { settings?: unknown } | null)?.settings
    );

    let now = new Date();
    if (query.date && query.time) {
      if (!isTimeZone(row.timezone)) {
        throw badRequest(
          "Set the workspace's timezone first (Admin → Settings): the preview's time is on that clock."
        );
      }
      now = zonedInstant(query.date, minutesOf(query.time)!, row.timezone);
    }

    return previewForTenant(
      db.unscoped("previewForTenant scopes every query by this workspace's own settings row"),
      row as Record<string, unknown>,
      now
    );
  }
);
