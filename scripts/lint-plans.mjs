#!/usr/bin/env node
/**
 * Keeps docs/plans/ honest.
 *
 * A plan that states "28 of 98 routes wrapped" is useful exactly until someone
 * wraps the 29th and doesn't touch the doc. After that it is worse than no
 * plan: it reads as current, and the next person trusts it.
 *
 * So a plan declares the numbers it asserts in a machine-readable block, and
 * this script recomputes them from the codebase. If they have drifted, the
 * build fails and tells you the new values to paste in. Updating a plan
 * becomes a one-line diff rather than something you have to remember.
 *
 *   <!-- plan-metrics
 *   routes-wrapped: 28
 *   raw-fetch: 112
 *   -->
 *
 * Only declared metrics are checked, so a plan can assert as few as it likes —
 * including none, if it makes no numeric claims.
 *
 * Usage:
 *   node scripts/lint-plans.mjs            # verify
 *   node scripts/lint-plans.mjs --update   # rewrite the blocks with actuals
 */

import { readdirSync, readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const PLANS_DIR = join(ROOT, "docs", "plans");

// ─── Metric definitions ─────────────────────────────────────────────────────
//
// Each returns a number. Add one here when a plan needs to assert something
// new; a plan referencing an unknown metric is an error, not a silent pass.

function countFiles(dir, predicate) {
  let n = 0;
  const walk = (d) => {
    for (const entry of readdirSync(d)) {
      if (entry === "node_modules" || entry === ".next") continue;
      const full = join(d, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (predicate(full)) n++;
    }
  };
  walk(dir);
  return n;
}

function grepCountFiles(dir, pattern, filePredicate) {
  let n = 0;
  const walk = (d) => {
    for (const entry of readdirSync(d)) {
      if (entry === "node_modules" || entry === ".next") continue;
      const full = join(d, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (filePredicate(full) && pattern.test(readFileSync(full, "utf8"))) n++;
    }
  };
  walk(dir);
  return n;
}

/** Violation counts straight from the other linters, so there is one source. */
function lintCounts(script) {
  const out = execFileSync(process.execPath, [join(ROOT, "scripts", script), "--list"], {
    encoding: "utf8",
    maxBuffer: 64e6,
  });
  const counts = {};
  for (const line of out.split("\n")) {
    const rule = line.split("\t")[1];
    if (rule) counts[rule] = (counts[rule] || 0) + 1;
  }
  return counts;
}

let conventionCounts = null;
let tokenCounts = null;
const conventions = (rule) => () =>
  (conventionCounts ??= lintCounts("lint-conventions.mjs"))[rule] ?? 0;
const tokens = (rule) => () => (tokenCounts ??= lintCounts("lint-tokens.mjs"))[rule] ?? 0;

const isRoute = (p) => p.replace(/\\/g, "/").endsWith("/route.ts");
const isTsx = (p) => p.endsWith(".tsx");
const isMigration = (p) => /migration-\d+.*\.sql$/.test(p.replace(/\\/g, "/"));

const METRICS = {
  "routes-total": () => countFiles(join(ROOT, "src/app/api"), isRoute),
  "routes-wrapped": () =>
    grepCountFiles(
      join(ROOT, "src/app/api"),
      /\bwith(Tenant|PublicRoute|Cron|PlatformAdmin)\b/,
      isRoute
    ),
  "unwrapped-route": conventions("unwrapped-route"),
  "raw-fetch": conventions("raw-fetch"),
  "generic-error-toast": conventions("generic-error-toast"),
  "swallowed-error": conventions("swallowed-error"),
  "raw-console": conventions("raw-console"),
  "unchecked-delete": conventions("unchecked-delete"),
  "unchecked-insert": conventions("unchecked-insert"),
  "unchecked-update": conventions("unchecked-update"),
  "token-violations": () =>
    (tokens("arbitrary-px")() || 0) + (tokens("raw-palette")() || 0) + (tokens("hex-color")() || 0),
  "component-tests": () => countFiles(join(ROOT, "src"), (p) => p.endsWith(".test.tsx")),
  "pages-with-pageheader": () => grepCountFiles(join(ROOT, "src/app"), /\bPageHeader\b/, isTsx),

  // ── Integration gates (docs/plans/cad-erp-integration.md) ──
  // Unlike the debt counters above, these start at 0 and go UP: each is a
  // capability that does not exist yet and whose absence the plan asserts.
  /** BOM CSV import — the SolidWorks handoff. 0 until the route exists. */
  "bom-import-route": () =>
    countFiles(join(ROOT, "src/app/api/boms"), (p) =>
      p.replace(/\\/g, "/").endsWith("/import/route.ts")
    ),
  /** Lead-time route files (docs/plans/sales-visibility.md). The page sales reads. */
  "lead-time-routes": () =>
    countFiles(join(ROOT, "src/app/api/lead-times"), (p) =>
      p.replace(/\\/g, "/").endsWith("/route.ts")
    ),
  /** Change-log route files (docs/plans/sales-visibility.md). 0 until the feed exists. */
  "change-log-routes": () => countFiles(join(ROOT, "src/app/api/change-log"), isRoute),
  /** Issue route files (docs/plans/issues.md). 0 until issues exist. */
  "issue-routes": () =>
    existsSync(join(ROOT, "src/app/api/issues"))
      ? countFiles(join(ROOT, "src/app/api/issues"), isRoute)
      : 0,
  /**
   * Server or shared code that takes "today" as a UTC date
   * (docs/plans/timezones.md). Comment lines do not count.
   */
  "utc-today-reads": () => {
    const pattern = /\b(new Date\(\)|now)\.toISOString\(\)\.slice\(0, ?10\)/;
    let n = 0;
    const walk = (d) => {
      for (const entry of readdirSync(d)) {
        const full = join(d, entry);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.tsx?$/.test(full) && !/\.test\.tsx?$/.test(full)) {
          for (const line of readFileSync(full, "utf8").split("\n")) {
            const code = line.trim();
            if (code.startsWith("*") || code.startsWith("//")) continue;
            if (pattern.test(code)) n++;
          }
        }
      }
    };
    walk(join(ROOT, "src"));
    return n;
  },
  /** The timezone resolver exists (docs/plans/timezones.md, Stage 1). */
  "timezone-module": () => (existsSync(join(ROOT, "src/lib/timezone.ts")) ? 1 : 0),
  /** Home section modules, each exporting `available` (docs/plans/home-page.md). */
  "home-section-files": () => {
    const dir = join(ROOT, "src/app/(dashboard)/components/home");
    return existsSync(dir) ? grepCountFiles(dir, /export function available\(/, isTsx) : 0;
  },
  /** Route files for a person's own account (docs/plans/user-settings.md). */
  "profile-routes": () => countFiles(join(ROOT, "src/app/api/profile"), isRoute),
  /** Help article files (docs/plans/help-center.md). 0 until the first is written. */
  "help-category-files": () => {
    const dir = join(ROOT, "src/lib/help/categories");
    return existsSync(dir) ? countFiles(dir, (p) => /\.ts$/.test(p) && !/\.test\.ts$/.test(p)) : 0;
  },
  /** Route files for two-factor sign-in (docs/plans/two-factor.md). 0 until it is built. */
  "two-factor-routes": () =>
    countFiles(
      join(ROOT, "src/app/api"),
      (p) => isRoute(p) && p.replace(/\\/g, "/").includes("/two-factor/")
    ),
  /** Route files for the SolidWorks add-in (docs/plans/solidworks-add-in.md). 0 until Stage 1. */
  "desktop-routes": () => {
    const dir = join(ROOT, "src/app/api/desktop");
    return existsSync(dir) ? countFiles(dir, isRoute) : 0;
  },
  /** Files under src/ (tests aside) that name `file_references`. 2 today: the scoping map and purge. */
  "file-reference-users": () =>
    grepCountFiles(
      join(ROOT, "src"),
      /\bfile_references\b/,
      (p) => /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p)
    ),
  // ── File viewing (docs/plans/file-viewing.md) ──
  // The first two count what is left OUTSIDE the one module that should hold
  // it, so they reach 0 however that module is written.
  /** Source files, other than `src/lib/file-preview.ts`, with a hardcoded list of file extensions. Goal: 0. */
  "hardcoded-extension-lists": () =>
    grepCountFiles(
      join(ROOT, "src"),
      /\[\s*"(sldprt|step|stp|stl|pdf|png|dwg)"/,
      (p) =>
        /\.tsx?$/.test(p) &&
        !/\.test\.tsx?$/.test(p) &&
        !p.replace(/\\/g, "/").endsWith("src/lib/file-preview.ts")
    ),
  /** Components, other than `components/vault/file-viewer.tsx`, that draw a PDF or a 3D model themselves. Goal: 0. */
  "stray-preview-renderers": () =>
    grepCountFiles(
      join(ROOT, "src"),
      /cad-viewer-lazy"|type="application\/pdf"/,
      (p) =>
        p.endsWith(".tsx") &&
        !p.endsWith(".test.tsx") &&
        !p.replace(/\\/g, "/").endsWith("components/vault/file-viewer.tsx")
    ),
  /** Playwright projects that run at a phone's size. 0 until the first is added. */
  "e2e-phone-projects": () => {
    const config = join(ROOT, "playwright.config.ts");
    if (!existsSync(config)) return 0;
    return (readFileSync(config, "utf8").match(/devices\["(iPhone|Pixel|Galaxy)[^"]*"\]/g) ?? [])
      .length;
  },
  /** Migrations declaring an ERP `externalId` column. 0 until we add one. */
  "erp-external-id": () =>
    grepCountFiles(join(ROOT, "supabase/migrations"), /\bexternalId\b/, isMigration),

  /** Project-board route files (docs/plans/project-board.md). 0 until the board exists. */
  "project-routes": () => {
    const dir = join(ROOT, "src/app/api/projects");
    return existsSync(dir) ? countFiles(dir, isRoute) : 0;
  },

  // ── Change-control gates (docs/plans/change-control.md) ──
  /** Revising a released BOM. 1 since the route landed; here so the plan
   *  cannot claim the dead end still exists. */
  "bom-revise-route": () =>
    countFiles(join(ROOT, "src/app/api/boms"), (p) =>
      p.replace(/\\/g, "/").endsWith("/revise/route.ts")
    ),
  /** Migrations teaching `implement_eco` about BOM items. 0 until one does —
   *  an ECO can record a BOM revision today but implementing does not act on
   *  it, which is the biggest remaining gap in the change loop. */
  "eco-implements-boms": () =>
    grepCountFiles(
      join(ROOT, "supabase/migrations"),
      /implement_eco[\s\S]*?"?bomId"?/,
      isMigration
    ),

  // ── Process products (docs/plans/process-products.md) ──
  /** Migrations creating `part_categories`, the workspace's own list of part
   *  categories. 0 until Stage 1; docs/plans/erp-export.md depends on it too. */
  "part-category-migrations": () =>
    grepCountFiles(
      join(ROOT, "supabase/migrations"),
      /create table[^;(]*"?part_categories"?/i,
      isMigration
    ),
  /** Migrations giving a BOM a batch size, the start of formula BOMs. 0 until Stage 3. */
  "formula-bom-migrations": () =>
    grepCountFiles(join(ROOT, "supabase/migrations"), /"?batchSize"?/, isMigration),
  /** Migrations creating `part_field_values`, custom fields on parts. 0 until
   *  process-products Stage 2a; docs/plans/erp-export.md depends on it too. */
  "part-custom-field-migrations": () =>
    grepCountFiles(
      join(ROOT, "supabase/migrations"),
      /create table[^;(]*"?part_field_values"?/i,
      isMigration
    ),

  // ── ERP export (docs/plans/erp-export.md) ──
  /** Files in src/lib/erp-export/, the neutral builder and its layouts. 0 until Stage 2. */
  "erp-export-layout-files": () => {
    const dir = join(ROOT, "src/lib/erp-export");
    return existsSync(dir) ? countFiles(dir, (p) => /\.ts$/.test(p)) : 0;
  },

  // ── MRP (docs/plans/mrp-netsuite.md) ──
  /** Files in src/lib/mrp/, the planning engine. 0 until Stage 4. */
  "mrp-engine-files": () => {
    const dir = join(ROOT, "src/lib/mrp");
    return existsSync(dir) ? countFiles(dir, (p) => /\.ts$/.test(p)) : 0;
  },

  // ── Share packages (docs/plans/share-packages.md) ──
  /** src/lib/share-package*.ts, tests excluded. 0 until Stage 1. */
  "share-package-modules": () =>
    countFiles(
      join(ROOT, "src/lib"),
      (p) => /[\\/]share-package[^\\/]*\.ts$/.test(p) && !p.endsWith(".test.ts")
    ),

  // ── Production readiness (docs/plans/production-readiness.md) ──

  /** Dashboard pages that are client components end to end, so they fetch
   *  only after hydration. Goes DOWN as pages move to a server shell. */
  "client-pages": () =>
    grepCountFiles(join(ROOT, "src/app/(dashboard)"), /^\s*["']use client["']/, (p) =>
      p.replace(/\\/g, "/").endsWith("/page.tsx")
    ),
  /** Dashboard pages and layouts whose server component preloads what its
   *  client view fetches on mount. Goes UP. Paired with `client-pages` because
   *  that one alone falls when a client page is merely wrapped, with nothing
   *  preloaded. Layouts count because a master-detail view (BOMs, ECOs) lives
   *  in its layout and preloads from there. Matches `preload(` (the vault) and
   *  `preloadFetches(` (src/lib). */
  "preloading-pages": () =>
    grepCountFiles(join(ROOT, "src/app/(dashboard)"), /\bpreload(?:Fetches)?\(/, (p) =>
      /\/(page|layout)\.tsx$/.test(p.replace(/\\/g, "/"))
    ),
  /** Client files that still navigate to their own page via `router.replace`
   *  for query-string state. Goes DOWN to 0. Counts every `router.replace(`
   *  under src/app, so narrow it if a genuine cross-page replace ever lands. */
  "router-replace-files": () => grepCountFiles(join(ROOT, "src/app"), /\brouter\.replace\(/, isTsx),
  /** Segments with a not-found.tsx whose page.tsx actually calls `notFound()`.
   *  Goes UP. A not-found.tsx beside a page that never calls it is dead code,
   *  so the file alone does not count. */
  "not-found-wired": () =>
    countFiles(join(ROOT, "src/app"), (p) => {
      if (!p.replace(/\\/g, "/").endsWith("/not-found.tsx")) return false;
      const page = join(dirname(p), "page.tsx");
      return existsSync(page) && /\bnotFound\(/.test(readFileSync(page, "utf8"));
    }),
  /** 1 once src/instrumentation.ts exists (error reporting hook). */
  instrumentation: () => (existsSync(join(ROOT, "src/instrumentation.ts")) ? 1 : 0),
  /** 1 once generated Supabase types are committed at src/types/database.ts. */
  "db-types-generated": () => (existsSync(join(ROOT, "src/types/database.ts")) ? 1 : 0),

  // ── Joinue safety rules (docs/plans/joinue-safety-rules.md) ──

  /** Source files that read through the paged helpers (`selectAll`,
   *  `selectAllIn` in src/lib/paged-query.ts). Goes UP as unbounded reads
   *  move onto them. Matches the name, not a call: a call with a nested
   *  generic (`selectAll<Record<string, unknown>>(`) defeated a call pattern. */
  "paged-read-files": () =>
    grepCountFiles(
      join(ROOT, "src"),
      /\bselectAll(?:In)?\b/,
      (p) => /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p) && !p.endsWith("paged-query.ts")
    ),
  /** 1 until the route wrapper answers an unexpected error with the fixed
   *  sentence and a reference (`internalErrorMessage(ref)`) instead of its
   *  raw message. 0 since 2026-12-16. */
  "raw-500-passthrough": () =>
    /json\(\{\s*error:\s*internalErrorMessage\(ref\)/.test(
      readFileSync(join(ROOT, "src/lib/api-route.ts"), "utf8")
    )
      ? 0
      : 1,
  /** Test files that prove a gate fails. They live in src/lib/gates/, where
   *  `npm test` runs them (it covers src/ only). Goes UP from 0. */
  "gate-tests": () => {
    const dir = join(ROOT, "src/lib/gates");
    return existsSync(dir) ? countFiles(dir, (p) => /\.test\.tsx?$/.test(p)) : 0;
  },
  /** AGENTS.md size in bytes, as committed (LF). Counted from the text rather
   *  than the file's size, because a Windows checkout with autocrlf adds a
   *  byte per line. Once a budget gate exists it only goes down. */
  "agents-md-bytes": () =>
    Buffer.byteLength(readFileSync(join(ROOT, "AGENTS.md"), "utf8").replace(/\r\n/g, "\n"), "utf8"),
  /** Correctness violations frozen in the conventions baseline. Goes to 0: a
   *  correctness rule does not inherit a scope decision. */
  "baselined-swallowed-error": () => {
    const baseline = JSON.parse(
      readFileSync(join(ROOT, "scripts/conventions.baseline.json"), "utf8")
    );
    return Object.values(baseline).reduce((n, rules) => n + (rules["swallowed-error"] ?? 0), 0);
  },

  // ── From the product review; declared in docs/plans/functional-audit.md ──

  /** Source files that ask src/lib/released-version.ts which version of a
   *  file is the released one. Goes UP as Stage R brings the rule inside the
   *  app; a reader that works it out for itself does not count. */
  "released-version-readers": () =>
    grepCountFiles(
      join(ROOT, "src"),
      /from "@\/lib\/released-version"/,
      (p) => /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p)
    ),
  /** 1 once part packages pick each file's version by that same rule (R3),
   *  so a drawing under revision stays in the package at its released
   *  version. 0 while `part-package.ts` filters on the current state. */
  /** Record-history routes (H1): `GET /api/{files,parts,ecos,boms}/[id]/history`.
   *  4 once every record type shows its own history without `audit.view`. */
  "history-routes": () =>
    countFiles(join(ROOT, "src/app/api"), (p) =>
      p.replace(/\\/g, "/").endsWith("/history/route.ts")
    ),
  "part-package-released-version": () =>
    /from "@\/lib\/released-version"/.test(
      readFileSync(join(ROOT, "src/lib/part-package.ts"), "utf8")
    )
      ? 1
      : 0,
  /** Files that cut identifiers in the middle (docs/plans/long-text.md). Goes up. */
  "middle-truncate-users": () =>
    grepCountFiles(join(ROOT, "src"), /from "@\/components\/ui\/middle-truncate"/, isTsx),
};

// ─── Scan ───────────────────────────────────────────────────────────────────

const BLOCK = /<!--\s*plan-metrics\s*\n([\s\S]*?)-->/;

if (!existsSync(PLANS_DIR)) {
  console.log("lint:plans — no docs/plans/ directory, nothing to check");
  process.exit(0);
}

const UPDATE = process.argv.includes("--update");
const problems = [];
let checked = 0;
let updated = 0;

for (const entry of readdirSync(PLANS_DIR)) {
  if (!entry.endsWith(".md") || entry === "README.md") continue;
  const path = join(PLANS_DIR, entry);
  const rel = relative(ROOT, path).replace(/\\/g, "/");
  const source = readFileSync(path, "utf8");

  const block = source.match(BLOCK);
  if (!block) {
    problems.push(
      `${rel}\n      no plan-metrics block. Add one so the plan cannot go stale silently,\n      or state explicitly that this plan makes no numeric claims.`
    );
    continue;
  }

  const declared = {};
  for (const line of block[1].split("\n")) {
    const m = line.match(/^\s*([a-z0-9-]+)\s*:\s*(\d+)\s*$/i);
    if (m) declared[m[1]] = Number(m[2]);
  }

  const drift = [];
  for (const [name, stated] of Object.entries(declared)) {
    const metric = METRICS[name];
    if (!metric) {
      problems.push(
        `${rel}\n      unknown metric "${name}" — add it to METRICS in scripts/lint-plans.mjs`
      );
      continue;
    }
    const actual = metric();
    checked++;
    if (actual !== stated) drift.push({ name, stated, actual });
  }

  if (drift.length === 0) continue;

  if (UPDATE) {
    // Edit an LF copy and write back the file's own line endings. On a CRLF
    // checkout the `\s*$` below swallowed the `\r` of the line it rewrote,
    // leaving one LF line in a CRLF file, which `format:check` then rejects.
    const crlf = source.includes("\r\n");
    const lf = source.replace(/\r\n/g, "\n");
    let body = lf.match(BLOCK)[1];
    for (const d of drift) {
      body = body.replace(new RegExp(`^(\\s*${d.name}\\s*:\\s*)\\d+\\s*$`, "m"), `$1${d.actual}`);
    }
    const next = lf.replace(BLOCK, `<!-- plan-metrics\n${body}-->`);
    writeFileSync(path, crlf ? next.replace(/\n/g, "\r\n") : next);
    updated++;
    console.log(`updated  ${rel}`);
    for (const d of drift) console.log(`           ${d.name}: ${d.stated} → ${d.actual}`);
    continue;
  }

  problems.push(
    `${rel}\n` +
      drift
        .map(
          (d) =>
            `      ${d.name}: plan says ${d.stated}, actual is ${d.actual} ` +
            `(${d.actual < d.stated ? "progress made" : "went up"})`
        )
        .join("\n")
  );
}

if (UPDATE) {
  console.log(
    updated === 0 ? "lint:plans — already current" : `lint:plans — ${updated} plan(s) updated`
  );
  process.exit(0);
}

if (problems.length > 0) {
  console.error(`\nlint:plans — ${problems.length} stale plan(s):\n`);
  for (const p of problems) console.error(`  ${p}\n`);
  console.error(
    "A plan that misstates where things stand is worse than no plan: it reads as\n" +
      "current and the next person trusts it. Update the prose to match, then run\n" +
      "`npm run lint:plans -- --update` to sync the metrics block.\n"
  );
  process.exit(1);
}

console.log(`lint:plans — clean (${checked} metric(s) across docs/plans/ match the codebase)`);
