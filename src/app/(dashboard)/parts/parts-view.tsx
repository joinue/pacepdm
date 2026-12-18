"use client";
import { HelpArticleLink } from "@/components/help/help-article-link";
import { HelpButton } from "@/components/help/help-button";

import { useOpenOnQuery } from "@/hooks/use-open-on-query";
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useFetch } from "@/hooks/use-fetch";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableSortHead,
} from "@/components/ui/table";
import { DataToolbar, FilterSegments } from "@/components/ui/data-toolbar";
import { useTableSort } from "@/hooks/use-table-sort";
import { PART_LIST_STATES, type PartSortKey } from "@/lib/parts-list";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useRealtimeTable } from "@/hooks/use-realtime-table";
import { useRealtimeEchoGuard } from "@/hooks/use-realtime-echo-guard";
import { useTenantUser } from "@/components/providers/tenant-provider";
import { PERMISSIONS, hasPermission } from "@/lib/permissions";
import type { PartWhereUsed } from "@/lib/where-used";
import {
  Download,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  SearchX,
  Trash2,
  Upload,
} from "@/components/icons";
import { toast } from "sonner";
import {
  ApiError,
  fetchAhead,
  fetchJson,
  errorMessage,
  prefetchJson,
  uploadFile,
} from "@/lib/api-client";
import { useHoverIntent } from "@/hooks/use-hover-intent";
import type { Part, PartDetail, PartDocument } from "./parts-types";
import { usePartDeepLink } from "./use-part-deep-link";
import {
  PARTS_DEFAULT_SORT,
  PARTS_PAGE_SIZE,
  PARTS_SETTINGS_URL,
  partsCountsUrl,
  partsListUrl,
  partDetailRequests,
  partUrl,
  partWhereUsedUrl,
} from "./initial-requests";
import { useLoadedPages } from "./use-loaded-pages";
import { CATEGORIES } from "./parts-types";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { ErrorBoundary } from "@/components/ui/error-boundary";
import { PartDetailPanel } from "./components/part-detail-panel";
import { PartFormDialog } from "./components/part-form-dialog";
import { AddVendorDialog } from "./components/add-vendor-dialog";
import { LinkFileDialog } from "./components/link-file-dialog";
import { FilePreviewDialog } from "./components/file-preview-dialog";
import { ImportResultsDialog } from "./components/import-results-dialog";
import { EntityThumbnail } from "@/components/ui/entity-thumbnail";
import { Checkbox } from "@/components/ui/checkbox";
import { AddToPackageDialog } from "@/components/share/add-to-package-dialog";
import { HeaderAction, PageHeader } from "@/components/ui/page-header";
import { PageContainer } from "@/components/ui/page-container";
import { TableSkeleton } from "@/components/ui/page-skeleton";
import { cn } from "@/lib/utils";
import { useRecordCrumb } from "@/components/layout/record-crumb";

// --- Component ---

export function PartsView() {
  /** Monotonic id for detail fetches; only the latest may write state. */
  const detailRequestSeq = useRef(0);
  const user = useTenantUser();
  const canEditParts = hasPermission(user.permissions, PERMISSIONS.FILE_EDIT);
  // Ticking parts is for sending several to a supplier in one link (a share
  // package), so only someone who can share is offered the boxes.
  const canShare = hasPermission(user.permissions, PERMISSIONS.SHARE_CREATE);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [packageOpen, setPackageOpen] = useState(false);
  const toggleChecked = useCallback((partId: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(partId)) next.delete(partId);
      else next.add(partId);
      return next;
    });
  }, []);
  const [partNumberMode, setPartNumberMode] = useState<"AUTO" | "MANUAL">("AUTO");
  // OPEN unless the tenant has a connected source of cost truth. Only a UI
  // affordance — the parts route enforces it. See lib/cost-source.ts.
  const [costSource, setCostSource] = useState<"OPEN" | "LOCKED">("OPEN");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [stateFilter, setStateFilter] = useState("all");
  const { sort, toggle: toggleSort } = useTableSort<PartSortKey>(PARTS_DEFAULT_SORT);

  // Detail panel
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PartDetail | null>(null);
  const [partWhereUsed, setPartWhereUsed] = useState<PartWhereUsed | null>(null);
  const [whereUsedFailed, setWhereUsedFailed] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // CSV import
  const csvImportRef = useRef<HTMLInputElement>(null);
  const [importingCsv, setImportingCsv] = useState(false);
  const [importResult, setImportResult] = useState<{
    inserted: number;
    updated: number;
    failed: number;
    warned: number;
    costsNotImported?: number;
    total: number;
    results: {
      row: number;
      partNumber: string;
      action: "inserted" | "updated" | "failed";
      error?: string;
      warning?: string;
    }[];
  } | null>(null);

  // Dialogs
  const [showCreate, setShowCreate] = useState(false);
  const [editingPart, setEditingPart] = useState<Part | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const [showAddVendor, setShowAddVendor] = useState(false);
  const [showLinkFile, setShowLinkFile] = useState(false);
  const [previewFile, setPreviewFile] = useState<PartDocument | null>(null);

  // --- Data loading ---

  // Search and filters drive the URL, and the URL drives the fetch — so
  // changing either is a single state update rather than a hand-sequenced
  // reload, and switching filters quickly aborts the superseded request
  // instead of racing it.
  //
  // Built by `partsListUrl`, which the server page also uses to preload the
  // first request. Do not assemble this URL by hand here.
  //
  // "Load more" grows `limit` a page at a time on that same URL, so a reload
  // after an edit, or a realtime refresh, keeps every page already shown. The
  // page count is keyed to the filters: a new search starts again at one page.
  const filterKey = partsListUrl({
    q: debouncedQuery,
    category: categoryFilter,
    state: stateFilter,
    sort: sort.key,
    dir: sort.dir,
  });
  const { pages, loadMore: loadMoreParts } = useLoadedPages(filterKey);
  const partsUrl = useMemo(
    () =>
      partsListUrl({
        q: debouncedQuery,
        category: categoryFilter,
        state: stateFilter,
        sort: sort.key,
        dir: sort.dir,
        limit: pages * PARTS_PAGE_SIZE,
      }),
    [debouncedQuery, categoryFilter, stateFilter, sort, pages]
  );

  const {
    data: partsData,
    loading,
    error: partsError,
    refetch: loadParts,
  } = useFetch<{ parts: Part[]; total: number }>(partsUrl);
  // Memoised because the deep-link effect below depends on it — a fresh []
  // each render would re-run that effect forever.
  const parts = useMemo(() => partsData?.parts ?? [], [partsData]);
  const showImages = parts.some((p) => p.thumbnailUrl);
  /** How many parts match in all; the list shows the first `parts.length`. */
  const totalParts = partsData?.total ?? parts.length;

  // The number beside each state filter. Fetched as counts, never by
  // tallying the list: the list holds a page, the counts are the library.
  const { data: counts, refetch: loadCounts } = useFetch<{
    all: number;
    states: Record<string, number>;
  }>(partsCountsUrl({ q: debouncedQuery, category: categoryFilter }));

  // Realtime on `parts` replays this tab's own writes. Mutations reload
  // through `reloadParts`, which marks the write so the echo is ignored.
  const { markLocalWrite, isEcho } = useRealtimeEchoGuard();
  const reloadParts = useCallback(() => {
    markLocalWrite();
    void loadCounts();
    return loadParts();
  }, [markLocalWrite, loadParts, loadCounts]);

  /**
   * Designate the part as an end item, or take the designation away. Written
   * to the part rather than to any BOM: the fact is about the item, and a
   * part can be sellable without having a bill of materials at all — the
   * polishing wheels sold with the NANO-1000S are exactly that.
   */
  const handleToggleEndItem = useCallback(
    async (isEndItem: boolean) => {
      if (!selectedPartId) return;
      try {
        const updated = await fetchJson<{ isEndItem: boolean }>(`/api/parts/${selectedPartId}`, {
          method: "PUT",
          body: { isEndItem },
        });
        // Trust the row the server wrote, not the value we sent — and bump
        // the sequence so a detail fetch already in flight cannot overwrite
        // it with a pre-write snapshot.
        detailRequestSeq.current++;
        setDetail((prev) => (prev ? { ...prev, isEndItem: updated.isEndItem } : prev));
        toast.success(updated.isEndItem ? "Marked as an end item" : "No longer an end item");
      } catch (err) {
        toast.error(errorMessage(err));
      }
    },
    [selectedPartId]
  );

  /**
   * Load a part's detail, ignoring any response that has been overtaken.
   *
   * Three realtime subscriptions call this, and one of them fires on the
   * very write the user just made — so a fetch can start BEFORE that write
   * commits and land AFTER the UI has already shown the new value, silently
   * reverting it. That is what made the End item checkbox tick and then
   * immediately untick.
   *
   * The sequence number is the same guard `useVaultContents` uses for the
   * same reason: only the most recently issued request may write state.
   */
  const loadPartDetail = useCallback(
    async (partId: string, { linked = false, ahead = false } = {}): Promise<boolean | void> => {
      const seq = ++detailRequestSeq.current;
      const isCurrent = () => detailRequestSeq.current === seq;

      setSelectedPartId(partId);
      setLoadingDetail(true);
      try {
        const [detailData, whereUsedData] = await Promise.all([
          // `ahead` when a row is opened: it takes what hovering the row
          // started. Reloads after a change always ask the server again.
          ahead ? fetchAhead<PartDetail>(partUrl(partId)) : fetchJson<PartDetail>(partUrl(partId)),
          // A failure here must not read as "used nowhere": that is the one
          // wrong answer to give someone about to change a part. It is kept
          // apart from the part itself, which can still be shown.
          (ahead
            ? fetchAhead<PartWhereUsed>(partWhereUsedUrl(partId))
            : fetchJson<PartWhereUsed>(partWhereUsedUrl(partId))
          ).then(
            (data) => ({ data, failed: false }),
            () => ({ data: null, failed: true })
          ),
        ]);
        if (!isCurrent()) return;
        setDetail(detailData);
        setPartWhereUsed(whereUsedData.data);
        setWhereUsedFailed(whereUsedData.failed);
        return true;
      } catch (err) {
        if (!isCurrent()) return;
        // A link (a search result, a where-used row, a notification) can outlive
        // its part. "Part not found" reads as a fault; say what happened.
        toast.error(
          linked && err instanceof ApiError && err.status === 404
            ? "That part no longer exists. It may have been deleted."
            : errorMessage(err)
        );
        return false;
      } finally {
        if (isCurrent()) setLoadingDetail(false);
      }
    },
    []
  );

  // Realtime
  // Skip the replay of this tab's own writes — every mutation here already
  // reloads explicitly, so acting on the echo would fetch the list twice.
  useRealtimeTable({
    table: "parts",
    filter: `tenantId=eq.${user.tenantId}`,
    onChange: () => {
      if (isEcho()) return;
      void loadParts();
      void loadCounts();
      if (selectedPartId) void loadPartDetail(selectedPartId);
    },
  });
  useRealtimeTable({
    table: "eco_items",
    onChange: () => {
      if (selectedPartId) void loadPartDetail(selectedPartId);
    },
    enabled: !!selectedPartId,
  });
  useRealtimeTable({
    table: "bom_items",
    onChange: () => {
      if (selectedPartId) void loadPartDetail(selectedPartId);
    },
    enabled: !!selectedPartId,
  });

  // Tenant part-number mode. A failure here is non-fatal — the form falls
  // back to AUTO — so this read deliberately does not surface an error.
  const { data: settingsData } = useFetch<{
    settings?: { partNumberMode?: string; costSource?: string };
  }>(PARTS_SETTINGS_URL);
  useEffect(() => {
    if (settingsData?.settings?.partNumberMode === "MANUAL") setPartNumberMode("MANUAL");
    if (settingsData?.settings?.costSource === "LOCKED") setCostSource("LOCKED");
  }, [settingsData]);

  // A part and its where-used start when the pointer rests on its row, so the
  // click that opens it renders from requests already on their way.
  const partHover = useHoverIntent(prefetchPart);

  // `/parts?partId=<id>` opens that part, loaded in the list or not. A link
  // to a part that cannot be read (deleted since) shows the server's message
  // and leaves no empty panel open.
  const openLinkedPart = useCallback(
    async (partId: string) => {
      const ok = await loadPartDetail(partId, { linked: true });
      if (ok === false) {
        setSelectedPartId(null);
        setDetail(null);
        setPartWhereUsed(null);
      }
      return ok;
    },
    [loadPartDetail]
  );
  const { clearDeepLink } = usePartDeepLink({ selectedPartId, onOpen: openLinkedPart });

  /**
   * Clearing the selection also clears the deep-link param, so closing the
   * sheet and then reloading does not reopen it.
   */
  const closeDetail = useCallback(() => {
    setSelectedPartId(null);
    setDetail(null);
    setPartWhereUsed(null);
    clearDeepLink();
  }, [clearDeepLink]);

  // The open part's number is the header trail's last crumb: "Parts > PRT-0042".
  useRecordCrumb(detail?.partNumber, closeDetail);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(searchQuery), 300);
    return () => clearTimeout(id);
  }, [searchQuery]);

  function handleSearchInput(q: string) {
    setSearchQuery(q);
  }

  function handleFilterChange(cat: string, st: string) {
    setCategoryFilter(cat);
    setStateFilter(st);
  }

  // --- Actions ---

  function openCreateDialog() {
    setEditingPart(null);
    setShowCreate(true);
  }

  // `/parts?new=1`, from the getting-started checklist, opens New Part.
  useOpenOnQuery("new", openCreateDialog);

  function openEditDialog(part: Part) {
    setEditingPart(part);
    setShowCreate(true);
  }

  async function handleDeletePart(partId: string) {
    const part = parts.find((p) => p.id === partId) ?? (detail?.id === partId ? detail : null);
    const ok = await confirm({
      title: `Delete ${part ? part.partNumber : "this part"}?`,
      description:
        "It leaves the parts library, and there is no trash to restore it from. A part used on a BOM cannot be deleted; remove it from the BOM first.",
      confirmLabel: "Delete part",
    });
    if (!ok) return;
    try {
      await fetchJson(`/api/parts/${partId}`, { method: "DELETE" });
      toast.success("Part deleted");
      if (selectedPartId === partId) {
        setSelectedPartId(null);
        setDetail(null);
        setPartWhereUsed(null);
      }
      reloadParts();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function handleDeleteVendorLink(linkId: string) {
    if (!selectedPartId) return;
    // The link holds what was typed for this vendor (their part number, price,
    // lead time), and removing it loses all of that.
    const ok = await confirm({
      title: "Remove this vendor from the part?",
      description:
        "The vendor's part number, price and lead time for this part are deleted with it. The vendor itself stays.",
      confirmLabel: "Remove vendor",
    });
    if (!ok) return;
    try {
      await fetchJson(`/api/parts/${selectedPartId}/vendors`, {
        method: "DELETE",
        body: { vendorId: linkId },
      });
      toast.success("Vendor removed");
      loadPartDetail(selectedPartId);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function handleUnlinkFile(fileId: string) {
    if (!selectedPartId) return;
    try {
      await fetchJson(`/api/parts/${selectedPartId}/files`, {
        method: "DELETE",
        body: { fileId },
      });
      toast.success("File unlinked");
      loadPartDetail(selectedPartId);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function handleThumbnailUpload(file: File) {
    if (!selectedPartId) return;
    try {
      await uploadFile(`/api/parts/${selectedPartId}/thumbnail`, file);
      toast.success("Thumbnail updated");
      loadPartDetail(selectedPartId);
      reloadParts();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  function handleExportCsv() {
    const params = new URLSearchParams();
    if (searchQuery) params.set("q", searchQuery);
    if (categoryFilter && categoryFilter !== "all") params.set("category", categoryFilter);
    if (stateFilter && stateFilter !== "all") params.set("state", stateFilter);
    const qs = params.toString();
    window.open(`/api/parts/export${qs ? `?${qs}` : ""}`, "_blank");
  }

  async function handleImportCsv(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingCsv(true);
    try {
      const data = await uploadFile<NonNullable<typeof importResult>>("/api/parts/import", file);
      setImportResult(data);
      const summary =
        `${data.inserted} added, ${data.updated} updated` +
        `${data.failed ? `, ${data.failed} failed` : ""}` +
        `${data.warned ? `, ${data.warned} with warnings` : ""}` +
        `${data.costsNotImported ? `. Unit cost is locked, so ${data.costsNotImported} cost${data.costsNotImported === 1 ? " was" : "s were"} not imported` : ""}`;
      // A warning still opens the results dialog, but it is not a failure —
      // the rows landed. Only the toast tone differs.
      if (data.failed > 0 || data.warned > 0) {
        toast.warning(summary);
      } else {
        toast.success(summary);
      }
      reloadParts();
    } catch (err) {
      toast.error(errorMessage(err) || "Import failed");
    } finally {
      setImportingCsv(false);
      if (csvImportRef.current) csvImportRef.current.value = "";
    }
  }

  // --- Render ---

  // No parts at all: New Part waits in the empty state instead of the header
  // (see EmptyState). A search that matches nothing keeps it up top.
  const noParts =
    !!partsData &&
    !partsError &&
    parts.length === 0 &&
    !searchQuery &&
    categoryFilter === "all" &&
    stateFilter === "all";

  return (
    <PageContainer>
      <PageHeader
        help={<HelpButton article="parts-and-boms/create-a-part" label="How parts work" />}
        title="Parts Library"
        description="Every part the workspace builds or buys, with its cost and lifecycle state."
        actions={
          <>
            <HeaderAction
              variant="outline"
              icon={Download}
              label="Export CSV"
              onClick={handleExportCsv}
            />
            {/* Creating and importing parts takes Edit Files. A Viewer was
                shown both buttons and answered with a 403. */}
            {canEditParts && (
              <>
                <HeaderAction
                  variant="outline"
                  icon={Upload}
                  label="Import CSV"
                  busy={importingCsv}
                  onClick={() => csvImportRef.current?.click()}
                />
                <input
                  ref={csvImportRef}
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={handleImportCsv}
                />
                {!noParts && (
                  <HeaderAction
                    icon={Plus}
                    label="New Part"
                    shortLabel="New"
                    onClick={openCreateDialog}
                  />
                )}
              </>
            )}
          </>
        }
      />

      <DataToolbar
        search={{
          value: searchQuery,
          onChange: handleSearchInput,
          placeholder: "Search parts",
          label: "Search by part number, name, or description",
        }}
        filters={
          <>
            <FilterSegments
              label="Lifecycle state"
              value={stateFilter}
              onChange={(v) => handleFilterChange(categoryFilter, v)}
              options={[
                { value: "all", label: "All", count: counts?.all },
                ...PART_LIST_STATES.map((st) => ({
                  value: st,
                  label: st,
                  count: counts?.states[st],
                })),
              ]}
            />
            <Select
              value={categoryFilter}
              onValueChange={(v) => handleFilterChange(v ?? "all", stateFilter)}
            >
              <SelectTrigger className="w-40" aria-label="Category">
                <SelectValue placeholder="Category">
                  {(v) =>
                    v === "all"
                      ? "All categories"
                      : (CATEGORIES.find((c) => c.value === v)?.label ?? "Category")
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {CATEGORIES.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
        actions={
          checkedIds.size > 0 ? (
            <>
              <Button size="sm" onClick={() => setPackageOpen(true)}>
                <Package className="mr-2 size-4" /> Share ({checkedIds.size})
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setCheckedIds(new Set())}>
                Clear
              </Button>
            </>
          ) : undefined
        }
      />

      {/* The skeleton is for the first load only. `useFetch` reports every
          refetch as loading — each debounced keystroke, filter change and
          reload — and swapping the table out for each of those made the page
          blink while you typed. Later loads keep the rows and dim them. */}
      {loading && !partsData ? (
        <TableSkeleton rows={10} columns={6} flat />
      ) : partsError ? (
        <p className="py-12 text-center text-sm text-destructive">{errorMessage(partsError)}</p>
      ) : (
        <div className={cn("transition-opacity duration-150", loading && "opacity-60")}>
          {parts.length === 0 ? (
            searchQuery || categoryFilter !== "all" || stateFilter !== "all" ? (
              <EmptyState
                icon={SearchX}
                title="No parts match your search"
                description="Try another part number, or clear the category and state filters."
              />
            ) : (
              <EmptyState
                icon={Package}
                title="No parts yet"
                help={
                  <HelpArticleLink article="parts-and-boms/create-a-part">
                    How to create a part
                  </HelpArticleLink>
                }
                description={
                  canEditParts
                    ? "Add a part to give it a number, a cost and a lifecycle state."
                    : "Nobody has added a part yet."
                }
                action={
                  canEditParts ? (
                    <Button size="sm" onClick={openCreateDialog}>
                      <Plus className="w-4 h-4 mr-2" />
                      New Part
                    </Button>
                  ) : undefined
                }
              />
            )
          ) : (
            /* Fixed widths, so the columns hold still while a search or a
               page of "Load more" changes the rows. Sorted on the server: the
               view holds only the pages it has loaded. On a phone the part
               number and state move under the name. */
            <Table variant="flat" className="table-fixed">
              <TableHeader>
                <TableRow>
                  {canShare && (
                    <TableHead className="w-10">
                      <Checkbox
                        aria-label="Select every part shown"
                        checked={parts.length > 0 && parts.every((p) => checkedIds.has(p.id))}
                        onCheckedChange={(checked) =>
                          setCheckedIds((prev) => {
                            const next = new Set(prev);
                            for (const p of parts) {
                              if (checked) next.add(p.id);
                              else next.delete(p.id);
                            }
                            return next;
                          })
                        }
                      />
                    </TableHead>
                  )}
                  {/* Only once some part has a picture: a column of the same
                      placeholder tells the rows apart no better than none. */}
                  {showImages && (
                    <TableHead className="w-12">
                      <span className="sr-only">Thumbnail</span>
                    </TableHead>
                  )}
                  <TableSortHead
                    sortKey="partNumber"
                    sort={sort}
                    onSort={toggleSort}
                    className="hidden w-36 sm:table-cell"
                  >
                    Part #
                  </TableSortHead>
                  <TableSortHead sortKey="name" sort={sort} onSort={toggleSort}>
                    Name
                  </TableSortHead>
                  <TableSortHead
                    sortKey="category"
                    sort={sort}
                    onSort={toggleSort}
                    className="hidden w-32 md:table-cell"
                  >
                    Category
                  </TableSortHead>
                  <TableSortHead
                    sortKey="lifecycleState"
                    sort={sort}
                    onSort={toggleSort}
                    className="hidden w-28 sm:table-cell"
                  >
                    State
                  </TableSortHead>
                  {/* Not sortable: revisions are letters or numbers by tenant
                      scheme, and the server sorts the pages. */}
                  <TableHead className="hidden w-16 sm:table-cell">Rev</TableHead>
                  <TableSortHead
                    sortKey="unitCost"
                    sort={sort}
                    onSort={toggleSort}
                    firstDir="desc"
                    align="right"
                    className="w-24"
                  >
                    Cost
                  </TableSortHead>
                  <TableHead className="w-10">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {parts.map((part) => (
                  <TableRow
                    key={part.id}
                    className="cursor-pointer"
                    data-state={selectedPartId === part.id ? "selected" : undefined}
                    onClick={() => loadPartDetail(part.id, { ahead: true })}
                    {...(selectedPartId === part.id
                      ? {}
                      : {
                          onPointerEnter: () => partHover.begin(part.id),
                          onPointerLeave: partHover.cancel,
                          onPointerDown: () => partHover.now(part.id),
                        })}
                  >
                    {canShare && (
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          aria-label={`Select ${part.partNumber}`}
                          checked={checkedIds.has(part.id)}
                          onCheckedChange={() => toggleChecked(part.id)}
                        />
                      </TableCell>
                    )}
                    {showImages && (
                      <TableCell>
                        <EntityThumbnail src={part.thumbnailUrl} kind="part" size="sm" />
                      </TableCell>
                    )}
                    <TableCell className="hidden font-mono text-xs sm:table-cell">
                      <span className="block truncate" title={part.partNumber}>
                        {part.partNumber}
                      </span>
                    </TableCell>
                    <TableCell>
                      {/* A real button, so the row opens from the keyboard too. */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          loadPartDetail(part.id, { ahead: true });
                        }}
                        className="block max-w-full truncate text-left font-medium focus-visible:underline focus-visible:outline-none"
                        title={part.name}
                      >
                        {part.name}
                      </button>
                      <p className="truncate text-xs text-muted-foreground sm:hidden">
                        <span className="font-mono">{part.partNumber}</span> · Rev {part.revision} ·{" "}
                        {part.lifecycleState}
                      </p>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">
                      <span className="block truncate">
                        {CATEGORIES.find((c) => c.value === part.category)?.label || part.category}
                      </span>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <StatusBadge status={part.lifecycleState} kind="lifecycle" />
                    </TableCell>
                    <TableCell className="hidden font-mono text-xs text-muted-foreground sm:table-cell">
                      {part.revision}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "text-right tabular-nums",
                        part.unitCost == null && "text-muted-foreground"
                      )}
                    >
                      {part.unitCost != null
                        ? `$${part.unitCost.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}`
                        : "—"}
                    </TableCell>
                    <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              aria-label={`Actions for ${part.partNumber}`}
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </Button>
                          }
                        />
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => openEditDialog(part)}>
                            <Pencil className="w-3.5 h-3.5 mr-2" /> Edit
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-destructive"
                            onClick={() => handleDeletePart(part.id)}
                          >
                            <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {/* The list is a page of the library, so it says so rather than
              ending at 200 as if that were everything. */}
          {parts.length > 0 && parts.length < totalParts && (
            <div className="mt-3 flex items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground tabular-nums">
                Showing {parts.length.toLocaleString()} of {totalParts.toLocaleString()} parts
              </p>
              <Button variant="outline" size="sm" onClick={loadMoreParts} disabled={loading}>
                Load {Math.min(PARTS_PAGE_SIZE, totalParts - parts.length).toLocaleString()} more
              </Button>
            </div>
          )}

          {/*
            Detail is a slide-over rather than a column, for two reasons.

            It was in document flow at the top of this row, so selecting a
            part forty rows down rendered the panel above the viewport and
            the page just looked blank. A sheet is anchored to the viewport,
            so it opens where you are looking regardless of scroll.

            And it was `lg:w-80` beside a full-width table — 20rem for a
            header, revision, unit, files, vendors and where-used, with BOM
            names truncated to "NANO-1000S Casting-C...". The sheet gives it
            more than twice that.

            The vault already uses Sheet for its mobile detail view, so this
            is the app's existing answer to the same problem rather than a
            new pattern.
          */}
          <Sheet
            open={!!selectedPartId}
            onOpenChange={(open) => {
              if (!open) closeDetail();
            }}
          >
            <SheetContent className="p-0 sm:max-w-2xl!" showCloseButton={false}>
              <SheetTitle className="sr-only">
                {detail?.partNumber ? `Part ${detail.partNumber}` : "Part details"}
              </SheetTitle>
              <ErrorBoundary>
                <PartDetailPanel
                  detail={detail}
                  loading={loadingDetail}
                  partWhereUsed={partWhereUsed}
                  whereUsedFailed={whereUsedFailed}
                  onClose={closeDetail}
                  onThumbnailUpload={handleThumbnailUpload}
                  onShowLinkFile={() => setShowLinkFile(true)}
                  onShowAddVendor={() => setShowAddVendor(true)}
                  onUnlinkFile={handleUnlinkFile}
                  onDeleteVendorLink={handleDeleteVendorLink}
                  onPreviewFile={setPreviewFile}
                  onNavigatePartDetail={loadPartDetail}
                  onToggleEndItem={handleToggleEndItem}
                  onEdit={canEditParts && detail ? () => openEditDialog(detail) : undefined}
                  onDelete={canEditParts && detail ? () => handleDeletePart(detail.id) : undefined}
                />
              </ErrorBoundary>
            </SheetContent>
          </Sheet>
        </div>
      )}

      {/* Dialogs */}
      {confirmDialog}
      <PartFormDialog
        open={showCreate}
        onOpenChange={setShowCreate}
        editingPart={editingPart}
        partNumberMode={partNumberMode}
        costSource={costSource}
        onSaved={() => {
          reloadParts();
          if (editingPart && selectedPartId === editingPart.id) loadPartDetail(editingPart.id);
        }}
      />

      {selectedPartId && (
        <>
          <AddVendorDialog
            open={showAddVendor}
            onOpenChange={setShowAddVendor}
            partId={selectedPartId}
            onAdded={() => loadPartDetail(selectedPartId)}
          />
          <LinkFileDialog
            open={showLinkFile}
            onOpenChange={setShowLinkFile}
            partId={selectedPartId}
            hasExistingFiles={(detail?.files.length ?? 0) > 0}
            onLinked={() => loadPartDetail(selectedPartId)}
          />
        </>
      )}

      <FilePreviewDialog file={previewFile} onClose={() => setPreviewFile(null)} />
      <ImportResultsDialog result={importResult} onClose={() => setImportResult(null)} />
      <AddToPackageDialog
        open={packageOpen}
        onOpenChange={setPackageOpen}
        items={[...checkedIds].map((itemId) => ({ itemType: "part" as const, itemId }))}
        what={`${checkedIds.size} part${checkedIds.size === 1 ? "" : "s"}`}
        defaultName={`${checkedIds.size} part${checkedIds.size === 1 ? "" : "s"} for a supplier`}
      />
    </PageContainer>
  );
}

function prefetchPart(partId: string) {
  prefetchJson(partDetailRequests(partId));
}
