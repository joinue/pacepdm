/**
 * The ⌘K palette's logic, apart from its rendering: turning a search response
 * into ranked rows, matching the app's own pages, the device's recents, and
 * the response cache. Pure (bar the localStorage helpers), so it is tested
 * without a DOM.
 */

/** Fewest letters sent to the server. One letter matches nearly every row. */
export const MIN_SEARCH = 2;

/** Rows per group on All. A full group offers "More …", which narrows to it. */
export const PALETTE_LIMIT = 5;

/** Rows when narrowed to one kind: it has the list to itself. */
export const NARROWED_LIMIT = 25;

export type RowKind = "file" | "part" | "eco" | "bom" | "folder" | "page";

/**
 * What the palette searches: everything, or one kind. An engineer usually
 * knows they want a part or an ECO, and on All a busy term gives each kind
 * only five rows. The values are the search route's `type`.
 */
export type PaletteScope = "all" | "files" | "parts" | "ecos" | "boms" | "folders";

export const SCOPES: {
  value: PaletteScope;
  label: string;
  /** The section its rows render under; null for All. */
  section: string | null;
  kind: Exclude<RowKind, "page"> | null;
  /** Lowercase, for "More parts" and "No parts match". */
  noun: string;
}[] = [
  { value: "all", label: "All", section: null, kind: null, noun: "results" },
  { value: "files", label: "Files", section: "Files", kind: "file", noun: "files" },
  { value: "parts", label: "Parts", section: "Parts", kind: "part", noun: "parts" },
  { value: "ecos", label: "ECOs", section: "ECOs", kind: "eco", noun: "ECOs" },
  { value: "boms", label: "BOMs", section: "BOMs", kind: "bom", noun: "BOMs" },
  { value: "folders", label: "Folders", section: "Folders", kind: "folder", noun: "folders" },
];

export const scopeInfo = (scope: PaletteScope) => SCOPES.find((s) => s.value === scope)!;

/** The scope whose rows render under `section`, for a group's "More …". */
export const scopeForSection = (section: string) =>
  SCOPES.find((s) => s.section === section) ?? null;

export const PLACEHOLDER: Record<PaletteScope, string> = {
  all: "Search files, parts, ECOs, BOMs, folders…",
  files: "Search files by name or part number…",
  parts: "Search parts by name or number…",
  ecos: "Search ECOs by title or number…",
  boms: "Search BOMs by name…",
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
  status?: string;
  statusKind?: "lifecycle" | "eco" | "bom";
  /** How well `title`/`subtitle` match the term (see `matchScore`). */
  score: number;
}

/** What GET /api/search returns, as far as the palette reads it. */
export interface PaletteResults {
  files?: {
    id: string;
    name: string;
    partNumber: string | null;
    category: string;
    lifecycleState: string;
    folderId: string;
    folder?: { path: string } | null;
  }[];
  ecos?: { id: string; ecoNumber: string; title: string; status: string }[];
  parts?: {
    id: string;
    name: string;
    partNumber: string;
    category: string;
    lifecycleState: string;
  }[];
  boms?: { id: string; name: string; status: string }[];
  folders?: { id: string; name: string; path: string }[];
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

/** The groups' order when their best matches tie: what people search for most. */
const SECTION_ORDER = ["Go to", "Files", "Parts", "ECOs", "BOMs", "Folders"];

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
      subtitle: [f.partNumber, f.folder?.path || f.category].filter(Boolean).join(" · "),
      status: f.lifecycleState,
      statusKind: "lifecycle",
      score: matchScore(term, f.name, f.partNumber),
    });
  }
  for (const p of data?.parts ?? []) {
    rows.push({
      key: `part:${p.id}`,
      section: "Parts",
      kind: "part",
      href: `/parts?partId=${p.id}`,
      title: p.name,
      subtitle: [p.partNumber, p.category].filter(Boolean).join(" · "),
      status: p.lifecycleState,
      statusKind: "lifecycle",
      score: matchScore(term, p.partNumber, p.name),
    });
  }
  for (const e of data?.ecos ?? []) {
    rows.push({
      key: `eco:${e.id}`,
      section: "ECOs",
      kind: "eco",
      href: `/ecos/${e.id}`,
      title: e.title,
      subtitle: e.ecoNumber,
      status: e.status,
      statusKind: "eco",
      score: matchScore(term, e.ecoNumber, e.title),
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
      score: matchScore(term, b.name),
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
      score: matchScore(term, f.name, f.path),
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
  "/change-log": ["announcements", "news"],
  "/lead-times": ["delivery", "shipping", "turnaround"],
  "/ecos": ["change", "orders", "ecn", "requests"],
  "/approvals": ["review", "sign", "pending"],
  "/releases": ["publish", "packages", "ship"],
  "/admin/users": ["people", "team", "members", "invite"],
  "/admin/roles": ["permissions", "access"],
  "/admin/sso": ["login", "saml", "single"],
  "/admin/workflows": ["process", "flows"],
  "/admin/approval-groups": ["reviewers", "approvers"],
  "/admin/lifecycle": ["states", "revisions"],
  "/admin/settings": ["preferences", "organization", "workspace"],
  "/admin/metadata": ["fields", "properties", "attributes", "custom"],
  "/admin/projects": ["columns", "stages", "types"],
  "/audit-log": ["history", "activity", "compliance", "trail"],
};

/** A page found only through `PAGE_KEYWORDS`: under every word-start hit on
 * its own name, over a page that merely contains the letters. */
const SYNONYM_SCORE = 1.5;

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
      const own = matchScore(term, p.name);
      const score =
        own >= 2
          ? own
          : synonymMatch(term, p.name, PAGE_KEYWORDS[p.href] ?? [])
            ? SYNONYM_SCORE
            : 0;
      return { p, i, score };
    })
    .filter((m) => m.score >= SYNONYM_SCORE)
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
