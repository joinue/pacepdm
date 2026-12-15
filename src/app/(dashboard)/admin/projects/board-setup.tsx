"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Archive, Pencil, Plus, SquareKanban } from "lucide-react";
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
import type { ReportingFormState } from "@/lib/projects";
import type { BoardListItem } from "@/lib/project-store";
import { ListItemDialog, type ListItemValues } from "./list-item-dialog";
import { ReportingSettings } from "./reporting-settings";

/**
 * What the project board is built from: its two lists, edited the same way
 * (named, coloured, ordered, and archived rather than deleted), and below
 * them its weekly reporting.
 *
 * The page uses the full width of the shell, with the two lists beside each
 * other, and a list row is one line unless it has exit criteria to show.
 * Nothing is cut short to fit: a long name or a long criterion wraps.
 *
 * Nothing here is specific to one company. A workspace types in its own
 * product lines; stages start as the five every workspace is given.
 */

interface ListConfig {
  kind: "line" | "stage";
  endpoint: string;
  /** The key the list comes back under from a GET. */
  listKey: "lines" | "stages";
  title: string;
  noun: string;
  description: string;
  emptyTitle: string;
  emptyDescription: string;
}

const LINES: ListConfig = {
  kind: "line",
  endpoint: "/api/product-lines",
  listKey: "lines",
  title: "Product lines",
  noun: "product line",
  description:
    "The board's columns, left to right. A line shows on the board once it has a project in it.",
  emptyTitle: "No product lines yet",
  emptyDescription: "A project needs a product line. Add one for each product family.",
};

const STAGES: ListConfig = {
  kind: "stage",
  endpoint: "/api/project-stages",
  listKey: "stages",
  title: "Stages",
  noun: "stage",
  description: "How far along a project is, first to last, and what it takes to leave each.",
  emptyTitle: "No stages",
  emptyDescription: "A card cannot be created without a stage. Add at least one.",
};

export function BoardSetup({
  lines,
  stages,
  reporting,
  people,
}: {
  lines: BoardListItem[];
  stages: BoardListItem[];
  reporting: ReportingFormState;
  /** People who can see the board: the only ones a reporting list can name. */
  people: Array<{ id: string; fullName: string | null }>;
}) {
  return (
    <PageContainer>
      <PageHeader
        title="Project Board Setup"
        description="The columns and stages of the project board, and its weekly reporting."
        actions={
          <Link href="/projects" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <SquareKanban />
            Open the board
          </Link>
        }
      />
      <div className="grid items-start gap-x-8 gap-y-6 lg:grid-cols-2">
        <BoardList config={LINES} initial={lines} />
        <BoardList config={STAGES} initial={stages} />
      </div>
      <ReportingSettings initial={reporting} people={people} />
    </PageContainer>
  );
}

function BoardList({ config, initial }: { config: ListConfig; initial: BoardListItem[] }) {
  const [items, setItems] = useState(initial);
  const [editing, setEditing] = useState<BoardListItem | "new" | null>(null);
  const [archiving, setArchiving] = useState<BoardListItem | null>(null);
  const [busy, setBusy] = useState(false);

  /** The list as the server has it, for when a local guess turned out wrong. */
  async function reload() {
    try {
      const data = await fetchJson<Record<string, BoardListItem[]>>(config.endpoint);
      setItems(data[config.listKey] ?? []);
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
        body: values,
      });
      setItems((prev) => [...prev, created]);
      toast.success(`${created.name} added`);
    } else {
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

  return (
    <section className="space-y-3">
      <SectionLabel
        trailing={
          <Button size="sm" variant="outline" onClick={() => setEditing("new")}>
            <Plus />
            Add {config.noun}
          </Button>
        }
      >
        {config.title}
      </SectionLabel>
      <p className="text-sm text-muted-foreground">{config.description}</p>

      <Card size="sm">
        <CardContent className="divide-y p-0">
          {items.length === 0 && (
            <EmptyState title={config.emptyTitle} description={config.emptyDescription} />
          )}
          {items.map((item, index) => (
            <div key={item.id} className="flex items-start gap-2 px-3 py-2 first:pt-0 last:pb-0">
              <div className="flex shrink-0">
                <Button
                  variant="ghost"
                  size="icon-xs"
                  disabled={index === 0 || busy}
                  onClick={() => move(index, -1)}
                  aria-label={`Move ${item.name} up`}
                  title="Move up"
                >
                  <ArrowUp />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  disabled={index === items.length - 1 || busy}
                  onClick={() => move(index, 1)}
                  aria-label={`Move ${item.name} down`}
                  title="Move down"
                >
                  <ArrowDown />
                </Button>
              </div>
              <div className="min-w-0 flex-1 space-y-1 py-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <ToneBadge tone={item.tone}>{item.name}</ToneBadge>
                  {item.isDone && <Badge variant="outline">Finished: no weekly update</Badge>}
                </div>
                {item.exitCriteria && (
                  <p className="text-xs text-muted-foreground whitespace-pre-line">
                    {item.exitCriteria}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center">
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => setEditing(item)}
                  aria-label={`Edit ${item.name}`}
                  title="Edit"
                >
                  <Pencil />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => setArchiving(item)}
                  aria-label={`Archive ${item.name}`}
                  title="Archive"
                >
                  <Archive />
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {editing && (
        <ListItemDialog
          kind={config.kind}
          noun={config.noun}
          item={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSave={save}
        />
      )}

      <AlertDialog open={archiving !== null} onOpenChange={(open) => !open && setArchiving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {archiving?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              It leaves the board and can no longer be chosen. Cards that were in it keep their
              history. A {config.noun} that still has live cards in it cannot be archived until they
              are moved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={archive}>Archive</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
