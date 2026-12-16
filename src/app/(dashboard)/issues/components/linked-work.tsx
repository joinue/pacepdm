"use client";

import Link from "next/link";
import { ArrowUpRight, EcosIcon, ProjectsIcon, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import type { IssueLink } from "../types";

/**
 * The work that answers an issue, each piece with where it stands.
 *
 * A project is only named for a reader who can see the board. Anyone else is
 * told that there is one and how it is going, which is what they need: their
 * question is whether someone is on it.
 */
export function LinkedWork({
  links,
  canUnlink,
  busyId,
  onUnlink,
}: {
  links: readonly IssueLink[];
  canUnlink: boolean;
  busyId: string | null;
  onUnlink: (link: IssueLink) => void;
}) {
  if (links.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Nothing is linked yet. An ECO or a project that answers this issue shows here.
      </p>
    );
  }

  return (
    <ul className="space-y-2">
      {links.map((link) => {
        const Icon = link.kind === "eco" ? EcosIcon : ProjectsIcon;
        const name = link.label ?? (link.kind === "project" ? "A project on the board" : "An ECO");
        return (
          <li key={link.id} className="flex items-center gap-2 rounded-control bg-fill px-3 py-2">
            <Icon className="size-4 shrink-0 text-muted-foreground" />
            {link.href ? (
              <Link
                href={link.href}
                className="flex min-w-0 flex-1 items-center gap-1 text-sm font-medium hover:underline"
              >
                <span className="truncate">{name}</span>
                <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" />
              </Link>
            ) : (
              <span className="min-w-0 flex-1 truncate text-sm">{name}</span>
            )}
            <StatusBadge status={link.state} kind="issueLink" />
            {canUnlink && (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Unlink ${name}`}
                disabled={busyId === link.id}
                onClick={() => onUnlink(link)}
              >
                <X />
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
