import type { ScopedDb } from "@/lib/tenant-db";

/** Tests only. What a table answers: fixed rows, or rows chosen from the read's own filters. */
export type FakeTable =
  | { data: unknown[]; count?: number; error?: { message: string } }
  | ((calls: Array<[string, unknown[]]>) => {
      data: unknown[];
      count?: number;
      error?: { message: string };
    });

/**
 * A ScopedDb stand-in for the Home section tests: each `from(table)` returns
 * a chain that records its filters and resolves to the rows given for that
 * table. A paged read asks until a page comes back empty, so `range()` is
 * honoured; without that a test of a paged read never ends.
 */
export function fakeScopedDb(tables: Record<string, FakeTable>) {
  const reads: Array<{ table: string; calls: Array<[string, unknown[]]> }> = [];
  const db = {
    tenantId: "t1",
    from(table: string) {
      const read = { table, calls: [] as Array<[string, unknown[]]> };
      reads.push(read);
      let range: [number, number] | null = null;
      const answer = () => {
        const spec = tables[table] ?? { data: [] };
        const result = typeof spec === "function" ? spec(read.calls) : spec;
        const rows = range ? result.data.slice(range[0], range[1] + 1) : result.data;
        if (result.error) return { data: null, count: null, error: result.error };
        return { data: rows, count: result.count ?? result.data.length, error: null };
      };
      const chain: Record<string, unknown> = {
        then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
          Promise.resolve(answer()).then(resolve, reject),
      };
      for (const m of [
        "select",
        "eq",
        "neq",
        "in",
        "is",
        "not",
        "or",
        "gte",
        "lte",
        "order",
        "limit",
        "range",
      ]) {
        chain[m] = (...args: unknown[]) => {
          read.calls.push([m, args]);
          if (m === "range") range = [args[0] as number, args[1] as number];
          return chain;
        };
      }
      return chain;
    },
  } as unknown as ScopedDb;
  return { db, reads, tablesRead: () => reads.map((r) => r.table) };
}

/** The value a read filtered `column` on with `eq`, if it did. */
export function eqValue(calls: Array<[string, unknown[]]>, column: string): unknown {
  return calls.find(([m, a]) => m === "eq" && a[0] === column)?.[1][1];
}
