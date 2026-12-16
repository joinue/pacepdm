import { withTenant } from "@/lib/api-route";
import { selectAll, selectAllIn } from "@/lib/paged-query";

/**
 * GET /api/lifecycle/transitions: every lifecycle transition in the tenant,
 * with its lifecycle's name and its from/to state names. Feeds the workflow
 * assignment picker. Needs a session and nothing more.
 */
export const GET = withTenant({}, async ({ db }) => {
  const lifecycles = (await selectAll((from, to) =>
    db.from("lifecycles").select("id, name").order("id").range(from, to)
  )) as Array<{ id: string; name: string }>;
  if (lifecycles.length === 0) return [];

  const nameById = new Map(lifecycles.map((l) => [l.id, l.name]));

  type Row = {
    id: string;
    name: string;
    lifecycleId: string;
    requiresApproval: boolean;
    fromState: { name: string } | { name: string }[] | null;
    toState: { name: string } | { name: string }[] | null;
  };
  const transitions = (await selectAllIn(
    lifecycles.map((l) => l.id),
    (chunk, from, to) =>
      // lint-conventions-allow: child-table-direct-query — keyed on lifecycle
      // ids just read through the scoped client.
      db
        .from("lifecycle_transitions")
        .select(
          "id, name, lifecycleId, requiresApproval, " +
            "fromState:lifecycle_states!lifecycle_transitions_fromStateId_fkey(name), " +
            "toState:lifecycle_states!lifecycle_transitions_toStateId_fkey(name)"
        )
        .in("lifecycleId", chunk)
        .order("name")
        .order("id")
        .range(from, to)
  )) as unknown as Row[];

  const stateName = (s: Row["fromState"]) => (Array.isArray(s) ? s[0]?.name : s?.name) || "?";

  return (
    transitions
      .map((t) => ({
        id: t.id,
        name: t.name,
        lifecycleName: nameById.get(t.lifecycleId) || "Unknown",
        fromState: stateName(t.fromState),
        toState: stateName(t.toState),
        requiresApproval: t.requiresApproval,
      }))
      // Chunked reads arrive grouped by chunk; keep the list in name order.
      .sort((a, b) => a.name.localeCompare(b.name))
  );
});
