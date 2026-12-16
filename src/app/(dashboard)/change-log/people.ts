/**
 * People as the feed's joins return them: `author:tenant_users(...)` comes
 * back as an object from PostgREST, and as an array of one from the fake in
 * tests. Both read the same way here.
 */
export type Person = { fullName: string | null } | { fullName: string | null }[] | null;

export function personName(who: Person | undefined): string | null {
  const one = Array.isArray(who) ? who[0] : who;
  return one?.fullName ?? null;
}
