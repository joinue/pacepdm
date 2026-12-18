"use client";
import { useClock } from "@/components/providers/time-zone-provider";
import { HelpArticleLink } from "@/components/help/help-article-link";
import { HelpButton } from "@/components/help/help-button";

import { localDateString } from "@/lib/local-date";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableSortHead,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DataToolbar, FilterSegments } from "@/components/ui/data-toolbar";
import { sortRows, useTableSort } from "@/hooks/use-table-sort";
import { EmptyState } from "@/components/ui/empty-state";
import { FormattedDate } from "@/components/ui/formatted-date";
import { PageContainer } from "@/components/ui/page-container";
import { HeaderAction, PageHeader } from "@/components/ui/page-header";
import { TableSkeleton } from "@/components/ui/page-skeleton";
import { LEAD_TIMES_URL } from "./initial-requests";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Check,
  Clock,
  Download,
  Flag,
  History,
  Loader2,
  MoreHorizontal,
  Plus,
  SettingsIcon,
  StickyNote,
} from "@/components/icons";
import { useFetch } from "@/hooks/use-fetch";
import { usePermissions } from "@/hooks/use-permissions";
import { useRealtimeTable } from "@/hooks/use-realtime-table";
import { useRealtimeEchoGuard } from "@/hooks/use-realtime-echo-guard";
import { useTenantUser } from "@/components/providers/tenant-provider";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { PERMISSIONS } from "@/lib/permissions";
import {
  DEFAULT_LEAD_TIME_OPTIONS,
  LEAD_TIME_STALE_DAYS,
  describeFreshness,
  leadTimeFreshness,
  noteLines,
  noteSummary,
} from "@/lib/lead-times";

/**
 * What sales quotes, and when engineering last said it.
 *
 * Replaces a shared spreadsheet. The three things it does that the sheet could
 * not: who changed a value and when is stamped rather than typed, a value
 * nobody has touched for a month is marked stale instead of being quoted as
 * though it were current, and a change someone else makes appears here without
 * a refresh — sales leaves this page open while quoting.
 */

type Person = { fullName: string | null } | { fullName: string | null }[] | null;

interface LeadTimeRow {
  id: string;
  model: string;
  description: string | null;
  typicalLeadTime: string | null;
  currentLeadTime: string | null;
  notes: string | null;
  updatedAt: string | null;
  /** Set when someone has asked for this lead time to be confirmed. */
  flaggedAt?: string | null;
  flagReason?: string | null;
  // A to-one join, which the Supabase client types as an array.
  updatedBy: Person;
  flaggedBy?: Person;
}

interface Change {
  id: string;
  fromLeadTime: string | null;
  toLeadTime: string | null;
  note: string | null;
  changedAt: string;
  changedBy: { fullName: string | null } | { fullName: string | null }[] | null;
}

function personName(who: Person | undefined): string | null {
  const one = Array.isArray(who) ? who[0] : who;
  return one?.fullName ?? null;
}

/**
 * The list as a CSV, for the quote someone is building right now.
 *
 * Sales still works in spreadsheets, and a page they cannot get a copy out of
 * sends them back to emailing engineering for one. Exports what is on screen,
 * filters included, with the two stamped columns the old sheet asked people to
 * type.
 */
function exportCsv(rows: LeadTimeRow[], timeZone?: string) {
  const cell = (value: string | null) => `"${(value ?? "").replace(/"/g, '""')}"`;
  const header = [
    "Item",
    "Description",
    "Typical Lead Time",
    "Current Lead Time",
    "Notes",
    "Last updated",
    "Updated by",
  ];
  const lines = rows.map((r) =>
    [
      r.model,
      r.description,
      r.typicalLeadTime,
      r.currentLeadTime,
      r.notes,
      describeFreshness(r),
      personName(r.updatedBy),
    ]
      .map(cell)
      .join(",")
  );

  const csv = [header.map(cell).join(","), ...lines].join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `lead-times-${localDateString(new Date(), timeZone)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * The lead-time dropdown, offering the workspace's own options.
 *
 * A value that has since been taken off the list stays selectable as it is:
 * the row still holds it, and a dropdown that showed "Not set" for it would
 * misreport what was quoted. Used for both columns. Typical is the baseline for a machine and changes
 * rarely; current is what sales quotes today, and is the one that writes
 * history and tells the workspace — see the PUT route.
 */
function LeadTimePicker({
  value,
  options,
  disabled,
  subdued,
  label,
  onChange,
}: {
  value: string | null;
  options: readonly string[];
  disabled: boolean;
  subdued?: boolean;
  label: string;
  onChange: (next: string | null) => void;
}) {
  return (
    <Select value={value ?? ""} onValueChange={(v) => onChange(v ?? null)}>
      <SelectTrigger
        aria-label={label}
        disabled={disabled}
        className={subdued ? "w-32 text-muted-foreground" : "w-36"}
      >
        <SelectValue placeholder="Not set">{(v) => (v ? String(v) : "Not set")}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {(value && !options.includes(value) ? [...options, value] : options).map((option) => (
          <SelectItem key={option} value={option}>
            {option}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * A note's reasons, as a list.
 *
 * Notes began as a phrase beside a lead time and became where the backlog is
 * explained — "castings 10 weeks", "boards on allocation", "paint booth
 * down". One line is a sentence; several are a list, because that is how they
 * are written and how they are read.
 */
function NoteBody({ note }: { note: string | null }) {
  const lines = noteLines(note);
  if (lines.length === 0) {
    return <p className="text-sm text-muted-foreground">No note yet.</p>;
  }
  if (lines.length === 1) return <p className="text-sm">{lines[0]}</p>;
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm">
      {lines.map((line, i) => (
        <li key={i}>{line}</li>
      ))}
    </ul>
  );
}

/**
 * The note in a table cell: the first reason, and how many more there are.
 *
 * A single-line input here could hold a phrase and nothing else, so a note of
 * four reasons was unreadable and unwritable in the row. The cell is now a way
 * into the note rather than the note itself.
 */
function NoteCell({
  row,
  canNote,
  onOpen,
}: {
  row: LeadTimeRow;
  canNote: boolean;
  onOpen: () => void;
}) {
  const { first, more } = noteSummary(row.notes);

  if (!first) {
    if (!canNote) return <span className="text-xs text-muted-foreground">—</span>;
    return (
      <Button
        variant="ghost"
        size="sm"
        className="h-8 justify-start px-2 text-xs text-muted-foreground"
        onClick={onOpen}
      >
        <StickyNote className="w-3.5 h-3.5 mr-1.5" />
        Add note
      </Button>
    );
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-auto w-full justify-start whitespace-normal px-2 py-1.5 text-left text-xs"
      aria-label={`Note for ${row.model}`}
      onClick={onOpen}
    >
      <span className="line-clamp-2">{first}</span>
      {more > 0 && (
        <Badge variant="muted" className="ml-1.5 shrink-0">
          +{more}
        </Badge>
      )}
    </Button>
  );
}

/** "Not set yet" / "Updated 3 days ago", plus the tone that goes with it. */
function FreshnessBadge({ row }: { row: LeadTimeRow }) {
  const freshness = leadTimeFreshness(row);
  const label = describeFreshness(row);
  if (freshness === "fresh") return <span className="text-xs text-muted-foreground">{label}</span>;
  return (
    <Badge variant={freshness === "stale" ? "warning" : "muted"}>
      {freshness === "stale" ? `${label} — confirm` : label}
    </Badge>
  );
}

export function LeadTimesView() {
  const { can } = usePermissions();
  const timeZone = useClock()?.timeZone;
  const canEdit = can(PERMISSIONS.LEAD_TIME_EDIT);
  // Sales asks; a sales manager also writes the note beside the answer.
  const canFlag = can(PERMISSIONS.LEAD_TIME_FLAG);
  const canNote = canEdit || can(PERMISSIONS.LEAD_TIME_NOTE);
  const user = useTenantUser();

  const { data, loading, error, setData, refetch } = useFetch<{
    leadTimes: LeadTimeRow[];
    options?: string[];
  }>(LEAD_TIMES_URL);
  const rows = useMemo(() => data?.leadTimes ?? [], [data]);
  const options = data?.options ?? DEFAULT_LEAD_TIME_OPTIONS;

  const [query, setQuery] = useState("");
  const [needsAttention, setNeedsAttention] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [historyFor, setHistoryFor] = useState<LeadTimeRow | null>(null);
  const [notesFor, setNotesFor] = useState<LeadTimeRow | null>(null);
  const [flagFor, setFlagFor] = useState<LeadTimeRow | null>(null);
  const [showOptions, setShowOptions] = useState(false);

  const { sort, toggle: toggleSort } = useTableSort<"model" | "current" | "updated">({
    key: "model",
    dir: "asc",
  });

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matching = rows.filter((r) => {
      if (needsAttention && leadTimeFreshness(r) === "fresh" && !r.flaggedAt) return false;
      if (!q) return true;
      return (
        r.model.toLowerCase().includes(q) ||
        (r.description ?? "").toLowerCase().includes(q) ||
        (r.notes ?? "").toLowerCase().includes(q)
      );
    });
    // Current sorts by where the value sits in the workspace's own list of
    // lead times ("2-4 weeks" before "6-8 weeks"), not by its spelling. A
    // value since taken off the list sorts after every listed one.
    const order: readonly string[] = options;
    return sortRows(matching, sort, {
      model: (r) => r.model,
      current: (r) =>
        r.currentLeadTime == null
          ? null
          : order.indexOf(r.currentLeadTime) === -1
            ? order.length
            : order.indexOf(r.currentLeadTime),
      updated: (r) => (r.updatedAt ? Date.parse(r.updatedAt) : null),
    });
  }, [rows, query, needsAttention, sort, options]);

  const staleCount = rows.filter((r) => leadTimeFreshness(r) === "stale").length;
  const unsetCount = rows.filter((r) => leadTimeFreshness(r) === "unset").length;
  const flaggedCount = rows.filter((r) => !!r.flaggedAt).length;
  const attentionCount = rows.filter(
    (r) => leadTimeFreshness(r) !== "fresh" || !!r.flaggedAt
  ).length;

  // Someone else's change lands here. The guard keeps our own write from
  // costing a second fetch, since `save` already patches the row it changed.
  const { markLocalWrite, isEcho } = useRealtimeEchoGuard();
  useRealtimeTable({
    table: "equipment_lead_times",
    filter: `tenantId=eq.${user.tenantId}`,
    onChange: () => {
      if (isEcho()) return;
      void refetch();
    },
  });

  /** Row-scoped optimistic patch, rolled back on failure. */
  function patchRow(id: string, patch: Partial<LeadTimeRow>) {
    setData((prev) =>
      prev
        ? { ...prev, leadTimes: prev.leadTimes.map((r) => (r.id === id ? { ...r, ...patch } : r)) }
        : prev
    );
  }

  async function save(row: LeadTimeRow, patch: Partial<LeadTimeRow>) {
    const before = { ...row };
    markLocalWrite();
    setSavingId(row.id);
    patchRow(row.id, patch);
    try {
      const updated = await fetchJson<LeadTimeRow>(`/api/lead-times/${row.id}`, {
        method: "PUT",
        body: patch,
      });
      patchRow(row.id, updated);
    } catch (err) {
      patchRow(row.id, before);
      toast.error(errorMessage(err));
    } finally {
      setSavingId(null);
    }
  }

  /**
   * Ask for a lead time to be confirmed (with an optional reason, from the
   * flag dialog), or drop the ask once it is.
   */
  async function setFlag(row: LeadTimeRow, reason?: string) {
    const flagged = !!row.flaggedAt;
    markLocalWrite();
    setSavingId(row.id);
    try {
      const updated = await fetchJson<LeadTimeRow>(`/api/lead-times/${row.id}/flag`, {
        method: flagged ? "DELETE" : "POST",
        body: flagged ? undefined : { reason: reason || null },
      });
      patchRow(row.id, updated);
      toast.success(
        flagged ? `${row.model} is no longer flagged` : `Asked for ${row.model} to be confirmed`
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSavingId(null);
    }
  }

  return (
    <PageContainer>
      <PageHeader
        help={<HelpButton article="vendors/lead-times" label="How lead times work" />}
        title="Lead Times"
        description="Current lead times, who set them, and when."
        actions={
          canEdit ? (
            <HeaderAction
              icon={Plus}
              label="Add item"
              shortLabel="Add"
              onClick={() => setShowAdd(true)}
            />
          ) : null
        }
      />

      {/* The toolbar and the line that explains its count, kept together: in
          the page's 24px rhythm the line read as a heading for the table. */}
      <div className="space-y-2">
        <DataToolbar
          search={{
            value: query,
            onChange: setQuery,
            placeholder: "Search items",
            label: "Search items, descriptions or notes",
          }}
          filters={
            <FilterSegments
              label="Show"
              value={needsAttention ? "attention" : "all"}
              onChange={(v) => setNeedsAttention(v === "attention")}
              options={[
                { value: "all", label: "All", count: rows.length },
                { value: "attention", label: "Needs attention", count: attentionCount },
              ]}
            />
          }
          actions={
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={shown.length === 0}
                onClick={() => exportCsv(shown, timeZone)}
              >
                <Download className="w-4 h-4 mr-2" />
                Export
              </Button>
              {canEdit && (
                <Button variant="outline" size="sm" onClick={() => setShowOptions(true)}>
                  <SettingsIcon className="w-4 h-4 mr-2" />
                  Options
                </Button>
              )}
            </>
          }
        />

        {attentionCount > 0 && (
          <p className="text-xs text-muted-foreground">
            {[
              flaggedCount > 0 && `${flaggedCount} flagged for a check`,
              staleCount > 0 && `${staleCount} older than ${LEAD_TIME_STALE_DAYS} days`,
              unsetCount > 0 && `${unsetCount} never set`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
      </div>

      {/* First load only. `useFetch` reports every refetch as loading — the
          realtime echo, an add — and the table used to blank to bars for
          each of them. */}
      {loading && !data ? (
        <TableSkeleton rows={10} columns={5} flat />
      ) : error ? (
        <p className="py-12 text-center text-sm text-destructive">{errorMessage(error)}</p>
      ) : shown.length === 0 ? (
        <EmptyState
          icon={Clock}
          help={<HelpArticleLink article="vendors/lead-times">How lead times work</HelpArticleLink>}
          title={
            needsAttention
              ? "Every lead time is current"
              : query
                ? "No items match that"
                : "No items yet"
          }
          description={
            needsAttention
              ? `Nothing is flagged, unset or older than ${LEAD_TIME_STALE_DAYS} days.`
              : query
                ? "Try a different name or description."
                : "Add the items you quote or order, with their typical lead time."
          }
        />
      ) : (
        /* Fixed widths, so the columns hold still while a search narrows the
           rows. The description rides under the item rather than taking a
           column of its own. Notes drop below `lg`, Typical and Last updated
           below `md`; on a phone a lead time that needs attention says so
           under the item, and notes open from the row menu. */
        <Table variant="flat" className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableSortHead sortKey="model" sort={sort} onSort={toggleSort}>
                Item
              </TableSortHead>
              <TableHead className="hidden w-36 md:table-cell">Typical</TableHead>
              <TableSortHead sortKey="current" sort={sort} onSort={toggleSort} className="w-40">
                Current
              </TableSortHead>
              <TableHead className="hidden w-52 lg:table-cell">Notes</TableHead>
              <TableSortHead
                sortKey="updated"
                sort={sort}
                onSort={toggleSort}
                firstDir="desc"
                className="hidden w-52 md:table-cell"
              >
                Last updated
              </TableSortHead>
              <TableHead className="w-10">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((row) => {
              const who = personName(row.updatedBy);
              const needsCheck = !!row.flaggedAt || leadTimeFreshness(row) !== "fresh";
              return (
                <TableRow key={row.id}>
                  <TableCell>
                    <p className="truncate font-mono text-xs font-medium" title={row.model}>
                      {row.model}
                    </p>
                    {row.description && (
                      <p className="truncate text-xs text-muted-foreground" title={row.description}>
                        {row.description}
                      </p>
                    )}
                    {needsCheck && (
                      <div className="mt-1 md:hidden">
                        {/* Short labels: the full ones in Last updated would
                            run into the Current column at a phone's width. */}
                        <Badge
                          variant={
                            row.flaggedAt
                              ? "warning"
                              : leadTimeFreshness(row) === "stale"
                                ? "warning"
                                : "muted"
                          }
                          className="w-fit"
                        >
                          {row.flaggedAt && <Flag className="w-3 h-3" />}
                          {row.flaggedAt
                            ? "Check asked for"
                            : leadTimeFreshness(row) === "stale"
                              ? `Older than ${LEAD_TIME_STALE_DAYS} days`
                              : "Not set yet"}
                        </Badge>
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    {canEdit ? (
                      <LeadTimePicker
                        subdued
                        label={`Typical lead time for ${row.model}`}
                        options={options}
                        value={row.typicalLeadTime}
                        disabled={savingId === row.id}
                        onChange={(v) => void save(row, { typicalLeadTime: v })}
                      />
                    ) : (
                      <span className="text-muted-foreground">{row.typicalLeadTime ?? "—"}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {canEdit ? (
                      <LeadTimePicker
                        label={`Current lead time for ${row.model}`}
                        options={options}
                        value={row.currentLeadTime}
                        disabled={savingId === row.id}
                        onChange={(v) => void save(row, { currentLeadTime: v })}
                      />
                    ) : (
                      <span className="font-medium">{row.currentLeadTime ?? "—"}</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden lg:table-cell">
                    <NoteCell row={row} canNote={canNote} onOpen={() => setNotesFor(row)} />
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <div className="flex min-w-0 flex-col items-start gap-0.5">
                      {row.flaggedAt && (
                        <Badge variant="warning" className="w-fit max-w-full">
                          <Flag className="w-3 h-3" />
                          <span className="truncate">
                            {personName(row.flaggedBy) ?? "Someone"} asked for a check
                          </span>
                        </Badge>
                      )}
                      {row.flagReason && (
                        <span className="max-w-full truncate text-2xs" title={row.flagReason}>
                          {row.flagReason}
                        </span>
                      )}
                      <FreshnessBadge row={row} />
                      {who && (
                        <span className="max-w-full truncate text-2xs text-muted-foreground">
                          {who}
                          {row.updatedAt && (
                            <>
                              {" · "}
                              <FormattedDate date={row.updatedAt} variant="date" />
                            </>
                          )}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    {savingId === row.id ? (
                      <Loader2
                        className="ml-auto w-4 h-4 animate-spin text-muted-foreground"
                        aria-label="Saving"
                      />
                    ) : (
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              aria-label={`Actions for ${row.model}`}
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </Button>
                          }
                        />
                        <DropdownMenuContent align="end">
                          {row.flaggedAt
                            ? canEdit && (
                                <DropdownMenuItem onClick={() => void setFlag(row)}>
                                  <Check className="w-3.5 h-3.5 mr-2" /> Checked, clear the flag
                                </DropdownMenuItem>
                              )
                            : canFlag && (
                                <DropdownMenuItem onClick={() => setFlagFor(row)}>
                                  <Flag className="w-3.5 h-3.5 mr-2" /> Ask for a check
                                </DropdownMenuItem>
                              )}
                          {(canNote || row.notes) && (
                            <DropdownMenuItem onClick={() => setNotesFor(row)}>
                              <StickyNote className="w-3.5 h-3.5 mr-2" />
                              {row.notes ? "Notes" : "Add note"}
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onClick={() => setHistoryFor(row)}>
                            <History className="w-3.5 h-3.5 mr-2" /> History
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <LeadTimeOptionsDialog
        open={showOptions}
        options={options}
        onClose={() => setShowOptions(false)}
        onSaved={(next) => setData((prev) => (prev ? { ...prev, options: next } : prev))}
      />
      <AddItemDialog
        open={showAdd}
        options={options}
        onOpenChange={setShowAdd}
        onAdded={() => {
          markLocalWrite();
          void refetch();
        }}
      />
      <NotesSheet
        row={notesFor ? (rows.find((r) => r.id === notesFor.id) ?? notesFor) : null}
        canNote={canNote}
        saving={savingId === notesFor?.id}
        onSave={async (note) => {
          if (!notesFor) return;
          const current = rows.find((r) => r.id === notesFor.id) ?? notesFor;
          if ((current.notes?.trim() || null) === note) return;
          await save(notesFor, { notes: note });
        }}
        onClose={() => setNotesFor(null)}
      />
      <HistorySheet row={historyFor} onClose={() => setHistoryFor(null)} />
      <FlagDialog
        row={flagFor}
        onClose={() => setFlagFor(null)}
        onFlag={(row, reason) => {
          setFlagFor(null);
          void setFlag(row, reason);
        }}
      />
    </PageContainer>
  );
}

/** Asking for a check, with room to say why — the browser's prompt box had none. */
function FlagDialog({
  row,
  onClose,
  onFlag,
}: {
  row: LeadTimeRow | null;
  onClose: () => void;
  onFlag: (row: LeadTimeRow, reason: string) => void;
}) {
  const [reason, setReason] = useState("");

  function close() {
    setReason("");
    onClose();
  }

  return (
    <Dialog open={!!row} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!row) return;
            onFlag(row, reason.trim());
            setReason("");
          }}
        >
          <DialogHeader>
            <DialogTitle>Ask for {row?.model} to be confirmed</DialogTitle>
            <DialogDescription>
              Whoever sets lead times is notified. The flag stays on the row until they clear it.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-4">
            <Label htmlFor="lead-time-flag-reason">Why (optional)</Label>
            <Input
              id="lead-time-flag-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Quoting a customer this week"
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit">
              <Flag className="w-4 h-4 mr-2" />
              Flag for a check
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddItemDialog({
  open,
  options,
  onOpenChange,
  onAdded,
}: {
  open: boolean;
  options: readonly string[];
  onOpenChange: (open: boolean) => void;
  onAdded: () => void;
}) {
  const [model, setModel] = useState("");
  const [description, setDescription] = useState("");
  const [typical, setTypical] = useState("");
  const [saving, setSaving] = useState(false);

  function close() {
    setModel("");
    setDescription("");
    setTypical("");
    onOpenChange(false);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!model.trim() || saving) return;
    setSaving(true);
    try {
      await fetchJson("/api/lead-times", {
        method: "POST",
        body: {
          model: model.trim(),
          description: description.trim() || null,
          typicalLeadTime: typical || null,
        },
      });
      toast.success(`${model.trim()} added`);
      onAdded();
      close();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Add item</DialogTitle>
            <DialogDescription>
              Anything you quote or order. Set its current lead time on the list.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="lead-time-model">Item</Label>
              <Input
                id="lead-time-model"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Part number, SKU or model"
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lead-time-description">Description</Label>
              <Input
                id="lead-time-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What it is"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lead-time-typical">Typical lead time</Label>
              <Select value={typical} onValueChange={(v) => setTypical(v ?? "")}>
                <SelectTrigger id="lead-time-typical" className="w-full">
                  <SelectValue placeholder="Not set">
                    {(v) => (v ? String(v) : "Not set")}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {options.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={!model.trim() || saving}>
              {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
              Add
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The note, in full, with room to write it.
 *
 * Read first, edit on request: this is a shared page, and a textarea that is
 * always live invites an accidental keystroke into a note three people rely
 * on.
 */
function NotesSheet({
  row,
  canNote,
  saving,
  onSave,
  onClose,
}: {
  row: LeadTimeRow | null;
  canNote: boolean;
  saving: boolean;
  onSave: (note: string | null) => Promise<void>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const editing = draft !== null;

  function close() {
    setDraft(null);
    onClose();
  }

  return (
    <Sheet open={!!row} onOpenChange={(open) => !open && close()}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{row?.model}</SheetTitle>
          <SheetDescription>
            Why this lead time is what it is — a backorder, an allocation, a special build.
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-3 px-4 pb-4">
          {editing ? (
            <>
              <Textarea
                value={draft}
                rows={8}
                autoFocus
                placeholder={
                  "One reason per line:\ncastings out to 10 weeks\ncontrol boards on allocation"
                }
                onChange={(e) => setDraft(e.target.value)}
              />
              <p className="text-2xs text-muted-foreground">
                Each line shows as its own point on the list.
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={saving}
                  onClick={async () => {
                    await onSave(draft.trim() || null);
                    setDraft(null);
                  }}
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : null}
                  Save note
                </Button>
                <Button size="sm" variant="outline" onClick={() => setDraft(null)}>
                  Cancel
                </Button>
              </div>
            </>
          ) : (
            <>
              <NoteBody note={row?.notes ?? null} />
              {canNote && (
                <Button size="sm" variant="outline" onClick={() => setDraft(row?.notes ?? "")}>
                  {row?.notes ? "Edit note" : "Write a note"}
                </Button>
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function HistorySheet({ row, onClose }: { row: LeadTimeRow | null; onClose: () => void }) {
  const { data, loading } = useFetch<{ changes: Change[] }>(
    row ? `/api/lead-times/${row.id}` : null
  );
  const changes = data?.changes ?? [];

  return (
    <Sheet open={!!row} onOpenChange={(open) => !open && onClose()}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{row?.model}</SheetTitle>
          <SheetDescription>
            Every change to the current lead time, and who made it.
          </SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-4 space-y-3">
          {loading ? (
            <Skeleton className="h-16 w-full" />
          ) : changes.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No changes recorded yet. The first time someone sets this lead time, it shows here.
            </p>
          ) : (
            changes.map((change) => (
              <div key={change.id} className="rounded-lg bg-fill p-3 text-sm">
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground line-through">
                    {change.fromLeadTime ?? "Not set"}
                  </span>
                  <span className="font-medium">{change.toLeadTime ?? "Not set"}</span>
                </div>
                <p className="text-2xs text-muted-foreground mt-1">
                  {personName(change.changedBy) ?? "Someone"} ·{" "}
                  <FormattedDate date={change.changedAt} variant="datetime" />
                </p>
                {change.note && (
                  <div className="mt-1.5">
                    <NoteBody note={change.note} />
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/**
 * The workspace's lead-time options, one per line, in the order the dropdowns
 * offer them. Taking one off leaves every row that holds it as it is.
 */
function LeadTimeOptionsDialog({
  open,
  options,
  onClose,
  onSaved,
}: {
  open: boolean;
  options: readonly string[];
  onClose: () => void;
  onSaved: (options: string[]) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const text = draft ?? options.join("\n");

  function close() {
    setDraft(null);
    onClose();
  }

  async function save(next: string[] | null) {
    setSaving(true);
    try {
      const result = await fetchJson<{ options: string[] }>("/api/lead-times/options", {
        method: "PUT",
        body: { options: next },
      });
      onSaved(result.options);
      toast.success(next ? "Lead-time options saved" : "Lead-time options reset to the defaults");
      close();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save(text.split(/\r?\n/));
          }}
        >
          <DialogHeader>
            <DialogTitle>Lead-time options</DialogTitle>
            <DialogDescription>
              What the Typical and Current dropdowns offer, one per line, in order. Removing an
              option leaves items that already use it unchanged.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-4">
            <Label htmlFor="lead-time-options">Options</Label>
            <Textarea
              id="lead-time-options"
              value={text}
              rows={12}
              autoFocus
              onChange={(e) => setDraft(e.target.value)}
            />
          </div>
          <DialogFooter className="sm:justify-between">
            <Button type="button" variant="ghost" disabled={saving} onClick={() => void save(null)}>
              Reset to defaults
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={close} disabled={saving}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving || !text.trim()}>
                {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                Save
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
