#!/usr/bin/env node
/**
 * How often has an approval completed without its outcome landing?
 *
 * Read-only. Asks the live database two questions, because nothing in the app
 * can answer them yet (docs/plans/production-readiness.md, item 1):
 *
 *   1. Which completed requests recorded that their outcome was NOT applied?
 *      The engine writes the reason to the completion audit row as
 *      `details.effectNotApplied`. It has done so since 2026-09-14
 *      (commit fcc10b6); nothing reads it.
 *
 *   2. Which completed requests have no completion audit row at all?
 *      That is the signature of a function that died between settling the
 *      request and applying its outcome. Audit rows are keyed by the entity,
 *      not the request, so the match is on entity plus a time window.
 *
 * A request listed under (1) is not necessarily a fault. A file that was
 * checked out when the approval landed is deliberately left alone, and the
 * message says so. Read the reasons.
 *
 *   node scripts/approval-outcomes-probe.mjs
 *
 * Exits 0 whatever it finds: this reports, it does not gate.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();

/** How long after `completedAt` the completion audit row may be stamped. */
const WINDOW_MS = 5 * 60 * 1000;
/** The engine has recorded `effectNotApplied` since this date. */
const RECORDING_SINCE = "2026-09-14";

function loadEnv() {
  const env = {};
  for (const line of readFileSync(join(ROOT, ".env.local"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return env;
}

const env = loadEnv();
const base = `${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1`;
const headers = {
  apikey: env.SUPABASE_SERVICE_ROLE_KEY,
  Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
};

/** GET every row for a PostgREST query, a page at a time. */
async function all(path) {
  const rows = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    const res = await fetch(`${base}/${path}`, {
      headers: { ...headers, Range: `${from}-${from + size - 1}`, "Range-Unit": "items" },
    });
    if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
    const page = await res.json();
    rows.push(...page);
    if (page.length < size) return rows;
  }
}

const requests = await all(
  "approval_requests?select=id,tenantId,entityType,entityId,status,title,completedAt" +
    "&status=in.(APPROVED,REJECTED)&order=completedAt.asc"
);
const completions = await all(
  "audit_logs?select=tenantId,action,entityType,entityId,details,createdAt" +
    "&action=in.(approval.completed,approval.rejected)&order=createdAt.asc"
);

const day = (iso) => (iso ? String(iso).slice(0, 10) : "?");
// Timestamps are stored without a zone and are UTC.
const ms = (iso) => Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);

console.log(
  `approval outcomes: ${requests.length} completed request(s), ` +
    `${completions.length} completion audit row(s)\n`
);

// ── 1. Outcomes the engine recorded as not applied ─────────────────────────
const notApplied = completions.filter((row) => row.details?.effectNotApplied);
console.log(`1. Recorded as not applied: ${notApplied.length}`);
for (const row of notApplied) {
  console.log(
    `   ${day(row.createdAt)}  ${row.entityType} ${row.entityId}  ` +
      `"${row.details?.title ?? ""}"\n      ${row.details.effectNotApplied}`
  );
}

// ── 2. Completed requests with no completion audit row ─────────────────────
const expected = { APPROVED: "approval.completed", REJECTED: "approval.rejected" };
const unrecorded = requests.filter((request) => {
  if (!request.completedAt) return true;
  const at = ms(request.completedAt);
  return !completions.some(
    (row) =>
      row.action === expected[request.status] &&
      row.tenantId === request.tenantId &&
      row.entityType === request.entityType &&
      row.entityId === request.entityId &&
      Math.abs(ms(row.createdAt) - at) <= WINDOW_MS
  );
});
console.log(`\n2. Completed with no completion audit row: ${unrecorded.length}`);
for (const request of unrecorded) {
  console.log(
    `   ${day(request.completedAt)}  ${request.status}  ${request.entityType} ` +
      `${request.entityId}  "${request.title}"  (request ${request.id})`
  );
}

const before = requests.filter((r) => day(r.completedAt) < RECORDING_SINCE).length;
console.log(
  `\n${before} of the ${requests.length} completed before ${RECORDING_SINCE}, when the engine ` +
    `began recording\nunapplied outcomes. For those, a clean result under (1) proves nothing.`
);
