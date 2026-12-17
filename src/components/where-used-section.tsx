"use client";

// Shared display for "where-used / impact" data.
//
// The component is presentation-only: it doesn't fetch, mutate, or
// route. Callers pass in the already-resolved payload from one of
// the where-used endpoints plus a set of navigation callbacks. This
// is deliberate — the file detail panel and the parts detail panel
// each have their own navigation (a part opens in place in the parts
// panel, BOMs and ECOs route to `/boms/<id>` and `/ecos/<id>`), so we let
// the caller decide what happens on click rather than baking URLs in here.
//
// Every category is rendered as its own sub-section. Categories with
// no rows are hidden so the section collapses cleanly for isolated
// parts/files. The whole component renders nothing at all when every
// category is empty — the parent can decide whether to show an
// empty-state message or just drop the section.

import { useState } from "react";
import { StatusBadge } from "@/components/ui/status-badge";
import { fileRoleLabel } from "@/lib/file-roles";
import { ECO_ITEM_CHANGE_LABELS } from "@/lib/status-flows";
import { ArrowUpRight, EcosIcon, FileText, GitBranch, Package, Star } from "@/components/icons";
import type { WhereUsedBom, WhereUsedPart, WhereUsedFile, WhereUsedEco } from "@/lib/where-used";

// Status text and colour come from StatusBadge, and roles from
// lib/file-roles.ts. This file used to keep its own maps and print the stored
// values, so a part sheet read RELEASED, IMPLEMENTED and DRAWING.

export interface WhereUsedSectionProps {
  /** Header shown above the first non-empty sub-section. Hidden when every list is empty. */
  title?: string;
  boms?: WhereUsedBom[];
  /** "BOMs this item represents" (files only — when boms.fileId = fileId). */
  representsBoms?: WhereUsedBom[];
  /** BOMs that list a part this file is linked to (files only). */
  partBoms?: WhereUsedBom[];
  linkedParts?: WhereUsedPart[];
  linkedFiles?: WhereUsedFile[];
  /** Transitive parent assemblies (parts only). */
  parentParts?: WhereUsedPart[];
  ecos?: WhereUsedEco[];
  /** Click handlers. All optional — when omitted, rows render as plain text. */
  onNavigateBom?: (bomId: string) => void;
  onNavigatePart?: (partId: string) => void;
  onNavigateFile?: (fileId: string) => void;
  onNavigateEco?: (ecoId: string) => void;
}

export function WhereUsedSection({
  title = "Where used",
  boms = [],
  representsBoms = [],
  partBoms = [],
  linkedParts = [],
  linkedFiles = [],
  parentParts = [],
  ecos = [],
  onNavigateBom,
  onNavigatePart,
  onNavigateFile,
  onNavigateEco,
}: WhereUsedSectionProps) {
  const total =
    boms.length +
    representsBoms.length +
    partBoms.length +
    linkedParts.length +
    linkedFiles.length +
    parentParts.length +
    ecos.length;
  if (total === 0) return null;
  // The total says something only when it adds up more than one group;
  // with one, the group's own count already says it.
  const groups = [
    boms,
    representsBoms,
    partBoms,
    linkedParts,
    linkedFiles,
    parentParts,
    ecos,
  ].filter((g) => g.length > 0).length;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-muted-foreground">{title}</p>
        {groups > 1 && (
          <span className="text-3xs text-muted-foreground">
            {total} reference{total === 1 ? "" : "s"}
          </span>
        )}
      </div>

      {parentParts.length > 0 && (
        <SubSection
          label="Parent assemblies"
          count={parentParts.length}
          icon={<GitBranch className="w-3 h-3" />}
        >
          {parentParts.map((p) => (
            <PartRow key={p.partId} part={p} onClick={onNavigatePart} showDepth />
          ))}
        </SubSection>
      )}

      {representsBoms.length > 0 && (
        <SubSection
          label="Represents BOM"
          count={representsBoms.length}
          icon={<EcosIcon className="w-3 h-3" />}
        >
          {representsBoms.map((b) => (
            <BomRow key={b.bomId} bom={b} showQuantity={false} onClick={onNavigateBom} />
          ))}
        </SubSection>
      )}

      <BomList label="Used in BOMs" boms={boms} onNavigateBom={onNavigateBom} />
      <BomList
        label="Used in BOMs, through its parts"
        boms={partBoms}
        onNavigateBom={onNavigateBom}
      />

      {linkedParts.length > 0 && (
        <SubSection
          label="Linked parts"
          count={linkedParts.length}
          icon={<Package className="w-3 h-3" />}
        >
          {linkedParts.map((p) => (
            <PartRow key={p.partId} part={p} onClick={onNavigatePart} />
          ))}
        </SubSection>
      )}

      {linkedFiles.length > 0 && (
        <SubSection
          label="Linked files"
          count={linkedFiles.length}
          icon={<FileText className="w-3 h-3" />}
        >
          {linkedFiles.map((f) => (
            <FileRow key={f.fileId} file={f} onClick={onNavigateFile} />
          ))}
        </SubSection>
      )}

      {ecos.length > 0 && (
        <SubSection
          label="Related ECOs"
          count={ecos.length}
          icon={<ArrowUpRight className="w-3 h-3" />}
        >
          {ecos.map((e) => (
            <EcoRow key={e.ecoId} eco={e} onClick={onNavigateEco} />
          ))}
        </SubSection>
      )}
    </div>
  );
}

function SubSection({
  label,
  count,
  icon,
  children,
}: {
  label: string;
  count: number;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1.5 text-2xs font-medium text-muted-foreground">
        {icon}
        <span>{label}</span>
        <span className="text-muted-foreground/60">({count})</span>
      </div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function RowShell({ onClick, children }: { onClick?: () => void; children: React.ReactNode }) {
  const className =
    "w-full text-left flex items-center gap-1.5 text-xs px-2 py-1 rounded transition-colors";
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`${className} hover:bg-muted/50`}>
        {children}
      </button>
    );
  }
  return <div className={className}>{children}</div>;
}

/**
 * A list of BOMs with the ones nobody builds from any more folded away.
 *
 * A part on five revisions of one assembly used to show five rows, and the one
 * that matters (the revision in effect) was somewhere among them. The current
 * revisions are listed; the superseded and obsolete ones are a click away.
 */
function BomList({
  label,
  boms,
  onNavigateBom,
}: {
  label: string;
  boms: WhereUsedBom[];
  onNavigateBom?: (bomId: string) => void;
}) {
  const [showSuperseded, setShowSuperseded] = useState(false);
  if (boms.length === 0) return null;
  const current = boms.filter((b) => !b.superseded);
  const superseded = boms.filter((b) => b.superseded);
  const shown = showSuperseded ? [...current, ...superseded] : current;

  return (
    <SubSection label={label} count={current.length} icon={<EcosIcon className="w-3 h-3" />}>
      {shown.map((b, i) => (
        <BomRow key={`${b.bomId}-${b.viaPartNumber ?? ""}-${i}`} bom={b} onClick={onNavigateBom} />
      ))}
      {current.length === 0 && !showSuperseded && (
        <p className="text-xs text-muted-foreground">Not on any BOM in effect.</p>
      )}
      {superseded.length > 0 && (
        <button
          type="button"
          className="text-xs text-primary hover:underline"
          onClick={() => setShowSuperseded((v) => !v)}
        >
          {showSuperseded
            ? "Hide superseded revisions"
            : `Show ${superseded.length} superseded revision${superseded.length === 1 ? "" : "s"}`}
        </button>
      )}
    </SubSection>
  );
}

function BomRow({
  bom,
  showQuantity = true,
  onClick,
}: {
  bom: WhereUsedBom;
  showQuantity?: boolean;
  onClick?: (bomId: string) => void;
}) {
  return (
    <RowShell onClick={onClick ? () => onClick(bom.bomId) : undefined}>
      <span className="font-medium truncate flex-1">
        {bom.bomName}
        {bom.viaPartNumber && (
          <span className="font-normal text-muted-foreground"> · through {bom.viaPartNumber}</span>
        )}
      </span>
      {showQuantity && bom.quantity > 0 && (
        <span className="text-3xs text-muted-foreground shrink-0 font-mono">
          ×{bom.quantity} {bom.unit}
        </span>
      )}
      <span className="text-3xs text-muted-foreground shrink-0 font-mono">
        Rev {bom.bomRevision}
      </span>
      <StatusBadge status={bom.bomStatus} kind="bom" className="text-4xs px-1 py-0 shrink-0" />
    </RowShell>
  );
}

function PartRow({
  part,
  onClick,
  showDepth = false,
}: {
  part: WhereUsedPart;
  onClick?: (partId: string) => void;
  showDepth?: boolean;
}) {
  return (
    <RowShell onClick={onClick ? () => onClick(part.partId) : undefined}>
      <Package className="w-3 h-3 text-muted-foreground shrink-0" />
      <span className="font-mono shrink-0">{part.partNumber}</span>
      <span className="truncate text-muted-foreground flex-1">{part.name}</span>
      {part.isPrimary && <Star className="w-2.5 h-2.5 text-warning shrink-0" />}
      {part.role && (
        <span className="text-3xs text-muted-foreground shrink-0">{fileRoleLabel(part.role)}</span>
      )}
      {showDepth && typeof part.depth === "number" && part.depth > 0 && (
        <span className="text-3xs text-muted-foreground/70 shrink-0">L{part.depth}</span>
      )}
      <span className="text-3xs text-muted-foreground shrink-0 font-mono">Rev {part.revision}</span>
    </RowShell>
  );
}

function FileRow({ file, onClick }: { file: WhereUsedFile; onClick?: (fileId: string) => void }) {
  return (
    <RowShell onClick={onClick ? () => onClick(file.fileId) : undefined}>
      <FileText className="w-3 h-3 text-muted-foreground shrink-0" />
      <span className="truncate flex-1">{file.name}</span>
      {file.isPrimary && <Star className="w-2.5 h-2.5 text-warning shrink-0" />}
      {file.role && (
        <span className="text-3xs text-muted-foreground shrink-0">{fileRoleLabel(file.role)}</span>
      )}
      <span className="text-3xs text-muted-foreground shrink-0 font-mono">Rev {file.revision}</span>
    </RowShell>
  );
}

function EcoRow({ eco, onClick }: { eco: WhereUsedEco; onClick?: (ecoId: string) => void }) {
  return (
    <RowShell onClick={onClick ? () => onClick(eco.ecoId) : undefined}>
      <span className="font-mono shrink-0">{eco.ecoNumber}</span>
      <span className="truncate text-muted-foreground flex-1">{eco.title}</span>
      {eco.changeType && (
        <span className="text-3xs text-muted-foreground shrink-0">
          {ECO_ITEM_CHANGE_LABELS[eco.changeType] ?? eco.changeType}
        </span>
      )}
      {eco.fromRevision && eco.toRevision && (
        <span className="text-3xs font-mono text-muted-foreground shrink-0">
          {eco.fromRevision} → {eco.toRevision}
        </span>
      )}
      <StatusBadge status={eco.status} kind="eco" className="text-4xs px-1 py-0 shrink-0" />
    </RowShell>
  );
}
