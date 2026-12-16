"use client";

import { auditActionLabel } from "@/lib/audit-labels";
import { localDateString, parseLocalDate } from "@/lib/local-date";
import { useState, useMemo, useCallback } from "react";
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
  History,
  X,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Download,
  SlidersHorizontal,
  Calendar,
  User,
  Zap,
  Box,
  CalendarRange,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormattedDate } from "@/components/ui/formatted-date";

interface AuditEntry {
  id: string;
  createdAt: string;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, unknown> | null;
  user: { fullName: string; email: string } | null;
}

type SortField = "createdAt" | "user" | "action" | "entityType";
type SortDir = "asc" | "desc";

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
  change_log_post: "Change Log",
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

export function AuditLogClient({ logs }: { logs: AuditEntry[] }) {
  const [searchQuery, setSearchQuery] = useState("");
  const [actionFilter, setActionFilter] = useState<string>("all");
  const [entityTypeFilter, setEntityTypeFilter] = useState<string>("all");
  const [userFilter, setUserFilter] = useState<string>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sortField, setSortField] = useState<SortField>("createdAt");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [showFilters, setShowFilters] = useState(false);

  // Extract unique values for filter dropdowns
  const entityTypes = useMemo(() => [...new Set(logs.map((l) => l.entityType))].sort(), [logs]);
  const actions = useMemo(() => [...new Set(logs.map((l) => l.action))].sort(), [logs]);
  const users = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of logs) {
      if (l.user) map.set(l.user.email, l.user.fullName);
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [logs]);

  const filtered = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const results = logs.filter((log) => {
      if (entityTypeFilter !== "all" && log.entityType !== entityTypeFilter) return false;
      if (actionFilter !== "all" && log.action !== actionFilter) return false;
      if (userFilter !== "all" && log.user?.email !== userFilter) return false;
      // The pickers give calendar days; read them as local days, not UTC
      // midnight, or "to 15 Dec" stops at 5pm on the 14th in Arizona.
      const from = dateFrom ? parseLocalDate(dateFrom) : null;
      if (from && new Date(log.createdAt) < from) return false;
      const to = dateTo ? parseLocalDate(dateTo, true) : null;
      if (to && new Date(log.createdAt) > to) return false;
      if (q) {
        const userName = log.user?.fullName?.toLowerCase() ?? "";
        const userEmail = log.user?.email?.toLowerCase() ?? "";
        const detailsStr = log.details ? JSON.stringify(log.details).toLowerCase() : "";
        if (
          !log.action.toLowerCase().includes(q) &&
          !log.entityType.toLowerCase().includes(q) &&
          !log.entityId.toLowerCase().includes(q) &&
          !userName.includes(q) &&
          !userEmail.includes(q) &&
          !detailsStr.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });

    // Sort
    results.sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case "createdAt":
          cmp = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
          break;
        case "user":
          cmp = (a.user?.fullName ?? "").localeCompare(b.user?.fullName ?? "");
          break;
        case "action":
          cmp = a.action.localeCompare(b.action);
          break;
        case "entityType":
          cmp = a.entityType.localeCompare(b.entityType);
          break;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });

    return results;
  }, [
    logs,
    searchQuery,
    entityTypeFilter,
    actionFilter,
    userFilter,
    dateFrom,
    dateTo,
    sortField,
    sortDir,
  ]);

  const activeFilterCount =
    (entityTypeFilter !== "all" ? 1 : 0) +
    (actionFilter !== "all" ? 1 : 0) +
    (userFilter !== "all" ? 1 : 0) +
    (dateFrom ? 1 : 0) +
    (dateTo ? 1 : 0);

  const hasFilters = activeFilterCount > 0 || searchQuery;

  function clearFilters() {
    setSearchQuery("");
    setActionFilter("all");
    setEntityTypeFilter("all");
    setUserFilter("all");
    setDateFrom("");
    setDateTo("");
  }

  const toggleSort = useCallback(
    (field: SortField) => {
      if (sortField === field) {
        setSortDir((d) => (d === "asc" ? "desc" : "asc"));
      } else {
        setSortField(field);
        setSortDir(field === "createdAt" ? "desc" : "asc");
      }
    },
    [sortField]
  );

  // Inline helper that returns the appropriate sort indicator for a column.
  // Defined as a plain function (not a component) to satisfy
  // react-hooks/component-stable-identity, which forbids declaring components
  // inside another component's render body.
  const sortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown className="w-3 h-3 ml-1 opacity-40" />;
    return sortDir === "asc" ? (
      <ArrowUp className="w-3 h-3 ml-1" />
    ) : (
      <ArrowDown className="w-3 h-3 ml-1" />
    );
  };

  function exportCsv() {
    const escCsv = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const header = ["Timestamp", "User", "Email", "Action", "Entity Type", "Entity ID", "Details"];
    const rows = filtered.map((log) => [
      new Date(log.createdAt).toISOString(),
      log.user?.fullName ?? "System",
      log.user?.email ?? "",
      log.action,
      log.entityType,
      log.entityId,
      log.details ? JSON.stringify(log.details) : "",
    ]);
    const csv = [header, ...rows].map((r) => r.map(escCsv).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `audit-log-${localDateString()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      {/* Search + filter bar */}
      <div className="flex flex-col gap-3">
        <div className="flex gap-2">
          {/* Search */}
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
            <Input
              type="search"
              placeholder="Search actions, users, entities, details..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8"
            />
          </div>

          {/* Filter toggle */}
          <Button
            variant={showFilters || activeFilterCount > 0 ? "default" : "outline"}
            size="sm"
            className="h-8 gap-1.5 shrink-0"
            onClick={() => setShowFilters(!showFilters)}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Filters</span>
            {activeFilterCount > 0 && (
              <span className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary-foreground/20 text-3xs font-bold">
                {activeFilterCount}
              </span>
            )}
          </Button>

          {/* Export */}
          <Button
            variant="outline"
            size="sm"
            onClick={exportCsv}
            className="h-8 gap-1.5 shrink-0"
            disabled={filtered.length === 0}
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">CSV</span>
          </Button>
        </div>

        {/* Expandable filter panel */}
        {showFilters && (
          <div className="flex flex-wrap items-end gap-3 p-3 rounded-xl bg-card shadow-soft animate-in fade-in-0 slide-in-from-top-1 duration-200">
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
              options={users.map(([email, name]) => ({ value: email, label: name }))}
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
                  className="h-8 w-40 text-xs"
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
                  className="h-8 w-40 text-xs"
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
                label={users.find(([e]) => e === userFilter)?.[1] || userFilter}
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
          <p className="text-xs text-muted-foreground">
            {hasFilters ? (
              <>
                <span className="font-medium text-foreground">{filtered.length}</span> of{" "}
                {logs.length} entries
              </>
            ) : (
              <>{logs.length} entries</>
            )}
          </p>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-card bg-card shadow-soft overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <button
                  className="flex items-center hover:text-foreground cursor-pointer"
                  onClick={() => toggleSort("createdAt")}
                >
                  Timestamp{sortIcon("createdAt")}
                </button>
              </TableHead>
              <TableHead>
                <button
                  className="flex items-center hover:text-foreground cursor-pointer"
                  onClick={() => toggleSort("user")}
                >
                  User{sortIcon("user")}
                </button>
              </TableHead>
              <TableHead>
                <button
                  className="flex items-center hover:text-foreground cursor-pointer"
                  onClick={() => toggleSort("action")}
                >
                  Action{sortIcon("action")}
                </button>
              </TableHead>
              <TableHead>
                <button
                  className="flex items-center hover:text-foreground cursor-pointer"
                  onClick={() => toggleSort("entityType")}
                >
                  Entity{sortIcon("entityType")}
                </button>
              </TableHead>
              <TableHead>Details</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center py-16">
                  <History className="w-10 h-10 mx-auto mb-3 text-muted-foreground/20" />
                  <p className="text-sm font-medium text-muted-foreground">
                    {hasFilters ? "No entries match your filters" : "No activity recorded yet"}
                  </p>
                  {hasFilters && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-3 text-xs"
                      onClick={clearFilters}
                    >
                      Clear all filters
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((log) => (
                <TableRow key={log.id} className="group">
                  <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                    <FormattedDate date={log.createdAt} />
                  </TableCell>
                  <TableCell>
                    <span className="text-sm">
                      {log.user?.fullName ?? (
                        <span className="text-muted-foreground italic">System</span>
                      )}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={getActionVariant(log.action)}
                      className="text-3xs px-1.5 py-0 font-medium"
                    >
                      {auditActionLabel(log.action)}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <span className="text-xs text-muted-foreground">
                      {entityTypeLabels[log.entityType] || log.entityType}
                    </span>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground max-w-xs">
                    {log.details ? (
                      <AuditDetails details={log.details} />
                    ) : (
                      <span className="text-muted-foreground/40">--</span>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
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
