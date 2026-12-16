import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * What the `implement_eco` function installed in the database can do.
 *
 * Migrations here are pasted by hand, so the app can be ahead of the
 * database. A rule that the app relaxes and the database still enforces would
 * let an ECO be submitted and approved, then refused at the moment it is
 * implemented, with no way forward. So the app asks first, and keeps the old
 * rule until the database says it has the new one.
 *
 * `firstReleaseKeepsRevision` (migration 081): a part that has never been
 * released may be released at the revision it was created with.
 *
 * Any failure reads as "not yet": a missing function is the expected answer
 * before the migration, and for anything else the old, stricter rule is the
 * safe side to fall on.
 */
export async function firstReleaseKeepsRevision(db: Pick<SupabaseClient, "rpc">): Promise<boolean> {
  try {
    const { data, error } = await db.rpc("implement_eco_capabilities");
    if (error) return false;
    return (
      (data as { firstReleaseKeepsRevision?: unknown } | null)?.firstReleaseKeepsRevision === true
    );
  } catch {
    // lint-conventions-allow: swallowed-error — "the database cannot say" is
    // the answer false, by design: see the comment above.
    return false;
  }
}
