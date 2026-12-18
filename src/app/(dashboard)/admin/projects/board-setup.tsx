"use client";
import { HelpButton } from "@/components/help/help-button";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Archive, ArrowDown, ArrowUp, Pencil, Plus, ProjectsIcon } from "@/components/icons";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { SectionLabel } from "@/components/ui/section-label";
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
import { ToneBadge } from "@/components/projects/tone-badge";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { customColourOf, type ReportingFormState } from "@/lib/projects";
import type { BoardListItem } from "@/lib/project-store";
import { ListItemDialog, type ListItemValues } from "./list-item-dialog";
import { ReportingSettings } from "./reporting-settings";

/**
 * What the project board is built from: its product lines, its project
 * types and each type's stages, and below them its weekly reporting.
 *
 * The three lists are edited the same way (named, coloured, ordered, and
 * archived rather than deleted), so they share one hook and one set of
 * dialogs. Stages sit inside the type they belong to, because that is the
 * only place a stage means anything: a manual's "Review" is not a product's.
 *
 * The page uses the full width of the shell, with product lines beside the
 * types, and a row is one line unless it has exit criteria to show. Nothing
 * is cut short to fit: a long name or a long criterion wraps. Rows are told
 * apart by spacing and a tone under the pointer, not by rules between them
 * (docs/decisions/ios-design.md); a type's stages are set in from its name.
 *
 * Nothing here is specific to one company. A workspace types in its own
 * product lines and types; it starts with one type and the five stages
 * every workspace is given.
 */

interface ListConfig {
  kind: "line" | "type" | "stage";
  endpoint: string;
  /** The key the list comes back under from a GET. */
  listKey: "lines" | "types" | "stages";
  noun: string;
  /** What the archive prompt says happens, after "Archive X?". */
  archiveNote: string;
  /** A stage list is one type's: sent with a new stage, and what a reload is cut down to. */
  projectTypeId?: string;
}

const LINES: ListConfig = {
  kind: "line",
  endpoint: "/api/product-lines",
  listKey: "lines",
  noun: "product line",
  archiveNote:
    "It leaves the board and can no longer be chosen. Projects that were in it keep their history. A product line that still has live projects in it cannot be archived until they are moved.",
};

const TYPES: ListConfig = {
  kind: "type",
  endpoint: "/api/project-types",
  listKey: "types",
  noun: "project type",
  archiveNote:
    "It and its stages can no longer be chosen. Projects that were of this type keep their history. A type that still has live projects cannot be archived until they are moved to another type.",
};

const stagesOf = (type: BoardListItem): ListConfig => ({
  kind: "stage",
  endpoint: "/api/project-stages",
  listKey: "stages",
  noun: "stage",
  archiveNote:
    "It can no longer be chosen. Projects that were in it keep their history. A stage that still has live projects in it cannot be archived until they are moved.",
  projectTypeId: type.id,
});

/**
 * One editable list: its rows as the page shows them, and the four things
 * that can be done to it. Changes show at once; a refused one says why.
 */
function useBoardList(config: ListConfig, initial: BoardListItem[]) {
  const [items, setItems] = useState(initial);
  const [editing, setEditing] = useState<BoardListItem | "new" | null>(null);
  const [archiving, setArchiving] = useState<BoardListItem | null>(null);
  const [busy, setBusy] = useState(false);

  /** The list as the server has it, for when a local guess turned out wrong. */
  async function reload() {
    try {
      const data = await fetchJson<Record<string, BoardListItem[]>>(config.endpoint);
      const all = data[config.listKey] ?? [];
      setItems(
        config.projectTypeId
          ? all.filter((item) => item.projectTypeId === config.projectTypeId)
          : all
      );
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function save(values: ListItemValues) {
    const target = editing;
    if (!target) return;
    if (target === "new") {
      const created = await fetchJson<BoardListItem>(config.endpoint, {
        method: "POST",
        body: config.projectTypeId ? { ...values, projectTypeId: config.projectTypeId } : values,
      });
      setItems((prev) => [...prev, created]);
      toast.success(`${created.name} added`);
    } else {
      // Saving with nothing changed is just closing the dialog.
      // A custom colour is written lowercase; compare the stored one the same way.
      const current: Record<string, unknown> = {
        ...(target as unknown as Record<string, unknown>),
        tone: customColourOf(target.tone) ?? target.tone,
      };
      if (
        Object.entries(values).every(([key, value]) => (current[key] ?? null) === (value ?? null))
      ) {
        setEditing(null);
        return;
      }
      const updated = await fetchJson<BoardListItem>(`${config.endpoint}/${target.id}`, {
        method: "PATCH",
        body: values,
      });
      setItems((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      toast.success(`${updated.name} saved`);
    }
    setEditing(null);
  }

  /**
   * Move one row up or down. The order is shown at once and then written as
   * a position per row that moved; if any write fails the list is read back,
   * because a half-written order is not something to guess at.
   */
  async function move(index: number, by: -1 | 1) {
    const to = index + by;
    if (to < 0 || to >= items.length || busy) return;
    const next = [...items];
    [next[index], next[to]] = [next[to], next[index]];
    const moved = next
      .map((item, position) => ({ item, position }))
      .filter(({ item, position }) => item.sortOrder !== position);

    setItems(next.map((item, position) => ({ ...item, sortOrder: position })));
    setBusy(true);
    try {
      for (const { item, position } of moved) {
        await fetchJson(`${config.endpoint}/${item.id}`, {
          method: "PATCH",
          body: { sortOrder: position },
        });
      }
    } catch (err) {
      toast.error(errorMessage(err));
      await reload();
    } finally {
      setBusy(false);
    }
  }

  async function archive() {
    const target = archiving;
    if (!target) return;
    try {
      await fetchJson(`${config.endpoint}/${target.id}`, { method: "DELETE" });
      setItems((prev) => prev.filter((item) => item.id !== target.id));
      toast.success(`${target.name} archived`);
    } catch (err) {
      // Usually "3 projects are still in Cutting. Move them first."
      toast.error(errorMessage(err));
    } finally {
      setArchiving(null);
    }
  }

  return { config, items, editing, setEditing, archiving, setArchiving, busy, save, move, archive };
}

type BoardListState = ReturnType<typeof useBoardList>;

export function BoardSetup({
  lines,
  types,
  stages,
  reporting,
  people,
  canSetTimezone = false,
}: {
  lines: BoardListItem[];
  types: BoardListItem[];
  stages: BoardListItem[];
  reporting: ReportingFormState;
  /** People who can see the board: the only ones a reporting list can name. */
  people: Array<{ id: string; fullName: string | null }>;
  /** Whether the reporting timezone can be changed here (Admin → Settings permission). */
  canSetTimezone?: boolean;
}) {
  return (
    <PageContainer>
      <PageHeader
        help={<HelpButton article="projects/board-setup" label="How to set up the project board" />}
        title="Project Board Setup"
        description="What the project board is built from, and its weekly reporting."
        actions={
          <Link href="/projects" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <ProjectsIcon />
            Open the board
          </Link>
        }
      />
      <div className="grid items-start gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <ProductLines initial={lines} />
        <ProjectTypes initialTypes={types} initialStages={stages} />
      </div>
      <ReportingSettings initial={reporting} people={people} canSetTimezone={canSetTimezone} />
    </PageContainer>
  );
}

function ProductLines({ initial }: { initial: BoardListItem[] }) {
  const list = useBoardList(LINES, initial);
  return (
    <section className="space-y-3">
      <SectionLabel trailing={<AddButton list={list} />}>Product lines</SectionLabel>
      <p className="text-sm text-muted-foreground">
        The board&rsquo;s columns, left to right. A line shows on the board once it has a project in
        it.
      </p>
      <Card size="sm">
        <CardContent className="space-y-0.5 px-1.5">
          {list.items.length === 0 && (
            <EmptyState
              title="No product lines yet"
              description="A project needs a product line. Add one for each product family."
            />
          )}
          <Rows list={list} />
        </CardContent>
      </Card>
      <ListDialogs list={list} />
    </section>
  );
}

function ProjectTypes({
  initialTypes,
  initialStages,
}: {
  initialTypes: BoardListItem[];
  initialStages: BoardListItem[];
}) {
  const list = useBoardList(TYPES, initialTypes);
  return (
    <section className="space-y-3">
      <SectionLabel trailing={<AddButton list={list} />}>Project types</SectionLabel>
      <p className="text-sm text-muted-foreground">
        The kinds of work the board tracks. Each has its own stages, first to last, and a project
        moves through the stages of its type.
      </p>
      {list.items.length === 0 && (
        <Card size="sm">
          <CardContent>
            <EmptyState
              title="No project types"
              description="A project cannot be created without a type and a stage. Add a type, then its stages."
            />
          </CardContent>
        </Card>
      )}
      {list.items.map((type, index) => (
        <TypeCard
          // A type's stages are loaded with the page. One added since starts
          // with none, and keeps its own once it has them.
          key={type.id}
          type={type}
          index={index}
          list={list}
          initialStages={initialStages.filter((stage) => stage.projectTypeId === type.id)}
        />
      ))}
      <ListDialogs list={list} />
    </section>
  );
}

/** One project type: its name and rule on the first line, its stages below. */
function TypeCard({
  type,
  index,
  list,
  initialStages,
}: {
  type: BoardListItem;
  index: number;
  list: BoardListState;
  initialStages: BoardListItem[];
}) {
  const stages = useBoardList(stagesOf(type), initialStages);
  return (
    <Card size="sm" role="group" aria-label={type.name}>
      <CardContent className="space-y-0.5 px-1.5">
        <div className="flex flex-wrap items-center gap-2 px-2 py-1">
          <MoveButtons list={list} index={index} />
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <ToneBadge tone={type.tone}>{type.name}</ToneBadge>
            <span className="text-xs text-muted-foreground">
              {type.stageApproval
                ? "A stage move names who approved it."
                : "Stage moves need no approver."}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button size="xs" variant="outline" onClick={() => stages.setEditing("new")}>
              <Plus />
              Add stage
            </Button>
            <RowActions list={list} item={type} />
          </div>
        </div>
        {stages.items.length === 0 && (
          <p className="px-2 py-1 pl-8 text-xs text-muted-foreground">
            No stages yet. A project cannot be given this type until it has one.
          </p>
        )}
        <div className="space-y-0.5 pl-6">
          <Rows list={stages} />
        </div>
      </CardContent>
      <ListDialogs list={stages} />
    </Card>
  );
}

function AddButton({ list }: { list: BoardListState }) {
  return (
    <Button size="sm" variant="outline" onClick={() => list.setEditing("new")}>
      <Plus />
      Add {list.config.noun}
    </Button>
  );
}

function MoveButtons({ list, index }: { list: BoardListState; index: number }) {
  const item = list.items[index];
  return (
    <div className="flex shrink-0">
      <Button
        variant="ghost"
        size="icon-xs"
        disabled={index === 0 || list.busy}
        onClick={() => list.move(index, -1)}
        aria-label={`Move ${item.name} up`}
        title="Move up"
      >
        <ArrowUp />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        disabled={index === list.items.length - 1 || list.busy}
        onClick={() => list.move(index, 1)}
        aria-label={`Move ${item.name} down`}
        title="Move down"
      >
        <ArrowDown />
      </Button>
    </div>
  );
}

function RowActions({ list, item }: { list: BoardListState; item: BoardListItem }) {
  return (
    <div className="flex shrink-0 items-center">
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={() => list.setEditing(item)}
        aria-label={`Edit ${item.name}`}
        title="Edit"
      >
        <Pencil />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={() => list.setArchiving(item)}
        aria-label={`Archive ${item.name}`}
        title="Archive"
      >
        <Archive />
      </Button>
    </div>
  );
}

/** The rows of a list of product lines or stages: one line each, plus exit criteria. */
function Rows({ list }: { list: BoardListState }) {
  return list.items.map((item, index) => (
    <div
      key={item.id}
      className="flex items-start gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-fill"
    >
      <MoveButtons list={list} index={index} />
      <div className="min-w-0 flex-1 space-y-1 py-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <ToneBadge tone={item.tone}>{item.name}</ToneBadge>
          {item.isDone && <Badge variant="outline">Finished: no weekly update</Badge>}
        </div>
        {item.exitCriteria && (
          <p className="text-xs whitespace-pre-line text-muted-foreground">{item.exitCriteria}</p>
        )}
      </div>
      <RowActions list={list} item={item} />
    </div>
  ));
}

/** The add / edit dialog and the archive prompt of one list. */
function ListDialogs({ list }: { list: BoardListState }) {
  const { config, editing, archiving } = list;
  return (
    <>
      {editing && (
        <ListItemDialog
          kind={config.kind}
          noun={config.noun}
          item={editing === "new" ? null : editing}
          onClose={() => list.setEditing(null)}
          onSave={list.save}
        />
      )}

      <AlertDialog
        open={archiving !== null}
        onOpenChange={(open) => !open && list.setArchiving(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {archiving?.name}?</AlertDialogTitle>
            <AlertDialogDescription>{config.archiveNote}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={list.archive}>Archive</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
