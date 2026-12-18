"use client";

import { useLifecycleStateNames } from "@/hooks/use-lifecycle-states";
import { Fragment, useState, useEffect, useCallback, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { useFetch } from "@/hooks/use-fetch";
import { fetchJson, errorMessage } from "@/lib/api-client";
import {
  METADATA_FIELDS_URL,
  SAVED_SEARCHES_URL,
  isSearchable,
  searchRequestUrl,
} from "./initial-requests";
import { SearchResultsSkeleton } from "./results-skeleton";
import { cn } from "@/lib/utils";
import { downloadVaultFile } from "@/lib/file-download";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ArrowUpDown,
  Bookmark,
  BookmarkPlus,
  Clock,
  EcosIcon,
  FileText,
  FolderOpen,
  Hash,
  Package,
  PartsIcon,
  IssuesIcon,
  ProjectsIcon,
  VendorsIcon,
  Search,
  SearchX,
  SettingsIcon,
  SortAsc,
  Tag,
  UsersIcon,
  X,
} from "@/components/icons";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { HeaderAction, PageHeader } from "@/components/ui/page-header";
import { PageContainer } from "@/components/ui/page-container";
import { categoryLabels } from "./search-types";
import type {
  FileResult,
  ECOResult,
  PartResult,
  BOMResult,
  FolderResult,
  IssueResult,
  ProjectResult,
  VendorResult,
  SavedSearch,
  SearchResponse,
} from "./search-types";
import {
  EmptyTab,
  FileResults,
  ECOResults,
  PartResults,
  BOMResults,
  FolderResults,
  IssueResults,
  ProjectResults,
  VendorResults,
} from "./search-results";
import { KIND_ORDER, orderKinds, type SearchKind } from "@/lib/search/rank";
import { isComplete, type PropertyCondition } from "@/lib/metadata-filters";
import type { MetadataFieldDef } from "@/lib/metadata-fields";
import { PropertyFilters } from "./property-filters";

// --- Sort options ---

type SortOption = "relevance" | "newest" | "oldest" | "name";

const sortLabels: Record<SortOption, string> = {
  relevance: "Relevance",
  newest: "Newest first",
  oldest: "Oldest first",
  name: "Name A-Z",
};

const sortIcons: Record<SortOption, typeof ArrowUpDown> = {
  relevance: ArrowUpDown,
  newest: Clock,
  oldest: Clock,
  name: SortAsc,
};

function sortResults<
  T extends { name?: string; title?: string; updatedAt?: string; createdAt?: string },
>(items: T[], sort: SortOption): T[] {
  if (sort === "relevance") return items; // API default order
  const sorted = [...items];
  if (sort === "newest" || sort === "oldest") {
    sorted.sort((a, b) => {
      const da = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const db = new Date(b.updatedAt || b.createdAt || 0).getTime();
      return sort === "newest" ? db - da : da - db;
    });
  } else if (sort === "name") {
    sorted.sort((a, b) => (a.name || a.title || "").localeCompare(b.name || b.title || ""));
  }
  return sorted;
}

// --- Component ---

export function SearchView() {
  const stateNames = useLifecycleStateNames();
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") || "";
  const initialType = searchParams.get("type") || "all";

  const [query, setQuery] = useState(initialQuery);
  const [searchType, setSearchType] = useState(initialType);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  // Custom-property conditions: with any set, only files are searched.
  const [propFilters, setPropFilters] = useState<PropertyCondition[]>([]);
  const [filesTotal, setFilesTotal] = useState<number | null>(null);
  const { data: metadataFields } = useFetch<MetadataFieldDef[]>(METADATA_FIELDS_URL);
  const activeProps = propFilters.filter(isComplete);
  const propDebounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [sortBy, setSortBy] = useState<SortOption>("relevance");
  const [showFilters, setShowFilters] = useState(false);
  const [files, setFiles] = useState<FileResult[]>([]);
  const [ecos, setEcos] = useState<ECOResult[]>([]);
  const [parts, setParts] = useState<PartResult[]>([]);
  const [boms, setBoms] = useState<BOMResult[]>([]);
  const [folders, setFolders] = useState<FolderResult[]>([]);
  const [issues, setIssues] = useState<IssueResult[]>([]);
  const [projects, setProjects] = useState<ProjectResult[]>([]);
  const [vendors, setVendors] = useState<VendorResult[]>([]);
  // A link that arrives with `?q=` searches on mount. Starting as loading
  // shows the results skeleton for that first paint instead of the "start
  // searching" prompt, which flashed before the search began.
  const [loading, setLoading] = useState(() =>
    isSearchable({ q: initialQuery, type: initialType })
  );
  const [searched, setSearched] = useState(false);
  // Whether a search has come back since the box was last cleared. Until
  // then a search draws the skeleton; after it, the answer on screen stays up
  // while the next one is out, even when that answer was "no results".
  const [answered, setAnswered] = useState(false);
  const { data: savedSearchData, setData: setSavedSearchData } =
    useFetch<SavedSearch[]>(SAVED_SEARCHES_URL);
  const savedSearches = savedSearchData ?? [];
  const setSavedSearches = (updater: (prev: SavedSearch[]) => SavedSearch[]) =>
    setSavedSearchData((prev) => updater(prev ?? []));
  const [showSaveDialog, setShowSaveDialog] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saving, setSaving] = useState(false);
  const router = useRouter();
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inputRef = useRef<HTMLInputElement>(null);

  // The query this page last wrote to the address bar itself. The effect
  // below re-runs the search when `?q=` changes, so that a search from the
  // header lands here; without this it could not tell that from its own write.
  const writtenQuery = useRef<string | null>(null);

  /**
   * Keep `?q=` in the address bar, so a search can be shared and reloaded.
   *
   * Written with `window.history.replaceState`, which Next's router follows
   * (`useSearchParams` updates), and not `router.replace`. This page is
   * dynamic, so a router navigation to itself re-renders it on the server for
   * props that did not change, and this runs on every pause in typing.
   */
  const writeUrl = useCallback((q: string, type: string = "all") => {
    writtenQuery.current = q;
    const href = `/search?q=${encodeURIComponent(q)}${type !== "all" ? `&type=${type}` : ""}`;
    window.history.replaceState(null, "", href);
  }, []);

  const executeSearch = useCallback(
    async (
      q: string,
      type: string,
      category?: string,
      state?: string,
      props?: PropertyCondition[]
    ) => {
      const request = { q, type, category, state, props };
      if (!isSearchable(request)) return;
      setLoading(true);
      setSearched(true);

      try {
        // Built by `searchRequestUrl`, which the server page also uses to
        // preload the search a link arrives with. Do not assemble it here.
        const data = await fetchJson<SearchResponse>(searchRequestUrl(request));
        setFiles(data.files || []);
        setFilesTotal(data.filesTotal ?? null);
        setEcos(data.ecos || []);
        setParts(data.parts || []);
        setBoms(data.boms || []);
        setFolders(data.folders || []);
        setIssues(data.issues || []);
        setProjects(data.projects || []);
        setVendors(data.vendors || []);
      } catch (err) {
        // Previously this silently rendered "no results" for a failed
        // search, which is indistinguishable from a genuinely empty one.
        setFiles([]);
        setEcos([]);
        setParts([]);
        setBoms([]);
        setFolders([]);
        setIssues([]);
        setProjects([]);
        setVendors([]);
        toast.error(errorMessage(err) || "Search failed");
      }
      setLoading(false);
      setAnswered(true);
    },
    []
  );

  // Search when a query arrives in the URL from outside: opening a link, or
  // the header search while already on this page.
  //
  // Not when this page wrote it. That used to run every search twice, and the
  // second run carried only the query: it started later, usually landed last,
  // and replaced filtered results with unfiltered ones while the filter
  // controls still showed the filters set.
  useEffect(() => {
    if (!initialQuery || writtenQuery.current === initialQuery) return;
    // An arrival from outside ends the claim, so the header search repeating
    // a query this page typed earlier is not mistaken for an own write.
    writtenQuery.current = null;
    setQuery(initialQuery);
    executeSearch(initialQuery, initialType);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  // Debounced live search
  function handleQueryChange(value: string) {
    setQuery(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      if (value.trim()) {
        writeUrl(value, searchType);
        executeSearch(value, searchType, categoryFilter, stateFilter, propFilters);
      }
    }, 350);
  }

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (
      !isSearchable({ q: query, category: categoryFilter, state: stateFilter, props: propFilters })
    )
      return;
    writeUrl(query, searchType);
    executeSearch(query, searchType, categoryFilter, stateFilter, propFilters);
  }

  function handleTabChange(value: string) {
    setSearchType(value);
    if (searched && (query.trim() || activeProps.length > 0)) {
      executeSearch(query, value, categoryFilter, stateFilter, propFilters);
    }
  }

  function handleFilterChange(
    category: string,
    state: string,
    props: PropertyCondition[] = propFilters
  ) {
    setCategoryFilter(category);
    setStateFilter(state);
    if (isSearchable({ q: query, category, state, props })) {
      executeSearch(query, searchType, category, state, props);
    }
  }

  // Typing a value searches after a pause, as the search box does; picking
  // one searches at once. Only complete conditions are sent.
  function handlePropsChange(next: PropertyCondition[]) {
    setPropFilters(next);
    if (propDebounceRef.current) clearTimeout(propDebounceRef.current);
    propDebounceRef.current = setTimeout(() => {
      if (isSearchable({ q: query, category: categoryFilter, state: stateFilter, props: next })) {
        executeSearch(query, searchType, categoryFilter, stateFilter, next);
      } else {
        setFiles([]);
        setFilesTotal(null);
      }
    }, 350);
  }

  function clearSearch() {
    setQuery("");
    setFiles([]);
    setEcos([]);
    setParts([]);
    setBoms([]);
    setFolders([]);
    setIssues([]);
    setProjects([]);
    setVendors([]);
    setSearched(false);
    setAnswered(false);
    setCategoryFilter("");
    setStateFilter("");
    setPropFilters([]);
    setFilesTotal(null);
    inputRef.current?.focus();
  }

  function applySavedSearch(saved: SavedSearch) {
    const f = saved.filters;
    setQuery(f.q || "");
    setSearchType(f.type || "all");
    setCategoryFilter(f.category || "");
    setStateFilter(f.state || "");
    setPropFilters(f.props ?? []);
    if (f.props?.length) setShowFilters(true);
    if (isSearchable({ q: f.q || "", category: f.category, state: f.state, props: f.props })) {
      executeSearch(f.q || "", f.type || "all", f.category, f.state, f.props);
      writeUrl(f.q || "");
    }
  }

  async function saveCurrentSearch() {
    if (!saveName.trim()) return;
    setSaving(true);
    try {
      const saved = await fetchJson<SavedSearch>("/api/saved-searches", {
        method: "POST",
        body: {
          name: saveName,
          filters: {
            q: query,
            type: searchType,
            category: categoryFilter,
            state: stateFilter,
            ...(activeProps.length > 0 ? { props: activeProps } : {}),
          },
          isShared: false,
        },
      });
      setSavedSearches((prev) => [...prev, saved]);
      setShowSaveDialog(false);
      setSaveName("");
    } catch (err) {
      toast.error(errorMessage(err) || "Failed to save search");
    } finally {
      setSaving(false);
    }
  }

  async function deleteSavedSearch(id: string) {
    try {
      await fetchJson("/api/saved-searches", {
        method: "DELETE",
        body: { searchId: id },
      });
      setSavedSearches((prev) => prev.filter((s) => s.id !== id));
    } catch (err) {
      toast.error(errorMessage(err) || "Failed to delete saved search");
    }
  }

  async function handleDownload(fileId: string) {
    try {
      await downloadVaultFile(fileId);
    } catch (err) {
      toast.error(errorMessage(err) || "Failed to download");
    }
  }

  const sortedFiles = sortResults(files, sortBy);
  const sortedEcos = sortResults(ecos, sortBy);
  const sortedParts = sortResults(parts, sortBy);
  const sortedBoms = sortResults(boms, sortBy);
  const sortedFolders = sortResults(folders, sortBy);
  const sortedIssues = sortResults(issues, sortBy);
  const sortedProjects = sortResults(projects, sortBy);
  const sortedVendors = sortResults(vendors, sortBy);

  const totalResults =
    files.length +
    ecos.length +
    parts.length +
    boms.length +
    folders.length +
    issues.length +
    projects.length +
    vendors.length;

  // Each kind's list, for the All tab. By relevance the kind with the best
  // match leads, as in the ⌘K palette; sorted any other way, the usual order.
  const kindLists: Record<SearchKind, React.ReactNode> = {
    files: (
      <FileResults
        files={sortedFiles}
        total={filesTotal}
        query={query}
        onNavigate={router.push}
        onDownload={handleDownload}
      />
    ),
    parts: <PartResults parts={sortedParts} query={query} onNavigate={router.push} />,
    ecos: <ECOResults ecos={sortedEcos} query={query} onNavigate={router.push} />,
    issues: <IssueResults issues={sortedIssues} query={query} onNavigate={router.push} />,
    projects: <ProjectResults projects={sortedProjects} query={query} onNavigate={router.push} />,
    vendors: <VendorResults vendors={sortedVendors} query={query} onNavigate={router.push} />,
    boms: <BOMResults boms={sortedBoms} query={query} onNavigate={router.push} />,
    folders: <FolderResults folders={sortedFolders} query={query} onNavigate={router.push} />,
  };
  const byKind = { files, parts, ecos, issues, projects, boms, vendors, folders };
  const kindsInOrder =
    sortBy === "relevance"
      ? orderKinds(byKind)
      : KIND_ORDER.filter((kind) => byKind[kind].length > 0);
  const hasActiveFilters = Boolean(categoryFilter || stateFilter || activeProps.length > 0);
  const firstLoad = loading && !answered;

  return (
    <PageContainer>
      {/* Header */}
      <PageHeader
        title="Search"
        description="Search across files, folders, ECOs, issues, projects, vendors, parts, and BOMs"
        actions={
          <>
            {searched && (query.trim() || activeProps.length > 0) && (
              <HeaderAction
                variant="outline"
                icon={BookmarkPlus}
                label="Save search"
                onClick={() => setShowSaveDialog(true)}
              />
            )}
          </>
        }
      />

      {/* Saved searches bar */}
      {savedSearches.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1 -mb-2">
          <Bookmark className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          {savedSearches.map((saved) => (
            <div key={saved.id} className="group flex items-center shrink-0">
              <button
                onClick={() => applySavedSearch(saved)}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 text-xs rounded-l-control bg-fill text-muted-foreground hover:bg-fill-hover hover:text-foreground transition-colors cursor-pointer"
              >
                {saved.isShared && <UsersIcon className="w-3 h-3" />}
                {saved.name}
              </button>
              <button
                onClick={() => deleteSavedSearch(saved.id)}
                className="inline-flex items-center justify-center h-7 w-6 rounded-r-control bg-fill text-muted-foreground/50 hover:bg-destructive/10 hover:text-destructive transition-colors cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Search form */}
      <form onSubmit={handleSearch} className="space-y-3">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
            <Input
              ref={inputRef}
              placeholder="Search by name, part number, or description..."
              value={query}
              onChange={(e) => handleQueryChange(e.target.value)}
              className="pl-8 pr-8"
              autoFocus
            />
            {query && (
              <button
                type="button"
                onClick={clearSearch}
                tabIndex={-1}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 grid size-4 -translate-y-1/2 place-content-center rounded-full bg-neutral/70 text-card transition-colors hover:bg-neutral cursor-pointer"
              >
                <X className="size-2.5" strokeWidth={3} />
              </button>
            )}
          </div>
          <Button
            type="button"
            variant={showFilters || hasActiveFilters ? "default" : "outline"}
            size="sm"
            className="h-8 gap-1.5 shrink-0"
            onClick={() => setShowFilters(!showFilters)}
          >
            <SettingsIcon className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Filters</span>
            {hasActiveFilters && (
              <span className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary-foreground/20 text-3xs font-bold">
                {(categoryFilter ? 1 : 0) + (stateFilter ? 1 : 0) + activeProps.length}
              </span>
            )}
          </Button>
        </div>

        {/* Advanced filters panel */}
        {showFilters && (
          <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-fill animate-in fade-in-0 slide-in-from-top-1 duration-200">
            <div className="flex items-center gap-2">
              <Tag className="w-3.5 h-3.5 text-muted-foreground" />
              <Select
                value={categoryFilter || "all"}
                onValueChange={(v) => handleFilterChange(!v || v === "all" ? "" : v, stateFilter)}
              >
                <SelectTrigger className="w-36 h-7 text-xs">
                  <SelectValue placeholder="Category">
                    {(v) =>
                      v === "all"
                        ? "All categories"
                        : (categoryLabels[v as keyof typeof categoryLabels] ?? "Category")
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All categories</SelectItem>
                  {Object.entries(categoryLabels).map(([key, label]) => (
                    <SelectItem key={key} value={key}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Hash className="w-3.5 h-3.5 text-muted-foreground" />
              <Select
                value={stateFilter || "all"}
                onValueChange={(v) =>
                  handleFilterChange(categoryFilter, !v || v === "all" ? "" : v)
                }
              >
                <SelectTrigger className="w-36 h-7 text-xs">
                  <SelectValue placeholder="State">
                    {(v) => (v === "all" ? "All states" : (v as string))}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All states</SelectItem>
                  {/* The workspace's own states, not a fixed four. */}
                  {stateNames.map((name) => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {/* BOMs and folders have no lifecycle state, and an ECO's
                  statuses are its own, so the filter says what it narrows. */}
              {stateFilter && (
                <span className="text-2xs text-muted-foreground">Narrows files and parts.</span>
              )}
            </div>
            {(metadataFields?.length ?? 0) > 0 && (
              <div className="w-full space-y-1 border-t border-border pt-3">
                <PropertyFilters
                  fields={metadataFields ?? []}
                  conditions={propFilters}
                  onChange={handlePropsChange}
                />
                {activeProps.length > 0 && (
                  <p className="text-2xs text-muted-foreground">
                    Properties belong to files, so only files are searched while one is set.
                  </p>
                )}
              </div>
            )}
            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 text-xs text-muted-foreground"
                onClick={() => {
                  setPropFilters([]);
                  setFilesTotal(null);
                  handleFilterChange("", "", []);
                }}
              >
                <X className="w-3 h-3 mr-1" />
                Clear filters
              </Button>
            )}
          </div>
        )}
      </form>

      {/* Save search dialog */}
      {showSaveDialog && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-fill animate-in fade-in-0 slide-in-from-top-1 duration-200">
          <BookmarkPlus className="w-4 h-4 text-muted-foreground shrink-0" />
          <Input
            placeholder="Name this search..."
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
            className="h-7 md:text-xs flex-1"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                saveCurrentSearch();
              }
            }}
          />
          <Button
            size="sm"
            className="h-7 text-xs"
            onClick={saveCurrentSearch}
            disabled={saving || !saveName.trim()}
          >
            {saving ? "Saving..." : "Save"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            onClick={() => {
              setShowSaveDialog(false);
              setSaveName("");
            }}
          >
            Cancel
          </Button>
        </div>
      )}

      {/* Results header with count + sort */}
      {searched && !firstLoad && totalResults > 0 && (
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">
            {totalResults} result{totalResults !== 1 ? "s" : ""}
            {query.trim() && (
              <>
                {" "}
                for <span className="font-medium text-foreground">&ldquo;{query}&rdquo;</span>
              </>
            )}
          </p>
          <Select value={sortBy} onValueChange={(v) => v && setSortBy(v as SortOption)}>
            <SelectTrigger className="w-36 h-7 text-xs gap-1.5">
              {(() => {
                const Icon = sortIcons[sortBy];
                return <Icon className="w-3 h-3" />;
              })()}
              <SelectValue>{(v) => sortLabels[v as keyof typeof sortLabels] ?? ""}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {Object.entries(sortLabels).map(([key, label]) => (
                <SelectItem key={key} value={key}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Skeleton only while there is nothing to show. A search that
          replaces earlier results keeps them up, dimmed, rather than
          blanking the page on every pause in typing. */}
      {firstLoad && <SearchResultsSkeleton />}

      {/* Initial empty state */}
      {!searched && !loading && (
        <div className="text-center py-20">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-muted/60 mb-4">
            <Search className="w-6 h-6 text-muted-foreground/40" />
          </div>
          <p className="font-medium text-sm text-muted-foreground">Start searching</p>
          <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
            Search across files, folders, ECOs, issues, projects, vendors, parts, and BOMs by name,
            part number, or description. Use filters to narrow your results.
          </p>
          <div className="flex items-center justify-center gap-4 mt-4 text-xs text-muted-foreground/60">
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-fill text-3xs font-mono">Ctrl+K</kbd>
              Quick search
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-fill text-3xs font-mono">/</kbd>
              Focus search
            </span>
          </div>
        </div>
      )}

      {/* No results state */}
      {searched && totalResults === 0 && !firstLoad && (
        <Card>
          <EmptyState
            icon={SearchX}
            title="No results found"
            description={
              hasActiveFilters
                ? "Try removing some filters or broadening your search."
                : "Try different keywords or use filters to narrow by category or state."
            }
            action={
              hasActiveFilters && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs"
                  onClick={() => handleFilterChange("", "")}
                >
                  Clear all filters
                </Button>
              )
            }
          />
        </Card>
      )}

      {/* Tabbed results */}
      {searched && totalResults > 0 && !firstLoad && (
        <div className={cn("transition-opacity duration-150", loading && "opacity-60")}>
          <Tabs value={searchType} onValueChange={(v) => v && handleTabChange(v)}>
            <TabsList variant="line" className="w-full justify-start">
              <TabsTrigger value="all">
                All
                <Badge variant="secondary" className="ml-1.5 text-3xs px-1.5 py-0">
                  {totalResults}
                </Badge>
              </TabsTrigger>
              <TabsTrigger value="files" disabled={files.length === 0 && searchType !== "files"}>
                <FileText className="w-3.5 h-3.5" />
                Files
                {files.length > 0 && (
                  <Badge variant="secondary" className="ml-1 text-3xs px-1.5 py-0">
                    {files.length}
                  </Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="ecos" disabled={ecos.length === 0 && searchType !== "ecos"}>
                <EcosIcon className="w-3.5 h-3.5" />
                ECOs
                {ecos.length > 0 && (
                  <Badge variant="secondary" className="ml-1 text-3xs px-1.5 py-0">
                    {ecos.length}
                  </Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="parts" disabled={parts.length === 0 && searchType !== "parts"}>
                <PartsIcon className="w-3.5 h-3.5" />
                Parts
                {parts.length > 0 && (
                  <Badge variant="secondary" className="ml-1 text-3xs px-1.5 py-0">
                    {parts.length}
                  </Badge>
                )}
              </TabsTrigger>
              {(issues.length > 0 || searchType === "issues") && (
                <TabsTrigger value="issues">
                  <IssuesIcon className="w-3.5 h-3.5" />
                  Issues
                  {issues.length > 0 && (
                    <Badge variant="secondary" className="ml-1 text-3xs px-1.5 py-0">
                      {issues.length}
                    </Badge>
                  )}
                </TabsTrigger>
              )}
              {(projects.length > 0 || searchType === "projects") && (
                <TabsTrigger value="projects">
                  <ProjectsIcon className="w-3.5 h-3.5" />
                  Projects
                  <Badge variant="secondary" className="ml-1 text-3xs px-1.5 py-0">
                    {projects.length}
                  </Badge>
                </TabsTrigger>
              )}
              {(vendors.length > 0 || searchType === "vendors") && (
                <TabsTrigger value="vendors">
                  <VendorsIcon className="w-3.5 h-3.5" />
                  Vendors
                  <Badge variant="secondary" className="ml-1 text-3xs px-1.5 py-0">
                    {vendors.length}
                  </Badge>
                </TabsTrigger>
              )}
              <TabsTrigger value="boms" disabled={boms.length === 0 && searchType !== "boms"}>
                <Package className="w-3.5 h-3.5" />
                BOMs
                {boms.length > 0 && (
                  <Badge variant="secondary" className="ml-1 text-3xs px-1.5 py-0">
                    {boms.length}
                  </Badge>
                )}
              </TabsTrigger>
              <TabsTrigger
                value="folders"
                disabled={folders.length === 0 && searchType !== "folders"}
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Folders
                {folders.length > 0 && (
                  <Badge variant="secondary" className="ml-1 text-3xs px-1.5 py-0">
                    {folders.length}
                  </Badge>
                )}
              </TabsTrigger>
            </TabsList>

            {/* All tab */}
            <TabsContent value="all" className="space-y-5 mt-4">
              {kindsInOrder.map((kind) => (
                <Fragment key={kind}>{kindLists[kind]}</Fragment>
              ))}
            </TabsContent>

            {/* Individual tabs */}
            <TabsContent value="files" className="mt-4">
              {files.length > 0 ? (
                <FileResults
                  files={sortedFiles}
                  total={filesTotal}
                  query={query}
                  onNavigate={router.push}
                  onDownload={handleDownload}
                />
              ) : (
                <EmptyTab type="files" />
              )}
            </TabsContent>
            <TabsContent value="ecos" className="mt-4">
              {ecos.length > 0 ? (
                <ECOResults ecos={sortedEcos} query={query} onNavigate={router.push} />
              ) : (
                <EmptyTab type="ECOs" />
              )}
            </TabsContent>
            <TabsContent value="parts" className="mt-4">
              {parts.length > 0 ? (
                <PartResults parts={sortedParts} query={query} onNavigate={router.push} />
              ) : (
                <EmptyTab type="parts" />
              )}
            </TabsContent>
            <TabsContent value="issues" className="mt-4">
              {issues.length > 0 ? (
                <IssueResults issues={sortedIssues} query={query} onNavigate={router.push} />
              ) : (
                <EmptyTab type="issues" />
              )}
            </TabsContent>
            <TabsContent value="projects" className="mt-4">
              {projects.length > 0 ? (
                <ProjectResults projects={sortedProjects} query={query} onNavigate={router.push} />
              ) : (
                <EmptyTab type="projects" />
              )}
            </TabsContent>
            <TabsContent value="vendors" className="mt-4">
              {vendors.length > 0 ? (
                <VendorResults vendors={sortedVendors} query={query} onNavigate={router.push} />
              ) : (
                <EmptyTab type="vendors" />
              )}
            </TabsContent>
            <TabsContent value="boms" className="mt-4">
              {boms.length > 0 ? (
                <BOMResults boms={sortedBoms} query={query} onNavigate={router.push} />
              ) : (
                <EmptyTab type="BOMs" />
              )}
            </TabsContent>
            <TabsContent value="folders" className="mt-4">
              {folders.length > 0 ? (
                <FolderResults folders={sortedFolders} query={query} onNavigate={router.push} />
              ) : (
                <EmptyTab type="folders" />
              )}
            </TabsContent>
          </Tabs>
        </div>
      )}
    </PageContainer>
  );
}
