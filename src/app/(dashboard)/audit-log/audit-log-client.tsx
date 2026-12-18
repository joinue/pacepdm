"use client";

import { useClock } from "@/components/providers/time-zone-provider";
import { auditActionLabel, KNOWN_AUDIT_ACTIONS } from "@/lib/audit-labels";
import { localDateString, parseLocalDate } from "@/lib/local-date";
import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useFetch } from "@/hooks/use-fetch";
import { errorMessage, fetchJson } from "@/lib/api-client";
import type { AuditLogPage, AuditLogRow } from "@/lib/audit-log";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { AuditDetails } from "./audit-details";
import {
  Box,
  Calendar,
  CalendarRange,
  Download,
  History,
  Loader2,
  SettingsIcon,
  User,
  X,
  Zap,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { FormattedDate } from "@/components/ui/formatted-date";
import { DataToolbar } from "@/components/ui/data-toolbar";
import { EmptyState } from "@/components/ui/empty-state";
import { TableSkeleton } from "@/components/ui/page-skeleton";

/** Someone in the workspace, for the "User" filter. */
export interface AuditUser {
  id: string;
  fullName: string | null;
  email: string | null;
}

/** The most an export walks. Past this, narrow the dates. */
const EXPORT_MAX_ROWS = 10_000;
const EXPORT_PAGE = 200;

// Action category colors
function getActionVariant(
  action: string
): "info" | "success" | "warning" | "error" | "purple" | "orange" | "muted" {
  if (
    action.includes("delete") ||
    action.includes("remove") ||
    action.includes("rejected") ||
    action.includes("unlink")
  )
    return "error";
  if (
    action.includes("create") ||
    action.includes("upload") ||
    action.includes("add") ||
    action.includes("invite") ||
    action.includes("link")
  )
    return "success";
  if (
    action.includes("update") ||
    action.includes("rename") ||
    action.includes("move") ||
    action.includes("change")
  )
    return "info";
  if (action.includes("approv") || action.includes("completed") || action.includes("activate"))
    return "purple";
  if (
    action.includes("checkout") ||
    action.includes("checkin") ||
    action.includes("transition") ||
    action.includes("requested")
  )
    return "warning";
  return "muted";
}

// Entity type labels
const entityTypeLabels: Record<string, string> = {
  file: "File",
  folder: "Folder",
  part: "Part",
  bom: "BOM",
  eco: "ECO",
  user: "User",
  role: "Role",
  approval_group: "Approval Group",
  workflow: "Workflow",
  workflow_step: "Workflow Step",
  workflow_assignment: "Workflow Assign",
  lifecycle: "Lifecycle",
  equipment_lead_time: "Lead Time",
  change_log_post: "Update",
  project: "Project",
  product_line: "Product Line",
  project_stage: "Project Stage",
  project_type: "Project Type",
  project_settings: "Project Reporting",
  lifecycle_state: "Lifecycle State",
  lifecycle_transition: "Lifecycle Transition",
  transition_rule: "Transition Rule",
  metadata_field: "Metadata Field",
  tenant: "Tenant",
};

/**
 * The audit log. Search and every filter run on the server, over the whole
 * log (`GET /api/audit-log`); this holds the pages read so far. It used to be
 * handed the newest 200 rows and filter those, so the log ended at 200 and a
 * search for a part number missed the ECO and BOM rows about that part.
 */
export function AuditLogClient({ users }: { users: AuditUser[] }) {
  // The reader's zone (docs/plans/timezones.md): a typed day is their day.
  const timeZone = useClock()?.timeZone;
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [actionFilter, setActionFilter] = useState<string>("all");
  const [entityTypeFilter, setEntityTypeFilter] = useState<string>("all");
  const [userFilter, setUserFilter] = useState<string>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(searchQuery.trim()), 300);
    return () => clearTimeout(id);
  }, [searchQuery]);

  // What is asked of the server, without the cursor.
  const filterParams = useMemo(() => {
    const params = new URLSearchParams();
    if (debouncedQuery) params.set("q", debouncedQuery);
    if (actionFilter !== "all") params.set("action", actionFilter);
    if (entityTypeFilter !== "all") params.set("entityType", entityTypeFilter);
    if (userFilter !== "all") params.set("userId", userFilter);
    // The pickers give calendar days; read them as the reader's days, not UTC
    // midnight, or "to 15 Dec" stops at 5pm on the 14th in Arizona.
    const from = dateFrom ? parseLocalDate(dateFrom, false, timeZone) : null;
    if (from) params.set("from", from.toISOString());
    const to = dateTo ? parseLocalDate(dateTo, true, timeZone) : null;
    if (to) params.set("to", to.toISOString());
    return params.toString();
  }, [debouncedQuery, actionFilter, entityTypeFilter, userFilter, dateFrom, dateTo, timeZone]);

  const pageUrl = (before?: string | null, limit?: number) => {
    const params = new URLSearchParams(filterParams);
    if (before) params.set("before", before);
    if (limit) params.set("limit", String(limit));
    const qs = params.toString();
    return `/api/audit-log${qs ? `?${qs}` : ""}`;
  };

  const { data: first, loading, error } = useFetch<AuditLogPage>(pageUrl());

  // Older pages, appended under the first. Kept with the filters they were
  // read for, so a change of filter drops them without an effect to reset.
  const [older, setOlder] = useState<{
    key: string;
    rows: AuditLogRow[];
    nextBefore: string | null;
  } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exporting, setExporting] = useState(false);
  const olderHere = older?.key === filterParams ? older : null;
  const rows = useMemo(
    () => [...(first?.rows ?? []), ...(olderHere?.rows ?? [])],
    [first, olderHere]
  );
  const nextBefore = olderHere ? olderHere.nextBefore : (first?.nextBefore ?? null);

  async function loadMore() {
    if (!nextBefore) return;
    setLoadingMore(true);
    const key = filterParams;
    try {
      const page = await fetchJson<AuditLogPage>(pageUrl(nextBefore));
      setOlder((prev) => ({
        key,
        rows: [...(prev?.key === key ? prev.rows : []), ...page.rows],
        nextBefore: page.nextBefore,
      }));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoadingMore(false);
    }
  }

  // The filters list every action and entity type the app names, not only the
  // ones on the rows loaded so far, plus any on screen it has no name for.
  const actions = useMemo(
    () => [...new Set([...KNOWN_AUDIT_ACTIONS, ...rows.map((r) => r.action)])].sort(),
    [rows]
  );
  const entityTypes = useMemo(
    () => [...new Set([...Object.keys(entityTypeLabels), ...rows.map((r) => r.entityType)])].sort(),
    [rows]
  );
  const userOptions = useMemo(
    () =>
      users
        .map((u) => ({ value: u.id, label: u.fullName ?? u.email ?? "Unnamed" }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [users]
  );

  const activeFilterCount =
    (entityTypeFilter !== "all" ? 1 : 0) +
    (actionFilter !== "all" ? 1 : 0) +
    (userFilter !== "all" ? 1 : 0) +
    (dateFrom ? 1 : 0) +
    (dateTo ? 1 : 0);

  const hasFilters = activeFilterCount > 0 || !!searchQuery;

  function clearFilters() {
    setSearchQuery("");
    setActionFilter("all");
    setEntityTypeFilter("all");
    setUserFilter("all");
    setDateFrom("");
    setDateTo("");
  }

  /**
   * Everything the current search and filters match, not only the pages on
   * screen: an export of "the rows I happened to scroll to" is no record.
   */
  async function exportCsv() {
    setExporting(true);
    try {
      const all: AuditLogRow[] = [];
      let before: string | null = null;
      do {
        const page: AuditLogPage = await fetchJson<AuditLogPage>(pageUrl(before, EXPORT_PAGE));
        all.push(...page.rows);
        before = page.nextBefore;
      } while (before && all.length < EXPORT_MAX_ROWS);
      if (before) {
        toast.warning(
          `Exported the newest ${all.length.toLocaleString()} entries. Narrow the dates to export the rest.`
        );
      }

      const escCsv = (v: string) => `"${v.replace(/"/g, '""')}"`;
      const header = [
        "Timestamp",
        "User",
        "Email",
        "Action",
        "Record type",
        "Record",
        "Summary",
        "Record ID",
        "Details",
      ];
      const lines = all.map((log) => [
        new Date(log.createdAt).toISOString(),
        log.user?.fullName ?? "System",
        log.user?.email ?? "",
        auditActionLabel(log.action),
        entityTypeLabels[log.entityType] || log.entityType,
        log.record?.label ?? "",
        [log.summary, log.detail].filter(Boolean).join(" — "),
        log.entityId,
        log.details ? JSON.stringify(log.details) : "",
      ]);
      const csv = [header, ...lines].map((r) => r.map(escCsv).join(",")).join("\n");
      const blob = new Blob([csv], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `audit-log-${localDateString(new Date(), timeZone)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Search + filter bar */}
      <div className="flex flex-col gap-3">
        <DataToolbar
          search={{
            value: searchQuery,
            onChange: setSearchQuery,
            placeholder: "Search the log",
            label: "Search the audit log",
          }}
          filters={
            <Button
              variant={showFilters || activeFilterCount > 0 ? "default" : "outline"}
              size="sm"
              className="gap-1.5"
              aria-expanded={showFilters}
              onClick={() => setShowFilters(!showFilters)}
            >
              <SettingsIcon className="w-3.5 h-3.5" />
              Filters
              {activeFilterCount > 0 && (
                <span className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary-foreground/20 text-3xs font-bold">
                  {activeFilterCount}
                </span>
              )}
            </Button>
          }
          actions={
            <Button
              variant="outline"
              size="sm"
              onClick={exportCsv}
              className="gap-1.5"
              disabled={rows.length === 0 || exporting}
            >
              {exporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              Export
            </Button>
          }
        />

        {/* Expandable filter panel */}
        {showFilters && (
          <div className="flex flex-wrap items-end gap-3 p-3 rounded-lg bg-fill animate-in fade-in-0 slide-in-from-top-1 duration-200">
            <FilterSelect
              icon={<Zap className="w-3.5 h-3.5" />}
              label="Action"
              value={actionFilter}
              onChange={setActionFilter}
              options={actions.map((a) => ({ value: a, label: auditActionLabel(a) }))}
              allLabel="All actions"
            />
            <FilterSelect
              icon={<Box className="w-3.5 h-3.5" />}
              label="Entity"
              value={entityTypeFilter}
              onChange={setEntityTypeFilter}
              options={entityTypes.map((t) => ({ value: t, label: entityTypeLabels[t] || t }))}
              allLabel="All entities"
            />
            <FilterSelect
              icon={<User className="w-3.5 h-3.5" />}
              label="User"
              value={userFilter}
              onChange={setUserFilter}
              options={userOptions}
              allLabel="All users"
            />
            <div className="flex items-end gap-2">
              <div className="space-y-1">
                <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                  <CalendarRange className="w-3 h-3" />
                  From
                </span>
                <Input
                  id="audit-log-from"
                  type="date"
                  value={dateFrom}
                  max={dateTo || undefined}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="h-8 w-40 md:text-xs"
                />
              </div>
              <div className="space-y-1">
                <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                  <Calendar className="w-3 h-3" />
                  To
                </span>
                <Input
                  id="audit-log-to"
                  type="date"
                  value={dateTo}
                  min={dateFrom || undefined}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="h-8 w-40 md:text-xs"
                />
              </div>
            </div>
            {activeFilterCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs text-muted-foreground"
                onClick={clearFilters}
              >
                <X className="w-3 h-3 mr-1" />
                Clear all
              </Button>
            )}
          </div>
        )}

        {/* Active filter chips */}
        {activeFilterCount > 0 && !showFilters && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground mr-1">Filters:</span>
            {actionFilter !== "all" && (
              <FilterChip
                label={auditActionLabel(actionFilter)}
                onRemove={() => setActionFilter("all")}
              />
            )}
            {entityTypeFilter !== "all" && (
              <FilterChip
                label={entityTypeLabels[entityTypeFilter] || entityTypeFilter}
                onRemove={() => setEntityTypeFilter("all")}
              />
            )}
            {userFilter !== "all" && (
              <FilterChip
                label={userOptions.find((u) => u.value === userFilter)?.label || userFilter}
                onRemove={() => setUserFilter("all")}
              />
            )}
            {dateFrom && <FilterChip label={`From ${dateFrom}`} onRemove={() => setDateFrom("")} />}
            {dateTo && <FilterChip label={`To ${dateTo}`} onRemove={() => setDateTo("")} />}
            <button
              onClick={clearFilters}
              className="text-3xs text-muted-foreground hover:text-foreground ml-1 cursor-pointer"
            >
              Clear all
            </button>
          </div>
        )}

        {/* Results count */}
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground" data-testid="audit-count">
            <span className="font-medium text-foreground">{rows.length.toLocaleString()}</span>{" "}
            {rows.length === 1 ? "entry" : "entries"}
            {hasFilters ? " matching" : ""}
            {nextBefore ? ", newest first. More below." : "."}
          </p>
        </div>
        {first?.searchTruncated && (
          <p role="status" className="rounded-lg bg-warning/10 p-2.5 text-xs">
            That search matches a lot of records, so entries about some of them may be missing. Add
            a few more characters to narrow it.
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-lg bg-destructive/10 p-2.5 text-xs text-destructive">
            {errorMessage(error)}
          </p>
        )}
      </div>

      {/* Flat on the page, fixed widths. The log is newest first and loads
          older entries in pages, so it has no column sort. Below `md` the
          action, person and time ride in the "What happened" cell; below
          `lg` the person rides under the time. */}
      {loading && !first ? (
        <TableSkeleton rows={12} columns={5} flat />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={History}
          title={hasFilters ? "No entries match your filters" : "No activity recorded yet"}
          action={
            hasFilters ? (
              <Button variant="outline" size="sm" onClick={clearFilters}>
                Clear all filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Table variant="flat" className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead className="hidden w-40 md:table-cell">When</TableHead>
              <TableHead className="hidden w-36 lg:table-cell">Who</TableHead>
              <TableHead className="hidden w-44 md:table-cell">Action</TableHead>
              <TableHead className="w-32 sm:w-48">Record</TableHead>
              <TableHead>What happened</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((log) => {
              const who = log.user?.fullName ?? (
                <span className="text-muted-foreground italic">System</span>
              );
              return (
                <TableRow key={log.id} className="group">
                  <TableCell className="hidden text-xs text-muted-foreground md:table-cell">
                    <FormattedDate date={log.createdAt} />
                    <span className="block truncate lg:hidden">{who}</span>
                  </TableCell>
                  <TableCell className="hidden lg:table-cell">
                    <span className="block truncate">{who}</span>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <Badge
                      variant={getActionVariant(log.action)}
                      className="max-w-full text-3xs px-1.5 py-0 font-medium"
                    >
                      <span className="truncate">{auditActionLabel(log.action)}</span>
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <span className="block truncate text-3xs text-muted-foreground">
                      {entityTypeLabels[log.entityType] || log.entityType}
                    </span>
                    {log.record ? (
                      log.record.href ? (
                        <Link
                          href={log.record.href}
                          className="block truncate font-medium text-primary hover:underline"
                          title={log.record.label}
                        >
                          {log.record.label}
                        </Link>
                      ) : (
                        <span className="block truncate" title={log.record.label}>
                          {log.record.label}
                        </span>
                      )
                    ) : null}
                  </TableCell>
                  <TableCell className="whitespace-normal py-2.5 text-muted-foreground">
                    <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs md:hidden">
                      <Badge
                        variant={getActionVariant(log.action)}
                        className="text-3xs px-1.5 py-0 font-medium"
                      >
                        {auditActionLabel(log.action)}
                      </Badge>
                      <span>{who}</span>
                      <FormattedDate date={log.createdAt} />
                    </div>
                    <AuditDetails summary={log.summary} detail={log.detail} details={log.details} />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {nextBefore && (
        <div className="flex justify-center">
          <Button variant="outline" size="sm" onClick={loadMore} disabled={loadingMore}>
            {loadingMore && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
            Load older entries
          </Button>
        </div>
      )}
    </div>
  );
}

// --- Filter Select ---

function FilterSelect({
  icon,
  label,
  value,
  onChange,
  options,
  allLabel,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  allLabel: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
        {icon}
        {label}
      </span>
      <Select value={value} onValueChange={(v) => onChange(v ?? "all")}>
        <SelectTrigger className="h-8 w-40 text-xs">
          <SelectValue>
            {(v: string) =>
              v === "all" ? allLabel : (options.find((o) => o.value === v)?.label ?? v)
            }
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{allLabel}</SelectItem>
          {options.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

// --- Filter Chip ---

function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 h-6 pl-2 pr-1 rounded-full bg-primary-tint text-xs text-primary">
      {label}
      <button
        onClick={onRemove}
        className="inline-flex items-center justify-center h-4 w-4 rounded-full hover:bg-foreground/10 transition-colors cursor-pointer"
      >
        <X className="w-2.5 h-2.5" />
      </button>
    </span>
  );
}
