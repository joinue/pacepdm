"use client";

import { ProjectsIcon } from "@/components/icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ProjectRef } from "./types";

const NONE = "none";

/**
 * Which project a post is about, or none.
 *
 * Offered only to someone who can post and can see the board, so every name
 * in it is one they could already read. Optional on purpose: most updates are
 * about no project at all, and "No project" is the first entry and the
 * default.
 */
export function ProjectPicker({
  value,
  onChange,
  projects,
  current,
  onOpen,
}: {
  value: string | null;
  onChange: (projectId: string | null) => void;
  /** The live projects, or null while they are on their way. */
  projects: readonly ProjectRef[] | null;
  /**
   * The project already named, which the list may not hold: it has been
   * archived since, or the list has not arrived yet.
   */
  current?: ProjectRef | null;
  /** The list is about to be shown: fetch it if that has not happened. */
  onOpen?: () => void;
}) {
  const live = projects ?? [];
  const options =
    current && !live.some((project) => project.id === current.id) ? [current, ...live] : live;
  const nameOf = (id: string) => options.find((project) => project.id === id)?.name ?? "Project";

  return (
    <Select
      value={value ?? NONE}
      onValueChange={(next) => onChange(!next || next === NONE ? null : String(next))}
      onOpenChange={(open) => {
        if (open) onOpen?.();
      }}
    >
      <SelectTrigger size="sm" aria-label="Project" className="max-w-full min-w-0 sm:max-w-60">
        <SelectValue>
          {(selected) => (
            <>
              <ProjectsIcon className="mr-1.5 inline align-text-bottom text-muted-foreground" />
              {selected === NONE ? (
                <span className="text-muted-foreground">Project</span>
              ) : (
                <span>{nameOf(String(selected))}</span>
              )}
            </>
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="start" className="max-w-80">
        <SelectItem value={NONE}>No project</SelectItem>
        {options.map((project) => (
          <SelectItem key={project.id} value={project.id}>
            {/* A long name wraps: two projects can differ only at the end. */}
            <span className="whitespace-normal">{project.name}</span>
          </SelectItem>
        ))}
        {projects === null && (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">Loading projects…</p>
        )}
        {projects?.length === 0 && (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">
            There are no projects on the board yet.
          </p>
        )}
      </SelectContent>
    </Select>
  );
}
