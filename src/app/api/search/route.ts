import { withTenant, badRequest } from "@/lib/api-route";
import {
  getFolderAccessScope,
  filterViewable,
  isMissingFunctionError,
  type FolderAccessScope,
} from "@/lib/folder-access";
import type { ScopedDb } from "@/lib/tenant-db";
import { ilikeContains, z } from "@/lib/validation";
import { log } from "@/lib/log";
import { searchIssues } from "@/lib/issue-store";
import { PERMISSIONS, hasPermission } from "@/lib/permissions";
import { searchProjects, searchVendors } from "@/lib/search/record-search";
import { enabledSections } from "@/lib/workspace-sections";
import { releaseStanding, releasedVersionOf } from "@/lib/released-version";
import { selectAllIn } from "@/lib/paged-query";
import { parsePropertyConditions, type PropertyCondition } from "@/lib/metadata-filters";
import { filesMatchingProperties, propertyLabels } from "@/lib/metadata-search";

/**
 * Search across files, ECOs, parts, BOMs and folders. Three callers: the full
 * search page (every bucket, up to 50 rows each), the ⌘K palette (`limit=5`,
 * since it shows five a group), and the pickers in the BOM, ECO and part
 * dialogs (`type=files`).
 *
 * With a term, the database ranks: `search_ranked` (migrations 072 and 075)
 * scores every match (exact code, then exact name, prefix, word start,
 * substring, words found apart, description, plus trigram similarity for
 * typos) and returns the best N per kind in one round trip, each row with
 * its `searchScore`. Ordering by recency and cutting at N, as the
 * per-table queries below do, dropped the best match whenever five newer rows
 * also contained the term.
 *
 * Without a term (the search page's filters alone) there is nothing to rank,
 * and the per-table queries answer, most recently updated first. They are
 * also the fallback while 072 is not yet pasted.
 */

/** What the database ranks (`search_ranked`). */
const BUCKETS = ["files", "ecos", "parts", "boms", "folders"] as const;
type Bucket = (typeof BUCKETS)[number];
/**
 * Kinds read whole and scored here rather than by the database: each has
 * hundreds of rows a workspace, not hundreds of thousands
 * (docs/decisions/search.md).
 */
const SERVER_KINDS = ["issues", "projects", "vendors"] as const;
type ServerKind = (typeof SERVER_KINDS)[number];
/** Every kind a caller may ask for. */
const KINDS = [...BUCKETS, ...SERVER_KINDS] as const;

const SearchQuerySchema = z.object({
  q: z.string().max(200).optional().default(""),
  category: z.string().optional().default(""),
  state: z.string().optional().default(""),
  type: z
    .enum(["all", ...KINDS])
    .optional()
    .default("all"),
  /**
   * Custom-property conditions, as JSON (lib/metadata-filters.ts). With any,
   * only files are searched: no other kind has these properties.
   */
  props: z.string().max(4000).optional(),
  /** Rows per bucket. The palette asks for what it shows; the page takes the default. */
  limit: z.coerce.number().int().min(1).max(50).optional().default(50),
});

/** The most a folder-scoped bucket over-reads when ACLs may filter rows out. */
const MAX_ROWS = 50;

type Results = Partial<Record<Bucket | ServerKind, unknown[]>>;

interface SearchInput {
  query: string;
  category: string;
  state: string;
  buckets: Bucket[];
  limit: number;
}

interface Caller {
  db: ScopedDb;
  scope: FolderAccessScope;
  /** For logs. */
  who: { route: string; tenantId: string; userId: string };
}

export const GET = withTenant(
  { query: SearchQuerySchema },
  async ({ db, tenantUser, permissions, query: params }) => {
    const { q, category, state, type, limit } = params;
    const query = q.trim();
    const parsedProps = parsePropertyConditions(params.props);
    if (!parsedProps.ok) throw badRequest(parsedProps.error);
    const conditions = parsedProps.conditions;

    if (!query && !category && !state && conditions.length === 0) {
      return { files: [], ecos: [], parts: [], boms: [] };
    }

    if (conditions.length > 0) {
      const scope = await getFolderAccessScope(tenantUser);
      const caller: Caller = {
        db,
        scope,
        who: { route: "GET /api/search", tenantId: tenantUser.tenantId, userId: tenantUser.id },
      };
      const found = await propertySearch(caller, { query, category, state, limit }, conditions);
      const files = await withReleasedVersions(caller, found.files as unknown as FileRow[]);
      const labels = await propertyLabels(
        db,
        tenantUser,
        hasPermission(permissions, PERMISSIONS.PROJECT_VIEW),
        found.match,
        files.map((f) => f.id)
      );
      return {
        files: files.map((f) => ({ ...f, matchedProperties: labels.get(f.id) ?? [] })),
        filesTotal: found.total,
      };
    }

    const input: SearchInput = {
      query,
      category,
      state,
      buckets:
        type === "all"
          ? [...BUCKETS]
          : (BUCKETS as readonly string[]).includes(type)
            ? [type as Bucket]
            : [],
      limit,
    };
    // These answer a term, not the page's category and state filters (those
    // are files', parts' and ECOs'). Issues and projects only while their
    // section is on, and projects only for someone who can see the board.
    const settings = tenantUser.tenant?.settings;
    const sections = enabledSections(settings);
    const asked = (kind: ServerKind) =>
      (type === "all" || type === kind) && !!query && !category && !state;
    const serverKinds: Record<ServerKind, boolean> = {
      issues: asked("issues") && sections.issues,
      projects:
        asked("projects") &&
        sections.projects &&
        hasPermission(permissions, PERMISSIONS.PROJECT_VIEW),
      vendors: asked("vendors"),
    };
    const caller: Caller = {
      db,
      scope: await getFolderAccessScope(tenantUser),
      who: { route: "GET /api/search", tenantId: tenantUser.tenantId, userId: tenantUser.id },
    };

    const databaseKinds = async (): Promise<Results> => {
      if (input.buckets.length === 0) return {};
      return (query && (await rankedSearch(caller, input))) || (await recentSearch(caller, input));
    };
    const readers: Record<ServerKind, () => Promise<unknown[]>> = {
      issues: () => searchIssues(db, permissions, settings, query, limit),
      projects: () => searchProjects(db, query, limit),
      vendors: () => searchVendors(db, query, limit),
    };
    const [results, ...found] = await Promise.all([
      databaseKinds(),
      ...SERVER_KINDS.map((kind) =>
        serverKinds[kind] ? serverBucket(caller, kind, readers[kind]) : null
      ),
    ]);
    SERVER_KINDS.forEach((kind, i) => {
      const rows = found[i];
      if (rows) results[kind] = rows;
    });
    if (results.files) {
      results.files = await withReleasedVersions(caller, results.files as FileRow[]);
    }
    return results;
  }
);

/**
 * One kind scored here, or none when reading it fails: the other groups are
 * still worth showing, as when one of the database's buckets fails.
 */
async function serverBucket(
  { who }: Caller,
  kind: ServerKind,
  read: () => Promise<unknown[]>
): Promise<unknown[]> {
  try {
    return await read();
  } catch (err) {
    log.error("search bucket failed", err, { ...who, bucket: kind });
    return [];
  }
}

type FileRow = {
  id: string;
  revision: string;
  currentVersion: number;
  lifecycleState: string | null;
  releasedVersion?: number | null;
};

/**
 * Each file row with the version to build from: `releasedVersion`, and
 * `releasedRevision` when that version is not the newest check-in.
 *
 * A file reopened for its next revision reads "WIP" in a result list, which
 * hid that a released version existed. The letter is the released version's
 * own (`file_versions.revision`); `files.revision` moved on at the reopen. Only
 * files in that standing need the lookup, so most searches make no extra read.
 */
async function withReleasedVersions({ db, who }: Caller, files: FileRow[]) {
  const behind = files.filter((f) => releaseStanding(f).kind === "in-work");
  const letters = new Map<string, string | null>();
  if (behind.length > 0) {
    // lint-conventions-allow: child-table-direct-query — `file_versions` has no
    // tenantId; every id here is a file row this search just read through the
    // scoped client (or through `search_ranked`, which takes the tenant).
    const { data, error } = await db
      .from("file_versions")
      .select("fileId, version, revision")
      .or(behind.map((f) => `and(fileId.eq.${f.id},version.eq.${releasedVersionOf(f)})`).join(","))
      .limit(behind.length);
    if (error) {
      // The rows are still right without the letter; the list says "released"
      // and the version number instead.
      log.warn("Could not read released revisions for search results", {
        ...who,
        error: error.message,
      });
    }
    for (const row of (data ?? []) as { fileId: string; revision: string | null }[]) {
      letters.set(row.fileId, row.revision);
    }
  }
  return files.map((f) => ({
    ...f,
    releasedVersion: releasedVersionOf(f),
    releasedRevision: letters.get(f.id) ?? null,
  }));
}

/**
 * Files by their custom properties, with the page's term, category and state
 * narrowing them further. Newest first, since there is no term to rank by
 * (and a term here only narrows). `total` is how many the caller can see, so
 * the page can say when it shows only the first `limit`.
 */
async function propertySearch(
  { db, scope }: Caller,
  { query, category, state, limit }: Omit<SearchInput, "buckets">,
  conditions: PropertyCondition[]
) {
  const match = await filesMatchingProperties(db, conditions);
  const term = query ? ilikeContains(query) : null;
  const rows = await selectAllIn<{ folderId: string; updatedAt: string; id: string }>(
    [...match.fileIds],
    (chunk, from, to) => {
      let q = db
        .from("files")
        .select(
          `
          *,
          folder:folders!files_folderId_fkey(path),
          checkedOutBy:tenant_users!files_checkedOutById_fkey(fullName)
        `
        )
        .in("id", chunk)
        .is("deletedAt", null);
      if (term) q = q.or(`name.ilike.${term},partNumber.ilike.${term},description.ilike.${term}`);
      if (category) q = q.eq("category", category);
      if (state) q = q.eq("lifecycleState", state);
      return q.order("id").range(from, to);
    }
  );
  // Silently dropped, as in every other search: a hidden folder's files are
  // not confirmed to exist by matching a property.
  const visible = filterViewable(scope, rows, (f) => f.folderId).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );
  return { files: visible.slice(0, limit), total: visible.length, match };
}

/**
 * The ranked search, or null when the database cannot answer it (072 not yet
 * pasted, or the call failed), in which case the caller falls back.
 */
async function rankedSearch(
  { db, scope, who }: Caller,
  { query, category, state, buckets, limit }: SearchInput
): Promise<Results | null> {
  // The folders the caller may see, for the function to filter on (NULL is
  // all). Same derivation as the folder listing's (folders/route.ts).
  const visible =
    scope.bypass || !scope.restrictedAny
      ? null
      : [...scope.allowed].filter((id) => !scope.denied.has(id));

  const { data, error } = await db.rpc("search_ranked", {
    p_tenant_id: db.tenantId,
    p_term: query,
    p_limit: limit,
    p_kinds: buckets.length === BUCKETS.length ? null : buckets,
    p_category: category || null,
    p_state: state || null,
    p_visible_folder_ids: visible,
  });

  if (error) {
    if (isMissingFunctionError(error)) {
      log.warn("search_ranked RPC missing — searching by recency. Apply migration 072.", who);
    } else {
      log.error("search_ranked failed — searching by recency", error, who);
    }
    return null;
  }

  const results: Results = {};
  for (const bucket of buckets) results[bucket] = [];
  // The function returns each kind best-first; the sort is stable, so this
  // only guards against the rows arriving interleaved.
  const rows = ((data ?? []) as { kind: Bucket; score: number; data: unknown }[])
    .map((row, i) => ({ row, i }))
    .sort((a, b) => b.row.score - a.row.score || a.i - b.i)
    .map(({ row }) => row);
  // Each row carries its score (0–100, see migration 075) as `searchScore`,
  // so the palette orders and groups by the database's judgement instead of
  // guessing again from the text it can see.
  for (const row of rows) {
    results[row.kind]?.push({ ...(row.data as Record<string, unknown>), searchScore: row.score });
  }

  // `search_ranked` filters parts by state itself from migration 084. Before
  // it, the function cut the list to `limit` first and a "Released" search
  // could show a handful of parts when there were dozens. This stays for a
  // database one step behind, where it is all there is; after 084 it removes
  // nothing.
  if (state && results.parts) {
    results.parts = (results.parts as { lifecycleState?: string }[]).filter(
      (p) => p.lifecycleState === state
    );
  }

  // The function filtered on `visible` already. Filtered again here so a
  // mistake in either place cannot leak a hidden file by name.
  if (results.files) {
    results.files = filterViewable(
      scope,
      results.files as { folderId: string }[],
      (f) => f.folderId
    );
  }
  if (results.folders) {
    results.folders = filterViewable(scope, results.folders as { id: string }[], (f) => f.id);
  }
  return results;
}

/**
 * The per-table search: each bucket filtered by ILIKE and the search page's
 * filters, most recently updated first. Answers filter-only searches, and
 * every search while `search_ranked` is unavailable.
 */
async function recentSearch(
  { db, scope, who }: Caller,
  { query, category, state, buckets, limit }: SearchInput
): Promise<Results> {
  // Quoted once for every `.or()` below — an unquoted comma in the term is
  // read as a filter separator and 500s the whole search.
  const term = ilikeContains(query);

  // Files and folders are filtered by folder ACLs after the read, in memory
  // (`.in()` with thousands of IDs degrades quickly). With a small `limit`
  // the filter could leave a group short or empty while visible rows exist,
  // so a restricted caller reads more and the result is trimmed after.
  const restricted = !scope.bypass && scope.restrictedAny;
  const aclLimit = restricted ? MAX_ROWS : limit;

  const reads: Record<Bucket, () => Promise<unknown[]>> = {
    async files() {
      let q = db
        .from("files")
        .select(
          `
          *,
          folder:folders!files_folderId_fkey(path),
          checkedOutBy:tenant_users!files_checkedOutById_fkey(fullName)
        `
        )
        .is("deletedAt", null)
        .order("updatedAt", { ascending: false })
        .limit(aclLimit);
      if (query) q = q.or(`name.ilike.${term},partNumber.ilike.${term},description.ilike.${term}`);
      if (category) q = q.eq("category", category);
      if (state) q = q.eq("lifecycleState", state);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      // Strip files whose containing folder the user can't view. Silent drop
      // — no "hidden result" placeholder — so a user can't confirm existence
      // of a file by searching for its name or part number.
      return filterViewable(scope, data ?? [], (f: { folderId: string }) => f.folderId).slice(
        0,
        limit
      );
    },

    async ecos() {
      let q = db
        .from("ecos")
        .select("*, createdBy:tenant_users!ecos_createdById_fkey(fullName)")
        .is("deletedAt", null)
        .order("createdAt", { ascending: false })
        .limit(limit);
      if (query) q = q.or(`title.ilike.${term},ecoNumber.ilike.${term},description.ilike.${term}`);
      if (state) q = q.eq("status", state);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return data ?? [];
    },

    async parts() {
      let q = db
        .from("parts")
        .select("*")
        .is("deletedAt", null)
        .order("updatedAt", { ascending: false })
        .limit(limit);
      if (query) q = q.or(`partNumber.ilike.${term},name.ilike.${term},description.ilike.${term}`);
      if (category) q = q.eq("category", category);
      // A part's state uses the same names as a file's.
      if (state) q = q.eq("lifecycleState", state);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return data ?? [];
    },

    async boms() {
      let q = db
        .from("boms")
        .select("*")
        .is("deletedAt", null)
        .order("updatedAt", { ascending: false })
        .limit(limit);
      // Name only: `boms` has no description column. This filtered on one,
      // every BOM search failed with 42703, and the error was swallowed, so
      // BOMs never appeared in search at all.
      if (query) q = q.ilike("name", `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return data ?? [];
    },

    async folders() {
      let q = db
        .from("folders")
        .select("*")
        // The root folder is the vault itself, not a result.
        .not("parentId", "is", null)
        .order("updatedAt", { ascending: false })
        .limit(aclLimit);
      if (query) q = q.or(`name.ilike.${term},path.ilike.${term}`);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return filterViewable(scope, data ?? [], (f: { id: string }) => f.id).slice(0, limit);
    },
  };

  // One bucket failing leaves the rest standing: the palette is more use
  // with four groups than with an error, and the failure is still logged.
  const settled = await Promise.all(
    buckets.map(async (bucket) => {
      try {
        return [bucket, await reads[bucket]()] as const;
      } catch (err) {
        log.error("search bucket failed", err, { ...who, bucket });
        return [bucket, []] as const;
      }
    })
  );
  return Object.fromEntries(settled) as Results;
}
