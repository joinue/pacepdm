"use client";

import { StatusBadge } from "@/components/ui/status-badge";
import { FormattedDate } from "@/components/ui/formatted-date";
import { ClipboardList, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EcoListSkeleton } from "./eco-skeletons";
import type { ECO } from "../types";

interface EcoListProps {
  ecos: ECO[];
  loading: boolean;
  selectedEcoId: string | null;
  onSelect: (eco: ECO) => void;
  /** Present for someone who may raise an ECO: the empty list offers it. */
  onCreate?: () => void;
}

/**
 * Left-side list of ECOs. Each card shows ECO number, status, priority,
 * title, and a snippet of the description. Selected card gets a primary
 * border highlight.
 */
export function EcoList({ ecos, loading, selectedEcoId, onSelect, onCreate }: EcoListProps) {
  if (loading) return <EcoListSkeleton />;

  if (ecos.length === 0) {
    return (
      <div className="text-center py-16 text-muted-foreground">
        <ClipboardList className="w-10 h-10 mx-auto mb-3 opacity-30" />
        <p className="font-medium">No ECOs yet</p>
        <p className="text-sm mt-1">
          An ECO carries a change to released parts, files or BOMs through approval.
        </p>
        {onCreate && (
          <Button size="sm" className="mt-4" onClick={onCreate}>
            <Plus className="w-4 h-4 mr-2" />
            New ECO
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      {ecos.map((eco) => (
        <div
          key={eco.id}
          onClick={() => onSelect(eco)}
          className={`rounded-xl p-3.5 cursor-pointer shadow-soft transition-[background-color,box-shadow,translate] duration-260 ease-ios ${
            selectedEcoId === eco.id
              ? "bg-primary-tint"
              : "bg-card hover:-translate-y-0.5 hover:shadow-lift"
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 mb-0.5">
                <span className="text-2xs font-mono text-muted-foreground">{eco.ecoNumber}</span>
                <StatusBadge status={eco.status} kind="eco" className="text-3xs" />
              </div>
              <p className="font-medium text-sm leading-snug">{eco.title}</p>
              {eco.description && (
                <p className="text-xs text-muted-foreground mt-1 line-clamp-1">{eco.description}</p>
              )}
            </div>
            <StatusBadge status={eco.priority} kind="priority" className="text-3xs shrink-0" />
          </div>
          <p className="text-3xs text-muted-foreground/60 mt-2">
            <FormattedDate date={eco.createdAt} variant="date" />
          </p>
        </div>
      ))}
    </div>
  );
}
