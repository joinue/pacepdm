import { withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { ESCALATE_WEEKS_MAX, GRACE_DAYS_MAX, MEMBERS_MAX } from "@/lib/projects";
import { loadReportingForm, saveReportingForm } from "@/lib/project-store";
import { z, nonEmptyString } from "@/lib/validation";

/**
 * The project board's reporting settings: when the weekly update is due,
 * when late cards are reminded, chased and escalated, who is told, and
 * whether any of it is switched on.
 *
 * One row per workspace, created by the first save. Reading and writing both
 * need `project.configure`: the lists name who is chased and who is told, and
 * that is not something everyone on the board needs to see.
 *
 * The rules (a timezone before switching on, recipients who can see the
 * board, when `reportingSince` is stamped) are in `saveReportingForm`.
 */

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a 24-hour time like 09:00");
const day = z.number().int().min(0).max(6);
const people = z.array(nonEmptyString).max(MEMBERS_MAX);

const SaveSchema = z.object({
  reportingEnabled: z.boolean(),
  timezone: z.string().trim().max(64),
  updateDueDow: day,
  updateDueTime: time,
  workdayStart: time,
  workdayEnd: time,
  leadReminderDow: day,
  leadReminderTime: time,
  chaseDow: day,
  chaseTime: time,
  digestDow: day,
  digestTime: time,
  newCardGraceDays: z.number().int().min(0).max(GRACE_DAYS_MAX),
  missedWeeksToEscalate: z.number().int().min(1).max(ESCALATE_WEEKS_MAX),
  chaseUserIds: people,
  escalateUserIds: people,
  alertUserIds: people,
  digestUserIds: people,
});

export const GET = withTenant({ permission: PERMISSIONS.PROJECT_CONFIGURE }, async ({ db }) =>
  loadReportingForm(db)
);

export const PUT = withTenant(
  { permission: PERMISSIONS.PROJECT_CONFIGURE, body: SaveSchema },
  async ({ db, tenantUser, body }) => saveReportingForm(db, tenantUser, body)
);
