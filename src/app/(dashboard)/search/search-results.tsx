"use client";

/**
 * The result lists on the search page, one per kind of record, and the small
 * pieces they share: the match highlighter, the section header and the empty
 * state.
 *
 * `search-view.tsx` owns the query, the filters and the fetching, and renders
 * these with what came back.
 */

import { PRIORITY_LABELS } from "@/lib/status-flows";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ChevronRight,
  Download,
  EcosIcon,
  FileText,
  FolderOpen,
  IssuesIcon,
  Lock,
  ProjectsIcon,
  VendorsIcon,
  Package,
  PartsIcon,
  SearchX,
} from "@/components/icons";
import { FormattedDate } from "@/components/ui/formatted-date";
import { StatusBadge, STATUS_TONES } from "@/components/ui/status-badge";
import { categoryLabels } from "./search-types";
import { PART_CATEGORIES } from "@/lib/part-categories";
import { plainWords } from "@/lib/file-roles";
import { releaseStanding } from "@/lib/released-version";
import { revisionAndVersionShort } from "@/lib/revision-label";

/**
 * A part's category in words. This row used to look it up in the *file*
 * category labels, which share only "Purchased", so a manufactured part read
 * "MANUFACTURED".
 */
function partCategoryLabel(category: string): string {
  return PART_CATEGORIES.find((c) => c.value === category)?.label ?? plainWords(category);
}
import type {
  FileResult,
  ECOResult,
  PartResult,
  BOMResult,
  FolderResult,
  IssueResult,
  ProjectResult,
  VendorResult,
} from "./search-types";
import { formatIssueNumber, issueHref } from "@/lib/issues";

// --- Highlight helper ---

function HighlightText({ text, query }: { text: string; query: string }) {
  if (!query.trim() || !text) return <>{text}</>;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === query.toLowerCase() ? (
          <mark key={i} className="bg-primary/20 text-foreground rounded-sm px-0.5">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

// --- Empty tab state ---

export function EmptyTab({ type }: { type: string }) {
  return <EmptyState icon={SearchX} title={`No ${type} match your search`} />;
}

// --- Result Section Header ---

function ResultSection({
  icon,
  title,
  count,
  note,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  count: number;
  /** A line beside the count, such as how many more matched than are shown. */
  note?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
        {icon}
        <span>{title}</span>
        <Badge variant="secondary" className="text-3xs px-1.5 py-0">
          {count}
        </Badge>
        {note && <span className="text-xs font-normal">{note}</span>}
      </div>
      <div className="rounded-card bg-card p-1.5 shadow-soft">{children}</div>
    </div>
  );
}

// --- File Results ---

export function FileResults({
  files,
  total,
  query,
  onNavigate,
  onDownload,
}: {
  files: FileResult[];
  /** Every file that matched property filters, when more matched than are shown. */
  total?: number | null;
  query: string;
  onNavigate: (url: string) => void;
  onDownload: (fileId: string) => void;
}) {
  return (
    <ResultSection
      icon={<FileText className="w-4 h-4" />}
      title="Files"
      count={total ?? files.length}
      note={
        total && total > files.length
          ? `Showing the ${files.length} most recently changed. Add a filter to narrow them.`
          : undefined
      }
    >
      {files.map((file) => (
        <div
          key={file.id}
          className="flex items-center justify-between rounded-lg p-3 hover:bg-accent cursor-pointer transition-colors group"
          onClick={() => onNavigate(`/vault?folderId=${file.folderId}&fileId=${file.id}`)}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium truncate">
                <HighlightText text={file.name} query={query} />
              </span>
              {file.isCheckedOut && (
                <span className="inline-flex items-center gap-1 text-3xs text-destructive shrink-0">
                  <Lock className="w-3 h-3" />
                  {file.checkedOutBy?.fullName}
                </span>
              )}
              <Badge variant="secondary" className="text-3xs px-1.5 py-0 shrink-0">
                {revisionAndVersionShort(file.revision, file.currentVersion)}
              </Badge>
            </div>
            <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
              {file.partNumber && (
                <span className="font-mono">
                  <HighlightText text={file.partNumber} query={query} />
                </span>
              )}
              {file.partNumber && <span className="text-border">&middot;</span>}
              <span>{categoryLabels[file.category] || file.category}</span>
              <span className="text-border">&middot;</span>
              <StatusBadge
                status={file.lifecycleState}
                kind="lifecycle"
                className="text-3xs px-1.5 py-0"
              />
              {/* In work with a released version behind it: the state alone
                  hid that there was one to build from. */}
              {releaseStanding(file).kind === "in-work" && (
                <span className="shrink-0 font-medium text-success">
                  released{" "}
                  {file.releasedRevision
                    ? `Rev ${file.releasedRevision}`
                    : `v${file.releasedVersion}`}
                </span>
              )}
              <span className="text-border">&middot;</span>
              <span className="inline-flex items-center gap-1 truncate">
                <FolderOpen className="w-3 h-3 shrink-0" />
                {file.folder?.path}
              </span>
            </div>
            {file.description && (
              <p className="text-xs text-muted-foreground mt-1 line-clamp-1">
                <HighlightText text={file.description} query={query} />
              </p>
            )}
            {file.matchedProperties && file.matchedProperties.length > 0 && (
              <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                {file.matchedProperties.map((p) => (
                  <span key={p.fieldId}>
                    {p.name}: <span className="text-foreground">{p.value}</span>
                  </span>
                ))}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0 ml-3">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0 opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100 transition-opacity"
              onClick={(e) => {
                e.stopPropagation();
                onDownload(file.id);
              }}
            >
              <Download className="w-3.5 h-3.5" />
            </Button>
            <ChevronRight className="w-4 h-4 text-muted-foreground/30 group-hover:text-muted-foreground transition-colors" />
          </div>
        </div>
      ))}
    </ResultSection>
  );
}

// --- ECO Results ---

export function ECOResults({
  ecos,
  query,
  onNavigate,
}: {
  ecos: ECOResult[];
  query: string;
  onNavigate: (url: string) => void;
}) {
  return (
    <ResultSection
      icon={<EcosIcon className="w-4 h-4" />}
      title="Engineering Change Orders"
      count={ecos.length}
    >
      {ecos.map((eco) => (
        <div
          key={eco.id}
          className="flex items-center justify-between rounded-lg p-3 hover:bg-accent cursor-pointer transition-colors group"
          onClick={() => onNavigate(`/ecos/${eco.id}`)}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-muted-foreground">
                <HighlightText text={eco.ecoNumber} query={query} />
              </span>
              <span className="text-sm font-medium truncate">
                <HighlightText text={eco.title} query={query} />
              </span>
            </div>
            <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
              <StatusBadge status={eco.status} kind="eco" className="text-3xs px-1.5 py-0" />
              <Badge
                variant={STATUS_TONES.priority[eco.priority] || "muted"}
                className="text-3xs px-1.5 py-0"
              >
                {PRIORITY_LABELS[eco.priority] ?? eco.priority}
              </Badge>
              {eco.createdBy && (
                <>
                  <span className="text-border">&middot;</span>
                  <span>{eco.createdBy.fullName}</span>
                </>
              )}
              <span className="text-border">&middot;</span>
              <FormattedDate date={eco.createdAt} variant="date" />
            </div>
            {eco.description && (
              <p className="text-xs text-muted-foreground mt-1 line-clamp-1">
                <HighlightText text={eco.description} query={query} />
              </p>
            )}
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground/30 group-hover:text-muted-foreground transition-colors shrink-0 ml-3" />
        </div>
      ))}
    </ResultSection>
  );
}

// --- Issue Results ---

export function IssueResults({
  issues,
  query,
  onNavigate,
}: {
  issues: IssueResult[];
  query: string;
  onNavigate: (url: string) => void;
}) {
  return (
    <ResultSection icon={<IssuesIcon className="w-4 h-4" />} title="Issues" count={issues.length}>
      {issues.map((issue) => (
        <div
          key={issue.id}
          className="flex items-center justify-between rounded-lg p-3 hover:bg-accent cursor-pointer transition-colors group"
          onClick={() => onNavigate(issueHref(issue.id))}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-muted-foreground">
                <HighlightText text={formatIssueNumber(issue.number)} query={query} />
              </span>
              <span className="text-sm font-medium truncate">
                <HighlightText text={issue.title} query={query} />
              </span>
            </div>
            <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
              <StatusBadge status={issue.display} kind="issue" className="text-3xs px-1.5 py-0" />
              {/* The issue field it matched on, named, or else the customer. */}
              {issue.matchedField ? (
                <>
                  <span className="text-border">&middot;</span>
                  <span className="truncate">
                    {issue.matchedField.label}:{" "}
                    <HighlightText text={issue.matchedField.value} query={query} />
                  </span>
                </>
              ) : issue.customer ? (
                <>
                  <span className="text-border">&middot;</span>
                  <span className="truncate">
                    <HighlightText text={issue.customer} query={query} />
                  </span>
                </>
              ) : null}
              <span className="text-border">&middot;</span>
              <FormattedDate date={issue.createdAt} variant="date" />
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground/30 group-hover:text-muted-foreground transition-colors shrink-0 ml-3" />
        </div>
      ))}
    </ResultSection>
  );
}

// --- Project Results ---

export function ProjectResults({
  projects,
  query,
  onNavigate,
}: {
  projects: ProjectResult[];
  query: string;
  onNavigate: (url: string) => void;
}) {
  return (
    <ResultSection
      icon={<ProjectsIcon className="w-4 h-4" />}
      title="Projects"
      count={projects.length}
    >
      {projects.map((project) => (
        <div
          key={project.id}
          className="flex items-center justify-between rounded-lg p-3 hover:bg-accent cursor-pointer transition-colors group"
          onClick={() => onNavigate(project.href)}
        >
          <div className="min-w-0 flex-1">
            <span className="text-sm font-medium truncate">
              <HighlightText text={project.name} query={query} />
            </span>
            <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
              {project.stage && <span>{project.stage}</span>}
              {project.customerName && (
                <>
                  {project.stage && <span className="text-border">&middot;</span>}
                  <span className="truncate">
                    <HighlightText text={project.customerName} query={query} />
                  </span>
                </>
              )}
              {project.archived && (
                <Badge variant="muted" className="text-3xs px-1.5 py-0">
                  Archived
                </Badge>
              )}
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground/30 group-hover:text-muted-foreground transition-colors shrink-0 ml-3" />
        </div>
      ))}
    </ResultSection>
  );
}

// --- Vendor Results ---

export function VendorResults({
  vendors,
  query,
  onNavigate,
}: {
  vendors: VendorResult[];
  query: string;
  onNavigate: (url: string) => void;
}) {
  return (
    <ResultSection
      icon={<VendorsIcon className="w-4 h-4" />}
      title="Vendors"
      count={vendors.length}
    >
      {vendors.map((vendor) => (
        <div
          key={vendor.id}
          className="flex items-center justify-between rounded-lg p-3 hover:bg-accent cursor-pointer transition-colors group"
          onClick={() => onNavigate(vendor.href)}
        >
          <div className="min-w-0 flex-1">
            <span className="text-sm font-medium truncate">
              <HighlightText text={vendor.name} query={query} />
            </span>
            {(vendor.contactName || vendor.website) && (
              <div className="mt-1 truncate text-xs text-muted-foreground">
                <HighlightText text={vendor.contactName ?? vendor.website ?? ""} query={query} />
              </div>
            )}
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground/30 group-hover:text-muted-foreground transition-colors shrink-0 ml-3" />
        </div>
      ))}
    </ResultSection>
  );
}

// --- Part Results ---

export function PartResults({
  parts,
  query,
  onNavigate,
}: {
  parts: PartResult[];
  query: string;
  onNavigate: (url: string) => void;
}) {
  return (
    <ResultSection icon={<PartsIcon className="w-4 h-4" />} title="Parts" count={parts.length}>
      {parts.map((part) => (
        <div
          key={part.id}
          className="flex items-center justify-between rounded-lg p-3 hover:bg-accent cursor-pointer transition-colors group"
          onClick={() => onNavigate(`/parts?partId=${part.id}`)}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-muted-foreground">
                <HighlightText text={part.partNumber} query={query} />
              </span>
              <span className="text-sm font-medium truncate">
                <HighlightText text={part.name} query={query} />
              </span>
            </div>
            <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
              <span>{partCategoryLabel(part.category)}</span>
              <span className="text-border">&middot;</span>
              <span className="font-mono">Rev {part.revision}</span>
              <StatusBadge
                status={part.lifecycleState}
                kind="lifecycle"
                className="text-3xs px-1.5 py-0"
              />
              {part.unitCost !== null && (
                <>
                  <span className="text-border">&middot;</span>
                  <span className="font-mono">${part.unitCost.toFixed(2)}</span>
                </>
              )}
              <span className="text-border">&middot;</span>
              <FormattedDate date={part.updatedAt} variant="date" />
            </div>
            {part.description && (
              <p className="text-xs text-muted-foreground mt-1 line-clamp-1">
                <HighlightText text={part.description} query={query} />
              </p>
            )}
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground/30 group-hover:text-muted-foreground transition-colors shrink-0 ml-3" />
        </div>
      ))}
    </ResultSection>
  );
}

// --- BOM Results ---

export function BOMResults({
  boms,
  query,
  onNavigate,
}: {
  boms: BOMResult[];
  query: string;
  onNavigate: (url: string) => void;
}) {
  return (
    <ResultSection
      icon={<Package className="w-4 h-4" />}
      title="Bills of Materials"
      count={boms.length}
    >
      {boms.map((bom) => (
        <div
          key={bom.id}
          className="flex items-center justify-between rounded-lg p-3 hover:bg-accent cursor-pointer transition-colors group"
          onClick={() => onNavigate(`/boms/${bom.id}`)}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium truncate">
                <HighlightText text={bom.name} query={query} />
              </span>
              <span className="text-xs font-mono text-muted-foreground">Rev {bom.revision}</span>
            </div>
            <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
              <StatusBadge status={bom.status} kind="bom" className="text-3xs px-1.5 py-0" />
              <span className="text-border">&middot;</span>
              <FormattedDate date={bom.updatedAt} variant="date" />
            </div>
            {bom.description && (
              <p className="text-xs text-muted-foreground mt-1 line-clamp-1">
                <HighlightText text={bom.description} query={query} />
              </p>
            )}
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground/30 group-hover:text-muted-foreground transition-colors shrink-0 ml-3" />
        </div>
      ))}
    </ResultSection>
  );
}

// --- Folder Results ---

export function FolderResults({
  folders,
  query,
  onNavigate,
}: {
  folders: FolderResult[];
  query: string;
  onNavigate: (url: string) => void;
}) {
  return (
    <ResultSection icon={<FolderOpen className="w-4 h-4" />} title="Folders" count={folders.length}>
      {folders.map((folder) => (
        <div
          key={folder.id}
          className="flex items-center justify-between rounded-lg p-3 hover:bg-accent cursor-pointer transition-colors group"
          onClick={() => onNavigate(`/vault?folderId=${folder.id}`)}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-muted-foreground shrink-0" />
              <span className="text-sm font-medium truncate">
                <HighlightText text={folder.name} query={query} />
              </span>
            </div>
            <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
              <span className="truncate">
                <HighlightText text={folder.path} query={query} />
              </span>
              <span className="text-border">&middot;</span>
              <FormattedDate date={folder.updatedAt} variant="date" />
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground/30 group-hover:text-muted-foreground transition-colors shrink-0 ml-3" />
        </div>
      ))}
    </ResultSection>
  );
}
