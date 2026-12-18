"use client";
import { HelpArticleLink } from "@/components/help/help-article-link";
import { HelpButton } from "@/components/help/help-button";

import { useOpenOnQuery } from "@/hooks/use-open-on-query";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useFetch } from "@/hooks/use-fetch";
import { usePathname } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { BomListSkeleton, BomHeaderSkeleton, BomItemsSkeleton } from "./components/bom-skeletons";
import {
  BOMS_LIST_URL,
  BOM_UNREAD_URL,
  bomItemsUrl,
  initialBomRequests,
  selectedBomIdFrom,
} from "./initial-requests";
import { useHoverIntent } from "@/hooks/use-hover-intent";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/status-badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  GitBranch,
  Link as LinkIcon,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from "@/components/icons";
import { DisclosureChevron } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { ShareDialog } from "@/components/share/share-dialog";
import { toast } from "sonner";
import { BOM_STATUS_FLOW, BOM_STATUS_LABELS } from "@/lib/status-flows";
import { DataToolbar, FilterSegments } from "@/components/ui/data-toolbar";
import { BomStatusConfirmDialog } from "./components/bom-status-confirm-dialog";
import { fetchJson, errorMessage, prefetchJson, uploadFile } from "@/lib/api-client";
import { EntityThumbnail, ThumbnailPicker } from "@/components/ui/entity-thumbnail";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { useNotifications } from "@/components/providers/notification-provider";

import type { BOM, BOMItem } from "./types";
import { statusLabels } from "./constants";
import { CreateBomDialog } from "./components/create-bom-dialog";
import { ImportBomDialog } from "./components/import-bom-dialog";
import { CompareBomDialog } from "./components/compare-bom-dialog";
import { AddItemDialog } from "./components/add-item-dialog";
import { BomItemsTable } from "./components/bom-items-table";
import { BomRollupPanel } from "./components/bom-rollup-panel";
import { BomBaselinesPanel } from "./components/bom-baselines-panel";
import { BomRevisionsPanel } from "./components/bom-revisions-panel";
import { HeaderAction, PageHeader } from "@/components/ui/page-header";
import { SectionLabel } from "@/components/ui/section-label";
import { RecordHistory } from "@/components/history/record-history";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  buildBomTree,
  rowsRevealedBy,
  splitParentPrefix,
  visibleRows,
  type BomTreeNode,
} from "./bom-hierarchy";
import {
  parseBomLinesCsv,
  describeSkippedRows,
  MAX_IMPORT_LINES,
  type BulkImportResult,
  type ImportedBomLine,
  type SkippedRow,
} from "./bom-csv-import";
import { PageContainer } from "@/components/ui/page-container";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PartPicker } from "./components/part-picker";
import Link from "next/link";

/**
 * BOMs view — list + optional detail. The currently-selected BOM lives in
 * the URL path (/boms/[bomId]), not in local state, so every BOM has a
 * shareable, bookmarkable URL and browser back/forward works naturally.
 *
 * Rendered once, by `layout.tsx`, so it stays mounted for every BOM opened
 * in a visit. It reads the selection from the pathname. Picking a BOM writes
 * the URL with `history.pushState`, which Next syncs into `usePathname`
 * without a server round trip; the list stays on screen and only the
 * selected BOM's own requests go out.
 */
export function BomsView() {
  const selectedBomId = selectedBomIdFrom(usePathname());
  const { can } = usePermissions();
  const canEdit = can(PERMISSIONS.FILE_EDIT);
  // Releasing or obsoleting a BOM is a decision, not an edit — the route
  // requires ECO_APPROVE for both. Hiding the menu items keeps the client
  // from offering a transition that would 403.
  const canApprove = can(PERMISSIONS.ECO_APPROVE);
  const canShare = can(PERMISSIONS.SHARE_CREATE);
  const { clearRef, counts: notificationCounts } = useNotifications();

  // When the user opens a specific BOM, auto-clear any unread notifications
  // that referenced it. Keeps the sidebar badge honest: navigating *into*
  // the entity is just as valid a "I saw it" signal as clicking the bell.
  useEffect(() => {
    if (selectedBomId) void clearRef(selectedBomId);
  }, [selectedBomId, clearRef]);

  // Per-BOM unread counts so each list row can show its own badge. Refetched
  // whenever the top-level counts change (sidebar badge delta is our signal
  // that *something* in /boms became or stopped being unread).
  const { data: bomUnreadData, refetch: refetchBomUnread } = useFetch<{
    counts: Record<string, number>;
  }>(BOM_UNREAD_URL);
  const bomUnread = bomUnreadData?.counts ?? {};

  // The sidebar badge delta is our signal that something in /boms became or
  // stopped being unread, so the per-row counts are re-read off the back of
  // it rather than polling.
  useEffect(() => {
    void refetchBomUnread();
  }, [notificationCounts.byCategory.boms, refetchBomUnread]);

  // The list. A refetch keeps the rows on screen until the new ones land, so
  // the skeleton shows only on the first load of the visit.
  const {
    data: bomsData,
    error: bomsError,
    refetch: loadBoms,
    setData: setBomsData,
  } = useFetch<BOM[]>(BOMS_LIST_URL);
  const boms = useMemo(() => (Array.isArray(bomsData) ? bomsData : []), [bomsData]);
  const bomsLoaded = bomsData !== null || bomsError !== null;
  const [relinkingId, setRelinkingId] = useState<string | null>(null);
  const [revisingBom, setRevisingBom] = useState(false);
  // The BOM tree, derived from `usedIn` — which the list endpoint computes
  // from `bom_items.linkedBomId`. The shape therefore follows the real
  // structure and cannot drift from it.
  // The list had no search: finding one BOM among a few dozen meant reading
  // the tree. A search shows the matches flat, whatever level they sit at.
  const [bomSearch, setBomSearch] = useState("");
  // The status filter, like the search, shows its matches flat: a draft
  // sub-assembly is listed even when its released parent is filtered out.
  const [bomStatus, setBomStatus] = useState("all");
  const bomStatusCounts = useMemo(() => {
    const counts: Record<string, number> = { all: boms.length };
    for (const b of boms) counts[b.status] = (counts[b.status] ?? 0) + 1;
    return counts;
  }, [boms]);
  const listedBoms = useMemo(() => {
    const q = bomSearch.trim().toLowerCase();
    if (!q && bomStatus === "all") return boms;
    return boms.filter(
      (b) =>
        (bomStatus === "all" || b.status === bomStatus) &&
        (!q || `${b.name} ${b.revision ?? ""}`.toLowerCase().includes(q))
    );
  }, [boms, bomSearch, bomStatus]);
  const tree = useMemo(() => buildBomTree(listedBoms), [listedBoms]);
  // Collapsed by default: one machine brings 25 sub-assemblies, and the
  // point of the tree is that you only open the branch you care about.
  const [expandedBoms, setExpandedBoms] = useState<Set<string>>(new Set());
  // The BOM whose children were last revealed; those rows drop in.
  const [revealedBy, setRevealedBy] = useState<string | null>(null);
  const revealed = useMemo(
    () => (revealedBy ? rowsRevealedBy(tree.roots, expandedBoms, revealedBy) : null),
    [tree, expandedBoms, revealedBy]
  );
  const [deleteTarget, setDeleteTarget] = useState<BOM | null>(null);
  // A CSV read and waiting for a yes before any of it is written.
  const [pendingImport, setPendingImport] = useState<{
    bomId: string;
    fileName: string;
    lines: ImportedBomLine[];
    skipped: SkippedRow[];
  } | null>(null);
  // `/boms?new=1`, from the getting-started checklist, opens New BOM.
  useOpenOnQuery("new", () => setShowCreate(true));
  // A release or an obsolete, asked about before it is sent.
  const [statusConfirm, setStatusConfirm] = useState<{
    bomId: string;
    target: "RELEASED" | "OBSOLETE";
  } | null>(null);

  // The selected BOM's lines. Switching BOMs keeps the previous BOM's lines
  // on screen, dimmed, until the new ones arrive, instead of blanking the
  // table. `itemsBomId` records whose lines are showing; a fetch that was
  // aborted by a newer selection never reaches `onSuccess`.
  const [itemsBomId, setItemsBomId] = useState<string | null>(null);
  const {
    data: itemsData,
    error: itemsError,
    refetch: refreshItems,
    setData: setItemsData,
  } = useFetch<BOMItem[]>(selectedBomId ? bomItemsUrl(selectedBomId) : null, {
    onSuccess: () => setItemsBomId(selectedBomId),
  });
  /** The table shows another BOM's lines while this one's load. */
  const itemsStale = itemsData !== null && itemsBomId !== selectedBomId;
  // Everything derived from the lines (count, cost, next item number) reads
  // these, never the previous BOM's; only the dimmed table shows those.
  const items = useMemo(
    () => (selectedBomId && !itemsStale && Array.isArray(itemsData) ? itemsData : []),
    [selectedBomId, itemsStale, itemsData]
  );
  const itemsReady = itemsData !== null && !itemsStale;
  const patchItems = useCallback(
    (update: (list: BOMItem[]) => BOMItem[]) =>
      setItemsData((prev) => (Array.isArray(prev) ? update(prev) : prev)),
    [setItemsData]
  );
  /**
   * Patch one BOM in the list before the server answers, and return the
   * rollback for that row alone. Never a whole-list snapshot: a refresh may
   * land in between, and restoring the snapshot would undo it.
   */
  const patchBom = useCallback(
    (bomId: string, patch: Partial<BOM>) => {
      const before = (bomsData ?? []).find((b) => b.id === bomId);
      setBomsData((prev) =>
        Array.isArray(prev) ? prev.map((b) => (b.id === bomId ? { ...b, ...patch } : b)) : prev
      );
      return () => {
        if (!before) return;
        setBomsData((prev) =>
          Array.isArray(prev)
            ? prev.map((b) =>
                b.id === bomId
                  ? {
                      ...b,
                      ...Object.fromEntries(
                        Object.keys(patch).map((k) => [k, before[k as keyof BOM]])
                      ),
                    }
                  : b
              )
            : prev
        );
      };
    },
    [bomsData, setBomsData]
  );

  // Select a BOM: write its URL and let `usePathname` carry the change.
  // `pushState`, not the router: a router navigation re-renders the page on
  // the server for nothing, and the selection is client state that only has
  // to show in the address bar. Back and forward still step through it.
  const selectBom = useCallback((bomId: string) => {
    window.history.pushState(null, "", `/boms/${encodeURIComponent(bomId)}`);
  }, []);

  // A BOM's lines, baselines and revisions start when the pointer rests on
  // its row, so the click that opens it renders from requests on their way.
  const bomHover = useHoverIntent(prefetchBom);

  const clearSelection = useCallback(() => {
    // Deselecting IS a return to the index; there is no record to link to.
    window.history.pushState(null, "", "/boms");
  }, []);

  // Dialog visibility
  const [showCreate, setShowCreate] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showAddItem, setShowAddItem] = useState(false);
  const [showCompare, setShowCompare] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [partPickerOpen, setPartPickerOpen] = useState(false);
  const csvInputRef = useRef<HTMLInputElement>(null);

  // Inline rename
  const [renamingBom, setRenamingBom] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  // True while a BOM image upload or removal is in flight.
  const [thumbnailBusy, setThumbnailBusy] = useState(false);

  // ─── Loaders ─────────────────────────────────────────────────────────
  /**
   * Repair a sub-assembly link broken by a typo in the source data. The
   * server decides what is safe to relink — this only asks. Reloading the
   * list is what moves the BOM out of Products and into Sub-assemblies.
   */
  const handleRelink = useCallback(
    async (bom: BOM) => {
      setRelinkingId(bom.id);
      try {
        const result = await fetchJson<{
          repaired: { bomName: string }[];
          skipped: { bomName: string }[];
          orphanedParts: string[];
        }>(`/api/boms/${bom.id}/relink`, { method: "POST" });

        const parents = [...new Set(result.repaired.map((r) => r.bomName))];
        // Lines on a locked BOM (issued, or on an in-flight ECO) are left
        // alone by the server; say so, or a partial repair reads as complete.
        const skippedParents = [...new Set(result.skipped.map((s) => s.bomName))];
        const description = [
          skippedParents.length
            ? `Not changed in ${skippedParents.join(", ")}: locked by its status or an ECO under way.`
            : null,
          result.orphanedParts.length
            ? `"${result.orphanedParts.join('", "')}" is no longer referenced by any BOM. You may want to delete it from Parts.`
            : null,
        ]
          .filter(Boolean)
          .join(" ");
        toast.success(`Linked ${bom.name} into ${parents.join(", ")}`, {
          description: description || undefined,
        });
        await loadBoms();
      } catch (err) {
        toast.error(errorMessage(err));
      } finally {
        setRelinkingId(null);
      }
    },
    [loadBoms]
  );

  /**
   * Start the next revision of a released BOM. The server copies the
   * structure and leaves this revision frozen; we navigate to the new one
   * because that is what the user is about to work on.
   */
  const handleReviseBom = useCallback(
    async (bom: BOM) => {
      setRevisingBom(true);
      try {
        const created = await fetchJson<{ id: string; revision: string; itemsCopied: number }>(
          `/api/boms/${bom.id}/revise`,
          { method: "POST", body: {} }
        );
        toast.success(`Revision ${created.revision} created`, {
          description: `${created.itemsCopied} item${created.itemsCopied === 1 ? "" : "s"} copied. ${bom.name} ${bom.revision} stays released until this one is.`,
        });
        await loadBoms();
        selectBom(created.id);
      } catch (err) {
        toast.error(errorMessage(err));
      } finally {
        setRevisingBom(false);
      }
    },
    [loadBoms, selectBom]
  );

  const toggleExpanded = useCallback(
    (bomId: string) => {
      setRevealedBy(expandedBoms.has(bomId) ? null : bomId);
      setExpandedBoms((prev) => {
        const next = new Set(prev);
        if (next.has(bomId)) next.delete(bomId);
        else next.add(bomId);
        return next;
      });
    },
    [expandedBoms]
  );

  /** Open every branch, or shut them all. One control, two states. */
  const toggleExpandAll = useCallback(() => {
    setRevealedBy(null);
    setExpandedBoms((prev) => (prev.size > 0 ? new Set() : new Set(boms.map((b) => b.id))));
  }, [boms]);

  /**
   * Deleting is one click from the row now, so it goes through a confirm.
   * Soft-delete means it is recoverable in the database, but there is no
   * trash for BOMs yet, so from the UI it is one-way.
   */
  const requestDeleteBom = useCallback((bom: BOM) => setDeleteTarget(bom), []);

  // ─── BOM-level mutations ─────────────────────────────────────────────
  /**
   * Released and Obsolete are asked about first (BomStatusConfirmDialog): a
   * release lists the lines that are not released, and Obsolete has no way
   * back. Both used to run the moment the menu item was clicked.
   */
  function handleStatusChange(bomId: string, newStatus: string) {
    if (newStatus === "RELEASED" || newStatus === "OBSOLETE") {
      setStatusConfirm({ bomId, target: newStatus });
      return;
    }
    void performStatusChange(bomId, newStatus);
  }

  async function performStatusChange(bomId: string, newStatus: string, confirmUnreleased = false) {
    const rollback = patchBom(bomId, { status: newStatus });
    try {
      const result = await fetchJson<{ parentsMoved?: { name: string; revision: string }[] }>(
        `/api/boms/${bomId}`,
        {
          method: "PUT",
          body: { status: newStatus, ...(confirmUnreleased ? { confirmUnreleased: true } : {}) },
        }
      );
      // A release that retired an earlier revision moves the parents still
      // being drafted onto this one. Say which, so nobody is surprised to find
      // their draft changed.
      const moved = result.parentsMoved ?? [];
      toast.success(`Status changed to ${statusLabels[newStatus] || newStatus}`, {
        description:
          moved.length > 0
            ? `Now used by ${moved.map((p) => `${p.name} ${p.revision}`).join(", ")}, which ${moved.length === 1 ? "was" : "were"} still in draft.`
            : undefined,
      });
      void loadBoms();
    } catch (err) {
      rollback();
      toast.error(errorMessage(err));
    }
  }

  /** Link the BOM to the part it builds, or unlink it (null). */
  async function handleLinkPart(bomId: string, part: { id: string; partNumber: string } | null) {
    const rollback = patchBom(bomId, {
      part: part ? { id: part.id, partNumber: part.partNumber, isEndItem: false } : null,
    });
    try {
      await fetchJson(`/api/boms/${bomId}`, { method: "PUT", body: { partId: part?.id ?? null } });
      toast.success(part ? `Builds ${part.partNumber}` : "Part unlinked");
      void loadBoms();
    } catch (err) {
      rollback();
      toast.error(errorMessage(err));
    }
  }

  /**
   * BOM images upload immediately — the BOM already exists, so there is no
   * save step to defer to. The list is reloaded rather than patched locally
   * because the signed URL comes back from the server.
   */
  async function handleThumbnailSelect(bomId: string, file: File) {
    setThumbnailBusy(true);
    try {
      await uploadFile(`/api/boms/${bomId}/thumbnail`, file);
      toast.success("Image updated");
      await loadBoms();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setThumbnailBusy(false);
    }
  }

  async function handleThumbnailRemove(bomId: string) {
    setThumbnailBusy(true);
    try {
      await fetchJson(`/api/boms/${bomId}/thumbnail`, { method: "DELETE" });
      toast.success("Image removed");
      await loadBoms();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setThumbnailBusy(false);
    }
  }

  async function handleRenameBom(bomId: string) {
    const name = renameValue.trim();
    if (!name) return;
    setRenamingBom(null);
    setRenameValue("");
    // Confirming without a change is just closing the editor.
    if (selectedBomData?.id === bomId && selectedBomData.name === name) return;
    const rollback = patchBom(bomId, { name });
    try {
      await fetchJson(`/api/boms/${bomId}`, { method: "PUT", body: { name } });
      toast.success("BOM renamed");
      void loadBoms();
    } catch (err) {
      rollback();
      toast.error(errorMessage(err));
    }
  }

  async function handleDeleteBom(bomId: string) {
    try {
      await fetchJson(`/api/boms/${bomId}`, { method: "DELETE" });
      toast.success("BOM deleted");
      // If we deleted the currently-viewed BOM, navigate back to the list.
      if (selectedBomId === bomId) {
        clearSelection();
      }
      loadBoms();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  function handleExport(bomId: string) {
    window.open(`/api/boms/${bomId}/export`, "_blank");
  }

  // ─── CSV import: append lines to this BOM ────────────────────────────
  async function handleCsvImport(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    // Cleared up front so choosing the same file again (after fixing it)
    // still fires onChange.
    input.value = "";
    if (!selectedBomId || !file) return;

    const parsed = parseBomLinesCsv(await file.text(), {
      firstItemNumber: Number(getNextItemNumber()),
      firstSortOrder: items.reduce((max, i) => Math.max(max, i.sortOrder + 1), 0),
    });
    if (!parsed.ok) {
      toast.error(parsed.error);
      return;
    }
    const { lines, skipped } = parsed;
    const skippedDetail = describeSkippedRows(skipped);
    if (lines.length === 0) {
      toast.error("Nothing was imported: no row in the CSV could be used.", {
        description: skippedDetail,
      });
      return;
    }
    if (lines.length > MAX_IMPORT_LINES) {
      toast.error(
        `The CSV has ${lines.length} lines; one import can add at most ${MAX_IMPORT_LINES}. Split the file.`
      );
      return;
    }

    // Nothing is written yet: the person sees what the file was read as
    // first. It used to go straight in, and a sheet with its columns in an
    // unexpected order became forty wrong lines to delete by hand.
    setPendingImport({ bomId: selectedBomId, fileName: file.name, lines, skipped });
  }

  async function confirmCsvImport() {
    if (!pendingImport) return;
    const { bomId, lines, skipped } = pendingImport;
    const skippedDetail = describeSkippedRows(skipped);
    setPendingImport(null);

    try {
      const result = await fetchJson<BulkImportResult>(`/api/boms/${bomId}/items`, {
        method: "POST",
        body: { items: lines },
      });
      const parts = [
        `Imported ${result.inserted} line${result.inserted === 1 ? "" : "s"}`,
        `${result.linked} linked`,
      ];
      if (result.subAssemblies)
        parts.push(
          `${result.subAssemblies} as sub-assembl${result.subAssemblies === 1 ? "y" : "ies"}`
        );
      if (skipped.length > 0)
        parts.push(`${skipped.length} row${skipped.length === 1 ? "" : "s"} skipped`);
      const details = [
        result.unmatchedPartNumbers.length > 0
          ? `Not in the parts library, so not linked: ${result.unmatchedPartNumbers.slice(0, 5).join(", ")}` +
            (result.unmatchedPartNumbers.length > 5
              ? ` and ${result.unmatchedPartNumbers.length - 5} more`
              : "") +
            ". Link these lines before sending the BOM for review."
          : null,
        skippedDetail,
      ].filter(Boolean);
      const message = parts.join(" · ");
      if (skipped.length > 0 || result.unmatchedPartNumbers.length > 0) {
        toast.warning(message, { description: details.join(" "), duration: 15000 });
      } else {
        toast.success(message);
      }
    } catch (err) {
      toast.error(`Could not import the CSV: ${errorMessage(err)}`);
    }
    refreshItems();
  }

  // ─── Derived state ───────────────────────────────────────────────────
  // The same resolved cost per line the table, the rollup and the export
  // show (lib/bom-line-cost.ts). Option variants are left out, as in the
  // rollup's base total: only one member of a group ships.
  const totalCost = items.reduce(
    (sum, i) => (i.optionGroup ? sum : sum + (i.effectiveUnitCost ?? 0) * i.quantity),
    0
  );
  const fromList = boms.find((b) => b.id === selectedBomId);

  // A superseded revision is deliberately absent from `GET /api/boms` — the
  // list shows what you are working on. But it is still a real BOM with a
  // real detail page, and the revision history links straight to it, so
  // "not in the list" cannot mean "does not exist". The detail endpoint does
  // not filter on `supersededById`, so it resolves what the list omits.
  //
  // Without this the feature is self-defeating: every link into history
  // lands on "This BOM no longer exists."
  const needsDirectFetch = bomsLoaded && selectedBomId !== null && !fromList;
  const {
    data: directBom,
    error: directError,
    loading: directLoading,
  } = useFetch<BOM>(needsDirectFetch ? `/api/boms/${selectedBomId}` : null);

  // `useFetch` keeps its last result when the URL changes, so a BOM fetched
  // for an earlier selection is not this one.
  const selectedBomData =
    fromList ?? (directBom?.id === selectedBomId ? directBom : undefined) ?? undefined;
  // Not while another BOM's lines are still on screen: an add or a CSV
  // import would number its lines from the wrong BOM.
  const isEditable =
    canEdit &&
    !itemsStale &&
    (selectedBomData?.status === "DRAFT" || selectedBomData?.status === "IN_REVIEW");
  // Where the open BOM can go next, for this person: Released and Obsolete
  // take Approve ECOs. Empty means the status badge is just a badge.
  const statusMoves =
    selectedBomData && canEdit
      ? (BOM_STATUS_FLOW[selectedBomData.status] || []).filter(
          (s) => canApprove || (s !== "RELEASED" && s !== "OBSOLETE")
        )
      : [];

  // Lines whose cost is unknown, which make the header's total an
  // understatement. A sub-assembly's cost is its children's, which the
  // rollup counts, so it is not missing here.
  const missingCostCount = items.filter(
    (i) => i.effectiveUnitCost == null && !i.linkedBomId
  ).length;

  // The path down to this BOM, for the breadcrumb: its first parent, that
  // one's first parent, and so on to a root. A sub-assembly used in two
  // machines shows the first; Browse has the rest.
  const ancestors = useMemo(() => {
    const byId = new Map(boms.map((b) => [b.id, b]));
    const chain: { id: string; name: string }[] = [];
    const seen = new Set<string>(selectedBomData ? [selectedBomData.id] : []);
    let parent = selectedBomData?.usedIn?.find((p) => byId.has(p.id));
    while (parent && !seen.has(parent.id)) {
      seen.add(parent.id);
      chain.unshift(parent);
      parent = byId.get(parent.id)?.usedIn?.find((p) => byId.has(p.id));
    }
    return chain;
  }, [boms, selectedBomData]);

  // The URL can point at a BOM that doesn't exist (stale bookmark, deleted
  // BOM, guessed id). Surface that once the list has loaded instead of
  // silently showing an empty detail panel.
  // Only once the direct fetch has failed too — otherwise a superseded
  // revision flashes "no longer exists" before it resolves.
  const selectionMissing =
    needsDirectFetch && !selectedBomData && directError !== null && !directLoading;

  // Auto-generate next item number for the Add Item dialog
  function getNextItemNumber(): string {
    if (items.length === 0) return "001";
    const nums = items.map((i) => parseInt(i.itemNumber, 10)).filter((n) => !isNaN(n));
    const next = nums.length > 0 ? Math.max(...nums) + 1 : 1;
    return String(next).padStart(3, "0");
  }

  const handleBomCreated = useCallback(
    (created?: { id: string }) => {
      loadBoms();
      if (created?.id) selectBom(created.id);
    },
    [loadBoms, selectBom]
  );

  // The BOM tree: the page itself with nothing open, the sidebar beside an
  // open BOM on a wide screen, and the Browse popover on anything narrower.
  function renderBomList(onPick: (id: string) => void) {
    return (
      <>
        {!bomsLoaded ? (
          <BomListSkeleton compact={!!selectedBomId} />
        ) : (
          <>
            {/* The shared toolbar. Beside an open BOM the column is 16rem,
              so it keeps the search and drops the status segments. */}
            <DataToolbar
              className="pb-2"
              search={{
                value: bomSearch,
                onChange: setBomSearch,
                placeholder: "Search BOMs",
                label: "Search BOMs",
              }}
              filters={
                selectedBomId ? undefined : (
                  <FilterSegments
                    label="Status"
                    value={bomStatus}
                    onChange={setBomStatus}
                    options={[
                      { value: "all", label: "All", count: bomStatusCounts.all },
                      ...Object.entries(BOM_STATUS_LABELS).map(([value, label]) => ({
                        value,
                        label,
                        count: bomStatusCounts[value] ?? 0,
                      })),
                    ]}
                  />
                )
              }
            />
            {(bomSearch.trim() || bomStatus !== "all") && listedBoms.length === 0 && (
              <p className="py-2 text-xs text-muted-foreground">
                {bomSearch.trim() ? (
                  <>No BOM matches &ldquo;{bomSearch.trim()}&rdquo;.</>
                ) : (
                  "No BOMs in this status."
                )}
              </p>
            )}
            <div className="flex items-center justify-between gap-2">
              {/* Two sections, because they answer different questions.
              "Products" is declared — someone marked the part an end
              item. "Top level" is derived — nothing references it yet.
              A draft BOM is the second and not the first, and the old
              single "Products" label claimed otherwise. */}
              <SectionLabel>
                {tree.products.length > 0
                  ? `${tree.products.length} product${tree.products.length === 1 ? "" : "s"}`
                  : "Top level"}
                {tree.subAssemblyCount > 0 && ` · ${tree.subAssemblyCount} sub-assemblies`}
              </SectionLabel>
              {tree.subAssemblyCount > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 text-3xs text-muted-foreground"
                  onClick={toggleExpandAll}
                >
                  {expandedBoms.size > 0 ? "Collapse all" : "Expand all"}
                </Button>
              )}
            </div>

            {tree.products.length > 0 && tree.topLevel.length > 0 && (
              <p className="text-3xs text-muted-foreground pt-1">
                Products are parts marked as end items. Anything below is unreferenced but not
                designated.
              </p>
            )}

            {/* Pulled out by the row padding, so a row's thumbnail lines
              up with the page title, as the ECO list's numbers do. */}
            <div className="-mx-2 space-y-0.5">
              {visibleRows(tree.roots, expandedBoms).map((node) => (
                <BomTreeRow
                  key={`${node.bom.id}@${node.depth}`}
                  node={node}
                  revealed={revealed?.has(node) ?? false}
                  compact={!!selectedBomId}
                  gutter={tree.subAssemblyCount > 0}
                  expanded={expandedBoms.has(node.bom.id)}
                  onToggle={() => toggleExpanded(node.bom.id)}
                  selectedBomId={selectedBomId}
                  unread={bomUnread[node.bom.id] || 0}
                  onSelect={onPick}
                  hover={bomHover}
                  canEdit={canEdit}
                  relinkingId={relinkingId}
                  onRelink={handleRelink}
                  onDelete={requestDeleteBom}
                  showImage={boms.some((b) => b.thumbnailUrl)}
                />
              ))}
            </div>
          </>
        )}
      </>
    );
  }

  return (
    <PageContainer>
      <PageHeader
        help={<HelpButton article="parts-and-boms/build-a-bom" label="How to build a BOM" />}
        title="Bill of Materials"
        // With a BOM open the top bar already says where you are.
        description={selectedBomId ? undefined : "Assemblies and the parts that go into them."}
        actions={
          // The list's actions. With a BOM open they sat on a second row of
          // buttons above that BOM's own, two of them called Import; Compare
          // moves into the BOM's menu and the rest wait for the list.
          !selectedBomId && (
            <>
              {/* Held while the list loads, disabled: the header used to grow
                  a button when the list landed. One BOM is enough to compare:
                  it may have earlier revisions, which the list leaves out. */}
              {(!bomsLoaded || boms.length >= 1) && (
                <HeaderAction
                  variant="outline"
                  icon={GitBranch}
                  label="Compare"
                  className="max-sm:hidden"
                  disabled={!bomsLoaded}
                  onClick={() => setShowCompare(true)}
                />
              )}
              {canEdit && (
                <HeaderAction
                  variant="outline"
                  icon={Upload}
                  label="Import"
                  className="max-sm:hidden"
                  onClick={() => setShowImport(true)}
                />
              )}
              {/* On a phone the two secondary actions share one menu: three
                  buttons beside "Bill of Materials" pushed its help button
                  and New BOM onto second lines. */}
              {(!bomsLoaded || boms.length >= 1 || canEdit) && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="outline"
                        size="icon-sm"
                        className="sm:hidden"
                        aria-label="More actions"
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </Button>
                    }
                  />
                  <DropdownMenuContent align="end" className="w-auto min-w-40">
                    {(!bomsLoaded || boms.length >= 1) && (
                      <DropdownMenuItem disabled={!bomsLoaded} onClick={() => setShowCompare(true)}>
                        <GitBranch className="w-3.5 h-3.5 mr-2" /> Compare
                      </DropdownMenuItem>
                    )}
                    {canEdit && (
                      <DropdownMenuItem onClick={() => setShowImport(true)}>
                        <Upload className="w-3.5 h-3.5 mr-2" /> Import
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {/* With no BOMs the empty state offers it instead (see
                  EmptyState). */}
              {canEdit && !(bomsLoaded && !bomsError && boms.length === 0) && (
                <HeaderAction
                  icon={Plus}
                  label="New BOM"
                  shortLabel="New"
                  onClick={() => setShowCreate(true)}
                />
              )}
            </>
          )
        }
      />

      {bomsError && boms.length === 0 ? (
        <div className="space-y-3 py-12 text-center">
          <p className="text-sm text-destructive">{errorMessage(bomsError)}</p>
          <Button variant="outline" size="sm" onClick={() => void loadBoms()}>
            Try again
          </Button>
        </div>
      ) : bomsLoaded && boms.length === 0 && !selectedBomId ? (
        <EmptyState
          icon={Package}
          title="No BOMs yet"
          help={
            <HelpArticleLink article="parts-and-boms/build-a-bom">
              How to build a BOM
            </HelpArticleLink>
          }
          description="A BOM is a list of parts and materials needed to build something."
          action={
            canEdit ? (
              <Button size="sm" onClick={() => setShowCreate(true)}>
                <Plus className="w-4 h-4 mr-2" />
                New BOM
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="flex gap-4 flex-col lg:flex-row">
          {/*
            Two things the flat list got wrong once a real product landed.

            Layout: it was a fixed 14rem sidebar whether or not anything was
            selected, so browsing truncated every name while most of the page
            sat empty. Browse mode now takes the full width; selecting a BOM
            collapses it back to the sidebar it needs to be.

            Structure: 26 rows rendered identically when 25 of them are
            children of one machine. Products come first, sub-assemblies are
            grouped under their parent, and a link broken by a typo is called
            out rather than sitting among the products looking deliberate.
          */}
          {/*
            Beside an open BOM the list only fits on a wide screen. Below
            that it truncated every name to the prefix they all share, and
            listed the same children as the items table beside it, so the
            BOM takes the full width and the list moves into Browse.
          */}
          <div
            className={
              selectedBomId
                ? "hidden 2xl:block 2xl:w-64 shrink-0 space-y-2"
                : "flex-1 min-w-0 space-y-2"
            }
          >
            {renderBomList(selectBom)}
          </div>

          {/* Selection points at a BOM that no longer exists */}
          {selectionMissing && (
            <div className="flex-1 min-w-0">
              <EmptyState
                icon={Package}
                title="This BOM no longer exists"
                action={
                  <Button variant="outline" size="sm" onClick={clearSelection}>
                    Back to BOM list
                  </Button>
                }
              />
            </div>
          )}

          {/* Selected BOM detail */}
          {selectedBomId && !selectionMissing && (
            /*
              A container, not a viewport consumer. Standing beside the BOM
              list this pane is ~780px on a 1250px window, but every
              responsive class inside it used to read the *viewport* — so at
              1250px the action row rendered every label in full, claimed
              ~500px of an 780px pane, and squeezed the title down to
              "ZZ-TEST-A…". The pane is what got narrow, so the pane is what
              the breakpoints have to measure.
            */
            <div className="@container flex-1 space-y-4 min-w-0">
              {/* Where this BOM sits, and the way to any other. The sidebar
                  does this on a wide screen; everywhere else this row is the
                  list's stand-in. */}
              <nav
                aria-label="BOM path"
                className="2xl:hidden flex items-center gap-1.5 min-w-0 text-sm text-muted-foreground"
              >
                <button
                  type="button"
                  onClick={clearSelection}
                  className="shrink-0 hover:text-foreground"
                >
                  BOMs
                </button>
                {ancestors.map((a) => (
                  <span key={a.id} className="flex items-center gap-1.5 min-w-0">
                    <ChevronRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={() => selectBom(a.id)}
                      className="truncate hover:text-foreground"
                      title={a.name}
                    >
                      {a.name}
                    </button>
                  </span>
                ))}
                <Popover open={browseOpen} onOpenChange={setBrowseOpen}>
                  <PopoverTrigger
                    render={
                      <Button variant="ghost" size="sm" className="ml-auto shrink-0">
                        Browse
                        <ChevronDown className="w-3 h-3 ml-1" />
                      </Button>
                    }
                  />
                  <PopoverContent align="end" className="w-96 gap-2">
                    {renderBomList((id) => {
                      setBrowseOpen(false);
                      selectBom(id);
                    })}
                  </PopoverContent>
                </Popover>
              </nav>

              {/* Detail header: image, name and facts, and the two actions in
                  the top-right corner at every width. The actions used to take
                  a row of their own under the name on a phone; now the status
                  move lives on the status badge itself, Add item shrinks to
                  its icon when the pane is narrow, and a long name wraps
                  rather than being cut off to make room. */}
              {selectedBomData ? (
                <div className="flex items-start gap-3">
                  {/* The image sits beside the title, where it identifies the
                      assembly you are looking at. Click it to replace, and the
                      corner ✕ to clear — the same control the vendor dialog and
                      the part form use. */}
                  <ThumbnailPicker
                    src={selectedBomData.thumbnailUrl}
                    kind="bom"
                    size="md"
                    label={`Change image for ${selectedBomData.name}`}
                    disabled={!canEdit}
                    busy={thumbnailBusy}
                    onSelect={(file) => handleThumbnailSelect(selectedBomId, file)}
                    onRemove={() => handleThumbnailRemove(selectedBomId)}
                  />
                  <div className="min-w-0 flex-1">
                    {renamingBom === selectedBomId ? (
                      <div className="flex items-center gap-2">
                        <Input
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          className="h-8 text-lg font-semibold px-2 w-64"
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleRenameBom(selectedBomId);
                            if (e.key === "Escape") setRenamingBom(null);
                          }}
                        />
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => handleRenameBom(selectedBomId)}
                        >
                          <Check className="w-4 h-4" />
                        </Button>
                        <Button variant="ghost" size="icon-sm" onClick={() => setRenamingBom(null)}>
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                    ) : (
                      // Inline, so the pencil follows the last word of a name
                      // that wraps instead of floating beside the block.
                      <div className="min-w-0 break-words">
                        <h3 className="inline text-lg font-semibold">{selectedBomData.name}</h3>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label="Rename"
                          onClick={() => {
                            setRenamingBom(selectedBomId);
                            setRenameValue(selectedBomData.name);
                          }}
                          className="ml-1.5 align-middle text-muted-foreground hover:text-foreground"
                        >
                          <Pencil className="w-3 h-3" />
                        </Button>
                      </div>
                    )}
                    {/* Three separate facts, not one sentence. As a single
                          span this wrapped wherever it ran out of room — "Rev A
                          · 0" on one line, "items · $0.00" on the next, which
                          reads as a different number entirely. Each fact now
                          keeps its separator and refuses to break internally. */}
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                      {/* The badge is the status control: it says where the
                            BOM is and, for someone who can move it, opens the
                            moves. A separate "Change status" button beside the
                            badge said the status twice and cost the header a
                            row on a phone. */}
                      {statusMoves.length > 0 ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <button
                                type="button"
                                aria-label={`Status: ${statusLabels[selectedBomData.status] || selectedBomData.status}. Change status`}
                                // The padding widens the touch target past
                                // the badge's 20px; the margin keeps the line
                                // from growing by as much.
                                className="-my-1 cursor-pointer rounded-4xl py-1 outline-none transition-opacity hover:opacity-80 focus-visible:ring-4 focus-visible:ring-focus-ring"
                              />
                            }
                          >
                            <StatusBadge status={selectedBomData.status} kind="bom">
                              <ChevronDown data-icon="inline-end" aria-hidden="true" />
                            </StatusBadge>
                          </DropdownMenuTrigger>
                          {/* `w-auto` breaks out of the base component's
                                `w-(--anchor-width)`: the menu fits its options
                                instead of the badge. */}
                          <DropdownMenuContent align="start" className="w-auto min-w-44">
                            {statusMoves.map((s) => (
                              <DropdownMenuItem
                                key={s}
                                onClick={() => handleStatusChange(selectedBomId, s)}
                                className="gap-2"
                              >
                                <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" />
                                <span>Move to {statusLabels[s] || s}</span>
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : (
                        <StatusBadge status={selectedBomData.status} kind="bom" />
                      )}
                      {selectedBomData.part?.isEndItem && (
                        <span className="rounded-full bg-success/10 px-1.5 py-px text-4xs text-success">
                          Product
                        </span>
                      )}
                      <span className="whitespace-nowrap">Rev {selectedBomData.revision}</span>
                      {itemsReady ? (
                        <>
                          <span className="whitespace-nowrap">
                            &middot; {items.length} item{items.length !== 1 ? "s" : ""}
                          </span>
                          <span className="whitespace-nowrap tabular-nums">
                            &middot; ${totalCost.toFixed(2)}
                          </span>
                          {/* Said beside the total it makes too low, once,
                                instead of in a panel further down. */}
                          {missingCostCount > 0 && (
                            <span className="whitespace-nowrap text-warning">
                              ({missingCostCount} without a cost)
                            </span>
                          )}
                        </>
                      ) : (
                        <Skeleton className="h-4 w-28" />
                      )}
                    </div>
                    {/* The item this BOM builds. It is what makes the BOM a
                        product (the part's end-item flag), and what a parent
                        line names when it uses this BOM. */}
                    <BomPartLine
                      part={selectedBomData.part ?? null}
                      title={selectedBomData.name}
                      open={partPickerOpen}
                      onOpenChange={setPartPickerOpen}
                      canEdit={canEdit}
                      onLink={(p) => handleLinkPart(selectedBomId, p)}
                    />
                    {/* A superseded revision is filtered out of the BOM list,
                          so anyone looking at one arrived by direct link or from
                          the revision history. Say so before they read the items
                          as current. */}
                    {selectedBomData.supersededById && (
                      <button
                        type="button"
                        onClick={() => selectBom(selectedBomData.supersededById!)}
                        className="mt-2 flex w-full items-center gap-2 rounded-lg bg-destructive/10 px-2.5 py-1.5 text-left text-xs hover:bg-destructive/15"
                      >
                        <AlertTriangle
                          className="w-3.5 h-3.5 shrink-0 text-destructive"
                          aria-hidden="true"
                        />
                        <span>
                          <span className="font-medium text-destructive">
                            This revision has been superseded.
                          </span>{" "}
                          <span className="text-muted-foreground">
                            Open the revision that replaced it.
                          </span>
                        </span>
                      </button>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {/* The thing a BOM is opened to do, so it stays a button.
                        Its label goes once the pane is too narrow to hold it
                        beside a name of any length. */}
                    {isEditable && (
                      <>
                        <Button
                          size="sm"
                          className="@max-lg:hidden"
                          onClick={() => setShowAddItem(true)}
                        >
                          <Plus className="w-4 h-4 mr-1" />
                          Add item
                        </Button>
                        <Button
                          size="icon-sm"
                          className="@lg:hidden"
                          aria-label="Add item"
                          onClick={() => setShowAddItem(true)}
                        >
                          <Plus className="w-4 h-4" />
                        </Button>
                      </>
                    )}
                    {/* Kept outside the menu: a file input inside a menu item
                        unmounts as the menu closes, before the pick lands. */}
                    <input
                      ref={csvInputRef}
                      type="file"
                      accept=".csv"
                      className="hidden"
                      onChange={handleCsvImport}
                    />
                    {/* Everything used now and then. Adding a line stays out,
                        and the status move is on the badge. */}
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button variant="ghost" size="icon-sm" aria-label="More actions">
                            <MoreHorizontal className="w-4 h-4" />
                          </Button>
                        }
                      />
                      <DropdownMenuContent align="end" className="w-auto min-w-48">
                        <DropdownMenuItem onClick={() => handleExport(selectedBomId)}>
                          <Download className="w-3.5 h-3.5 mr-2" /> Export CSV
                        </DropdownMenuItem>
                        {isEditable && (
                          <DropdownMenuItem onClick={() => csvInputRef.current?.click()}>
                            <Upload className="w-3.5 h-3.5 mr-2" /> Import lines from CSV
                          </DropdownMenuItem>
                        )}
                        {boms.length >= 2 && (
                          <DropdownMenuItem onClick={() => setShowCompare(true)}>
                            <GitBranch className="w-3.5 h-3.5 mr-2" /> Compare with…
                          </DropdownMenuItem>
                        )}
                        {canShare && (
                          <DropdownMenuItem onClick={() => setShowShare(true)}>
                            <LinkIcon className="w-3.5 h-3.5 mr-2" /> Share link
                          </DropdownMenuItem>
                        )}
                        {canEdit && <DropdownMenuSeparator />}
                        {/* Revising is the only way forward from a released
                              BOM: RELEASED goes to OBSOLETE and stops, and the
                              items route refuses edits on both. It creates the
                              next revision as a draft copy and leaves this one
                              frozen and citable. */}
                        {canEdit &&
                          (selectedBomData.status === "RELEASED" ||
                            selectedBomData.status === "OBSOLETE") && (
                            <DropdownMenuItem
                              disabled={revisingBom}
                              onClick={() => handleReviseBom(selectedBomData)}
                            >
                              <GitBranch className="w-3.5 h-3.5 mr-2" />
                              {revisingBom ? "Creating revision..." : "Create next revision"}
                            </DropdownMenuItem>
                          )}
                        {canEdit && (
                          <DropdownMenuItem
                            onClick={() => {
                              setRenamingBom(selectedBomId);
                              setRenameValue(selectedBomData.name);
                            }}
                          >
                            <Pencil className="w-3.5 h-3.5 mr-2" /> Rename
                          </DropdownMenuItem>
                        )}
                        {canEdit && selectedBomData.part?.partNumber === selectedBomData.name && (
                          <DropdownMenuItem onClick={() => setPartPickerOpen(true)}>
                            <LinkIcon className="w-3.5 h-3.5 mr-2" />
                            Change linked part
                          </DropdownMenuItem>
                        )}
                        {canEdit && <DropdownMenuSeparator />}
                        {canEdit && (
                          <DropdownMenuItem
                            className="text-destructive"
                            // The list's confirmation: this one used to
                            // delete on the click.
                            onClick={() => requestDeleteBom(selectedBomData)}
                            disabled={selectedBomData.status === "RELEASED"}
                          >
                            <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              ) : (
                <BomHeaderSkeleton />
              )}

              {/* Items table */}
              {/* The first load draws a table-shaped placeholder. Moving to
                  another BOM keeps the last one's lines, dimmed and inert,
                  until the new ones arrive: the table holds its place
                  instead of collapsing to a spinner and back. */}
              {itemsError ? (
                // In a card, where the table skeleton was.
                <Card>
                  <CardContent className="py-12 text-center text-sm text-destructive">
                    {errorMessage(itemsError)}
                  </CardContent>
                </Card>
              ) : itemsData === null ? (
                <BomItemsSkeleton />
              ) : (
                <div
                  aria-busy={itemsStale}
                  className={
                    itemsStale ? "pointer-events-none opacity-60 transition-opacity" : undefined
                  }
                >
                  <BomItemsTable
                    items={itemsStale ? itemsData : items}
                    bomId={selectedBomId}
                    isEditable={!!isEditable}
                    bomPartId={selectedBomData?.part?.id ?? null}
                    onItemsChanged={() => void refreshItems()}
                    onPatchItems={patchItems}
                  />
                </div>
              )}

              {/* Everything below the table waits for its lines. Until they
                  arrive the table's height is a guess, and these panels drew
                  under the guess and then jumped by the difference when the
                  real lines landed. History is keyed on the line count, so it
                  also loaded twice. Appearing under a settled table moves
                  nothing already on screen. */}
              {(itemsData !== null || itemsError) && (
                <>
                  {/* Rollup panel — walks linkedBomId to compute true totals.
                  Only when there is something to roll up: on a flat BOM it
                  repeated the table and the header's total. (The flat-total
                  pill that sat here was a third copy of that figure.) */}
                  {items.some((i) => i.linkedBomId) && (
                    <BomRollupPanel bomId={selectedBomId} refreshKey={items.length} />
                  )}

                  {/* Baselines panel — immutable snapshots captured on release
                  or manually. Rendered for every BOM (even empty ones) so
                  the user can see the "no baselines yet" hint and trigger
                  a manual snapshot before the first release. */}
                  <BomBaselinesPanel bomId={selectedBomId} canCapture={canEdit} />

                  {/* Revision history — the lineage this BOM belongs to. Rendered
                  for every BOM; the panel itself says "this is the first"
                  rather than showing an empty section. */}
                  <div>
                    <SectionLabel>Revision history</SectionLabel>
                    <BomRevisionsPanel
                      bomId={selectedBomId}
                      hasOtherRevisions={
                        !!selectedBomData &&
                        !!(
                          selectedBomData.previousRevisionId ||
                          selectedBomData.supersededById ||
                          selectedBomData.pendingRevision
                        )
                      }
                    />
                  </div>

                  {/* This BOM's own record: who moved it through its statuses, who
                  changed which line, which ECO released it. */}
                  <div>
                    <SectionLabel>History</SectionLabel>
                    <RecordHistory
                      key={`${selectedBomId}:${selectedBomData?.status ?? ""}:${items.length}`}
                      url={`/api/boms/${selectedBomId}/history`}
                    />
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Dialogs */}
      <CreateBomDialog
        open={showCreate}
        onOpenChange={setShowCreate}
        onCreated={handleBomCreated}
      />
      <ImportBomDialog open={showImport} onOpenChange={setShowImport} onImported={loadBoms} />

      {/* Delete confirm. BOMs are soft-deleted in the database but there is
          no trash for them yet — unlike files — so from here it is one-way,
          and the copy says so rather than promising a recovery that does not
          exist. */}
      <AlertDialog open={!!pendingImport} onOpenChange={(open) => !open && setPendingImport(null)}>
        <AlertDialogContent className="sm:max-w-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>
              Import {pendingImport?.lines.length} line
              {pendingImport?.lines.length === 1 ? "" : "s"} from {pendingImport?.fileName}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This is how the file was read. Nothing has been added yet. Lines whose part number is
              in the parts library are linked to that part.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {pendingImport && (
            <div className="space-y-2 text-sm" data-testid="import-preview">
              <div className="max-h-64 overflow-auto rounded-lg bg-fill">
                <table className="w-full text-xs">
                  <thead className="text-left text-muted-foreground">
                    <tr>
                      <th className="px-2 py-1.5">Item #</th>
                      <th className="px-2 py-1.5">Part number</th>
                      <th className="px-2 py-1.5">Name</th>
                      <th className="px-2 py-1.5 text-right">Qty</th>
                      <th className="px-2 py-1.5">Unit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingImport.lines.slice(0, 25).map((line) => (
                      <tr key={`${line.itemNumber}:${line.sortOrder}`}>
                        <td className="px-2 py-1 font-mono">{line.itemNumber}</td>
                        <td className="px-2 py-1 font-mono">{line.partNumber ?? "—"}</td>
                        <td className="px-2 py-1">{line.name}</td>
                        <td className="px-2 py-1 text-right font-mono">{line.quantity}</td>
                        <td className="px-2 py-1">{line.unit}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {pendingImport.lines.length > 25 && (
                <p className="text-xs text-muted-foreground">
                  And {pendingImport.lines.length - 25} more, read the same way.
                </p>
              )}
              {pendingImport.skipped.length > 0 && (
                <p className="rounded-lg bg-warning/10 p-2 text-xs">
                  {pendingImport.skipped.length} row
                  {pendingImport.skipped.length === 1 ? "" : "s"} will be skipped.{" "}
                  {describeSkippedRows(pendingImport.skipped)}
                </p>
              )}
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmCsvImport()}>
              Import {pendingImport?.lines.length} line
              {pendingImport?.lines.length === 1 ? "" : "s"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {statusConfirm && (
        <BomStatusConfirmDialog
          key={`${statusConfirm.bomId}:${statusConfirm.target}`}
          bomId={statusConfirm.bomId}
          bomName={boms.find((b) => b.id === statusConfirm.bomId)?.name ?? "this BOM"}
          target={statusConfirm.target}
          submitting={false}
          onCancel={() => setStatusConfirm(null)}
          onConfirm={(confirmUnreleased) => {
            const { bomId, target } = statusConfirm;
            setStatusConfirm(null);
            void performStatusChange(bomId, target, confirmUnreleased);
          }}
        />
      )}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete &ldquo;{deleteTarget?.name}&rdquo;?</AlertDialogTitle>
            <AlertDialogDescription>
              {(deleteTarget?.usedIn?.length ?? 0) > 0
                ? `This BOM is used as a sub-assembly in ${deleteTarget?.usedIn?.map((p) => p.name).join(", ")}. Those lines will be left pointing at nothing.`
                : "Its items and history are kept, but it cannot be restored from the app."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (deleteTarget) handleDeleteBom(deleteTarget.id);
                setDeleteTarget(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {selectedBomId && (
        <AddItemDialog
          open={showAddItem}
          onOpenChange={setShowAddItem}
          selectedBomId={selectedBomId}
          bomPartId={selectedBomData?.part?.id ?? null}
          initialItemNumber={getNextItemNumber()}
          boms={boms}
          onAdded={() => void refreshItems()}
        />
      )}
      <CompareBomDialog
        open={showCompare}
        onOpenChange={setShowCompare}
        boms={boms}
        currentBomId={selectedBomId}
      />
      {selectedBomId && selectedBomData && (
        <ShareDialog
          open={showShare}
          onOpenChange={setShowShare}
          resourceType="bom"
          resourceId={selectedBomId}
          resourceName={selectedBomData.name}
        />
      )}
    </PageContainer>
  );
}

/**
 * One row of the BOM tree.
 *
 * Rendered as a flat list rather than nested markup: a row is a button, and
 * buttons cannot legally contain buttons — the disclosure toggle and the
 * per-row menu both need to be independently clickable. `depth` carries the
 * nesting visually instead.
 */
function BomTreeRow({
  node,
  compact,
  gutter,
  expanded,
  revealed,
  onToggle,
  selectedBomId,
  unread,
  onSelect,
  hover,
  canEdit,
  relinkingId,
  onRelink,
  onDelete,
  showImage,
}: {
  node: BomTreeNode;
  /** True when standing beside a selected BOM, i.e. in the narrow sidebar. */
  compact: boolean;
  /** Whether any row in the list can expand. Without one, no row keeps an
   *  empty chevron column, so rows line up with the section label. */
  gutter: boolean;
  expanded: boolean;
  /** Brought on screen by the expand just made: drops in as it mounts. */
  revealed: boolean;
  onToggle: () => void;
  selectedBomId: string | null;
  unread: number;
  onSelect: (id: string) => void;
  /** Prefetches a BOM when the pointer rests on its row. One for the list. */
  hover: ReturnType<typeof useHoverIntent<string>>;
  canEdit: boolean;
  relinkingId: string | null;
  onRelink: (bom: BOM) => void;
  onDelete: (bom: BOM) => void;
  /** False when no BOM in the list has a picture: a column of identical
   *  placeholders tells the rows apart no better than nothing. */
  showImage: boolean;
}) {
  const { bom, depth, children, descendantCount, parentName } = node;
  const hasChildren = children.length > 0;
  const name = splitParentPrefix(bom.name, parentName);
  // Indent by depth. Kept modest in the sidebar, where 14rem has to hold a
  // 48-character name as well.
  const indent = depth * (compact ? 10 : 20);

  return (
    <div
      className={cn("flex items-stretch gap-1", revealed && "animate-disclosure-in")}
      style={{ paddingLeft: `${indent}px` }}
    >
      {hasChildren ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-label={`${expanded ? "Collapse" : "Expand"} ${bom.name}`}
          className="w-6 shrink-0 flex items-center justify-center rounded hover:bg-foreground/5 text-muted-foreground"
        >
          <DisclosureChevron open={expanded} className="w-3.5 h-3.5" />
        </button>
      ) : gutter ? (
        <span className="w-6 shrink-0" aria-hidden="true" />
      ) : null}

      <button
        className={`flex-1 min-w-0 text-left px-2 py-2 rounded-lg transition-colors duration-150 ease-ios ${
          selectedBomId === bom.id || selectedBomId === bom.pendingRevision?.id
            ? "bg-primary-tint text-foreground font-medium"
            : "text-foreground hover:bg-accent"
        }`}
        onClick={() => onSelect(bom.id)}
        {...(selectedBomId === bom.id
          ? {}
          : {
              onPointerEnter: () => hover.begin(bom.id),
              onPointerLeave: hover.cancel,
              onPointerDown: () => hover.now(bom.id),
            })}
      >
        {/*
          Two layouts, because the two contexts have opposite problems.

          Sidebar: 14rem for a 48-character name, so everything stacks.

          Full width: a row is ~1500px, and stacking left-aligned content
          leaves the card looking empty for most of its length. It reads as a
          list row instead — name on the left, the facts you scan down a
          column on the right, aligned across rows.
        */}
        <div
          className={
            compact ? "space-y-1" : "flex items-center justify-between gap-3 sm:gap-6 min-w-0"
          }
        >
          <div className="min-w-0 flex-1 flex items-center gap-2.5">
            {/* The picture is what separates one row from the next when a
                machine brings 25 similarly-named sub-assemblies. Smaller in
                the sidebar, where 16rem also has to hold the name. */}
            {showImage && (
              <EntityThumbnail
                src={bom.thumbnailUrl}
                kind="bom"
                size={compact ? "xs" : "sm"}
                className="shrink-0"
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-start gap-1.5 min-w-0">
                {/* A tooltip is no answer on a phone, which has no hover:
                    there the name gets a second line before it is cut. */}
                <BomRowName
                  name={bom.name}
                  shared={name.shared}
                  rest={name.rest}
                  className={
                    compact ? "truncate flex-1" : "line-clamp-2 break-words sm:line-clamp-1"
                  }
                />
                {unread > 0 && (
                  <span
                    aria-label={`${unread} unread notification${unread === 1 ? "" : "s"}`}
                    className="bg-primary text-primary-foreground text-4xs font-bold rounded-full min-w-4 h-4 flex items-center justify-center px-1 shrink-0"
                  >
                    {unread > 9 ? "9+" : unread}
                  </span>
                )}
              </div>

              {/* A top-level BOM that something meant to reference but
                misspelt. Without this it sits among the products looking
                deliberate, which is how NANO-1000S Casting-Components read
                after the first import. The fix is offered here because a
                warning with no remedy just moves the work. */}
              {bom.orphanHint && (
                <div className="mt-1 rounded-lg bg-warning/10 p-1.5 max-w-xl">
                  <p className="text-3xs text-warning flex items-start gap-1">
                    <AlertTriangle className="w-3 h-3 shrink-0 mt-px" aria-hidden="true" />
                    <span className="min-w-0">
                      Not linked: a line references &ldquo;{bom.orphanHint}&rdquo;
                    </span>
                  </p>
                  {canEdit && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-1.5 h-6 text-3xs"
                      disabled={relinkingId === bom.id}
                      onClick={(e) => {
                        // The card navigates; repairing is a different intent.
                        e.stopPropagation();
                        onRelink(bom);
                      }}
                    >
                      {relinkingId === bom.id ? "Linking..." : "Link as sub-assembly"}
                    </Button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Fixed-width columns so the values line up down the list rather
              than shifting with each name's length. */}
          <div
            className={
              compact
                ? "flex items-center gap-1.5"
                : "flex items-center gap-3 sm:gap-6 shrink-0 text-xs text-muted-foreground"
            }
          >
            {/* Not on a phone: the name needs the room more, and the tree's
                chevron already says the row has children. */}
            {!compact && (
              <span className="hidden md:inline w-32 text-right tabular-nums">
                {/* Blank, not a dash, on a row with none: on a machine
                    that was 24 dashes for one count. */}
                {hasChildren
                  ? `${descendantCount} sub-assembl${descendantCount === 1 ? "y" : "ies"}`
                  : null}
              </span>
            )}
            {/* The next revision, being drafted while this one stays in
                effect. A chip on this row rather than a row of its own, so
                the list does not show the same BOM twice. */}
            {bom.pendingRevision && (
              <span
                role="link"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(bom.pendingRevision!.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.stopPropagation();
                    onSelect(bom.pendingRevision!.id);
                  }
                }}
                title={`Open Rev ${bom.pendingRevision.revision}, in progress`}
                className={`rounded-full px-1.5 py-px text-4xs ${
                  selectedBomId === bom.pendingRevision.id
                    ? "bg-primary text-primary-foreground"
                    : "bg-primary-tint text-primary hover:bg-primary/15"
                }`}
              >
                Rev {bom.pendingRevision.revision} in progress
              </span>
            )}
            <span
              className={
                compact ? "text-3xs text-muted-foreground" : "w-14 text-right whitespace-nowrap"
              }
            >
              Rev {bom.revision}
            </span>
            <StatusBadge
              status={bom.status}
              kind="bom"
              className={
                compact ? "text-4xs px-1.5 py-0" : "text-4xs px-1.5 py-0 w-20 justify-center"
              }
            />
          </div>
        </div>
      </button>

      {/* Delete lived only in the detail view's menu, so removing a BOM meant
          opening it first and hunting for the action. It belongs on the row. */}
      {canEdit && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="sm"
                className="h-auto w-7 shrink-0 px-0 text-muted-foreground"
                aria-label={`Actions for ${bom.name}`}
                onClick={(e) => e.stopPropagation()}
              >
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            }
          />
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              className="text-destructive"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(bom);
              }}
            >
              <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

/**
 * A tree row's name: the part it shares with its parent dimmed, and the whole
 * name in a tooltip when the row cuts it off.
 *
 * The tooltip opens only when the text is actually clipped. A name that fits
 * shown again above itself is noise, and the browser's `title` tooltip, which
 * this replaces, could not tell the difference.
 */
function BomRowName({
  name,
  shared,
  rest,
  className,
}: {
  name: string;
  shared: string;
  rest: string;
  className: string;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);

  return (
    <Tooltip
      open={open}
      onOpenChange={(next) => {
        const el = ref.current;
        const clipped =
          !!el && (el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight);
        setOpen(next && clipped);
      }}
    >
      <TooltipTrigger
        render={
          <p ref={ref} className={`text-sm min-w-0 ${className}`}>
            {shared && <span className="text-muted-foreground">{shared}</span>}
            {rest}
          </p>
        }
      />
      <TooltipContent className="break-words">{name}</TooltipContent>
    </Tooltip>
  );
}

/**
 * "Builds PN-123" under a BOM's name, or the way to say which part it builds.
 * Unlinked, a BOM cannot be designated a product and a parent using it names
 * no item, so the gap is shown rather than left blank.
 */
function BomPartLine({
  part,
  title,
  open,
  onOpenChange: setOpen,
  canEdit,
  onLink,
}: {
  part: { id: string; partNumber: string; isEndItem: boolean } | null;
  /** The BOM's name. "Builds X" under a title that already says X is noise. */
  title: string;
  /** Controlled, so the BOM's menu can open the picker when the line is hidden. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canEdit: boolean;
  onLink: (part: { id: string; partNumber: string } | null) => void;
}) {
  const picker = (
    <PopoverContent align="start" className="w-80">
      <p className="text-sm font-medium">The part this BOM builds</p>
      <p className="text-xs text-muted-foreground">
        A part has one BOM. Linking makes this BOM what a parent line uses when it adds the part.
      </p>
      <PartPicker
        autoFocus
        onSelect={(p) => {
          setOpen(false);
          onLink({ id: p.id, partNumber: p.partNumber });
        }}
      />
      {part && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start text-destructive"
          onClick={() => {
            setOpen(false);
            onLink(null);
          }}
        >
          Unlink {part.partNumber}
        </Button>
      )}
    </PopoverContent>
  );

  // Same name as the BOM: nothing to say. The picker stays mounted, anchored
  // to an empty point, so "Change linked part" in the menu still opens it.
  if (part && part.partNumber === title) {
    if (!canEdit) return null;
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          nativeButton={false}
          render={<span aria-hidden="true" className="block h-0 w-0" />}
        />
        {picker}
      </Popover>
    );
  }

  return (
    <div className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
      {part ? (
        <>
          <span>Builds</span>
          <Link
            href={`/parts?partId=${part.id}`}
            className="font-mono text-foreground hover:underline"
          >
            {part.partNumber}
          </Link>
        </>
      ) : (
        <span>Not linked to a part</span>
      )}
      {canEdit && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger
            render={
              <button type="button" className="font-medium text-primary hover:underline">
                {part ? "Change" : "Link part"}
              </button>
            }
          />
          {picker}
        </Popover>
      )}
    </div>
  );
}

function prefetchBom(bomId: string) {
  prefetchJson(initialBomRequests(bomId));
}
