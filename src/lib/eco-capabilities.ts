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
/** What the live `implement_eco` can do. Every flag is false on a database one step behind. */
export interface EcoCapabilities {
  /** A never-released part keeps the revision it was created with (migration 081). */
  firstReleaseKeepsRevision: boolean;
  /** An item added as Remove is made Obsolete instead of released (migration 083). */
  removeMakesObsolete: boolean;
  /** A part item carries the design fields it changes, applied at release (migration 083). */
  itemCarriesChanges: boolean;
}

const NONE: EcoCapabilities = {
  firstReleaseKeepsRevision: false,
  removeMakesObsolete: false,
  itemCarriesChanges: false,
};

/**
 * Asked of the database, never assumed: migrations are pasted by hand, so
 * the app may be a step ahead of the function it calls. A rule is offered
 * only when its flag answers, and an ECO is never approved into a refusal.
 */
export async function ecoCapabilities(db: Pick<SupabaseClient, "rpc">): Promise<EcoCapabilities> {
  try {
    const { data, error } = await db.rpc("implement_eco_capabilities");
    if (error || !data) return NONE;
    const flags = data as Record<string, unknown>;
    return {
      firstReleaseKeepsRevision: flags.firstReleaseKeepsRevision === true,
      removeMakesObsolete: flags.removeMakesObsolete === true,
      itemCarriesChanges: flags.itemCarriesChanges === true,
    };
  } catch {
    return NONE;
  }
}

export async function firstReleaseKeepsRevision(db: Pick<SupabaseClient, "rpc">): Promise<boolean> {
  return (await ecoCapabilities(db)).firstReleaseKeepsRevision;
}
