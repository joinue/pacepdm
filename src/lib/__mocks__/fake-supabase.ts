/**
 * An in-memory stand-in for the Supabase client, for tests of flows whose
 * correctness depends on what the database and storage actually do.
 *
 * A mock that answers every query on a table with the same canned result
 * cannot tell "this file" from "any file", never refuses a duplicate, and never
 * loses a race — which is how the case-sensitive invite lookup and the
 * never-linked QuickBooks vendors both passed their tests. This one filters
 * rows, pages ranges the way PostgREST does, enforces the unique indexes the
 * vault relies on, and keeps storage objects with their sizes.
 *
 * Deliberately small: the query methods the vault routes use, not the whole
 * PostgREST surface.
 */

type Row = Record<string, unknown>;
type DbError = { code?: string; message: string };

/** Unique indexes, per table, as the columns that must not repeat. */
const UNIQUE: Record<string, { columns: string[]; where?: (row: Row) => boolean }[]> = {
  files: [
    { columns: ["id"] },
    // files_tenantId_folderId_name_key, partial on live rows (migration 042).
    { columns: ["tenantId", "folderId", "name"], where: (r) => (r.deletedAt ?? null) === null },
  ],
  file_versions: [{ columns: ["id"] }, { columns: ["fileId", "version"] }],
  // project_notices_sent's primary key (migration 066): the claim that stops
  // a scheduled notice being sent twice.
  project_notices_sent: [{ columns: ["tenantId", "kind", "forDate", "recipientId"] }],
  // issue_links_issue_eco_key and issue_links_issue_project_key (migration
  // 082): the same work is linked to an issue once, which is what lets a
  // retried "start an ECO from this issue" find its link already there.
  issue_links: [
    { columns: ["issueId", "ecoId"], where: (r) => (r.ecoId ?? null) !== null },
    { columns: ["issueId", "projectId"], where: (r) => (r.projectId ?? null) !== null },
  ],
};

export interface FakeObject {
  size: number;
  contentType?: string;
}

/**
 * An ILIKE pattern as a case-insensitive anchored RegExp. `ilikeExact` in
 * lib/validation escapes `%` and `_` with a backslash, and an address with an
 * underscore has to match itself and nothing else.
 */
function ilikePattern(pattern: string): RegExp {
  const escapeRe = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let re = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\" && i + 1 < pattern.length) re += escapeRe(pattern[++i]);
    else if (c === "%") re += ".*";
    else if (c === "_") re += ".";
    else re += escapeRe(c);
  }
  return new RegExp(`^${re}$`, "i");
}

/**
 * A PostgREST `or=(…)` expression as a row predicate: the grammar the app's
 * `.or()` calls use, not all of PostgREST's.
 *
 *   a.eq.1,b.ilike."%x%"            any of these
 *   and(a.eq.1,b.lt.2)              all of these, as one term
 *   id.in.(x,y)   details->>name.ilike."%bracket%"
 *   revokedAt.not.is.null           a term, negated
 */
function orPredicate(expression: string): (row: Row) => boolean {
  /** Split on top-level commas: not inside quotes or parentheses. */
  const split = (text: string): string[] => {
    const parts: string[] = [];
    let depth = 0;
    let quoted = false;
    let current = "";
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        current += c;
        if (c === "\\") current += text[++i] ?? "";
        else if (c === '"') quoted = false;
        continue;
      }
      if (c === '"') quoted = true;
      if (c === "(") depth++;
      if (c === ")") depth--;
      if (c === "," && depth === 0) {
        parts.push(current);
        current = "";
      } else current += c;
    }
    if (current) parts.push(current);
    return parts;
  };
  const unquote = (value: string) =>
    value.startsWith('"') && value.endsWith('"')
      ? value.slice(1, -1).replace(/\\(.)/g, "$1")
      : value;
  const read = (row: Row, column: string): unknown => {
    const [base, key] = column.split("->>");
    return key === undefined ? row[base] : (row[base] as Row | null | undefined)?.[key];
  };

  const term = (text: string): ((row: Row) => boolean) => {
    if (text.startsWith("and(") && text.endsWith(")")) {
      const all = split(text.slice(4, -1)).map(term);
      return (row) => all.every((test) => test(row));
    }
    // `column.not.is.null`: the same term, negated.
    const negated = /^(.+?)\.not\.((?:eq|neq|lt|lte|gt|gte|ilike|in|is)\.[\s\S]*)$/.exec(text);
    if (negated) {
      const positive = term(`${negated[1]}.${negated[2]}`);
      return (row) => !positive(row);
    }
    const match = /^(.+?)\.(eq|neq|lt|lte|gt|gte|ilike|in|is)\.([\s\S]*)$/.exec(text);
    if (!match) throw new Error(`fake-supabase: cannot read the or() term "${text}"`);
    const [, column, operator, raw] = match;
    if (operator === "in") {
      const list = split(raw.slice(1, -1)).map(unquote);
      return (row) => list.includes(String(read(row, column)));
    }
    if (operator === "is") return (row) => (read(row, column) ?? null) === null;
    const value = unquote(raw);
    if (operator === "ilike") {
      const re = ilikePattern(value);
      return (row) => typeof read(row, column) === "string" && re.test(read(row, column) as string);
    }
    return (row) => {
      const left = String(read(row, column) ?? "");
      if (operator === "eq") return left === value;
      if (operator === "neq") return left !== value;
      // As in SQL: nothing is before or after a null.
      if ((read(row, column) ?? null) === null) return false;
      if (operator === "lt") return left < value;
      if (operator === "lte") return left <= value;
      if (operator === "gt") return left > value;
      return left >= value;
    };
  };

  const any = split(expression).map(term);
  return (row) => any.some((test) => test(row));
}

export function createFakeSupabase(initial: Record<string, Row[]> = {}) {
  const tables: Record<string, Row[]> = {};
  for (const [name, rows] of Object.entries(initial)) tables[name] = rows.map((r) => ({ ...r }));

  const objects = new Map<string, FakeObject>();
  const signedUploadKeys: string[] = [];
  const removedKeys: string[] = [];
  /** Make the next write of this kind to this table fail with this error. */
  const failNext: {
    insert: Record<string, DbError>;
    update: Record<string, DbError>;
    delete: Record<string, DbError>;
  } = {
    insert: {},
    update: {},
    delete: {},
  };
  /**
   * Run once, just before the next write of this kind to this table — for
   * making something change between a route loading a row and writing it.
   */
  const beforeNext: { insert: Record<string, () => void>; update: Record<string, () => void> } = {
    insert: {},
    update: {},
  };
  /** Rows per response, like PostgREST's max-rows. */
  let maxRows = 1000;
  /**
   * Columns a table does not have, for a migration that has not been pasted
   * yet. Naming one in a select or a filter is refused as Postgres refuses it
   * (42703); writing to one as PostgREST does (PGRST204).
   */
  const missingColumns: Record<string, string[]> = {};

  function violatesUnique(table: string, candidate: Row): boolean {
    const rows = tables[table] ?? [];
    return (UNIQUE[table] ?? []).some(({ columns, where }) => {
      if (where && !where(candidate)) return false;
      return rows.some(
        (existing) =>
          (!where || where(existing)) && columns.every((c) => existing[c] === candidate[c])
      );
    });
  }

  function from(table: string) {
    let op: "select" | "insert" | "upsert" | "update" | "delete" = "select";
    let values: Row | Row[] | undefined;
    let returning = false;
    let rangeFrom: number | null = null;
    let rangeTo: number | null = null;
    let limit: number | null = null;
    const filters: ((row: Row) => boolean)[] = [];
    let conflictColumns: string[] = ["id"];
    /** `select(cols, { count: "exact", head: true })`: the count, no rows. */
    let countOnly = false;
    /** `select(cols, { count: "exact" })`: the rows, and how many matched in all. */
    let withCount = false;
    /** The columns a select names and the ones it filters on, to refuse a missing one. */
    let selected = "";
    const filtered: string[] = [];

    const exec = async (): Promise<{ data: unknown; error: DbError | null; count?: number }> => {
      if (op === "insert" || op === "update" || op === "upsert") {
        const hook = beforeNext[op === "upsert" ? "insert" : op][table];
        if (hook) {
          delete beforeNext[op === "upsert" ? "insert" : op][table];
          hook();
        }
      }
      const rows = (tables[table] ??= []);

      for (const column of missingColumns[table] ?? []) {
        const written = [values ?? []].flat().some((row) => column in row);
        if (written && op !== "select" && op !== "delete") {
          return {
            data: null,
            error: {
              code: "PGRST204",
              message: `Could not find the '${column}' column of '${table}' in the schema cache`,
            },
          };
        }
        const named = selected.split(",").some((part) => part.trim() === column);
        if (named || filtered.includes(column)) {
          return {
            data: null,
            error: { code: "42703", message: `column ${table}.${column} does not exist` },
          };
        }
      }

      if (op === "insert") {
        const pending = failNext.insert[table];
        if (pending) {
          delete failNext.insert[table];
          return { data: null, error: pending };
        }
        const list = (Array.isArray(values) ? values : [values]) as Row[];
        for (const row of list) {
          if (violatesUnique(table, row)) {
            return {
              data: null,
              error: {
                code: "23505",
                message: `duplicate key value violates unique constraint on ${table}`,
              },
            };
          }
          rows.push({ ...row });
        }
        return { data: returning ? list.map((r) => ({ ...r })) : null, error: null };
      }

      if (op === "upsert") {
        const list = (Array.isArray(values) ? values : [values]) as Row[];
        const written: Row[] = [];
        for (const row of list) {
          const existing = rows.find((candidate) =>
            conflictColumns.every((column) => candidate[column] === row[column])
          );
          if (existing) {
            Object.assign(existing, row);
            written.push({ ...existing });
          } else {
            rows.push({ ...row });
            written.push({ ...row });
          }
        }
        return { data: returning ? written : null, error: null };
      }

      const matched = rows.filter((row) => filters.every((f) => f(row)));

      if (op === "update") {
        const pending = failNext.update[table];
        if (pending) {
          delete failNext.update[table];
          return { data: null, error: pending };
        }
        for (const row of matched) Object.assign(row, values);
        return { data: returning ? matched.map((r) => ({ ...r })) : null, error: null };
      }

      if (op === "delete") {
        const pending = failNext.delete[table];
        if (pending) {
          delete failNext.delete[table];
          return { data: null, error: pending };
        }
        tables[table] = rows.filter((row) => !matched.includes(row));
        return { data: null, error: null };
      }

      if (countOnly) return { data: null, error: null, count: matched.length };

      let out = matched;
      if (rangeFrom !== null && rangeTo !== null) {
        out = out.slice(rangeFrom, Math.min(rangeTo, rangeFrom + maxRows - 1) + 1);
      } else {
        out = out.slice(0, maxRows);
      }
      if (limit !== null) out = out.slice(0, limit);
      return {
        data: out.map((r) => ({ ...r })),
        error: null,
        ...(withCount ? { count: matched.length } : {}),
      };
    };

    const query = {
      select(columns?: string, options?: { count?: string; head?: boolean }) {
        selected = columns ?? "";
        if (op !== "select") returning = true;
        else if (options?.count && options.head) countOnly = true;
        else if (options?.count) withCount = true;
        return query;
      },
      insert(v: Row | Row[]) {
        op = "insert";
        values = v;
        return query;
      },
      /** Insert, or merge into the row matching `onConflict`'s columns. */
      upsert(v: Row | Row[], options?: { onConflict?: string }) {
        op = "upsert";
        values = v;
        conflictColumns = (options?.onConflict ?? "id").split(",").map((c) => c.trim());
        return query;
      },
      update(v: Row) {
        op = "update";
        values = v;
        return query;
      },
      delete() {
        op = "delete";
        return query;
      },
      eq(column: string, value: unknown) {
        filtered.push(column);
        filters.push((r) => r[column] === value);
        return query;
      },
      neq(column: string, value: unknown) {
        filters.push((r) => r[column] !== value);
        return query;
      },
      is(column: string, value: unknown) {
        filters.push((r) => (r[column] ?? null) === value);
        return query;
      },
      /** Only the negation the app uses: `.not(column, "is", null)`. */
      not(column: string, operator: string, value: unknown) {
        if (operator !== "is") throw new Error(`fake-supabase: .not() with "${operator}"`);
        filters.push((r) => (r[column] ?? null) !== value);
        return query;
      },
      // Ordered comparisons, as Postgres makes them on dates and ISO
      // timestamps held as text: a null never matches.
      gt(column: string, value: string | number) {
        filters.push((r) => r[column] != null && (r[column] as string | number) > value);
        return query;
      },
      gte(column: string, value: string | number) {
        filters.push((r) => r[column] != null && (r[column] as string | number) >= value);
        return query;
      },
      lt(column: string, value: string | number) {
        filters.push((r) => r[column] != null && (r[column] as string | number) < value);
        return query;
      },
      lte(column: string, value: string | number) {
        filters.push((r) => r[column] != null && (r[column] as string | number) <= value);
        return query;
      },
      /** Postgres ILIKE: `%` any run, `_` one character, backslash escapes either. */
      ilike(column: string, pattern: string) {
        const re = ilikePattern(pattern);
        filters.push((r) => {
          const value = r[column];
          return typeof value === "string" && re.test(value);
        });
        return query;
      },
      like(column: string, pattern: string) {
        const re = new RegExp(ilikePattern(pattern).source);
        filters.push((r) => {
          const value = r[column];
          return typeof value === "string" && re.test(value);
        });
        return query;
      },
      /** Several `.or()` calls AND together, as PostgREST's do. */
      or(expression: string) {
        filters.push(orPredicate(expression));
        return query;
      },
      in(column: string, list: unknown[]) {
        if (list.length > 200) {
          throw new Error(`.in() with ${list.length} values would exceed the URL limit`);
        }
        filters.push((r) => list.includes(r[column]));
        return query;
      },
      order() {
        return query;
      },
      limit(n: number) {
        limit = n;
        return query;
      },
      range(a: number, b: number) {
        rangeFrom = a;
        rangeTo = b;
        return query;
      },
      async maybeSingle() {
        const res = await exec();
        if (res.error) return res;
        const list = (res.data as Row[] | null) ?? [];
        return { data: list[0] ?? null, error: null };
      },
      async single() {
        const res = await exec();
        if (res.error) return res;
        const list = (res.data as Row[] | null) ?? [];
        return list.length === 1
          ? { data: list[0], error: null }
          : {
              data: null,
              error: { code: "PGRST116", message: `expected 1 row, got ${list.length}` },
            };
      },
      then<T>(
        resolve: (v: { data: unknown; error: DbError | null; count?: number }) => T,
        reject?: (e: unknown) => T
      ) {
        return exec().then(resolve, reject);
      },
    };
    return query;
  }

  const storage = {
    from: () => ({
      async createSignedUploadUrl(key: string) {
        signedUploadKeys.push(key);
        return {
          data: {
            signedUrl: `https://storage.test/upload/sign/${key}?token=t`,
            token: "t",
            path: key,
          },
          error: null,
        };
      },
      async info(key: string) {
        const object = objects.get(key);
        return object
          ? { data: { size: object.size, contentType: object.contentType }, error: null }
          : { data: null, error: { message: "Object not found" } };
      },
      async remove(keys: string[]) {
        for (const key of keys) {
          objects.delete(key);
          removedKeys.push(key);
        }
        return { data: [], error: null };
      },
      async download(key: string) {
        const object = objects.get(key);
        return object
          ? { data: new Blob([new Uint8Array(object.size)]), error: null }
          : { data: null, error: { message: "Object not found" } };
      },
      async upload(
        key: string,
        data: ArrayBuffer | Uint8Array | Blob,
        options?: { contentType?: string }
      ) {
        const size = data instanceof Blob ? data.size : data.byteLength;
        objects.set(key, { size, contentType: options?.contentType });
        return { data: { path: key }, error: null };
      },
      /** A read URL that names the object it was signed for. */
      async createSignedUrl(key: string) {
        return { data: { signedUrl: `https://storage.test/signed/${key}` }, error: null };
      },
      async createSignedUrls(keys: string[]) {
        return {
          data: keys.map((path) => ({
            path,
            signedUrl: `https://storage.test/signed/${path}`,
            error: null,
          })),
          error: null,
        };
      },
    }),
  };

  /** Database functions: record each call, answer from `rpcResults`. */
  const rpcCalls: { fn: string; args: unknown }[] = [];
  const rpcResults: Record<string, { data: unknown; error: DbError | null }> = {};
  /**
   * Awaitable as it is, or ranged like a set-returning function: `.range()`
   * pages an array result, and both honour max-rows, as PostgREST does.
   */
  function rpc(fn: string, args?: unknown) {
    rpcCalls.push({ fn, args });
    let page: [number, number] | null = null;
    const answer = () => {
      const result = rpcResults[fn] ?? { data: null, error: null };
      if (!Array.isArray(result.data)) return result;
      const [from, to] = page ?? [0, result.data.length - 1];
      return { ...result, data: result.data.slice(from, Math.min(to, from + maxRows - 1) + 1) };
    };
    const call = {
      order: () => call,
      range: (from: number, to: number) => ((page = [from, to]), call),
      then: <R>(resolve: (v: ReturnType<typeof answer>) => R) =>
        Promise.resolve(answer()).then(resolve),
    };
    return call;
  }

  return {
    client: { from, storage, rpc },
    rpcCalls,
    rpcResults,
    tables,
    objects,
    signedUploadKeys,
    removedKeys,
    failNext,
    beforeNext,
    missingColumns,
    setMaxRows(n: number) {
      maxRows = n;
    },
    rows(table: string): Row[] {
      return tables[table] ?? [];
    },
  };
}

export type FakeSupabase = ReturnType<typeof createFakeSupabase>;
