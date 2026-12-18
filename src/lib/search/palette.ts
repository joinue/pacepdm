/**
 * The ⌘K palette's logic, apart from its rendering: turning a search response
 * into ranked rows, matching the app's own pages, the device's recents, and
 * the response cache. Pure (bar the localStorage helpers), so it is tested
 * without a DOM.
 */

import { releaseStanding } from "@/lib/released-version";
import { revisionAndVersionShort } from "@/lib/revision-label";
import { formatIssueNumber, issueHref } from "@/lib/issues";
import type {
  BOMResult,
  ECOResult,
  FileResult,
  FolderResult,
  IssueResult,
  PartResult,
  ProjectResult,
  VendorResult,
} from "./results";

/** Fewest letters sent to the server. One letter matches nearly every row. */
export const MIN_SEARCH = 2;

/** Rows per group on All. A full group offers "More …", which narrows to it. */
export const PALETTE_LIMIT = 5;

/** Rows when narrowed to one kind: it has the list to itself. */
export const NARROWED_LIMIT = 25;

export type RowKind =
  "file" | "part" | "eco" | "issue" | "project" | "bom" | "vendor" | "folder" | "page" | "help";

/**
 * Record groups shown on All, best first. A common word can match every kind;
 * past four groups the weaker ones crowd the list, and "See all results"
 * holds the rest.
 */
export const MAX_GROUPS = 4;

/**
 * What the palette searches: everything, or one kind. An engineer usually
 * knows they want a part or an ECO, and on All a busy term gives each kind
 * only five rows. The values are the search route's `type`.
 */
export type PaletteScope =
  "all" | "files" | "parts" | "ecos" | "issues" | "projects" | "boms" | "vendors" | "folders";

export const SCOPES: {
  value: PaletteScope;
  label: string;
  /** The section its rows render under; null for All. */
  section: string | null;
  kind: Exclude<RowKind, "page" | "help"> | null;
  /** Lowercase, for "More parts" and "No parts match". */
  noun: string;
  /**
   * Whether it has a tab in the palette. Five fit on a laptop without
   * crowding; the rest are reached from "More …", which opens the search page
   * on that kind.
   */
  tab: boolean;
}[] = [
  { value: "all", label: "All", section: null, kind: null, noun: "results", tab: true },
  { value: "files", label: "Files", section: "Files", kind: "file", noun: "files", tab: true },
  { value: "parts", label: "Parts", section: "Parts", kind: "part", noun: "parts", tab: true },
  { value: "ecos", label: "ECOs", section: "ECOs", kind: "eco", noun: "ECOs", tab: true },
  {
    value: "issues",
    label: "Issues",
    section: "Issues",
    kind: "issue",
    noun: "issues",
    tab: true,
  },
  {
    value: "projects",
    label: "Projects",
    section: "Projects",
    kind: "project",
    noun: "projects",
    tab: false,
  },
  { value: "boms", label: "BOMs", section: "BOMs", kind: "bom", noun: "BOMs", tab: false },
  {
    value: "vendors",
    label: "Vendors",
    section: "Vendors",
    kind: "vendor",
    noun: "vendors",
    tab: false,
  },
  {
    value: "folders",
    label: "Folders",
    section: "Folders",
    kind: "folder",
    noun: "folders",
    tab: false,
  },
];

export const scopeInfo = (scope: PaletteScope) => SCOPES.find((s) => s.value === scope)!;

/** The scope whose rows render under `section`, for a group's "More …". */
export const scopeForSection = (section: string) =>
  SCOPES.find((s) => s.section === section) ?? null;

export const PLACEHOLDER: Record<PaletteScope, string> = {
  all: "Search files, parts, ECOs and more…",
  files: "Search files by name or part number…",
  parts: "Search parts by name or number…",
  ecos: "Search ECOs by title or number…",
  issues: "Search issues by number, title or customer…",
  projects: "Search projects by name or customer…",
  boms: "Search BOMs by name…",
  vendors: "Search vendors by name…",
  folders: "Search folders by name or path…",
};

/** The full search page for the same term and scope. */
export function fullSearchHref(term: string, scope: PaletteScope): string {
  const params = new URLSearchParams({ q: term });
  if (scope !== "all") params.set("type", scope);
  return `/search?${params}`;
}

export interface PaletteRow {
  /** Unique across the palette; also cmdk's item value. */
  key: string;
  section: string;
  kind: RowKind;
  href: string;
  title: string;
  subtitle?: string;
  /** Revision and version, compactly: "Rev C · v4", "Rev B". Beside the status. */
  detail?: string;
  status?: string;
  statusKind?: "lifecycle" | "eco" | "issue" | "bom";
  /** How well the row matches, 0–100: the database's `searchScore` when it
   * sent one (migration 075's tiers), else `browserScore` on the same scale. */
  score: number;
}

/**
 * What GET /api/search returns, as far as the palette reads it. Picked from
 * the shared row types (./results.ts), so the palette and the search page
 * cannot name a field differently. The optional fields are the ones older
 * fixtures and the fallback path may not carry.
 */
export interface PaletteResults {
  files?: (Pick<
    FileResult,
    "id" | "name" | "partNumber" | "category" | "lifecycleState" | "folderId"
  > &
    Partial<
      Pick<
        FileResult,
        | "description"
        | "revision"
        | "currentVersion"
        | "releasedVersion"
        | "releasedRevision"
        | "searchScore"
      >
    > & { folder?: { path: string } | null })[];
  ecos?: (Pick<ECOResult, "id" | "ecoNumber" | "title" | "status"> &
    Partial<Pick<ECOResult, "description" | "searchScore">>)[];
  parts?: (Pick<PartResult, "id" | "name" | "partNumber" | "category" | "lifecycleState"> &
    Partial<Pick<PartResult, "description" | "revision" | "searchScore">>)[];
  issues?: (Pick<IssueResult, "id" | "number" | "title" | "customer" | "display"> &
    Partial<Pick<IssueResult, "matchedField" | "searchScore">>)[];
  projects?: (Pick<ProjectResult, "id" | "name" | "customerName" | "href"> &
    Partial<Pick<ProjectResult, "stage" | "archived" | "searchScore">>)[];
  vendors?: (Pick<VendorResult, "id" | "name" | "href"> &
    Partial<Pick<VendorResult, "contactName" | "website" | "searchScore">>)[];
  boms?: (Pick<BOMResult, "id" | "name" | "status"> & Partial<Pick<BOMResult, "searchScore">>)[];
  folders?: (Pick<FolderResult, "id" | "name" | "path"> &
    Partial<Pick<FolderResult, "searchScore">>)[];
}

/**
 * How well `term` matches the best of `fields`: exact beats prefix beats
 * word-start beats anywhere. Zero is no match. Part numbers are usually typed
 * whole or from the start, so an exact or prefix hit there leads.
 */
export function matchScore(term: string, ...fields: (string | null | undefined)[]): number {
  const q = term.trim().toLowerCase();
  if (!q) return 0;
  let best = 0;
  for (const field of fields) {
    if (!field) continue;
    const f = field.toLowerCase();
    if (f === q) return 4;
    if (f.startsWith(q)) best = Math.max(best, 3);
    else if (f.split(/[\s\-_./]+/).some((w) => w.startsWith(q))) best = Math.max(best, 2);
    else if (f.includes(q)) best = Math.max(best, 1);
  }
  return best;
}

/** `matchScore`'s levels (none, anywhere, word start, prefix, exact) on the
 * database's 0–100 scale, for a code and for a name. "None" is 15: the
 * server matched the row on text the palette does not see (a description). */
const CODE_TIERS = [15, 40, 60, 80, 100];
const NAME_TIERS = [15, 40, 60, 75, 95];

/** A row's score when the server sent none, on the server's scale. */
export function browserScore(
  term: string,
  code: string | null | undefined,
  name: string | null | undefined
): number {
  return Math.max(CODE_TIERS[matchScore(term, code)], NAME_TIERS[matchScore(term, name)]);
}

/** The typed words, lowercased, longest first (so a highlight prefers the
 * longer of two overlapping words). */
export function termWords(term: string): string[] {
  const words = term.toLowerCase().split(/\s+/).filter(Boolean);
  return [...new Set(words)].sort((a, b) => b.length - a.length);
}

/** Whether any typed word appears in any of `fields`. */
export function showsAWord(term: string, ...fields: (string | null | undefined)[]): boolean {
  const words = termWords(term);
  return fields.some((f) => {
    const v = f?.toLowerCase();
    return !!v && words.some((w) => v.includes(w));
  });
}

/**
 * A short piece of `text` around the first typed word in it, with ellipses
 * where it was cut, or null when no word is in it. Shown on a row matched
 * only by its description, so the reader sees why it is there.
 */
export function excerpt(text: string | null | undefined, term: string, width = 60): string | null {
  if (!text) return null;
  const flat = text.replace(/\s+/g, " ").trim();
  const lower = flat.toLowerCase();
  const hits = termWords(term)
    .map((w) => lower.indexOf(w))
    .filter((i) => i >= 0);
  if (hits.length === 0) return null;
  const at = Math.min(...hits);
  if (flat.length <= width) return flat;
  let start = Math.max(0, at - Math.floor(width / 3));
  // Start on a word.
  if (start > 0) {
    const space = flat.indexOf(" ", start);
    if (space !== -1 && space < at) start = space + 1;
  }
  const end = Math.min(flat.length, start + width);
  return `${start > 0 ? "…" : ""}${flat.slice(start, end).trim()}${end < flat.length ? "…" : ""}`;
}

/** The second line for a code-bearing row: its code, then either its usual
 * context or, when only the description matched, the part of it that did. */
function contextLine(
  term: string,
  code: string | null | undefined,
  name: string,
  usual: string | null | undefined,
  description: string | null | undefined
): string {
  const fromDescription = showsAWord(term, code, name, usual) ? null : excerpt(description, term);
  return [code, fromDescription ?? usual].filter(Boolean).join(" · ");
}

/**
 * "Rev C · v4", and "· released B" when a released version sits behind work
 * in progress: the row's state alone ("WIP") hid that there was one.
 */
function fileDetail(f: NonNullable<PaletteResults["files"]>[number]): string | undefined {
  if (!f.revision || !f.currentVersion) return undefined;
  const now = revisionAndVersionShort(f.revision, f.currentVersion);
  const standing = releaseStanding({
    currentVersion: f.currentVersion,
    lifecycleState: f.lifecycleState,
    releasedVersion: f.releasedVersion,
  });
  if (standing.kind !== "in-work") return now;
  return `${now} · released ${f.releasedRevision ?? `v${standing.releasedVersion}`}`;
}

/** The groups' order when their best matches tie: what people search for most. */
const SECTION_ORDER = [
  "Go to",
  "Files",
  "Parts",
  "ECOs",
  "Issues",
  "Projects",
  "BOMs",
  "Vendors",
  "Folders",
];

/**
 * Rows for a response, grouped, with the group whose best row matches `term`
 * best leading. Typing a part number puts Parts first; typing a folder name
 * puts Folders first, rather than under four groups of weaker hits. Within a
 * group the server's order (most recently updated) breaks ties.
 */
export function buildRows(
  data: PaletteResults | null,
  term: string,
  pages: PaletteRow[] = []
): PaletteRow[] {
  const rows: PaletteRow[] = [...pages];
  for (const f of data?.files ?? []) {
    rows.push({
      key: `file:${f.id}`,
      section: "Files",
      kind: "file",
      href: `/vault?folderId=${f.folderId}&fileId=${f.id}`,
      title: f.name,
      subtitle: contextLine(
        term,
        f.partNumber,
        f.name,
        f.folder?.path || f.category,
        f.description
      ),
      detail: fileDetail(f),
      status: f.lifecycleState,
      statusKind: "lifecycle",
      score: f.searchScore ?? browserScore(term, f.partNumber, f.name),
    });
  }
  for (const p of data?.parts ?? []) {
    rows.push({
      key: `part:${p.id}`,
      section: "Parts",
      kind: "part",
      href: `/parts?partId=${p.id}`,
      title: p.name,
      subtitle: contextLine(term, p.partNumber, p.name, p.category, p.description),
      detail: p.revision ? `Rev ${p.revision}` : undefined,
      status: p.lifecycleState,
      statusKind: "lifecycle",
      score: p.searchScore ?? browserScore(term, p.partNumber, p.name),
    });
  }
  for (const e of data?.ecos ?? []) {
    rows.push({
      key: `eco:${e.id}`,
      section: "ECOs",
      kind: "eco",
      href: `/ecos/${e.id}`,
      title: e.title,
      subtitle: contextLine(term, e.ecoNumber, e.title, null, e.description),
      status: e.status,
      statusKind: "eco",
      score: e.searchScore ?? browserScore(term, e.ecoNumber, e.title),
    });
  }
  for (const i of data?.issues ?? []) {
    const code = formatIssueNumber(i.number);
    rows.push({
      key: `issue:${i.id}`,
      section: "Issues",
      kind: "issue",
      href: issueHref(i.id),
      title: i.title,
      // What it matched on when that is an issue field ("Serial number:
      // SN-0042"), since nothing else on the row would explain it.
      subtitle: [
        code,
        i.matchedField ? `${i.matchedField.label}: ${i.matchedField.value}` : i.customer,
      ]
        .filter(Boolean)
        .join(" · "),
      status: i.display,
      statusKind: "issue",
      score: i.searchScore ?? browserScore(term, code, i.title),
    });
  }
  for (const p of data?.projects ?? []) {
    rows.push({
      key: `project:${p.id}`,
      section: "Projects",
      kind: "project",
      href: p.href,
      title: p.name,
      subtitle: [p.stage, p.customerName, p.archived ? "Archived" : null]
        .filter(Boolean)
        .join(" · "),
      score: p.searchScore ?? browserScore(term, null, p.name),
    });
  }
  for (const v of data?.vendors ?? []) {
    rows.push({
      key: `vendor:${v.id}`,
      section: "Vendors",
      kind: "vendor",
      href: v.href,
      title: v.name,
      subtitle: v.contactName ?? v.website ?? undefined,
      score: v.searchScore ?? browserScore(term, null, v.name),
    });
  }
  for (const b of data?.boms ?? []) {
    rows.push({
      key: `bom:${b.id}`,
      section: "BOMs",
      kind: "bom",
      href: `/boms/${b.id}`,
      title: b.name,
      status: b.status || undefined,
      statusKind: "bom",
      score: b.searchScore ?? browserScore(term, null, b.name),
    });
  }
  for (const f of data?.folders ?? []) {
    rows.push({
      key: `folder:${f.id}`,
      section: "Folders",
      kind: "folder",
      href: `/vault?folderId=${f.id}`,
      title: f.name,
      subtitle: f.path,
      score: f.searchScore ?? browserScore(term, null, f.name),
    });
  }
  return rankSections(rows);
}

function rankSections(rows: PaletteRow[]): PaletteRow[] {
  const bySection = new Map<string, PaletteRow[]>();
  for (const row of rows) {
    const list = bySection.get(row.section) ?? [];
    list.push(row);
    bySection.set(row.section, list);
  }
  const orderOf = (s: string) => {
    const i = SECTION_ORDER.indexOf(s);
    return i === -1 ? SECTION_ORDER.length : i;
  };
  const sections = [...bySection.entries()].map(([section, list]) => ({
    section,
    // Stable: equal scores keep the server's order.
    rows: list
      .map((row, i) => ({ row, i }))
      .sort((a, b) => b.row.score - a.row.score || a.i - b.i)
      .map(({ row }) => row),
  }));
  sections.sort(
    (a, b) => b.rows[0].score - a.rows[0].score || orderOf(a.section) - orderOf(b.section)
  );
  return sections.flatMap((s) => s.rows);
}

/**
 * Rows from the `max` best record groups only, in their order; the app's
 * pages ("Go to") are kept whatever the count. Rows must already be ranked
 * (`buildRows`), so the groups kept are the best-matching ones.
 */
export function keepBestGroups(rows: PaletteRow[], max = MAX_GROUPS): PaletteRow[] {
  const kept = new Set<string>();
  return rows.filter((row) => {
    if (row.section === "Go to") return true;
    if (!kept.has(row.section)) {
      if (kept.size >= max) return false;
      kept.add(row.section);
    }
    return true;
  });
}

/** Group contiguous rows by section for rendering. */
export function groupRows(rows: PaletteRow[]): { section: string; rows: PaletteRow[] }[] {
  const out: { section: string; rows: PaletteRow[] }[] = [];
  for (const row of rows) {
    const last = out[out.length - 1];
    if (last && last.section === row.section) last.rows.push(row);
    else out.push({ section: row.section, rows: [row] });
  }
  return out;
}

/**
 * Words people reach for that a page's name does not contain, by href. Whole
 * words, lowercase; a typed word matches one by its start. Without these,
 * "drawings" or "suppliers" came back with nothing to go to.
 */
export const PAGE_KEYWORDS: Record<string, string[]> = {
  "/": ["home", "overview", "start"],
  "/projects": ["board", "kanban", "tasks"],
  "/vault": ["files", "documents", "drawings", "cad", "models", "upload"],
  "/parts": ["items", "components", "catalog", "numbers"],
  "/vendors": ["suppliers", "manufacturers", "sources"],
  "/boms": ["bill", "materials", "assemblies", "structure"],
  "/updates": ["announcements", "news", "change", "log"],
  "/lead-times": ["delivery", "shipping", "turnaround"],
  "/issues": ["complaints", "defects", "problems", "bugs", "failures", "quality", "reports"],
  "/ecos": ["change", "orders", "ecn", "requests"],
  "/approvals": ["review", "sign", "pending"],
  "/releases": ["publish", "packages", "ship"],
  "/admin/users": ["people", "team", "members", "invite"],
  "/admin/roles": ["permissions", "access"],
  "/admin/sso": ["login", "saml", "single"],
  "/admin/workflows": ["process", "flows"],
  "/admin/approval-groups": ["reviewers", "approvers"],
  "/admin/lifecycle": ["states", "revisions"],
  // Issue fields and severities are set here: "issue fields" finds this page,
  // and "custom fields" finds it beside Metadata (file properties).
  "/admin/settings": [
    "preferences",
    "organization",
    "workspace",
    "issue",
    "fields",
    "custom",
    "severity",
  ],
  "/admin/metadata": ["fields", "properties", "attributes", "custom"],
  "/shared": ["share links", "external", "supplier", "vendor", "revoke", "public", "sent"],
  "/shared?who=everyone": ["shared", "external", "supplier", "revoke", "public"],
  "/admin/projects": ["columns", "stages", "types"],
  "/audit-log": ["history", "activity", "compliance", "trail"],
};

/** Page scores on the database's 0–100 scale, so a page and a record that
 * match equally well rank equally: the name itself, its start, a word of it,
 * or only a synonym (`PAGE_KEYWORDS`). A synonym sits under every real text
 * match on a record's name. */
const PAGE_SCORE = { exact: 95, prefix: 75, wordStart: 60, synonym: 30 } as const;
const PAGE_LEVEL: Record<number, number> = {
  4: PAGE_SCORE.exact,
  3: PAGE_SCORE.prefix,
  2: PAGE_SCORE.wordStart,
};

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** Every typed word starts a word of the name or one of its synonyms. A
 * synonym needs two letters: one would pull in half the list. */
function synonymMatch(term: string, name: string, keywords: string[]): boolean {
  const tokens = words(term);
  if (tokens.length === 0) return false;
  const own = words(name);
  return tokens.every(
    (t) =>
      own.some((w) => w.startsWith(t)) || (t.length >= 2 && keywords.some((k) => k.startsWith(t)))
  );
}

/**
 * The app's pages that match `term`, answered on the device from the first
 * letter. Only a word-start or better counts: "o" is inside half the page
 * names, and a page the user did not mean is noise above their results.
 */
export function matchPages(
  term: string,
  pages: { name: string; href: string; group?: string }[],
  max = 4
): PaletteRow[] {
  if (!term.trim()) return [];
  return pages
    .map((p, i) => {
      const own = PAGE_LEVEL[matchScore(term, p.name)];
      const score =
        own ?? (synonymMatch(term, p.name, PAGE_KEYWORDS[p.href] ?? []) ? PAGE_SCORE.synonym : 0);
      return { p, i, score };
    })
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, max)
    .map(({ p, score }) => ({
      key: `page:${p.href}`,
      section: "Go to",
      kind: "page" as const,
      href: p.href,
      title: p.name,
      subtitle: p.group,
      score,
    }));
}

// ─── Recents ────────────────────────────────────────────────────────────────

/** What the palette remembers of a row it opened. No status: it would go stale. */
export type RecentRow = Pick<PaletteRow, "key" | "kind" | "href" | "title" | "subtitle">;

export const MAX_RECENTS = 8;

/** Per tenant user (a `tenant_users` id is already per tenant). */
export const recentsKey = (tenantUserId: string) => `pacepdm:search-recents:${tenantUserId}`;

/** Most recent first, deduped by row, capped. */
export function mergeRecent(list: RecentRow[], row: RecentRow): RecentRow[] {
  const entry: RecentRow = {
    key: row.key,
    kind: row.kind,
    href: row.href,
    title: row.title,
    subtitle: row.subtitle,
  };
  return [entry, ...list.filter((r) => r.key !== row.key)].slice(0, MAX_RECENTS);
}

export function readRecents(tenantUserId: string): RecentRow[] {
  try {
    const raw = window.localStorage.getItem(recentsKey(tenantUserId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (r): r is RecentRow =>
          !!r &&
          typeof r.key === "string" &&
          typeof r.href === "string" &&
          typeof r.title === "string" &&
          // Same-origin paths only: the store is writable by anything on the page.
          r.href.startsWith("/") &&
          !r.href.startsWith("//")
      )
      .slice(0, MAX_RECENTS);
  } catch {
    // Private mode, a full quota, or a corrupt entry: no recents is the
    // honest answer, and nothing the user did failed.
    return [];
  }
}

/**
 * False when storage refused (private mode, a full quota). Callers carry on:
 * recents are a convenience, and the in-memory list still holds this session.
 */
export function writeRecents(tenantUserId: string, rows: RecentRow[]): boolean {
  try {
    if (rows.length === 0) window.localStorage.removeItem(recentsKey(tenantUserId));
    else window.localStorage.setItem(recentsKey(tenantUserId), JSON.stringify(rows));
    return true;
  } catch {
    return false;
  }
}

// ─── Response cache ─────────────────────────────────────────────────────────

/**
 * Responses by term, so backspacing to a term already searched answers at
 * once, and reopening the palette on the same term does too. Short-lived:
 * the vault changes under the user, and a stale row is worse than a wait.
 */
export class TermCache<T> {
  private entries = new Map<string, { at: number; value: T }>();

  constructor(
    private readonly ttlMs = 30_000,
    private readonly max = 50,
    private readonly now: () => number = Date.now
  ) {}

  get(key: string): T | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    if (this.now() - hit.at > this.ttlMs) {
      this.entries.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key: string, value: T): void {
    this.entries.delete(key);
    this.entries.set(key, { at: this.now(), value });
    while (this.entries.size > this.max) {
      const oldest = this.entries.keys().next().value as string;
      this.entries.delete(oldest);
    }
  }

  clear(): void {
    this.entries.clear();
  }
}

// ─── Help articles ──────────────────────────────────────────────────────────

export const HELP_SECTION = "Help";

/** How many help articles the palette shows. Records come first; help is a footnote. */
export const HELP_PALETTE_LIMIT = 3;

/**
 * Help articles as palette rows, from the help center's own search
 * (`searchHelp`). They go after the records, unranked against them: a part
 * number should never lose its place to an article that mentions parts.
 */
export function helpRows(
  hits: {
    href: string;
    doc: { title: string; summary: string };
    snippet: { text: string } | null;
  }[]
): PaletteRow[] {
  return hits.slice(0, HELP_PALETTE_LIMIT).map((hit) => ({
    key: `help:${hit.href}`,
    section: HELP_SECTION,
    kind: "help",
    href: hit.href,
    title: hit.doc.title,
    subtitle: hit.snippet?.text ?? hit.doc.summary,
    score: 0,
  }));
}
