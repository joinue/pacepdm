import type { ScopedDb } from "@/lib/tenant-db";
import { badRequest } from "@/lib/api-route";
import { isLeadTime, leadTimeOptionsFrom } from "@/lib/lead-times";

/**
 * The caller's workspace's lead-time options. `tenants` is scoped by its own
 * primary key, so this reads the caller's workspace and no other.
 */
export async function getLeadTimeOptions(db: Pick<ScopedDb, "from">): Promise<string[]> {
  const { data } = await db.from("tenants").select("settings").maybeSingle();
  return leadTimeOptionsFrom(data?.settings);
}

/** Refuse a value that is not on the workspace's list, naming the list. */
export function checkLeadTimeOption(
  value: string | null | undefined,
  options: readonly string[],
  field: string
) {
  if (value === null || value === undefined) return;
  if (!isLeadTime(value, options)) {
    throw badRequest(`"${value}" is not one of the lead-time options.`, { field, options });
  }
}
