"use client";
import { HelpArticleLink } from "@/components/help/help-article-link";
import { HelpButton } from "@/components/help/help-button";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, Plus, ProjectsIcon, SettingsIcon } from "@/components/icons";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorBoundary } from "@/components/ui/error-boundary";
import { PageContainer } from "@/components/ui/page-container";
import { HeaderAction, PageHeader } from "@/components/ui/page-header";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { ToneBadge } from "@/components/projects/tone-badge";
import { useTenantUser, useWorkspaceSections } from "@/components/providers/tenant-provider";
import { useFetch } from "@/hooks/use-fetch";
import { useOpenOnQuery } from "@/hooks/use-open-on-query";
import { takeIssueParam, type IssueSeed } from "@/lib/issues";
import { usePermissions } from "@/hooks/use-permissions";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { PERMISSIONS } from "@/lib/permissions";
import {
  boardColumns,
  cardsByLine,
  fieldsBefore,
  needsApprover,
  patchProject,
  stagesOfType,
  typeOfStage,
  type BoardData,
  type BoardListEntry,
  type BoardPerson,
  type BoardProject,
} from "./board-model";
import { PROJECTS_URL, PROJECT_PARAM, PROJECT_PEOPLE_URL, projectUrl } from "./initial-requests";
import { BoardSkeleton } from "./components/board-skeleton";
import { ProjectCard } from "./components/project-card";
import { ProjectDrawer } from "./components/project-drawer";
import { ProjectFormDialog } from "./components/project-form-dialog";
import { StageMoveDialog } from "./components/stage-move-dialog";

/**
 * The project board.
 *
 * A column per product line that has a project in it, a card per project,
 * and a drawer for the card that is open. The lists the board is built from
 * arrive with the page; the cards are fetched here, from a request the page
 * already started.
 *
 * Three rules shape the code below:
 *
 *   - A change to a card shows at once and is put back if the server refuses
 *     it, one card and one field at a time. The board may have refreshed in
 *     between, and a whole-list snapshot would undo that refresh.
 *   - There are no live updates in v1. The board refetches when its tab
 *     becomes visible again, and after its own changes.
 *   - The open card lives in the URL (`?project=<id>`), written with
 *     `history.replaceState` so opening a card does not re-render the page on
 *     the server. A notification about a card links straight to it.
 */
export function ProjectsView({
  lines,
  types,
  stages,
  initialProjectId,
  hasProjects = true,
}: {
  lines: BoardListEntry[];
  /** Every project type, archived ones included: a card's history may name one. */
  types: BoardListEntry[];
  /** Every stage, archived ones included, for naming a card's history. */
  stages: BoardListEntry[];
  initialProjectId: string | null;
  /**
   * Whether the page found any live card. With none, the board shows its
   * empty state while the cards' request is out rather than placeholders.
   */
  hasProjects?: boolean;
}) {
  const me = useTenantUser();
  const { can } = usePermissions();
  const canEdit = can(PERMISSIONS.PROJECT_EDIT);
  const canConfigure = can(PERMISSIONS.PROJECT_CONFIGURE);

  const { data, loading, error, refetch, setData } = useFetch<BoardData>(PROJECTS_URL);
  const { data: pickable } = useFetch<{ people: BoardPerson[] }>(PROJECT_PEOPLE_URL);

  const [openId, setOpenId] = useState<string | null>(initialProjectId);
  const [form, setForm] = useState<{ project: BoardProject | null; lineId?: string } | null>(null);
  // `/projects?new=1` opens New project; with `&issue=<id>`, from "Start a
  // project" on an issue, the form is filled in from that issue.
  const [fromIssueId, setFromIssueId] = useState<string | null>(null);
  useOpenOnQuery("new", () => {
    const issueId = takeIssueParam();
    if (issueId) setFromIssueId(issueId);
    else setForm({ project: null });
  });
  const { data: fromIssue, error: fromIssueError } = useFetch<IssueSeed>(
    fromIssueId ? `/api/issues/${fromIssueId}` : null
  );
  useEffect(() => {
    if (fromIssueError) toast.error(errorMessage(fromIssueError));
  }, [fromIssueError]);
  // How many issues each card answers, in one call, where the workspace uses Issues.
  const sections = useWorkspaceSections();
  const { data: issueCounts } = useFetch<{ projects: Record<string, number> }>(
    sections.issues ? "/api/issues/link-counts" : null
  );
  // A move waiting on its dialog: to one stage, or to another type, whose
  // stage the dialog asks for.
  const [stageMove, setStageMove] = useState<{
    project: BoardProject;
    stageId?: string;
    typeId?: string;
  } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  // Read once: "updated 3 days ago" does not need to tick.
  const [now] = useState(() => new Date());

  const liveStages = useMemo(() => stages.filter((stage) => !stage.archivedAt), [stages]);
  const liveTypes = useMemo(() => types.filter((type) => !type.archivedAt), [types]);
  const people = useMemo(() => pickable?.people ?? [], [pickable]);
  // Names for display: the board's list knows people who have since been
  // deactivated; the picker's list knows people not yet on any card.
  const names = useMemo(() => [...(data?.people ?? []), ...people], [data, people]);
  const columns = useMemo(
    () => cardsByLine(data?.projects ?? [], lines, liveStages, liveTypes),
    [data, lines, liveStages, liveTypes]
  );
  const shownLines = useMemo(() => boardColumns(lines, columns), [lines, columns]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void refetch();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refetch]);

  const open = useCallback((id: string | null) => {
    setOpenId(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set(PROJECT_PARAM, id);
    else url.searchParams.delete(PROJECT_PARAM);
    window.history.replaceState(window.history.state, "", url);
  }, []);

  const patch = useCallback(
    (id: string, changes: Partial<BoardProject>) =>
      setData((prev) => prev && { ...prev, projects: patchProject(prev.projects, id, changes) }),
    [setData]
  );

  /**
   * Show a change, send it, and put back only what was touched if it is
   * refused. The server's row replaces the guess on success.
   */
  async function change(
    project: BoardProject,
    optimistic: Partial<BoardProject>,
    send: () => Promise<Partial<BoardProject>>
  ) {
    const before = fieldsBefore(project, optimistic);
    patch(project.id, optimistic);
    try {
      patch(project.id, await send());
      setRefreshKey((key) => key + 1);
    } catch (err) {
      patch(project.id, before);
      toast.error(errorMessage(err));
    }
  }

  const moveLine = (project: BoardProject, productLineId: string) =>
    change(project, { productLineId }, () =>
      fetchJson<Partial<BoardProject>>(projectUrl(project.id), {
        method: "PATCH",
        body: { productLineId },
      })
    );

  function moveStage(project: BoardProject, stageId: string, approvedById: string | null) {
    // A finished card owes no update, so it cannot be overdue.
    const finished = liveStages.find((stage) => stage.id === stageId)?.isDone === true;
    void change(project, { stageId, ...(finished ? { updateOverdue: false } : {}) }, () =>
      fetchJson<Partial<BoardProject>>(`${projectUrl(project.id)}/stage`, {
        method: "POST",
        body: approvedById ? { stageId, approvedById } : { stageId },
      })
    );
  }

  /**
   * A move to another stage. Where the stage's type asks for an approver the
   * dialog opens to get one; where it does not, there is nothing to ask and
   * the card just moves.
   */
  function requestStageMove(project: BoardProject, stageId: string) {
    if (needsApprover(typeOfStage(stageId, liveStages, liveTypes))) {
      setStageMove({ project, stageId });
    } else {
      moveStage(project, stageId, null);
    }
  }

  function confirmStageMove(stageId: string, approvedById: string | null) {
    if (!stageMove) return;
    const { project } = stageMove;
    setStageMove(null);
    moveStage(project, stageId, approvedById);
  }

  // What the pending move's dialog offers: the one stage asked for, or every
  // stage of the type being changed to.
  const moveToType = liveTypes.find((type) => type.id === stageMove?.typeId);
  const moveOptions = !stageMove
    ? []
    : moveToType
      ? stagesOfType(liveStages, moveToType.id)
      : liveStages.filter((stage) => stage.id === stageMove.stageId);

  function saved(project: BoardProject) {
    // Started from an issue there is no `form`: that is a new card too.
    const creating = form ? form.project === null : true;
    setForm(null);
    setFromIssueId(null);
    if (creating) {
      setData((prev) => prev && { ...prev, projects: [...prev.projects, project] });
    } else {
      patch(project.id, project);
      setRefreshKey((key) => key + 1);
    }
  }

  const openProject = data?.projects.find((project) => project.id === openId);
  const canCreate = canEdit && lines.length > 0 && liveStages.length > 0;
  // An empty board offers New project in its middle, so the header leaves
  // its copy out (see EmptyState). The page knows from the server whether
  // there are any before the board loads, so the header never changes shape
  // when it lands.
  const boardEmpty = data ? !error && shownLines.length === 0 : !hasProjects;
  // Sent here from an issue to start a project, on a board that cannot take
  // one yet. Without this the person lands on an empty board and the form
  // they came for never opens, with nothing to say why.
  const cannotStartFromIssue = fromIssueId !== null && !loading && !!data && !canCreate;
  useEffect(() => {
    if (!cannotStartFromIssue) return;
    toast.error(
      "A project cannot be started yet: the board needs a product line and a stage first. Set them up, then start it from the issue again."
    );
  }, [cannotStartFromIssue]);

  return (
    <PageContainer>
      <PageHeader
        help={<HelpButton article="projects/the-board" label="How the project board works" />}
        title="Projects"
        description="Engineering projects by product line."
        actions={
          <>
            {canConfigure && (
              <HeaderAction
                variant="outline"
                icon={SettingsIcon}
                label="Board setup"
                nativeButton={false}
                render={<Link href="/admin/projects" />}
              />
            )}
            {canCreate && !boardEmpty && (
              <HeaderAction
                icon={Plus}
                label="New project"
                shortLabel="New"
                onClick={() => setForm({ project: null })}
              />
            )}
          </>
        }
      />

      {lines.length === 0 ? (
        <EmptyState
          icon={ProjectsIcon}
          title="The board has no columns yet"
          help={
            <HelpArticleLink article="projects/board-setup">
              How to set up the board
            </HelpArticleLink>
          }
          description={
            canConfigure
              ? "Add a product line for each product family, and the board will have a column for each."
              : "Ask a workspace administrator to add the product lines."
          }
          action={
            canConfigure ? (
              <Link href="/admin/projects" className={buttonVariants({ size: "sm" })}>
                Add product lines
              </Link>
            ) : undefined
          }
        />
      ) : error && !data ? (
        <EmptyState
          icon={AlertTriangle}
          title="The projects could not be loaded"
          description={errorMessage(error)}
          action={
            <Button size="sm" onClick={() => void refetch()}>
              Try again
            </Button>
          }
        />
      ) : loading && !data && hasProjects ? (
        <BoardSkeleton />
      ) : shownLines.length === 0 ? (
        <EmptyState
          icon={ProjectsIcon}
          title="No projects yet"
          help={
            <HelpArticleLink article="projects/the-board">
              How the project board works
            </HelpArticleLink>
          }
          description={
            canCreate
              ? "Add the first one. Each product line gets a column once it has a project in it."
              : "Nothing is being tracked on the board yet."
          }
          action={
            canCreate ? (
              <Button size="sm" onClick={() => setForm({ project: null })}>
                <Plus />
                New project
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="flex gap-4 overflow-x-auto pb-2">
          {shownLines.map((line) => {
            const cards = columns.get(line.id) ?? [];
            return (
              <section
                key={line.id}
                aria-label={line.name}
                // Columns share the width there is, and scroll sideways only
                // once there are more than fit at their narrowest.
                className="flex max-w-md min-w-64 flex-1 flex-col gap-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex min-w-0 items-center gap-2">
                    <ToneBadge tone={line.tone}>{line.name}</ToneBadge>
                    <span className="text-xs text-muted-foreground">{cards.length}</span>
                  </h2>
                  {canCreate && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => setForm({ project: null, lineId: line.id })}
                      aria-label={`New project in ${line.name}`}
                    >
                      <Plus />
                    </Button>
                  )}
                </div>
                {cards.map((project) => (
                  <ProjectCard
                    key={project.id}
                    project={project}
                    lines={lines}
                    types={liveTypes}
                    stages={liveStages}
                    people={names}
                    now={now}
                    canEdit={canEdit}
                    onOpen={() => open(project.id)}
                    onMoveLine={(lineId) => void moveLine(project, lineId)}
                    onMoveStage={(stageId) => requestStageMove(project, stageId)}
                    onChangeType={(typeId) => setStageMove({ project, typeId })}
                    issueCount={issueCounts?.projects?.[project.id] ?? 0}
                  />
                ))}
              </section>
            );
          })}
        </div>
      )}

      <Sheet open={openId !== null} onOpenChange={(isOpen) => !isOpen && open(null)}>
        <SheetContent className="flex flex-col overflow-hidden data-[side=right]:sm:max-w-xl">
          {openId && (
            // One crash in the drawer should not blank the board behind it.
            <ErrorBoundary>
              <ProjectDrawer
                key={openId}
                projectId={openId}
                boardProject={openProject}
                lines={lines}
                types={types}
                stages={stages}
                names={names}
                now={now}
                canEdit={canEdit}
                refreshKey={refreshKey}
                onChanged={(changes) => patch(openId, changes)}
                onEdit={(project) => setForm({ project })}
                onMoveStage={requestStageMove}
                onChangeType={(project, typeId) => setStageMove({ project, typeId })}
                onArchived={() => {
                  setData(
                    (prev) =>
                      prev && {
                        ...prev,
                        projects: prev.projects.filter((project) => project.id !== openId),
                      }
                  );
                  open(null);
                }}
                onRestored={() => void refetch()}
              />
            </ErrorBoundary>
          )}
        </SheetContent>
      </Sheet>

      {(form || (fromIssueId && fromIssue && canCreate)) && (
        <ProjectFormDialog
          project={form?.project ?? null}
          fromIssue={form ? null : fromIssue}
          lines={lines}
          types={liveTypes}
          stages={liveStages}
          people={people}
          names={names}
          defaultLineId={form?.lineId}
          meId={me.id}
          onClose={() => {
            setForm(null);
            setFromIssueId(null);
          }}
          onSaved={saved}
        />
      )}

      {stageMove && (
        <StageMoveDialog
          project={stageMove.project}
          from={stages.find((stage) => stage.id === stageMove.project.stageId)}
          options={moveOptions}
          toType={moveToType}
          approver={needsApprover(
            moveToType ?? typeOfStage(stageMove.stageId, liveStages, liveTypes)
          )}
          people={people}
          onClose={() => setStageMove(null)}
          onConfirm={confirmStageMove}
        />
      )}
    </PageContainer>
  );
}
