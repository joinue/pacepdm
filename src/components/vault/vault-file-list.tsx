"use client";
import { HelpArticleLink } from "@/components/help/help-article-link";

import React, { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FormattedDate } from "@/components/ui/formatted-date";
import { SectionLabel } from "@/components/ui/section-label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import {
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  Clock,
  Download,
  Eye,
  File,
  FileText,
  FolderInput,
  FolderOpen,
  GitBranch,
  ImagePlus,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  MoreHorizontal,
  Pencil,
  Shield,
  Trash2,
  XCircle,
} from "@/components/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { VaultBrowserState } from "@/hooks/use-vault-browser";
import type { VaultSortKey } from "@/hooks/vault/use-vault-filter";
import { useHoverIntent } from "@/hooks/use-hover-intent";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";
import { isReleasedState } from "@/lib/lifecycle-states";
import { releaseStanding } from "@/lib/released-version";
import { REVISION_AND_VERSION_HELP, revisionAndVersionShort } from "@/lib/revision-label";
import type { FileItem, FolderItem } from "./vault-types";
import { folderSummary, formatFileSize, shortFolderPath } from "./vault-types";
import { FolderAccessDialog } from "./folder-access-dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import { VaultListSkeleton } from "./vault-list-skeleton";
import type { MetadataFieldDef } from "@/lib/metadata-fields";
import { formatPropertyValue } from "@/hooks/vault/use-property-columns";

/*
 * Scanning the vault is reading names, so no name is ever cut short: names
 * wrap instead. On a desktop the table is fixed-layout, so the Name column
 * takes whatever width the others leave and the table never scrolls sideways.
 * As the panel narrows, Part # (below lg) and then Size and Modified (below
 * xl) leave their columns and move into the grey line under the name, so the
 * information stays on screen instead of being pushed off it.
 */
const COL = {
  partNumber: "hidden lg:table-cell",
  sizeAndDate: "hidden xl:table-cell",
  // Chosen property columns take Size and Modified's place at xl; those two
  // then always sit in the line under the name.
  property: "hidden xl:table-cell",
} as const;

/**
 * How many columns are showing, for the rows that span the table. A span
 * wider than the visible columns makes the browser invent empty ones, which
 * squeezes every real column to the left. Same breakpoints as `COL`.
 */
function useVisibleColumns(propertyColumns: number): number {
  const lg = useMediaQuery("(min-width: 64rem)");
  const xl = useMediaQuery("(min-width: 80rem)");
  return 6 + (lg ? 1 : 0) + (xl ? (propertyColumns > 0 ? propertyColumns : 2) : 0);
}

/**
 * The chosen properties in the line under a name: all of them on a phone,
 * and on a desktop only below xl, where their columns are not shown.
 */
function PropertyMeta({
  file,
  fields,
  className,
}: {
  file: FileItem;
  fields: MetadataFieldDef[];
  className?: string;
}) {
  return (
    <>
      {fields.map((field) => {
        const value = formatPropertyValue(field, file.properties?.[field.id]);
        if (!value) return null;
        return (
          <span key={field.id} className={className}>
            {field.name}: <span className="text-foreground">{value}</span>
          </span>
        );
      })}
    </>
  );
}

// Supabase's joined `folder:folders(...)` embed is typed loosely and may
// arrive as either a single object or a single-element array depending on
// the FK cardinality inference. Normalize at read-time so the rendering
// code can treat it as a plain optional record.
function getFolderRef(file: FileItem): { id: string; name: string; path: string } | null {
  const f = file.folder as
    | { id: string; name: string; path: string }
    | Array<{ id: string; name: string; path: string }>
    | null
    | undefined;
  if (!f) return null;
  if (Array.isArray(f)) return f[0] ?? null;
  return f;
}

interface VaultFileListProps {
  vault: VaultBrowserState;
  userId: string;
}

/** A file's icon or thumbnail. `size` is the box: 8 in the table, 10 in the phone list. */
function FileThumb({
  file,
  onRefresh,
  size,
}: {
  file: FileItem;
  onRefresh: () => void;
  size: "sm" | "md";
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  // Set true when the <img> for an existing thumbnailUrl fails to load.
  // Falls back to the category-icon branch — which has the upload
  // affordance — so a stuck/corrupt thumbnailKey isn't a dead end from
  // the list view either.
  const [imageBroken, setImageBroken] = useState(false);
  const box = size === "sm" ? "size-8" : "size-10";
  const icon = size === "sm" ? "size-6" : "size-7";

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const img = e.target.files?.[0];
    if (!img) return;
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("image", img);
      const res = await fetch(`/api/files/${file.id}/thumbnail/set`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to upload thumbnail");
        return;
      }
      toast.success("Thumbnail updated");
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to upload thumbnail");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  if (file.thumbnailUrl && !imageBroken) {
    return (
      <div className={cn("relative shrink-0 overflow-hidden rounded-md bg-fill", box)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={file.thumbnailUrl}
          alt=""
          className="h-full w-full object-cover"
          onError={() => setImageBroken(true)}
        />
      </div>
    );
  }
  // No thumbnail: show the generic icon with a hover overlay that opens a
  // hidden file picker. Frozen files can't have their thumbnail changed
  // (enforced server-side), so we hide the affordance for them to avoid
  // the extra round-trip failure.
  const canUpload = !file.isFrozen;
  return (
    <div className={cn("group relative flex shrink-0 items-center justify-center", box)}>
      {file.category === "PART" || file.category === "ASSEMBLY" || file.category === "MODEL_3D" ? (
        <File className={cn(icon, "text-warning")} />
      ) : file.category === "DRAWING" || file.category === "DRAWING_2D" ? (
        <FileText className={cn(icon, "text-success")} />
      ) : (
        <FileText className={cn(icon, "text-muted-foreground")} />
      )}
      {canUpload && (
        <>
          <button
            type="button"
            title="Set thumbnail"
            aria-label="Set thumbnail"
            onClick={(e) => {
              e.stopPropagation();
              inputRef.current?.click();
            }}
            disabled={uploading}
            className="absolute inset-0 flex items-center justify-center rounded-md bg-black/50 text-white opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:opacity-100 focus:opacity-100"
          >
            {uploading ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ImagePlus className="size-4" />
            )}
          </button>
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/jpg,image/webp"
            className="hidden"
            onClick={(e) => e.stopPropagation()}
            onChange={handleUpload}
          />
        </>
      )}
    </div>
  );
}

/** A folder's icon, with a lock when its access is restricted. */
function FolderGlyph({
  active,
  restricted,
  up,
  size,
}: {
  active: boolean;
  restricted?: boolean;
  up?: boolean;
  size: "sm" | "md";
}) {
  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center justify-center",
        size === "sm" ? "size-8" : "size-10"
      )}
    >
      <FolderOpen
        className={cn(size === "sm" ? "size-6" : "size-7", active ? "text-primary" : "text-info")}
      />
      {restricted && (
        <Lock className="absolute right-0 bottom-0 size-3 text-warning" aria-label="Restricted" />
      )}
      {up && <ArrowUp className="absolute right-0 bottom-0 size-3 text-muted-foreground" />}
    </div>
  );
}

/**
 * Who holds a checked-out file, as a tinted label rather than red text in
 * brackets: blue when it is you (you can check it in), amber when it is
 * someone else (you have to wait).
 */
function CheckoutBadge({ file, userId }: { file: FileItem; userId: string }) {
  if (!file.isCheckedOut) return null;
  const mine = file.checkedOutById === userId;
  return (
    <Badge variant={mine ? "info" : "warning"}>
      <Lock aria-hidden="true" />
      {mine ? "Checked out by you" : `Checked out by ${file.checkedOutBy?.fullName ?? "someone"}`}
    </Badge>
  );
}

function ApprovalBadges({ file }: { file: FileItem }) {
  return (
    <>
      {file.approvalStatus === "PENDING" && (
        <Badge variant="warning">
          <Clock aria-hidden="true" />
          Pending
        </Badge>
      )}
      {file.approvalStatus === "REJECTED" && (
        <Badge variant="error">
          <XCircle aria-hidden="true" />
          Rejected
        </Badge>
      )}
    </>
  );
}

/**
 * "Released: B" on a row that is in work with a released version behind it.
 * The row's own state and revision describe the unapproved work; this is the
 * one to build from, and it used to appear nowhere once a file was reopened.
 */
function ReleasedBehindBadge({ file }: { file: FileItem }) {
  const standing = releaseStanding(file);
  if (standing.kind !== "in-work") return null;
  return (
    <Badge
      variant="outline"
      title={`Version ${standing.releasedVersion} is the released one. Open the file to get it.`}
    >
      Released: {file.releasedRevision ?? `v${standing.releasedVersion}`}
    </Badge>
  );
}

/** "in …/Release/Mechanical": the folder a file lives in, shown in the flat views. */
function FolderLink({
  folder,
  vault,
}: {
  folder: { id: string; name: string; path: string };
  vault: VaultBrowserState;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        vault.navigateToFolder({ id: folder.id, name: folder.name });
      }}
      className="mt-1 block max-w-full text-left text-xs font-normal break-words text-muted-foreground hover:text-foreground hover:underline"
      title={folder.path}
    >
      in {shortFolderPath(folder.path, folder.name)}
    </button>
  );
}

function FileContextMenu({
  file,
  vault,
  userId,
  touch,
}: {
  file: FileItem;
  vault: VaultBrowserState;
  userId: string;
  /** A 44px target for a finger, in the phone list. */
  touch?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className={cn("shrink-0 p-0", touch ? "size-11" : "size-8")}
            aria-label={`Actions for ${file.name}`}
            onClick={(e) => e.stopPropagation()}
          >
            <MoreHorizontal className="size-4" />
          </Button>
        }
      />
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          onClick={(e) => {
            e.stopPropagation();
            vault.selectFile(file.id);
          }}
        >
          <Eye className="mr-2 size-4" />
          Details
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={(e) => {
            e.stopPropagation();
            vault.handleDownload(file.id);
          }}
        >
          <Download className="mr-2 size-4" />
          Download
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {/* A frozen file (Released, Obsolete) cannot be checked out, renamed
            or moved, and a Released one cannot be deleted: the server refuses
            each. The menu used to offer them all, and Check Out even showed
            "Checked out by you" for a moment before the refusal. A released
            file is offered the way to change it instead. */}
        {!file.isCheckedOut && !file.isFrozen && (
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              vault.handleCheckout(file.id);
            }}
          >
            <LogOut className="mr-2 size-4" />
            Check Out
          </DropdownMenuItem>
        )}
        {!file.isCheckedOut && isReleasedState(file.lifecycleState) && (
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              vault.startRevision(file.id, file.name);
            }}
          >
            <GitBranch className="mr-2 size-4" />
            Start a revision…
          </DropdownMenuItem>
        )}
        {file.isCheckedOut && file.checkedOutById === userId && (
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              vault.setCheckInFileId(file.id);
            }}
          >
            <LogIn className="mr-2 size-4" />
            Check In
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onClick={(e) => {
            e.stopPropagation();
            vault.openTransitionDialog(file.id, file.name, file.lifecycleId ?? null);
          }}
        >
          <ArrowRightLeft className="mr-2 size-4" />
          Change State
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {!file.isFrozen && (
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              vault.setRenameTarget({ id: file.id, name: file.name, type: "file" });
              vault.setNewName(file.name);
            }}
          >
            <Pencil className="mr-2 size-4" />
            Rename
          </DropdownMenuItem>
        )}
        {/* A released file can be moved: where it is filed is not what was
            released. Renaming it is still refused, above. */}
        <DropdownMenuItem
          onClick={(e) => {
            e.stopPropagation();
            vault.openMoveDialog(file.id, file.name);
          }}
        >
          <FolderInput className="mr-2 size-4" />
          Move
        </DropdownMenuItem>
        {!isReleasedState(file.lifecycleState) && (
          <DropdownMenuItem
            className="text-destructive"
            onClick={(e) => {
              e.stopPropagation();
              vault.setDeleteTarget({ id: file.id, name: file.name, type: "file" });
            }}
          >
            <Trash2 className="mr-2 size-4" />
            Delete
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function FolderContextMenu({
  folder,
  vault,
  onManageAccess,
  touch,
}: {
  folder: { id: string; name: string };
  vault: VaultBrowserState;
  onManageAccess: (folder: { id: string; name: string }) => void;
  touch?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className={cn("shrink-0 p-0", touch ? "size-11" : "size-8")}
            aria-label={`Actions for ${folder.name}`}
            onClick={(e) => e.stopPropagation()}
          >
            <MoreHorizontal className="size-4" />
          </Button>
        }
      />
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          onClick={(e) => {
            e.stopPropagation();
            vault.setRenameTarget({ id: folder.id, name: folder.name, type: "folder" });
            vault.setNewName(folder.name);
          }}
        >
          <Pencil className="mr-2 size-4" />
          Rename
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={(e) => {
            e.stopPropagation();
            onManageAccess(folder);
          }}
        >
          <Shield className="mr-2 size-4" />
          Manage access
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-destructive"
          onClick={(e) => {
            e.stopPropagation();
            vault.setDeleteTarget({ id: folder.id, name: folder.name, type: "folder" });
          }}
        >
          <Trash2 className="mr-2 size-4" />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * A column header that sorts the list: ascending, descending, then back to
 * the default. Drawn like `TableSortHead` (the arrow on the sorted column,
 * faint under the pointer on the others); the vault keeps its own because of
 * that third click.
 */
function SortHead({
  label,
  sortKey,
  vault,
  className,
}: {
  label: string;
  sortKey: VaultSortKey;
  vault: VaultBrowserState;
  className?: string;
}) {
  const active = vault.sort?.key === sortKey ? vault.sort.dir : null;
  const Icon = active === "desc" ? ArrowDown : ArrowUp;
  return (
    <TableHead
      className={className}
      aria-sort={active === "asc" ? "ascending" : active === "desc" ? "descending" : undefined}
    >
      <button
        type="button"
        onClick={() => vault.toggleSort?.(sortKey)}
        className={cn(
          "group/sort inline-flex max-w-full items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-4 focus-visible:ring-focus-ring",
          active && "text-foreground"
        )}
      >
        {label}
        <Icon
          aria-hidden="true"
          className={cn(
            "size-3 shrink-0 transition-opacity duration-150 ease-ios",
            active ? "opacity-100" : "opacity-0 group-hover/sort:opacity-60"
          )}
        />
      </button>
    </TableHead>
  );
}

/** The grey line under a name: items that wrap whole, never mid-word. */
function MetaLine({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-normal text-muted-foreground [&>*]:whitespace-nowrap",
        className
      )}
    >
      {children}
    </div>
  );
}

export function VaultFileList({ vault, userId }: VaultFileListProps) {
  const { filteredFiles, loading, loaded, selectedFile, selectedFiles, dragFileId, dropTargetId } =
    vault;
  const [accessFolder, setAccessFolder] = useState<{ id: string; name: string } | null>(null);
  const propertyFields = vault.propertyColumns;
  const hasProperties = propertyFields.length > 0;
  const columns = useVisibleColumns(propertyFields.length);
  // Size and Modified leave their columns while property columns are shown.
  const sizeAndDateCol = hasProperties ? "hidden" : COL.sizeAndDate;
  // A file row drags onto a folder to move it, with a mouse. On a touch
  // screen there is nowhere to drop it, and a draggable row turns a long
  // press into iOS lifting a ghost of the row, so only a fine pointer drags.
  const canDrag = useMediaQuery("(pointer: fine)");

  // Folders follow the Name sort; the other columns describe files only, so
  // folders keep their order above the files.
  const folders = useMemo<FolderItem[]>(() => {
    if (vault.sort?.key !== "name") return vault.folders;
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
    const sign = vault.sort.dir === "asc" ? 1 : -1;
    return [...vault.folders].sort((a, b) => sign * collator.compare(a.name, b.name));
  }, [vault.folders, vault.sort]);

  // A folder's listing starts when the pointer rests on its row, so the click
  // that opens it renders from a request already in flight.
  const hover = useHoverIntent(vault.prefetchFolder);
  const prefetchOn = (folderId: string) => ({
    onPointerEnter: () => hover.begin(folderId),
    onPointerLeave: hover.cancel,
    onPointerDown: () => hover.now(folderId),
  });
  const dropOn = (folderId: string) => ({
    onDragOver: (e: React.DragEvent) => vault.handleDragOver(e, folderId),
    onDragLeave: vault.handleDragLeave,
    onDrop: (e: React.DragEvent) => vault.handleDrop(e, folderId),
  });

  const isFlat = vault.viewMode !== "folder";
  // When inside a subfolder, expose the parent as a ".." row so users can
  // navigate up and drag files out by dropping onto it. On a phone the
  // toolbar's "‹ Parent" link does this job, so the row is desktop-only.
  const parentFolder =
    !isFlat && vault.breadcrumbs.length > 1
      ? vault.breadcrumbs[vault.breadcrumbs.length - 2]
      : null;
  const filtered = vault.searchQuery || vault.filterState !== "all";
  // Empty-state copy varies by context: a flat view with no rows means
  // "you have nothing in this category", which is different from "this
  // folder is empty" or "your filters excluded everything".
  const emptyMessage = filtered
    ? "No files match your filters."
    : isFlat
      ? vault.viewMode === "checkouts"
        ? "You have no files checked out."
        : "Nothing to show here."
      : "Empty folder.";
  const emptyMessageDesktop = filtered
    ? "No files match your filters."
    : isFlat
      ? vault.viewMode === "checkouts"
        ? "You have no files checked out."
        : "Nothing to show here."
      : "Empty folder. Create a subfolder or upload files.";
  // An empty folder is where a new team starts: say how files get in.
  const emptyHelp =
    !filtered && !isFlat ? (
      <span className="mt-1.5 block text-xs">
        <HelpArticleLink article="vault/upload-files-and-folders">
          How uploading works
        </HelpArticleLink>
      </span>
    ) : null;

  // The skeleton is for the very first load only. Later loads (a folder
  // opened, a refresh after an upload) keep what is on screen, rows or the
  // empty message, and fade it via the opacity transition below.
  const isInitialLoad = !loaded;
  const isEmpty = folders.length === 0 && filteredFiles.length === 0;

  // Phone list row: one recipe for folders and files, so the two read as one list.
  const phoneRow = (active: boolean) =>
    cn(
      "flex cursor-pointer items-center gap-3 rounded-lg py-2 pr-1 pl-2.5 transition-colors",
      active ? "bg-primary-tint" : "hover:bg-fill active:bg-fill"
    );

  return (
    <div className="flex gap-4">
      <div
        className={`min-w-0 flex-1 transition-opacity duration-150 ${loading && !isInitialLoad ? "opacity-60" : "opacity-100"}`}
      >
        {/* First load: the list's own shape, not a line of text. Later
            navigations keep the old rows and fade them instead. */}
        {isInitialLoad ? (
          <VaultListSkeleton />
        ) : (
          <>
            {/* Phone: one grouped list, folders then files, in the iOS manner. */}
            <div className="space-y-5 md:hidden">
              {isEmpty ? (
                // In the card the phone skeleton drew, so the list keeps its frame.
                <p className="rounded-card bg-card py-8 text-center text-sm text-muted-foreground shadow-soft">
                  {emptyMessage}
                  {emptyHelp}
                </p>
              ) : (
                <>
                  {folders.length > 0 && (
                    <section>
                      {filteredFiles.length > 0 && (
                        <SectionLabel className="mb-1.5 px-1">Folders</SectionLabel>
                      )}
                      <div className="rounded-card bg-card p-1 shadow-soft">
                        {folders.map((folder) => (
                          <div
                            key={folder.id}
                            className={phoneRow(dropTargetId === folder.id)}
                            onClick={() => vault.navigateToFolder(folder)}
                            {...prefetchOn(folder.id)}
                            {...dropOn(folder.id)}
                          >
                            <FolderGlyph
                              size="md"
                              active={dropTargetId === folder.id}
                              restricted={folder.isRestricted}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium break-words">{folder.name}</p>
                              <p className="text-xs text-muted-foreground">
                                {folderSummary(folder._count)}
                              </p>
                            </div>
                            <FolderContextMenu
                              folder={folder}
                              vault={vault}
                              onManageAccess={setAccessFolder}
                              touch
                            />
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                  {filteredFiles.length > 0 && (
                    <section>
                      {folders.length > 0 && (
                        <SectionLabel className="mb-1.5 px-1">Files</SectionLabel>
                      )}
                      <div className="rounded-card bg-card p-1 shadow-soft">
                        {filteredFiles.map((file) => {
                          const folderRef = isFlat ? getFolderRef(file) : null;
                          const latestVersion = file.versions[0];
                          return (
                            <div
                              key={file.id}
                              className={cn(
                                phoneRow(selectedFile === file.id),
                                dragFileId === file.id && "opacity-50"
                              )}
                              onClick={() => vault.selectFile(file.id)}
                              draggable={canDrag}
                              onDragStart={(e) => vault.handleDragStart(e, file.id)}
                              onDragEnd={vault.handleDragEnd}
                            >
                              <FileThumb file={file} onRefresh={vault.refresh} size="md" />
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium break-words">{file.name}</p>
                                <MetaLine>
                                  <StatusBadge status={file.lifecycleState} kind="lifecycle" />
                                  <ReleasedBehindBadge file={file} />
                                  <ApprovalBadges file={file} />
                                  <span className="font-mono">
                                    {revisionAndVersionShort(file.revision, file.currentVersion)}
                                  </span>
                                  {file.partNumber && <span>{file.partNumber}</span>}
                                  <PropertyMeta file={file} fields={propertyFields} />
                                  {latestVersion && (
                                    <span>{formatFileSize(latestVersion.fileSize)}</span>
                                  )}
                                  <FormattedDate date={file.updatedAt} variant="date" />
                                </MetaLine>
                                {file.isCheckedOut && (
                                  <MetaLine>
                                    <CheckoutBadge file={file} userId={userId} />
                                  </MetaLine>
                                )}
                                {folderRef && <FolderLink folder={folderRef} vault={vault} />}
                              </div>
                              <FileContextMenu file={file} vault={vault} userId={userId} touch />
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}
                </>
              )}
            </div>

            {/* Desktop table. Fixed layout: Name takes the remaining width and
            wraps, so the table never scrolls sideways. */}
            <div className="hidden md:block">
              <Table variant="flat" className="table-fixed">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      {filteredFiles.length > 0 && (
                        <Checkbox
                          checked={
                            selectedFiles.size === filteredFiles.length && filteredFiles.length > 0
                          }
                          onCheckedChange={vault.toggleSelectAll}
                        />
                      )}
                    </TableHead>
                    <TableHead className="w-12">
                      <span className="sr-only">Type</span>
                    </TableHead>
                    <SortHead label="Name" sortKey="name" vault={vault} />
                    <SortHead
                      label="Part #"
                      sortKey="partNumber"
                      vault={vault}
                      className={cn("w-36", COL.partNumber)}
                    />
                    {/* Two things, so two words: the released step and the
                        check-in. They were fused as "B.4" under "Rev". */}
                    <TableHead className="w-24" title={REVISION_AND_VERSION_HELP}>
                      Rev · version
                    </TableHead>
                    <TableHead className="w-32">State</TableHead>
                    {propertyFields.map((field) => (
                      <SortHead
                        key={field.id}
                        label={field.name}
                        sortKey={`prop:${field.id}`}
                        vault={vault}
                        className={cn("w-28", COL.property)}
                      />
                    ))}
                    <TableHead className={cn("w-24", sizeAndDateCol)}>Size</TableHead>
                    <SortHead
                      label="Modified"
                      sortKey="updatedAt"
                      vault={vault}
                      className={cn("w-32", sizeAndDateCol)}
                    />
                    <TableHead className="w-12">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isEmpty && !parentFolder ? (
                    <TableRow>
                      <TableCell
                        colSpan={columns}
                        className="py-8 text-center text-muted-foreground"
                      >
                        {emptyMessageDesktop}
                        {emptyHelp}
                      </TableCell>
                    </TableRow>
                  ) : (
                    <>
                      {parentFolder && (
                        <TableRow
                          className={cn(
                            "cursor-pointer",
                            dropTargetId === parentFolder.id &&
                              "bg-primary-tint ring-2 ring-primary ring-inset"
                          )}
                          onClick={() => vault.navigateToBreadcrumb(vault.breadcrumbs.length - 2)}
                          {...prefetchOn(parentFolder.id)}
                          {...dropOn(parentFolder.id)}
                        >
                          <TableCell />
                          <TableCell>
                            <FolderGlyph size="sm" up active={dropTargetId === parentFolder.id} />
                          </TableCell>
                          <TableCell
                            colSpan={columns - 2}
                            className="whitespace-normal text-muted-foreground"
                          >
                            <span className="font-medium">..</span>
                            <span className="ml-2 text-xs break-words">{parentFolder.name}</span>
                          </TableCell>
                        </TableRow>
                      )}
                      {parentFolder && isEmpty && (
                        <TableRow>
                          <TableCell
                            colSpan={columns}
                            className="py-6 text-center text-muted-foreground"
                          >
                            {emptyMessageDesktop}
                            {emptyHelp}
                          </TableCell>
                        </TableRow>
                      )}
                      {folders.map((folder) => (
                        <TableRow
                          key={folder.id}
                          className={cn(
                            "cursor-pointer",
                            dropTargetId === folder.id &&
                              "bg-primary-tint ring-2 ring-primary ring-inset"
                          )}
                          onClick={() => vault.navigateToFolder(folder)}
                          {...prefetchOn(folder.id)}
                          {...dropOn(folder.id)}
                        >
                          <TableCell />
                          <TableCell>
                            <FolderGlyph
                              size="sm"
                              active={dropTargetId === folder.id}
                              restricted={folder.isRestricted}
                            />
                          </TableCell>
                          <TableCell className="whitespace-normal">
                            <div className="font-medium break-words">{folder.name}</div>
                            <div className="text-xs text-muted-foreground">
                              {folderSummary(folder._count)}
                            </div>
                          </TableCell>
                          <TableCell className={COL.partNumber} />
                          <TableCell />
                          <TableCell />
                          {propertyFields.map((field) => (
                            <TableCell key={field.id} className={COL.property} />
                          ))}
                          <TableCell className={sizeAndDateCol} />
                          <TableCell className={sizeAndDateCol} />
                          <TableCell>
                            <FolderContextMenu
                              folder={folder}
                              vault={vault}
                              onManageAccess={setAccessFolder}
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                      {filteredFiles.map((file) => {
                        const latestVersion = file.versions[0];
                        const folderRef = isFlat ? getFolderRef(file) : null;
                        return (
                          <TableRow
                            key={file.id}
                            className={cn(
                              "cursor-pointer",
                              selectedFile === file.id && "bg-primary-tint",
                              dragFileId === file.id && "opacity-50"
                            )}
                            onClick={() => vault.selectFile(file.id)}
                            draggable
                            onDragStart={(e) => vault.handleDragStart(e, file.id)}
                            onDragEnd={vault.handleDragEnd}
                          >
                            <TableCell onClick={(e) => e.stopPropagation()}>
                              <Checkbox
                                checked={selectedFiles.has(file.id)}
                                onCheckedChange={() => vault.toggleFileSelect(file.id)}
                              />
                            </TableCell>
                            <TableCell>
                              <FileThumb file={file} onRefresh={vault.refresh} size="sm" />
                            </TableCell>
                            <TableCell className="whitespace-normal">
                              <div className="font-medium break-words">{file.name}</div>
                              {/* Shown when the panel is too narrow for their columns. */}
                              <MetaLine className={hasProperties ? undefined : "xl:hidden"}>
                                {file.partNumber && (
                                  <span className="lg:hidden">{file.partNumber}</span>
                                )}
                                <PropertyMeta
                                  file={file}
                                  fields={propertyFields}
                                  className="xl:hidden"
                                />
                                {latestVersion && (
                                  <span>{formatFileSize(latestVersion.fileSize)}</span>
                                )}
                                <FormattedDate date={file.updatedAt} variant="date" />
                              </MetaLine>
                              {file.isCheckedOut && (
                                <MetaLine>
                                  <CheckoutBadge file={file} userId={userId} />
                                </MetaLine>
                              )}
                              {folderRef && <FolderLink folder={folderRef} vault={vault} />}
                            </TableCell>
                            <TableCell
                              className={cn("whitespace-normal break-words", COL.partNumber)}
                            >
                              {file.partNumber || "—"}
                            </TableCell>
                            <TableCell className="font-mono text-xs whitespace-nowrap">
                              {revisionAndVersionShort(file.revision, file.currentVersion)}
                            </TableCell>
                            <TableCell className="whitespace-normal">
                              <div className="flex flex-wrap items-center gap-1">
                                <StatusBadge status={file.lifecycleState} kind="lifecycle" />
                                <ReleasedBehindBadge file={file} />
                                <ApprovalBadges file={file} />
                              </div>
                            </TableCell>
                            {propertyFields.map((field) => (
                              <TableCell
                                key={field.id}
                                className={cn("whitespace-normal break-words", COL.property)}
                              >
                                {formatPropertyValue(field, file.properties?.[field.id]) || "—"}
                              </TableCell>
                            ))}
                            <TableCell className={sizeAndDateCol}>
                              {latestVersion ? formatFileSize(latestVersion.fileSize) : "—"}
                            </TableCell>
                            <TableCell
                              className={cn("text-xs text-muted-foreground", sizeAndDateCol)}
                            >
                              <FormattedDate date={file.updatedAt} variant="date" />
                            </TableCell>
                            <TableCell>
                              <FileContextMenu file={file} vault={vault} userId={userId} />
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </>
                  )}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </div>

      <FolderAccessDialog
        open={!!accessFolder}
        onOpenChange={(open) => {
          if (!open) setAccessFolder(null);
        }}
        folderId={accessFolder?.id ?? null}
        folderName={accessFolder?.name ?? ""}
        onChanged={() => vault.refresh()}
      />
    </div>
  );
}
