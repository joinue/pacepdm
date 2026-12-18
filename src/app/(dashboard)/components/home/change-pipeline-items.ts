import type { ScopedDb } from "@/lib/tenant-db";
import {
  ECO_STATUS_FLOW,
  ECO_STATUS_LABELS,
  ECO_STATUSES_AWAITING_APPROVAL,
} from "@/lib/status-flows";
import { mustRead } from "./must-read";

/**
 * "Change pipeline" on Home (docs/plans/home-page.md): how many of the
 * workspace's ECOs sit at each step on the way to being implemented, and the
 * one that has waited longest for a decision.
 *
 * Shown to someone involved in changes: a member of an approval group, or
 * someone who created an ECO in the last CREATED_WITHIN_DAYS. Every count is
 * a count, never a list's length.
 */

export const CREATED_WITHIN_DAYS = 90;

/**
 * The steps an ECO passes through before it is done, in `ECO_STATUS_FLOW`'s
 * order. Implemented and closed are where it ends, not where it waits.
 */
const DONE = new Set(["IMPLEMENTED", "CLOSED"]);
export const PIPELINE_STATUSES = Object.keys(ECO_STATUS_FLOW).filter((s) => !DONE.has(s));

export interface PipelineStep {
  status: string;
  label: string;
  count: number;
}

export interface ChangePipeline {
  steps: PipelineStep[];
  /** The ECO waiting longest for a decision, if any is. */
  longest: { id: string; title: string; since: string } | null;
}

type CountRead = { count: number | null; error: { message: string } | null };

/** Whether this person takes part in changes. Two counts, no rows. */
async function involved(db: ScopedDb, callerId: string, now: Date): Promise<boolean> {
  const since = new Date(now.getTime() - CREATED_WITHIN_DAYS * 86_400_000).toISOString();
  const [groups, created] = (await Promise.all([
    db
      .from("approval_group_members")
      .select("groupId", { count: "exact", head: true })
      .eq("userId", callerId),
    db
      .from("ecos")
      .select("id", { count: "exact", head: true })
      .eq("createdById", callerId)
      .gte("createdAt", since),
  ])) as CountRead[];
  return (
    (mustRead(groups, "your approval groups").count ?? 0) > 0 ||
    (mustRead(created, "the ECOs you created").count ?? 0) > 0
  );
}

/** Null when this person is not involved, or nothing is in the pipeline. */
export async function loadChangePipeline(
  db: ScopedDb,
  callerId: string,
  now = new Date()
): Promise<ChangePipeline | null> {
  if (!(await involved(db, callerId, now))) return null;

  const [counts, longestRead] = await Promise.all([
    Promise.all(
      PIPELINE_STATUSES.map((status) =>
        db
          .from("ecos")
          .select("id", { count: "exact", head: true })
          .eq("status", status)
          .is("deletedAt", null)
          .then((r: CountRead) => mustRead(r, "the ECO counts").count ?? 0)
      )
    ),
    // `updatedAt` stands in for when it was submitted: an ECO waiting on a
    // decision is not edited.
    db
      .from("ecos")
      .select("id, ecoNumber, title, updatedAt")
      .in("status", [...ECO_STATUSES_AWAITING_APPROVAL])
      .is("deletedAt", null)
      .order("updatedAt", { ascending: true })
      .limit(1),
  ]);
  const steps = PIPELINE_STATUSES.map((status, i) => ({
    status,
    label: ECO_STATUS_LABELS[status] ?? status,
    count: counts[i],
  }));
  if (steps.every((step) => step.count === 0)) return null;

  const oldest = (
    (mustRead(longestRead, "the longest-waiting ECO").data ?? []) as {
      id: string;
      ecoNumber: string;
      title: string;
      updatedAt: string;
    }[]
  )[0];
  return {
    steps,
    longest: oldest
      ? { id: oldest.id, title: `${oldest.ecoNumber} ${oldest.title}`, since: oldest.updatedAt }
      : null,
  };
}
