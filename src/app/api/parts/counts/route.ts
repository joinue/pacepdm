import { withTenant } from "@/lib/api-route";
import { z } from "@/lib/validation";
import { PART_LIST_STATES, applyPartSearch } from "@/lib/parts-list";

const QuerySchema = z.object({
  q: z.string().optional(),
  category: z.string().optional(),
});

/**
 * GET /api/parts/counts: how many parts each lifecycle-state filter would
 * show, under the same search and category as the list. The library's state
 * filter shows these beside each choice ("Released 862").
 *
 * One count per state rather than a list to tally, so a library of 5,000
 * parts costs five `head` requests, not five thousand rows. A state a
 * workspace added outside the four the library offers counts in `all` only.
 */
export const GET = withTenant({ query: QuerySchema }, async ({ db, query: params }) => {
  const count = async (state?: string) => {
    let query = applyPartSearch(
      db.from("parts").select("id", { count: "exact", head: true }).is("deletedAt", null),
      params
    );
    if (state) query = query.eq("lifecycleState", state);
    const { count: n, error } = await query;
    if (error) throw new Error(error.message);
    return n ?? 0;
  };

  const [all, ...perState] = await Promise.all([
    count(),
    ...PART_LIST_STATES.map((state) => count(state)),
  ]);
  return {
    all,
    states: Object.fromEntries(PART_LIST_STATES.map((state, i) => [state, perState[i]])),
  };
});
