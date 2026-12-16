"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import Link from "next/link";
import { Archive, Pencil, RotateCcw, UpdatesIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FormattedDate } from "@/components/ui/formatted-date";
import { SectionLabel } from "@/components/ui/section-label";
import { LinkedIssues } from "@/components/issues/linked-issues";
import { Skeleton } from "@/components/ui/skeleton";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ToneBadge } from "@/components/projects/tone-badge";
import { useFetch } from "@/hooks/use-fetch";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { updatesAboutProjectHref } from "@/lib/change-log";
import { healthLabel } from "@/lib/projects";
import {
  dateMoved,
  formatDay,
  nameIn,
  pausedNote,
  stagesOfType,
  type BoardListEntry,
  type BoardPerson,
  type BoardProject,
} from "../board-model";
import { projectUrl } from "../initial-requests";
import { HealthBadge } from "./health-badge";
import { UpdateForm, type ProjectUpdate } from "./update-form";
import { UpdateEntry } from "./update-entry";

interface ProjectChange {
  id: string;
  kind: "TARGET_DATE" | "HEALTH" | "STAGE";
  fromValue: string | null;
  toValue: string | null;
  reason: string | null;
  approvedById: string | null;
  changedById: string | null;
  createdAt: string;
}

interface DrawerData {
  project: Omit<BoardProject, "updateOverdue">;
  updates: ProjectUpdate[];
  changes: ProjectChange[];
  people: BoardPerson[];
}

/**
 * Everything about one card: its facts, this week's update, the updates
 * before it, and the history of its dates, health and stages.
 *
 * The card on the board is the live copy (it carries changes the server has
 * not confirmed yet), so the drawer draws the card from there when it can and
 * uses its own request for what the board does not hold: updates and history.
 * A deep link to an archived card has no board copy, and falls back to the
 * request alone.
 */
export function ProjectDrawer({
  projectId,
  boardProject,
  lines,
  types,
  stages,
  names,
  now,
  canEdit,
  refreshKey,
  onChanged,
  onEdit,
  onMoveStage,
  onChangeType,
  onArchived,
  onRestored,
}: {
  projectId: string;
  boardProject: BoardProject | undefined;
  lines: readonly BoardListEntry[];
  /** Every project type and stage, archived ones too: history names ones that are gone. */
  types: readonly BoardListEntry[];
  stages: readonly BoardListEntry[];
  names: readonly BoardPerson[];
  now: Date;
  canEdit: boolean;
  /** Bumped by the board after a change made outside the drawer, to reload history. */
  refreshKey: number;
  onChanged: (patch: Partial<BoardProject>) => void;
  onEdit: (project: BoardProject) => void;
  onMoveStage: (project: BoardProject, stageId: string) => void;
  onChangeType: (project: BoardProject, typeId: string) => void;
  onArchived: () => void;
  onRestored: () => void;
}) {
  const { data, loading, error, refetch, setData } = useFetch<DrawerData>(projectUrl(projectId));
  const [confirmArchive, setConfirmArchive] = useState(false);

  // A change made outside the drawer (an edit, a stage move) reloads its
  // history. The first render is not a change.
  const seenKey = useRef(refreshKey);
  useEffect(() => {
    if (seenKey.current === refreshKey) return;
    seenKey.current = refreshKey;
    void refetch();
  }, [refreshKey, refetch]);

  // The hook keeps the last card's data until the next one arrives.
  const fresh = data?.project.id === projectId ? data : null;
  const project: BoardProject | null =
    boardProject ?? (fresh ? { ...fresh.project, updateOverdue: false } : null);

  if (!project) {
    return (
      <>
        <SheetHeader>
          <SheetTitle>{error ? "This project could not be opened" : "Loading…"}</SheetTitle>
          <SheetDescription>{error ? errorMessage(error) : "One moment."}</SheetDescription>
        </SheetHeader>
        {loading && (
          <div className="space-y-3 px-4">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        )}
      </>
    );
  }

  const everyone = [...(fresh?.people ?? []), ...names];
  const leadPaused = pausedNote(project, everyone, now);
  const who = (id: string | null | undefined) => nameIn(everyone, id);
  const typeOf = (stageId: string | null) => {
    const typeId = stages.find((entry) => entry.id === stageId)?.projectTypeId;
    return types.find((entry) => entry.id === typeId);
  };
  /** A stage by name, with its type when the move it is part of changed type. */
  const stageName = (id: string | null, other: string | null) => {
    const name = stages.find((entry) => entry.id === id)?.name ?? "a stage since removed";
    const type = typeOf(id);
    return type && type.id !== typeOf(other)?.id ? `${name} (${type.name})` : name;
  };
  const stage = stages.find((entry) => entry.id === project.stageId);
  const type = typeOf(project.stageId);
  const line = lines.find((entry) => entry.id === project.productLineId);
  const archived = project.archivedAt !== null;
  const liveStages = stages.filter((entry) => !entry.archivedAt);
  const liveTypes = types.filter((entry) => !entry.archivedAt);
  // The stages this project can move to without changing type, and the types
  // it could change to: only one with a stage in it can take a project.
  const ownStages = type ? stagesOfType(liveStages, type.id) : liveStages;
  const otherTypes = liveTypes.filter(
    (entry) => entry.id !== type?.id && stagesOfType(liveStages, entry.id).length > 0
  );

  async function archive() {
    try {
      await fetchJson(projectUrl(projectId), { method: "DELETE" });
      toast.success(`${project?.name} archived`);
      onArchived();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setConfirmArchive(false);
    }
  }

  async function restore() {
    try {
      await fetchJson(projectUrl(projectId), { method: "PATCH", body: { archived: false } });
      toast.success(`${project?.name} is back on the board`);
      onRestored();
      void refetch();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  // What the rest of the company has been told about this project: the
  // Updates feed, narrowed to the posts that name it. For anyone who can open
  // the card, archived or not.
  const updatesLink = (
    <Link
      href={updatesAboutProjectHref(project.id)}
      className={buttonVariants({ variant: "ghost", size: "sm" })}
    >
      <UpdatesIcon />
      Updates
    </Link>
  );

  const fact = (label: string, value: React.ReactNode) => (
    <div className="space-y-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{value}</dd>
    </div>
  );

  return (
    <>
      <SheetHeader className="pr-12">
        <SheetTitle>{project.name}</SheetTitle>
        <SheetDescription>{line?.name ?? "No product line"}</SheetDescription>
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {type && liveTypes.length > 1 && <ToneBadge tone={type.tone}>{type.name}</ToneBadge>}
          <ToneBadge tone={stage?.tone}>{stage?.name ?? "No stage"}</ToneBadge>
          <HealthBadge health={project.health} />
          {project.sourcing === "SOURCED" && <Badge variant="outline">Sourced</Badge>}
          {project.sourcing === "BUILT" && <Badge variant="outline">Built</Badge>}
          {project.isAccessory && <Badge variant="outline">Accessory</Badge>}
          {archived && <Badge variant="muted">Archived</Badge>}
        </div>
        {canEdit && !archived && (
          <div className="flex flex-wrap items-center gap-2 pt-2">
            <Button size="sm" variant="outline" onClick={() => onEdit(project)}>
              <Pencil />
              Edit
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button size="sm" variant="outline">
                    Move to stage…
                  </Button>
                }
              />
              <DropdownMenuContent align="start">
                {ownStages.map((entry) => (
                  <DropdownMenuItem
                    key={entry.id}
                    disabled={entry.id === project.stageId}
                    onClick={() => onMoveStage(project, entry.id)}
                  >
                    {entry.name}
                  </DropdownMenuItem>
                ))}
                {type && otherTypes.length > 0 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>Change type</DropdownMenuLabel>
                      {otherTypes.map((entry) => (
                        <DropdownMenuItem
                          key={entry.id}
                          onClick={() => onChangeType(project, entry.id)}
                        >
                          {entry.name}…
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuGroup>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button size="sm" variant="ghost" onClick={() => setConfirmArchive(true)}>
              <Archive />
              Archive
            </Button>
            {updatesLink}
          </div>
        )}
        {canEdit && archived && (
          <div className="flex flex-wrap items-center gap-2 pt-2">
            <Button size="sm" variant="outline" onClick={restore}>
              <RotateCcw />
              Restore to the board
            </Button>
            {updatesLink}
          </div>
        )}
        {!canEdit && <div className="pt-2">{updatesLink}</div>}
      </SheetHeader>

      <div className="flex-1 space-y-6 overflow-y-auto px-4 pb-6">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          {fact(
            "Target date",
            <>
              {formatDay(project.targetDate, now)}
              {dateMoved(project) && (
                <span className="text-muted-foreground">
                  {" "}
                  (was {formatDay(project.baselineTargetDate, now)})
                </span>
              )}
            </>
          )}
          {fact(
            "Lead",
            project.leadId ? (
              <>
                {who(project.leadId)}
                {leadPaused && (
                  <span className="block text-xs text-muted-foreground">{leadPaused}</span>
                )}
              </>
            ) : (
              "No lead"
            )
          )}
          {fact(
            "Contributors",
            project.memberIds.length > 0
              ? project.memberIds.map((id) => who(id)).join(", ")
              : "None"
          )}
          {project.customerName && fact("Customer", project.customerName)}
        </dl>

        {project.description && (
          <p className="text-sm whitespace-pre-line text-muted-foreground">{project.description}</p>
        )}

        {stage?.exitCriteria && (
          <div className="space-y-1 rounded-lg bg-fill p-3">
            <p className="text-xs font-medium">To leave {stage.name}</p>
            <p className="text-xs whitespace-pre-line text-muted-foreground">
              {stage.exitCriteria}
            </p>
          </div>
        )}

        {canEdit && !archived && stage?.isDone !== true && (
          <section className="space-y-3">
            <SectionLabel
              as="h3"
              trailing={
                project.updateOverdue ? (
                  <span className="text-xs font-medium text-warning">Update overdue</span>
                ) : undefined
              }
            >
              This week&rsquo;s update
            </SectionLabel>
            <UpdateForm
              key={`${project.id}:${project.health}:${project.targetDate}`}
              project={project}
              onPosted={(result) => {
                onChanged({ ...result.project, updateOverdue: false });
                void refetch();
              }}
            />
          </section>
        )}

        <LinkedIssues url={`/api/issues?project=${project.id}`} className="space-y-3" />

        <section className="space-y-3">
          <SectionLabel as="h3">Updates</SectionLabel>
          {!fresh && loading && <Skeleton className="h-20 w-full" />}
          {fresh && fresh.updates.length === 0 && (
            <EmptyState
              title="No updates yet"
              description="The first one is due on the workspace's weekly deadline."
            />
          )}
          {fresh?.updates.map((update) => (
            <UpdateEntry
              key={update.id}
              update={update}
              authorName={who(update.authorId)}
              canEdit={canEdit}
              onCorrected={(corrected) =>
                setData((prev) =>
                  prev
                    ? {
                        ...prev,
                        updates: prev.updates.map((entry) =>
                          entry.id === corrected.id ? corrected : entry
                        ),
                      }
                    : prev
                )
              }
            />
          ))}
        </section>

        <section className="space-y-3">
          <SectionLabel as="h3">History</SectionLabel>
          {fresh && fresh.changes.length === 0 && (
            <p className="text-xs text-muted-foreground">
              No changes to its date, health or stage yet.
            </p>
          )}
          <ul className="space-y-2">
            {fresh?.changes.map((change) => (
              <li key={change.id} className="text-sm">
                {change.kind === "TARGET_DATE" && (
                  <>
                    Target date moved from {formatDay(change.fromValue ?? "", now)} to{" "}
                    {formatDay(change.toValue ?? "", now)}
                    {change.reason && <>: &ldquo;{change.reason}&rdquo;</>}
                  </>
                )}
                {change.kind === "HEALTH" && (
                  <>
                    Health went from {healthLabel(change.fromValue ?? "")} to{" "}
                    {healthLabel(change.toValue ?? "")}
                  </>
                )}
                {change.kind === "STAGE" && (
                  <>
                    Moved from {stageName(change.fromValue, change.toValue)} to{" "}
                    {stageName(change.toValue, change.fromValue)}
                    {/* A type that asks for no approver records none. */}
                    {change.approvedById && <>, approved by {who(change.approvedById)}</>}
                  </>
                )}
                <span className="block text-xs text-muted-foreground">
                  {who(change.changedById)} · <FormattedDate date={change.createdAt} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <AlertDialog open={confirmArchive} onOpenChange={setConfirmArchive}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {project.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              It leaves the board and stops needing a weekly update. Its updates and history are
              kept, and it can be restored from a link to it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={archive}>Archive</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
