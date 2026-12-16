"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { EcosIcon, Loader2, ProjectsIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/status-badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useFetch } from "@/hooks/use-fetch";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { PROJECT_OPTIONS_URL } from "@/lib/projects";
import { cn } from "@/lib/utils";
import { issueUrl } from "../initial-requests";
import type { IssueDetail, IssueLink } from "../types";

type Kind = "eco" | "project";

interface Choice {
  id: string;
  title: string;
  /** An ECO's number, shown before its title. */
  prefix?: string;
  status?: string;
}

/**
 * Point an issue at the work that answers it: an ECO, or a project.
 *
 * Linking does not close the issue and neither does the work finishing. It
 * says where the answer is being worked out, and the issue reads "In
 * progress" for as long as that work is live.
 *
 * Projects are only offered to someone who can see the board, in a workspace
 * that uses it. The lists are fetched when the dialog opens.
 */
export function LinkWorkDialog({
  issueId,
  linked,
  canLinkProjects,
  open,
  onOpenChange,
  onLinked,
}: {
  issueId: string;
  /** What is linked already, so it is not offered again. */
  linked: readonly IssueLink[];
  canLinkProjects: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLinked: (issue: Partial<IssueDetail>) => void;
}) {
  const [kind, setKind] = useState<Kind>("eco");
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const ecos = useFetch<
    { id: string; ecoNumber: string | null; title: string | null; status: string }[]
  >(open && kind === "eco" ? "/api/ecos" : null);
  const projects = useFetch<{ projects: { id: string; name: string }[] }>(
    open && kind === "project" ? PROJECT_OPTIONS_URL : null
  );
  const source = kind === "eco" ? ecos : projects;

  const choices = useMemo<Choice[]>(() => {
    const taken = new Set(linked.filter((link) => link.kind === kind).map((l) => l.targetId));
    const all: Choice[] =
      kind === "eco"
        ? (ecos.data ?? []).map((eco) => ({
            id: eco.id,
            prefix: eco.ecoNumber ?? undefined,
            title: eco.title ?? "",
            status: eco.status,
          }))
        : (projects.data?.projects ?? []).map((project) => ({
            id: project.id,
            title: project.name,
          }));
    const words = search.trim().toLowerCase();
    return all
      .filter((choice) => !taken.has(choice.id))
      .filter(
        (choice) => !words || `${choice.prefix ?? ""} ${choice.title}`.toLowerCase().includes(words)
      );
  }, [kind, linked, ecos.data, projects.data, search]);

  function close() {
    onOpenChange(false);
    setSearch("");
    setPicked(null);
  }

  function showKind(next: Kind) {
    setKind(next);
    setSearch("");
    setPicked(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!picked) return;
    setSaving(true);
    try {
      const updated = await fetchJson<Partial<IssueDetail>>(`${issueUrl(issueId)}/links`, {
        method: "POST",
        body: kind === "eco" ? { ecoId: picked } : { projectId: picked },
      });
      onLinked(updated);
      close();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const noun = kind === "eco" ? "ECO" : "project";

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Link the work that answers this</DialogTitle>
          <DialogDescription>
            The issue stays open. It reads &ldquo;In progress&rdquo; while the work is live, and you
            are asked about it when the work finishes.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <div className="space-y-3 py-4">
            {canLinkProjects && (
              <Tabs
                value={kind}
                onValueChange={(next) => showKind(next === "project" ? "project" : "eco")}
              >
                <TabsList className="w-full">
                  <TabsTrigger value="eco">
                    <EcosIcon />
                    An ECO
                  </TabsTrigger>
                  <TabsTrigger value="project">
                    <ProjectsIcon />A project
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            )}
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={kind === "eco" ? "Find an ECO by number or title" : "Find a project"}
              aria-label={`Find ${kind === "eco" ? "an ECO" : "a project"}`}
            />
            <div className="max-h-64 overflow-y-auto rounded-control bg-fill/60 p-1">
              {source.loading ? (
                <p className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />
                  Loading
                </p>
              ) : source.error ? (
                <p className="p-3 text-sm text-destructive">{errorMessage(source.error)}</p>
              ) : choices.length === 0 ? (
                <p className="p-3 text-sm text-muted-foreground">
                  {search.trim() ? `No ${noun} matches that.` : `There is no ${noun} to link.`}
                </p>
              ) : (
                <ul role="listbox" aria-label={`${noun}s`} className="space-y-0.5">
                  {choices.map((choice) => (
                    <li key={choice.id} role="option" aria-selected={picked === choice.id}>
                      <button
                        type="button"
                        onClick={() => setPicked(choice.id)}
                        className={cn(
                          "flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors outline-none hover:bg-fill-hover focus-visible:ring-4 focus-visible:ring-focus-ring",
                          picked === choice.id && "bg-primary-tint"
                        )}
                      >
                        {choice.prefix && (
                          <span className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">
                            {choice.prefix}
                          </span>
                        )}
                        <span className="min-w-0 flex-1 truncate">{choice.title}</span>
                        {choice.status && <StatusBadge status={choice.status} kind="eco" />}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={!picked || saving}>
              {saving ? <Loader2 className="animate-spin" /> : null}
              Link
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
