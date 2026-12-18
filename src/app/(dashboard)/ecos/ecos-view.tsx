"use client";
import { HelpButton } from "@/components/help/help-button";

import { useConfirm } from "@/components/ui/confirm-dialog";
import { HelpArticleLink } from "@/components/help/help-article-link";
import { useFetch } from "@/hooks/use-fetch";
import { useOpenOnQuery } from "@/hooks/use-open-on-query";
import { LinkedIssues } from "@/components/issues/linked-issues";
import { takeIssueParam, type IssueSeed } from "@/lib/issues";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FormattedDate } from "@/components/ui/formatted-date";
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
import { ArrowRight, Loader2, Package, Plus, RotateCw, Trash2, X } from "@/components/icons";
import Link from "next/link";
import { fetchAhead, fetchJson, errorMessage, ApiError } from "@/lib/api-client";
import { usePermissions } from "@/hooks/use-permissions";
import { useRealtimeTable } from "@/hooks/use-realtime-table";
import { useTenantUser } from "@/components/providers/tenant-provider";
import { useNotifications } from "@/components/providers/notification-provider";
import { PERMISSIONS } from "@/lib/permissions";

import type { ECO, ECOItem, ApprovalData, EcoApprovalResponse, EcoSignOff } from "./types";
import { ecoAwaitsApproval } from "@/lib/status-flows";
import { EcoDecisionDialog } from "./components/eco-decision-dialog";
import { ReleaseChangesDialog } from "./components/release-changes-dialog";
import { availableTransitions, DELETABLE_STATUSES, approvalStatusConfig } from "./constants";
import { ECO_STATUS_LABELS } from "@/lib/status-flows";
import { DataToolbar, FilterSegments } from "@/components/ui/data-toolbar";

/** Done: the change is in, or the ECO is closed. Anything else is still moving. */
const ECO_DONE_STATUSES = new Set(["IMPLEMENTED", "CLOSED"]);
import { RecordHistory } from "@/components/history/record-history";
import { CreateEcoDialog } from "./components/create-eco-dialog";
import { AddEcoItemDialog } from "./components/add-eco-item-dialog";
import { EcoList } from "./components/eco-list";
import { EcoDetailsTab } from "./components/eco-details-tab";
import { UNSAVED_CHANGES_PROMPT } from "@/hooks/use-unsaved-changes-guard";
import { EcoItemsTab } from "./components/eco-items-tab";
import { EcoApprovalTab } from "./components/eco-approval-tab";
import { EcoBomImpact } from "./components/eco-bom-impact";
import { EcoBlockersPanel, blockersFromError } from "./components/eco-blockers-panel";
import { HeaderAction, PageHeader } from "@/components/ui/page-header";
import { useRealtimeEchoGuard } from "@/hooks/use-realtime-echo-guard";
import {
  ECOS_URL,
  ecoApprovalUrl,
  ecoItemsUrl,
  ecoReleaseUrl,
  selectedEcoIdFrom,
} from "./initial-requests";
import { EcoDetailSkeleton } from "./components/eco-skeletons";

/**
 * ECOs view — list + optional detail. Selection lives in the URL path
 * (/ecos/[ecoId]), not in local state, so every ECO has a shareable,
 * bookmarkable URL and browser back/forward works.
 *
 * Rendered by both:
 *   /ecos              → no selection (shows the list)
 *   /ecos/[ecoId]      → detail for one ECO alongside the list
 *
 * The selected ECO object is derived from the list (which includes
 * createdBy — see `/api/ecos` GET), so mutations only need to refresh
 * the list and the detail panel updates automatically.
 */
/** "Ana Ruiz", "Ana Ruiz or Ben Okafor", "Ana Ruiz, Ben Okafor or 3 others". */
function listNames(names: string[]): string {
  if (names.length <= 2) return names.join(" or ");
  if (names.length === 3) return `${names[0]}, ${names[1]} or ${names[2]}`;
  return `${names[0]}, ${names[1]} or ${names.length - 2} others`;
}

export function EcosView() {
  // The layout keeps this mounted across `/ecos` ↔ `/ecos/<id>`; the
  // selection is whatever the address bar says.
  const selectedEcoId = selectedEcoIdFrom(usePathname());
  const { can } = usePermissions();
  const canCreate = can(PERMISSIONS.ECO_CREATE);
  const user = useTenantUser();
  const { clearRef } = useNotifications();

  useEffect(() => {
    if (selectedEcoId) void clearRef(selectedEcoId);
  }, [selectedEcoId, clearRef]);

  const [ecos, setEcos] = useState<ECO[]>([]);
  // Search and the progress filter run over the list already loaded.
  const [ecoQuery, setEcoQuery] = useState("");
  const [ecoGroup, setEcoGroup] = useState<"all" | "open" | "done">("all");
  const ecoCounts = useMemo(() => {
    const done = ecos.filter((e) => ECO_DONE_STATUSES.has(e.status)).length;
    return { all: ecos.length, open: ecos.length - done, done };
  }, [ecos]);
  const listedEcos = useMemo(() => {
    const q = ecoQuery.trim().toLowerCase();
    return ecos.filter((e) => {
      const done = ECO_DONE_STATUSES.has(e.status);
      if (ecoGroup === "open" && done) return false;
      if (ecoGroup === "done" && !done) return false;
      if (!q) return true;
      return `${e.ecoNumber} ${e.title} ${e.description ?? ""}`.toLowerCase().includes(q);
    });
  }, [ecos, ecoQuery, ecoGroup]);
  const [loading, setLoading] = useState(true);

  // Detail panel state — items and approval still need their own fetches
  // since they're large and only relevant when a detail is open.
  const [detailTab, setDetailTab] = useState("details");
  // The Details tab's edit form holds an unsaved change. Picking another ECO
  // or tab would drop it, so those ask first.
  const [detailsDirty, setDetailsDirty] = useState(false);
  const mayLeaveDetails = useCallback(
    () => !detailsDirty || window.confirm(UNSAVED_CHANGES_PROMPT),
    [detailsDirty]
  );
  const [items, setItems] = useState<ECOItem[]>([]);
  // Whose items and approval are held. With the view kept mounted across
  // selections, these say whether what is on screen belongs to the open ECO:
  // the tabs show their placeholder only until it does, not on every refetch.
  const [itemsOf, setItemsOf] = useState<string | null>(null);
  const [approval, setApproval] = useState<ApprovalData | null>(null);
  // Decisions made on the ECO directly, who can make one, and whether a
  // workflow governs ECO approval. Arrives with `approval`.
  const [signOff, setSignOff] = useState<EcoSignOff | null>(null);
  const [approvalOf, setApprovalOf] = useState<string | null>(null);
  // Approve or Reject, waiting on the comment dialog.
  const [pendingDecision, setPendingDecision] = useState<"APPROVED" | "REJECTED" | null>(null);
  // `/ecos?new=1`, from the getting-started checklist, opens New ECO.
  // With `&issue=<id>`, from "Start an ECO" on an issue, it opens filled in
  // from that issue.
  const [fromIssueId, setFromIssueId] = useState<string | null>(null);
  useOpenOnQuery("new", () => {
    setFromIssueId(takeIssueParam());
    setShowCreate(true);
  });
  const { data: fromIssue, error: fromIssueError } = useFetch<IssueSeed>(
    fromIssueId ? `/api/issues/${fromIssueId}` : null
  );
  useEffect(() => {
    if (fromIssueError) toast.error(errorMessage(fromIssueError));
  }, [fromIssueError]);
  // "Release changes" asked, and showing what it will release before it runs.
  const [confirmingRelease, setConfirmingRelease] = useState(false);
  // The ECO the latest detail requests were for. A slower answer for an ECO
  // the person has already left is dropped rather than shown against this one.
  const wantedRef = useRef<string | null>(null);
  const [transitioning, setTransitioning] = useState(false);
  // Release id for the selected ECO if it has one. Populated whenever
  // the selected ECO is IMPLEMENTED (or just became IMPLEMENTED via
  // performTransition). Null means "no release captured" — either the
  // ECO isn't implemented yet or the capture failed (rare, non-fatal).
  const [releaseIdForSelected, setReleaseIdForSelected] = useState<string | null>(null);
  // The ECO whose release is known not to exist: implemented, but capturing
  // its release failed (AUD-003 AUD-5). Only then is "Rebuild release" offered.
  const [releaseMissingFor, setReleaseMissingFor] = useState<string | null>(null);
  const [rebuildingRelease, setRebuildingRelease] = useState(false);

  // Dialogs
  const [showCreate, setShowCreate] = useState(false);
  const [showAddItem, setShowAddItem] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ECO | null>(null);
  // Remembers an ECO that was just created so the selection-change effect
  // below can land on the Affected Items tab (instead of Details) and
  // immediately pop the add-item dialog. Using a ref so setting it doesn't
  // trigger its own render — the effect that consumes it is already firing
  // on the selectedEcoId change that this navigation causes.
  const justCreatedRef = useRef<string | null>(null);
  // Set by the create dialog when it has already added the new ECO's first
  // item (the part of the issue it was started from).
  const firstItemAddedRef = useRef(false);
  // Soft-warning gate: when the user requests a "world-changing" transition
  // (submit, implement) on an ECO that has zero affected items, we hold the
  // intended next status here and prompt "really?" before calling the API.
  const [pendingEmptyTransition, setPendingEmptyTransition] = useState<string | null>(null);
  // Everything that stopped the last submit or implement, kept on the ECO it
  // was about so it cannot show against another one.
  const [blocked, setBlocked] = useState<{
    ecoId: string;
    status: string;
    blockers: string[];
  } | null>(null);

  // ─── Loaders ─────────────────────────────────────────────────────────
  const loadEcos = useCallback(async () => {
    try {
      const data = await fetchJson<ECO[]>(ECOS_URL);
      setEcos(Array.isArray(data) ? data : []);
    } catch (err) {
      toast.error(errorMessage(err) || "Failed to load ECOs");
    } finally {
      setLoading(false);
    }
  }, []);

  // `ahead` is for opening an ECO: it takes what hovering its row, or the
  // page's preload, already started. Reloads after a change always ask again.
  const loadItems = useCallback(async (ecoId: string, ahead = false) => {
    try {
      const url = ecoItemsUrl(ecoId);
      const data = await (ahead ? fetchAhead<ECOItem[]>(url) : fetchJson<ECOItem[]>(url));
      if (wantedRef.current !== ecoId) return;
      setItems(Array.isArray(data) ? data : []);
      setItemsOf(ecoId);
    } catch (err) {
      if (wantedRef.current !== ecoId) return;
      toast.error(errorMessage(err) || "Failed to load items");
      setItemsOf(ecoId);
    }
  }, []);

  const loadApproval = useCallback(async (ecoId: string, ahead = false) => {
    let data: EcoApprovalResponse | null;
    try {
      const url = ecoApprovalUrl(ecoId);
      data = await (ahead
        ? fetchAhead<EcoApprovalResponse>(url)
        : fetchJson<EcoApprovalResponse>(url));
    } catch {
      // The ECO may have gone (404): the tab shows its empty state.
      data = null;
    }
    if (wantedRef.current !== ecoId) return;
    setApproval(data?.request ?? null);
    setSignOff(data?.signOff ?? null);
    setApprovalOf(ecoId);
  }, []);

  // Load the release id for an ECO if one exists. 404 is the expected
  // "no release yet" case; any other failure is silent because missing
  // the link shouldn't block the rest of the detail panel from rendering.
  const loadRelease = useCallback(async (ecoId: string, ahead = false) => {
    try {
      const url = ecoReleaseUrl(ecoId);
      const data = await (ahead ? fetchAhead<{ id: string }>(url) : fetchJson<{ id: string }>(url));
      if (wantedRef.current === ecoId) setReleaseIdForSelected(data?.id ?? null);
    } catch (err) {
      if (wantedRef.current !== ecoId) return;
      setReleaseIdForSelected(null);
      if (err instanceof ApiError && err.status === 404) setReleaseMissingFor(ecoId);
    }
  }, []);

  // ─── Effects ─────────────────────────────────────────────────────────
  useEffect(() => {
    void (async () => {
      await loadEcos();
    })();
  }, [loadEcos]);

  // Whenever the URL-selected ECO changes, reload its items + approval.
  // Reset the detail tab so we always land on "details" when navigating
  // between ECOs — feels less jarring than landing mid-tab. Exception:
  // when the user just created this ECO we land on "Affected Items" and
  // auto-open the add-item dialog so there's a direct path from "create"
  // to "attach a part" without hunting for the right tab.
  useEffect(() => {
    wantedRef.current = selectedEcoId;
    if (!selectedEcoId) {
      setItems([]);
      setApproval(null);
      setSignOff(null);
      setSignOff(null);
      setReleaseIdForSelected(null);
      return;
    }
    if (justCreatedRef.current === selectedEcoId) {
      justCreatedRef.current = null;
      setDetailTab("items");
      // Started from an issue whose part is already on the ECO: show it, and
      // do not ask for a first item that is there.
      if (!firstItemAddedRef.current) setShowAddItem(true);
      firstItemAddedRef.current = false;
    } else {
      setDetailTab("details");
    }
    // The last ECO's items and approval are not this one's: clear them, or
    // the item count, BOM impact and approval badge would show its numbers.
    setItems([]);
    setApproval(null);
    setSignOff(null);
    setReleaseIdForSelected(null);
    setReleaseMissingFor(null);
    void loadItems(selectedEcoId, true);
    void loadApproval(selectedEcoId, true);
    void loadRelease(selectedEcoId, true);
  }, [selectedEcoId, loadItems, loadApproval, loadRelease]);

  // ─── Realtime ────────────────────────────────────────────────────────
  //
  // Three channels, all scoped to this tenant:
  //   - `ecos`: status transitions (DRAFT → SUBMITTED → APPROVED → …)
  //     refresh the list so badges flip without a reload.
  //   - `eco_items`: when the open ECO has an item added, removed, or
  //     its revision rewritten by `implement_eco`, reload its items.
  //   - `approval_decisions`: when an approver clicks on another tab
  //     (or the workflow engine inserts a decision row), reload the
  //     approval tab of the currently-open ECO.
  //
  // The notification provider already subscribes to `notifications`
  // and `approval_decisions` globally for the bell, but that only
  // refreshes the count — the ECO detail panel needs its own refetch
  // to rerender the decisions list.
  // Every mutation on this page already reloads what it changed, so acting on
  // the realtime replay of that same write just fetches it twice. The guard is
  // marked by `refreshEcos` / `refreshItems` below, which the mutations call
  // in place of the raw loaders.
  const { markLocalWrite, isEcho } = useRealtimeEchoGuard();

  const refreshEcos = useCallback(() => {
    markLocalWrite();
    return loadEcos();
  }, [markLocalWrite, loadEcos]);

  const refreshItems = useCallback(
    (ecoId: string) => {
      markLocalWrite();
      return loadItems(ecoId);
    },
    [markLocalWrite, loadItems]
  );

  useRealtimeTable({
    table: "ecos",
    filter: `tenantId=eq.${user.tenantId}`,
    onChange: () => {
      if (isEcho()) return;
      void loadEcos();
    },
  });
  useRealtimeTable({
    table: "eco_items",
    // eco_items has no tenantId column — it's scoped via its parent
    // ecos row. We still fire a refresh on every change and let the
    // detail-load below no-op when nothing is selected. Cheap.
    onChange: () => {
      if (isEcho()) return;
      if (selectedEcoId) void loadItems(selectedEcoId);
    },
    enabled: !!selectedEcoId,
  });
  useRealtimeTable({
    table: "approval_decisions",
    // Not guarded: approving is the one action here whose realtime event is
    // usually somebody else's, and the decisions list is the thing the user
    // is watching when it arrives.
    onChange: () => {
      if (selectedEcoId) void loadApproval(selectedEcoId);
    },
    enabled: !!selectedEcoId,
  });

  // ─── Navigation ──────────────────────────────────────────────────────
  // Accepts the whole ECO because that's what EcoList passes to onSelect;
  // we only need the id, but keeping the signature matches the component.
  //
  // `pushState`, not the router: the view is in the layout, so the selection
  // only has to reach the address bar, and Next carries it into
  // `usePathname`. A router navigation re-rendered the page on the server for
  // nothing. Back and forward still step through selections.
  const selectEco = useCallback(
    (eco: ECO) => {
      if (eco.id !== selectedEcoId && !mayLeaveDetails()) return;
      window.history.pushState(null, "", `/ecos/${encodeURIComponent(eco.id)}`);
    },
    [selectedEcoId, mayLeaveDetails]
  );

  const clearSelection = useCallback(() => {
    if (!mayLeaveDetails()) return;
    // Deselecting IS a return to the index; there is no record to link to.
    window.history.pushState(null, "", "/ecos");
  }, [mayLeaveDetails]);

  // ─── Derived state ───────────────────────────────────────────────────
  const selectedEco = ecos.find((e) => e.id === selectedEcoId) || null;
  const selectionMissing = !loading && selectedEcoId !== null && !selectedEco;
  // Arriving at `/ecos/<id>`, the list is still loading: hold the selected
  // layout (narrow list, detail placeholder) so it does not draw full width
  // first and then snap narrow when the row turns up.
  const detailPending = loading && selectedEcoId !== null;
  // Deciding an ECO needs ECO_APPROVE; editing one does not. Hiding the
  // button is a UX affordance only — the route enforces it — but without
  // this an Engineer sees "Approve", clicks it, and gets a 403 for a
  // control they were shown.
  const canApprove = can(PERMISSIONS.ECO_APPROVE);
  const canRebuildRelease =
    !!selectedEco &&
    can(PERMISSIONS.ECO_EDIT) &&
    (selectedEco.status === "IMPLEMENTED" || selectedEco.status === "CLOSED") &&
    releaseMissingFor === selectedEco.id &&
    !releaseIdForSelected;

  async function rebuildRelease() {
    if (!selectedEco) return;
    const ecoId = selectedEco.id;
    setRebuildingRelease(true);
    try {
      const release = await fetchJson<{ id: string }>(`/api/ecos/${ecoId}/release`, {
        method: "POST",
      });
      if (wantedRef.current === ecoId) {
        setReleaseIdForSelected(release.id);
        setReleaseMissingFor(null);
      }
      toast.success(`Release for ${selectedEco.ecoNumber} built`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRebuildingRelease(false);
    }
  }
  // What the route would refuse is not offered: see availableTransitions.
  const workflowGoverns = !!signOff?.workflow;
  const requestPending =
    !!selectedEco && approvalOf === selectedEco.id && approval?.status === "PENDING";
  const transitions = selectedEco
    ? availableTransitions(selectedEco.status, { canApprove, workflowGoverns, requestPending })
    : [];
  // Someone who cannot decide it is told who can, instead of seeing nothing.
  const waitingOn =
    selectedEco &&
    ecoAwaitsApproval(selectedEco.status) &&
    !canApprove &&
    !workflowGoverns &&
    !requestPending
      ? (signOff?.approvers ?? []).filter((a) => a.id !== user.id)
      : null;
  const canDelete = selectedEco && DELETABLE_STATUSES.includes(selectedEco.status);

  // ─── ECO-level mutations ─────────────────────────────────────────────
  // Awaiting loadEcos before navigating is load-bearing. The detail panel
  // below derives `selectedEco` from the list, so if we route to the new
  // id before the list has the row, `selectionMissing` flips true for a
  // frame and the user sees a spurious "this ECO no longer exists". Also
  // stashes the new id in justCreatedRef so the selection effect lands on
  // the Affected Items tab and opens the add-item dialog.
  async function handleEcoCreated(created: ECO) {
    justCreatedRef.current = created.id;
    await refreshEcos();
    selectEco(created);
  }

  // Transitions an ECO with no affected items cannot make. The server refuses
  // both (lib/eco-release-check.ts: an ECO that would change nothing is not
  // submitted or implemented), so the page says so before asking it. It used
  // to offer "Continue anyway", and an empty ECO went all the way through.
  const EMPTY_WARN_STATUSES = new Set(["SUBMITTED", "IMPLEMENTED"]);

  const [confirm, confirmDialog] = useConfirm();

  async function handleTransition(newStatus: string) {
    if (!selectedEco) return;
    // Closed is the end: nothing moves an ECO out of it.
    if (newStatus === "CLOSED") {
      const ok = await confirm({
        title: `Close ${selectedEco.ecoNumber}?`,
        description:
          "A closed ECO is final. It stays in the record, but nothing can be changed on it and it cannot be reopened.",
        confirmLabel: "Close ECO",
        destructive: false,
      });
      if (!ok) return;
    }
    if (EMPTY_WARN_STATUSES.has(newStatus) && items.length === 0) {
      setPendingEmptyTransition(newStatus);
      return;
    }
    // A decision asks for a comment first: it is what the record will show.
    if (newStatus === "APPROVED" || newStatus === "REJECTED") {
      setPendingDecision(newStatus);
      return;
    }
    // Releasing lists what it will release first: it cannot be taken back.
    if (selectedEco.status === "APPROVED" && newStatus === "IMPLEMENTED") {
      setConfirmingRelease(true);
      return;
    }
    void performTransition(newStatus);
  }

  async function performTransition(newStatus: string, comment?: string) {
    if (!selectedEco) return;
    setTransitioning(true);
    try {
      // The APPROVED → IMPLEMENTED transition is special: it's the moment
      // the ECO actually changes the world (files transition WIP→Released
      // and get stamped with the ECO id). That work runs atomically inside
      // the implement_eco Postgres function (see migration-011), so we
      // route through the dedicated endpoint instead of the generic PUT.
      if (selectedEco.status === "APPROVED" && newStatus === "IMPLEMENTED") {
        const result = await fetchJson<{
          partsReleased?: number;
          filesTransitioned: number;
          filesStamped: number;
          releaseId?: string | null;
          releaseFailed?: boolean;
        }>(`/api/ecos/${selectedEco.id}/implement`, { method: "POST" });
        const parts = result.partsReleased ?? 0;
        const files = result.filesTransitioned;
        const bits: string[] = [];
        if (parts > 0) bits.push(`${parts} part${parts !== 1 ? "s" : ""}`);
        if (files > 0) bits.push(`${files} file${files !== 1 ? "s" : ""}`);
        toast.success(
          bits.length > 0
            ? `Released ${bits.join(" and ")}. ${selectedEco.ecoNumber} is now Implemented.`
            : `${selectedEco.ecoNumber} is now Implemented.`
        );
        // Capture the release id so the detail header can show the
        // "View release" link immediately, without waiting for a refetch.
        if (result.releaseId) setReleaseIdForSelected(result.releaseId);
        // The changes are released either way; only the record of what
        // shipped is missing, and the header offers to build it.
        if (result.releaseFailed) {
          setReleaseMissingFor(selectedEco.id);
          toast.warning(
            `${selectedEco.ecoNumber} is Implemented, but its release record could not be built. Use Rebuild release to try again.`
          );
        }
        setBlocked(null);
        // Refresh the list so the derived selectedEco picks up the new status
        await refreshEcos();
        return;
      }

      const updated = await fetchJson<ECO & { pendingApproval?: boolean }>(
        `/api/ecos/${selectedEco.id}`,
        {
          method: "PUT",
          body: { status: newStatus, ...(comment ? { comment } : {}) },
        }
      );
      if (updated.pendingApproval) {
        toast.success("Submitted for approval. The workflow has started");
        setDetailTab("approval");
      } else {
        toast.success(`Status changed to ${ECO_STATUS_LABELS[newStatus] ?? newStatus}`);
      }
      setBlocked(null);
      await refreshEcos();
      void loadApproval(selectedEco.id);
    } catch (err) {
      const blockers = blockersFromError(err);
      if (blockers) {
        setBlocked({ ecoId: selectedEco.id, status: newStatus, blockers });
        const verb = newStatus === "IMPLEMENTED" ? "release its changes" : "be submitted";
        const count = blockers.length === 1 ? "one thing" : `${blockers.length} things`;
        toast.error(
          `${selectedEco.ecoNumber} cannot ${verb} yet: ${count} to fix, listed on the ECO`
        );
      } else {
        toast.error(errorMessage(err));
      }
    } finally {
      setTransitioning(false);
    }
  }

  // Callback for EcoDetailsTab's inline edit. The tab passes the updated
  // ECO, but we ignore it and refresh the list so the derived selectedEco
  // is always pulled from a single source of truth.
  function handleEcoUpdated(_updated: ECO) {
    void _updated;
    refreshEcos();
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      await fetchJson(`/api/ecos/${deleteTarget.id}`, { method: "DELETE" });
      toast.success(`${deleteTarget.ecoNumber} deleted`);
      // If we deleted the currently-viewed ECO, navigate back to the list.
      if (selectedEcoId === deleteTarget.id) {
        clearSelection();
      }
      setDeleteTarget(null);
      refreshEcos();
    } catch (err) {
      toast.error(errorMessage(err));
      setDeleteTarget(null);
    }
  }

  return (
    <div className="flex h-full gap-0">
      {/* Left: ECO List */}
      <div
        className={`flex-1 min-w-0 space-y-4 ${selectedEco || detailPending ? "hidden lg:block lg:max-w-md xl:max-w-lg" : ""}`}
      >
        <PageHeader
          help={
            <HelpButton article="changes-and-approvals/raise-an-eco" label="How to raise an ECO" />
          }
          title="Engineering Change Orders"
          description="Track and manage engineering changes"
          actions={
            <>
              {/* With no ECOs at all the list's empty state offers it instead
                  (see EmptyState). */}
              {canCreate && (loading || ecos.length > 0) && (
                <HeaderAction
                  icon={Plus}
                  label="New ECO"
                  shortLabel="New"
                  onClick={() => setShowCreate(true)}
                />
              )}
            </>
          }
        />

        {(loading || ecos.length > 0) && (
          <DataToolbar
            search={{
              value: ecoQuery,
              onChange: setEcoQuery,
              placeholder: "Search ECOs",
              label: "Search ECOs by number, title or description",
            }}
            filters={
              <FilterSegments
                label="Progress"
                value={ecoGroup}
                onChange={setEcoGroup}
                options={[
                  { value: "all", label: "All", count: loading ? null : ecoCounts.all },
                  { value: "open", label: "In progress", count: loading ? null : ecoCounts.open },
                  { value: "done", label: "Done", count: loading ? null : ecoCounts.done },
                ]}
              />
            }
          />
        )}

        <EcoList
          ecos={listedEcos}
          loading={loading}
          selectedEcoId={selectedEcoId}
          onSelect={selectEco}
          onCreate={canCreate ? () => setShowCreate(true) : undefined}
          filtered={ecoQuery.trim() !== "" || ecoGroup !== "all"}
        />
      </div>

      {detailPending && <EcoDetailSkeleton />}

      {/* Right: Missing-selection empty state */}
      {selectionMissing && (
        <div className="flex-1 min-w-0 lg:pl-8 lg:ml-6">
          <div className="flex flex-col items-center justify-center h-full gap-3 text-center py-12">
            <p className="text-muted-foreground">This ECO no longer exists.</p>
            <Button variant="outline" size="sm" onClick={clearSelection}>
              Back to ECO list
            </Button>
          </div>
        </div>
      )}

      {/* Right: Detail Panel */}
      {selectedEco && (
        /*
          A container, so everything inside measures this pane rather than the
          window. Beside a `lg:max-w-md` list the pane is ~550px on a 1250px
          window — and narrower again whenever the shell's sidebar is expanded,
          which no viewport breakpoint can see.
        */
        <div className="@container flex-1 min-w-0 lg:pl-8 lg:ml-6">
          {/* Header. Survives today only because the action cluster is three
              icon buttons; the BOM pane had the same shape and broke as soon
              as it grew labelled ones. Stacking below @2xl means adding one
              here costs a wrap, not a truncated title. */}
          <div className="mb-5 flex flex-col gap-3 @2xl:flex-row @2xl:items-start @2xl:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                <span className="text-xs font-mono text-muted-foreground font-medium">
                  {selectedEco.ecoNumber}
                </span>
                <StatusBadge status={selectedEco.status} kind="eco" />
                <StatusBadge status={selectedEco.priority} kind="priority" />
              </div>
              <h3 className="text-lg font-semibold leading-snug">{selectedEco.title}</h3>
              {selectedEco.createdBy && (
                <p className="text-xs text-muted-foreground mt-1">
                  Created by {selectedEco.createdBy.fullName} on{" "}
                  <FormattedDate date={selectedEco.createdAt} variant="date" />
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1 @2xl:shrink-0">
              {releaseIdForSelected && (
                <Link
                  href={`/releases/${releaseIdForSelected}`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-control bg-fill hover:bg-fill-hover text-sm font-semibold tracking-tight px-3 transition-colors"
                >
                  <Package className="w-3.5 h-3.5" /> View release
                </Link>
              )}
              {canRebuildRelease && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={rebuildingRelease}
                  onClick={rebuildRelease}
                >
                  {rebuildingRelease ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RotateCw className="w-3.5 h-3.5" />
                  )}
                  Rebuild release
                </Button>
              )}
              {canDelete && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 p-0 text-destructive hover:text-destructive/80"
                  onClick={() => setDeleteTarget(selectedEco)}
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              )}
              <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={clearSelection}>
                <X className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {/* Status transition buttons */}
          {transitions.length > 0 && (
            <div className="flex gap-2 mb-5 flex-wrap">
              {transitions.map((t) => (
                <Button
                  key={t.status}
                  size="sm"
                  variant={t.variant || "outline"}
                  disabled={transitioning}
                  onClick={() => handleTransition(t.status)}
                >
                  {transitioning ? (
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                  ) : (
                    <ArrowRight className="w-3.5 h-3.5 mr-1.5" />
                  )}
                  {t.label}
                </Button>
              ))}
            </div>
          )}

          {requestPending && (
            <p className="mb-5 rounded-lg bg-fill p-2.5 text-xs text-muted-foreground">
              An approval request for this ECO is open. Its approvers decide it on the Approvals
              page, and whoever sent it can recall it there.{" "}
              <HelpArticleLink article="changes-and-approvals/approve-or-reject">
                What each decision does
              </HelpArticleLink>
            </p>
          )}

          {waitingOn && (
            <p className="mb-5 rounded-lg bg-fill p-2.5 text-xs text-muted-foreground">
              {waitingOn.length === 0
                ? "Waiting for approval. Nobody else in this workspace can approve ECOs yet: an admin can give a role the Approve ECOs permission."
                : `Waiting for approval. ${listNames(waitingOn.map((a) => a.name))} can approve it.`}
            </p>
          )}

          {blocked?.ecoId === selectedEco.id && (
            <EcoBlockersPanel
              ecoNumber={selectedEco.ecoNumber}
              action={blocked.status === "IMPLEMENTED" ? "released" : "submitted"}
              blockers={blocked.blockers}
              retrying={transitioning}
              onRetry={() => void performTransition(blocked.status)}
              onDismiss={() => setBlocked(null)}
            />
          )}

          {/* BOM impact — shows which downstream BOMs are affected */}
          {items.length > 0 && (
            <div className="mb-5">
              <EcoBomImpact ecoId={selectedEco.id} />
            </div>
          )}

          {/* Tabs */}
          <Tabs
            value={detailTab}
            onValueChange={(tab) => {
              if (detailTab === "details" && tab !== "details" && !mayLeaveDetails()) return;
              setDetailTab(tab);
            }}
          >
            <TabsList>
              <TabsTrigger value="details">Details</TabsTrigger>
              <TabsTrigger value="items">
                Affected Items
                {items.length > 0 && (
                  <Badge variant="secondary" className="text-4xs ml-1.5 px-1.5 py-0">
                    {items.length}
                  </Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="approval">
                Approval
                {approval && (
                  <Badge
                    variant={approvalStatusConfig[approval.status]?.variant || "muted"}
                    className="text-4xs ml-1.5 px-1.5 py-0"
                  >
                    {approvalStatusConfig[approval.status]?.label}
                  </Badge>
                )}
              </TabsTrigger>
              <TabsTrigger value="history">History</TabsTrigger>
            </TabsList>

            <TabsContent value="details" className="mt-4">
              <EcoDetailsTab
                key={selectedEco.id}
                eco={selectedEco}
                onUpdated={handleEcoUpdated}
                onDirtyChange={setDetailsDirty}
              />
              <LinkedIssues url={`/api/issues?eco=${selectedEco.id}`} className="mt-6 space-y-2" />
            </TabsContent>

            <TabsContent value="items" className="mt-4">
              <EcoItemsTab
                ecoId={selectedEco.id}
                ecoStatus={selectedEco.status}
                items={items}
                loading={itemsOf !== selectedEco.id}
                onAddClick={() => setShowAddItem(true)}
                onItemRemoved={() => refreshItems(selectedEco.id)}
              />
            </TabsContent>

            <TabsContent value="approval" className="mt-4">
              <EcoApprovalTab
                approval={approval}
                signOff={signOff}
                ecoStatus={selectedEco.status}
                canManageWorkflows={can(PERMISSIONS.ADMIN_SETTINGS)}
                loading={approvalOf !== selectedEco.id}
              />
            </TabsContent>

            {/* Who submitted it, who approved it, who implemented it and what
                that released. The page showed none of that. */}
            <TabsContent value="history" className="mt-4">
              <RecordHistory
                key={`${selectedEco.id}:${selectedEco.status}:${items.length}`}
                url={`/api/ecos/${selectedEco.id}/history`}
              />
            </TabsContent>
          </Tabs>
        </div>
      )}

      {/* Dialogs */}
      <CreateEcoDialog
        // The form starts from the issue, so it is made once the issue is here.
        key={fromIssue?.id ?? "blank"}
        open={showCreate && (!fromIssueId || !!fromIssue)}
        fromIssue={fromIssueId ? fromIssue : null}
        onFirstItemAdded={() => {
          firstItemAddedRef.current = true;
        }}
        onOpenChange={(open) => {
          setShowCreate(open);
          if (!open) setFromIssueId(null);
        }}
        onCreated={handleEcoCreated}
      />
      {selectedEco && (
        <AddEcoItemDialog
          open={showAddItem}
          onOpenChange={setShowAddItem}
          ecoId={selectedEco.id}
          onAdded={() => refreshItems(selectedEco.id)}
        />
      )}

      <AlertDialog
        open={!!pendingEmptyTransition}
        onOpenChange={(open) => !open && setPendingEmptyTransition(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>This ECO has no items</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingEmptyTransition === "IMPLEMENTED"
                ? "It has no changes to release. Have an approver reject it so it can be reopened and given the items it changes."
                : "Add the part, file or BOM it changes, then submit. An ECO that changes nothing cannot be submitted."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Close</AlertDialogCancel>
            {pendingEmptyTransition !== "IMPLEMENTED" && (
              <AlertDialogAction
                onClick={() => {
                  setPendingEmptyTransition(null);
                  setDetailTab("items");
                  setShowAddItem(true);
                }}
              >
                Add an item
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {selectedEco && pendingDecision && (
        <EcoDecisionDialog
          key={`${selectedEco.id}:${pendingDecision}`}
          ecoNumber={selectedEco.ecoNumber}
          decision={pendingDecision}
          isAuthor={selectedEco.createdById === user.id}
          submitting={transitioning}
          onCancel={() => setPendingDecision(null)}
          onConfirm={(comment) => {
            const decision = pendingDecision;
            setPendingDecision(null);
            void performTransition(decision, comment);
          }}
        />
      )}

      {selectedEco && confirmingRelease && (
        <ReleaseChangesDialog
          key={selectedEco.id}
          ecoId={selectedEco.id}
          ecoNumber={selectedEco.ecoNumber}
          submitting={transitioning}
          onCancel={() => setConfirmingRelease(false)}
          onConfirm={() => {
            setConfirmingRelease(false);
            void performTransition("IMPLEMENTED");
          }}
        />
      )}

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleteTarget?.ecoNumber}?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete &ldquo;{deleteTarget?.title}&rdquo; and all its affected
              items. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete ECO
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {confirmDialog}
    </div>
  );
}
