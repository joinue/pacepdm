/**
 * A Home read that failed must not look like a read that found nothing.
 *
 * Supabase hands back `{ data: null, error }` instead of throwing, and `data
 * ?? []` turns that into an empty list: "Nothing is waiting on you" when the
 * truth is "we could not look". This throws instead, so the section's
 * ErrorBoundary says it failed, and instrumentation reports the cause.
 */
export function mustRead<R extends { error: { message: string } | null }>(
  result: R,
  what: string
): R {
  if (result.error) throw new Error(`Home could not read ${what}: ${result.error.message}`);
  return result;
}
