/**
 * The matcher behind lint-conventions' `unpaged-read` rule, in its own module
 * so src/lib/gates/unpaged-read.test.ts can prove it fails as well as passes.
 *
 * PostgREST returns at most max_rows (1,000) rows and says nothing when it
 * stops. See docs/decisions/postgrest-row-cap.md.
 */

/**
 * Tables whose row count is bounded by construction: tenant configuration,
 * sized by the people who set it up rather than by product data that grows
 * with use. A read of one needs no paging. Each entry is a decision, recorded
 * in docs/decisions/postgrest-row-cap.md; a table that can grow with use
 * never goes here.
 */
export const BOUNDED_TABLES = new Set([
  "roles",
  "tenant_users",
  "tenant_sso_domains",
  "lifecycles",
  "lifecycle_states",
  "lifecycle_transitions",
  "metadata_fields",
  "approval_workflows",
  "approval_workflow_steps",
  "approval_workflow_assignments",
  "approval_groups",
  "approval_group_members",
  "project_stages",
  "project_settings",
  "saved_searches",
]);

/**
 * `.from("t").select(...)` statements with nothing bounding how many rows come
 * back. A statement is bounded if it carries `.single()`, `.maybeSingle()`,
 * `.limit()`, `.range()` (every `selectAll` page does) or `head: true`. Also
 * bounded:
 *
 *   - a query assigned to a variable that later meets one of those
 *     (`let q = db.from(...).select(...); ... await q.limit(200)`), and
 *   - a query built inside a named function whose call is ranged
 *     (`const build = () => db.from(...)...; build().range(from, to)`).
 *
 * Writes that return rows (`.insert(...).select()`) are not reads and pass.
 */
const BOUND = /\.(?:single|maybeSingle|limit|range)\s*\(|head\s*:\s*true/;
const WRITE = /\.(?:insert|update|upsert|delete)\s*\(/;
const BOUND_CALL = String.raw`\s*\.(?:single|maybeSingle|limit|range)\s*\(`;

export function findUnpagedReads(source) {
  const out = [];
  const pattern = /\.from\(\s*["'`]([a-z_]+)["'`]\s*\)\s*\.select\s*\(/g;
  let m;
  while ((m = pattern.exec(source)) !== null) {
    if (BOUNDED_TABLES.has(m[1])) continue;

    // The statement runs from just after the last `;`, `{` or `}` before the
    // match to the `;` that ends it at its own depth, or the bracket that
    // closes around it.
    const start = Math.max(...[";", "{", "}"].map((c) => source.lastIndexOf(c, m.index))) + 1;
    let depth = 0;
    let end = m.index;
    for (; end < source.length; end++) {
      const c = source[end];
      if (c === "(" || c === "[" || c === "{") depth++;
      else if (c === ")" || c === "]" || c === "}") {
        if (--depth < 0) break;
      } else if (c === ";" && depth === 0) break;
    }
    const statement = source.slice(start, end);
    if (WRITE.test(statement) || BOUND.test(statement)) continue;

    const rest = source.slice(end, end + 6000);
    const assigned = statement.match(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/);
    if (assigned) {
      const later = new RegExp(String.raw`\b${assigned[1]}\b(?:\s*\.\w+\([^;]*?\))*` + BOUND_CALL);
      if (later.test(rest)) continue;
    }
    // Inside `const build = (...) => ...`, called later with a bound.
    const before = source.slice(Math.max(0, m.index - 1500), m.index);
    const fns = [...before.matchAll(/const\s+([A-Za-z_$][\w$]*)\s*=\s*\([^)]*\)[^=]*=>/g)];
    const fn = fns.at(-1)?.[1];
    if (
      fn &&
      new RegExp(String.raw`\b${fn}\([^)]*\)(?:\s*\.\w+\([^;]*?\))*` + BOUND_CALL).test(rest)
    ) {
      continue;
    }
    // Reported at the statement's first line, so the allow comment goes above
    // the statement, where the other rules' comments go.
    const first = start + (statement.length - statement.trimStart().length);
    out.push({ index: first, text: `from("${m[1]}").select(...)`, groups: m });
  }
  return out;
}
