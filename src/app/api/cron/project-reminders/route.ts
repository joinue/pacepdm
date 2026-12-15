/**
 * Vercel Cron endpoint — the project board's scheduled notices: the reminder
 * to each lead whose weekly update is missing, the chase digest, the
 * escalation after two missed deadlines in a row, and the weekly digest.
 *
 * Schedule: hourly, via vercel.json. Hourly because every notice is held to
 * the workspace's own working hours, in its own timezone; a run outside them
 * reads one settings row per workspace and stops.
 * Auth: `withCron` — Vercel attaches `Authorization: Bearer ${CRON_SECRET}`;
 *       anything else, including a missing secret, is a 401.
 *
 * A workspace gets nothing until it has switched reporting on. With no
 * settings row at all, which is every workspace by default, this does nothing.
 *
 * Dry run: `?dryRun=1` returns what a run would send, to whom, without
 * claiming or sending anything — and includes workspaces whose reporting is
 * still off, which is how the recipients are checked before it is turned on.
 * Add `&at=<ISO timestamp>` to ask about another moment ("what goes out on
 * Monday at 09:00?"). `at` is refused on a real run: a job that could be told
 * what time it is could be made to send last week's reminders.
 *
 * The rules live in lib/project-reminders.ts (when) and lib/project-notices.ts
 * (what, and once only). See docs/plans/project-board.md, section 5.
 */

import { withCron, badRequest } from "@/lib/api-route";
import { runProjectReminders } from "@/lib/project-notices";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Emails go out through after(), one at a time, which is bounded by this.
export const maxDuration = 300;

export const GET = withCron({ name: "cron/project-reminders" }, async ({ request, db }) => {
  const search = request.nextUrl.searchParams;
  const dryRun = search.get("dryRun") === "1";
  const at = search.get("at");

  let now = new Date();
  if (at !== null) {
    if (!dryRun) throw badRequest("`at` is only for a dry run. Add dryRun=1.");
    now = new Date(at);
    if (Number.isNaN(now.getTime())) {
      throw badRequest("`at` must be a timestamp, like 2027-01-04T09:00:00-07:00.");
    }
  }

  return runProjectReminders(db, { now, dryRun });
});
