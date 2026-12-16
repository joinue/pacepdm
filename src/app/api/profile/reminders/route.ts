import { withTenant, badRequest } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { REMINDER_PAUSE_DAYS_MAX, isIsoDate } from "@/lib/projects";
import { addDays, localMoment } from "@/lib/project-reminders";
import { eligiblePeople, loadSettings } from "@/lib/project-store";
import type { ScopedDb } from "@/lib/tenant-db";
import { z, nonEmptyString } from "@/lib/validation";

/**
 * A person's own pause on their project board lead reminders (section 5.5 of
 * docs/plans/project-board.md).
 *
 * Their job, not an admin's: this reads and writes the caller's own row only.
 * A pause stops the Monday reminder for the cards they lead, until a date at
 * most 60 days out. It does not move a deadline, and it does not stop the
 * chase digest, escalations, alerts or the weekly digest. They may name a
 * cover, who must be active and hold `project.edit`, to get the reminders
 * instead. The reminder job already honours both columns.
 *
 * Dates are on the workspace's reporting clock, the same one the reminders
 * run on. Setting and clearing a pause are both audited.
 */

const SaveSchema = z
  .object({
    // A real calendar date: the column is a `date`, and "2027-02-31" would
    // otherwise reach the database and come back as a 500.
    pausedUntil: z.string().refine(isIsoDate, "Use a date like 2027-01-15").nullable(),
    coverId: nonEmptyString.nullable().optional(),
  })
  .refine((v) => v.pausedUntil !== null || !v.coverId, {
    message: "A cover only applies while reminders are paused",
    path: ["coverId"],
  });

async function today(db: ScopedDb): Promise<string> {
  const { schedule } = await loadSettings(db);
  return localMoment(new Date(), schedule.timezone).date;
}

async function coversFor(db: ScopedDb, selfId: string) {
  return (await eligiblePeople(db, PERMISSIONS.PROJECT_EDIT)).filter(
    (person) => person.id !== selfId
  );
}

export const GET = withTenant({}, async ({ db, tenantUser }) => {
  const [{ data, error }, covers, todayDate] = await Promise.all([
    db
      .from("tenant_users")
      .select("remindersPausedUntil, remindersCoverId")
      .eq("id", tenantUser.id)
      .maybeSingle(),
    coversFor(db, tenantUser.id),
    today(db),
  ]);
  if (error) throw new Error(`Could not load your reminder settings: ${error.message}`);

  // A pause whose date has gone by is over: show it as not paused.
  const until = (data?.remindersPausedUntil as string | null) ?? null;
  const active = until !== null && until >= todayDate;
  return {
    pausedUntil: active ? until : null,
    coverId: active ? ((data?.remindersCoverId as string | null) ?? null) : null,
    covers,
    today: todayDate,
    latest: addDays(todayDate, REMINDER_PAUSE_DAYS_MAX),
  };
});

export const PUT = withTenant({ body: SaveSchema }, async ({ db, tenantUser, body }) => {
  const pausedUntil = body.pausedUntil;
  const coverId = pausedUntil === null ? null : (body.coverId ?? null);

  if (pausedUntil !== null) {
    const todayDate = await today(db);
    if (pausedUntil < todayDate) {
      throw badRequest("Pick today or a later date: reminders resume the day after it.");
    }
    if (pausedUntil > addDays(todayDate, REMINDER_PAUSE_DAYS_MAX)) {
      throw badRequest(
        `A pause can be at most ${REMINDER_PAUSE_DAYS_MAX} days. For longer, hand your cards to another lead.`
      );
    }
  }
  if (coverId !== null) {
    if (coverId === tenantUser.id) throw badRequest("You cannot cover for yourself.");
    const covers = await coversFor(db, tenantUser.id);
    if (!covers.some((person) => person.id === coverId)) {
      throw badRequest(
        "Your cover must be an active member of this workspace who can edit the project board."
      );
    }
  }

  const { data: saved, error } = await db
    .from("tenant_users")
    .update({
      remindersPausedUntil: pausedUntil,
      remindersCoverId: coverId,
      updatedAt: new Date().toISOString(),
    })
    .eq("id", tenantUser.id)
    .select("remindersPausedUntil, remindersCoverId")
    .single();
  if (error) throw new Error(`Could not save your reminder settings: ${error.message}`);

  await logAudit({
    tenantId: tenantUser.tenantId,
    userId: tenantUser.id,
    action: pausedUntil === null ? "project.reminders_resume" : "project.reminders_pause",
    entityType: "tenant_user",
    entityId: tenantUser.id,
    details: { pausedUntil, coverId },
  });

  return {
    pausedUntil: (saved?.remindersPausedUntil as string | null) ?? null,
    coverId: (saved?.remindersCoverId as string | null) ?? null,
  };
});
