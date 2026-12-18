"use client";
import { HelpArticleLink } from "@/components/help/help-article-link";

import { StatusBadge } from "@/components/ui/status-badge";
import { FormattedDate } from "@/components/ui/formatted-date";
import { EmptyState } from "@/components/ui/empty-state";
import { EcosIcon, Plus, SearchX } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { prefetchJson } from "@/lib/api-client";
import { useHoverIntent } from "@/hooks/use-hover-intent";
import { initialEcoRequests } from "../initial-requests";
import { EcoListSkeleton } from "./eco-skeletons";
import type { ECO } from "../types";

interface EcoListProps {
  ecos: ECO[];
  loading: boolean;
  selectedEcoId: string | null;
  onSelect: (eco: ECO) => void;
  /** Present for someone who may raise an ECO: the empty list offers it. */
  onCreate?: () => void;
  /** A search or filter is narrowing the list, so empty means "no match", not "none yet". */
  filtered?: boolean;
}

/**
 * The list of change orders beside the open one. Flat rows on the page, the
 * same as the BOM list: number, status and date on the first line, the
 * title, then a line of the description. The open ECO's row is tinted.
 *
 * They were floating cards that lifted under the pointer. Every other list
 * in the app now sits flat, and a card per row was a box around each line
 * of text.
 */
export function EcoList({
  ecos,
  loading,
  selectedEcoId,
  onSelect,
  onCreate,
  filtered = false,
}: EcoListProps) {
  // An ECO's items and approval start when the pointer rests on its row, so
  // the click that opens it renders from requests already on their way.
  const hover = useHoverIntent(prefetchEco);

  if (loading) return <EcoListSkeleton />;

  if (ecos.length === 0) {
    return filtered ? (
      <EmptyState
        icon={SearchX}
        title="No ECOs match"
        description="Try another number or title, or choose All."
      />
    ) : (
      <EmptyState
        icon={EcosIcon}
        title="No ECOs yet"
        help={
          <HelpArticleLink article="changes-and-approvals/raise-an-eco">
            How to raise an ECO
          </HelpArticleLink>
        }
        description="An ECO carries a change to released parts, files or BOMs through approval."
        action={
          onCreate ? (
            <Button size="sm" onClick={onCreate}>
              <Plus className="w-4 h-4 mr-2" />
              New ECO
            </Button>
          ) : undefined
        }
      />
    );
  }

  return (
    <ul className="-mx-2 space-y-0.5">
      {ecos.map((eco) => {
        const selected = selectedEcoId === eco.id;
        return (
          <li key={eco.id}>
            <button
              type="button"
              onClick={() => onSelect(eco)}
              {...(selected
                ? {}
                : {
                    onPointerEnter: () => hover.begin(eco.id),
                    onPointerLeave: hover.cancel,
                    onPointerDown: () => hover.now(eco.id),
                  })}
              aria-current={selected ? "true" : undefined}
              className={cn(
                "block w-full rounded-lg px-2 py-2.5 text-left transition-colors duration-150 ease-ios outline-none focus-visible:ring-4 focus-visible:ring-focus-ring",
                selected ? "bg-primary-tint" : "hover:bg-muted/70"
              )}
            >
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-muted-foreground">{eco.ecoNumber}</span>
                <StatusBadge status={eco.status} kind="eco" />
                {eco.priority && eco.priority !== "MEDIUM" && eco.priority !== "LOW" && (
                  <StatusBadge status={eco.priority} kind="priority" />
                )}
                <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                  <FormattedDate date={eco.createdAt} variant="date" />
                </span>
              </div>
              <p className="mt-1 truncate text-sm font-medium" title={eco.title}>
                {eco.title}
              </p>
              {eco.description && (
                <p className="mt-0.5 truncate text-xs text-muted-foreground">{eco.description}</p>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function prefetchEco(ecoId: string) {
  prefetchJson(initialEcoRequests(ecoId));
}
