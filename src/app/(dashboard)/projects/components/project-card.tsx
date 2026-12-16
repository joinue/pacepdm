"use client";

import { CalendarDays, Check, MoreHorizontal, PauseCircle } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ToneBadge } from "@/components/projects/tone-badge";
import { cn } from "@/lib/utils";
import {
  dateMoved,
  formatDay,
  pausedNote,
  stagesOfType,
  updatedLabel,
  type BoardListEntry,
  type BoardPerson,
  type BoardProject,
} from "../board-model";
import { HealthBadge } from "./health-badge";
import { PeopleAvatars } from "./people-avatars";

/**
 * One project on the board.
 *
 * Shows what the owner asked every card to show at a glance: name, stage,
 * health, target date (and the date it started with, if it moved), who is on
 * it, and how long since its weekly update. Everything else is in the drawer,
 * which the whole card opens.
 *
 * Moving is a menu, not a drag: v1 has no manual order, so a card only ever
 * moves to another product line, another stage of its type, or another type.
 * The type is named on the card only where there is more than one to tell
 * apart.
 */
export function ProjectCard({
  project,
  lines,
  types,
  stages,
  people,
  now,
  canEdit,
  onOpen,
  onMoveLine,
  onMoveStage,
  onChangeType,
  issueCount = 0,
}: {
  project: BoardProject;
  /** How many reported issues this project answers. Shown when there are any. */
  issueCount?: number;
  /** Live product lines, project types and stages: what the card can move to. */
  lines: readonly BoardListEntry[];
  types: readonly BoardListEntry[];
  stages: readonly BoardListEntry[];
  people: readonly BoardPerson[];
  now: Date;
  canEdit: boolean;
  onOpen: () => void;
  onMoveLine: (lineId: string) => void;
  onMoveStage: (stageId: string) => void;
  onChangeType: (typeId: string) => void;
}) {
  const stage = stages.find((entry) => entry.id === project.stageId);
  const finished = stage?.isDone === true;
  const type = types.find((entry) => entry.id === stage?.projectTypeId);
  // A card whose stage has no type the board knows can still go anywhere.
  const ownStages = type ? stagesOfType(stages, type.id) : stages;
  // Only a type with a stage in it can take a card.
  const otherTypes = types.filter(
    (entry) => entry.id !== type?.id && stagesOfType(stages, entry.id).length > 0
  );
  // A finished card owes no updates, so nobody is reminded about it anyway.
  const paused = finished ? null : pausedNote(project, people, now);

  return (
    <Card size="sm" className="relative transition-shadow hover:shadow-md">
      <CardContent className="space-y-2">
        <div className="flex items-start gap-2">
          {/* The name is the card's one real control; its ::after stretches
              over the whole card so anywhere on it opens the drawer. */}
          <button
            type="button"
            onClick={onOpen}
            className="min-w-0 flex-1 cursor-pointer text-left text-sm leading-snug font-medium outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring"
          >
            {project.name}
          </button>
          {canEdit && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="ghost" size="icon-xs" className="relative z-10 -mr-1">
                    <MoreHorizontal />
                    <span className="sr-only">Move {project.name} to…</span>
                  </Button>
                }
              />
              <DropdownMenuContent align="end">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Move to product line</DropdownMenuLabel>
                  {lines.map((line) => (
                    <DropdownMenuItem
                      key={line.id}
                      disabled={line.id === project.productLineId}
                      onClick={() => onMoveLine(line.id)}
                    >
                      {line.name}
                      {line.id === project.productLineId && <Check className="ml-auto" />}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Move to stage</DropdownMenuLabel>
                  {ownStages.map((entry) => (
                    <DropdownMenuItem
                      key={entry.id}
                      disabled={entry.id === project.stageId}
                      onClick={() => onMoveStage(entry.id)}
                    >
                      {entry.name}
                      {entry.id === project.stageId && <Check className="ml-auto" />}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
                {type && otherTypes.length > 0 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>Change type</DropdownMenuLabel>
                      {otherTypes.map((entry) => (
                        <DropdownMenuItem key={entry.id} onClick={() => onChangeType(entry.id)}>
                          {entry.name}…
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuGroup>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {/* The kind of work, in words: only where there is more than one kind
            to tell apart, and quieter than the stage and health beside it. */}
        {type && types.length > 1 && <p className="text-xs text-muted-foreground">{type.name}</p>}

        <div className="flex flex-wrap items-center gap-1.5">
          <ToneBadge tone={stage?.tone}>{stage?.name ?? "No stage"}</ToneBadge>
          <HealthBadge health={project.health} />
          {project.sourcing === "SOURCED" && <Badge variant="outline">Sourced</Badge>}
          {project.isAccessory && <Badge variant="outline">Accessory</Badge>}
        </div>

        <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
          <CalendarDays className="size-3.5 shrink-0" aria-hidden="true" />
          <span>Target {formatDay(project.targetDate, now)}</span>
          {dateMoved(project) && <span>(was {formatDay(project.baselineTargetDate, now)})</span>}
        </p>

        {paused && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <PauseCircle className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{paused}</span>
          </p>
        )}

        {project.customerName && (
          <p className="text-xs wrap-break-word text-muted-foreground">{project.customerName}</p>
        )}

        {issueCount > 0 && (
          // Why the work exists: someone reported a problem and this answers it.
          <p className="text-xs font-medium text-muted-foreground">
            From {issueCount} {issueCount === 1 ? "issue" : "issues"}
          </p>
        )}

        <div className="flex items-center justify-between gap-2">
          <PeopleAvatars leadId={project.leadId} memberIds={project.memberIds} people={people} />
          {!finished && (
            <span
              className={cn(
                "text-right text-2xs",
                project.updateOverdue ? "font-medium text-warning" : "text-muted-foreground"
              )}
            >
              {project.updateOverdue && <span className="block">Update overdue</span>}
              {updatedLabel(project.lastUpdateAt, now)}
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
