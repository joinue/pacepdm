"use client";
import { HelpButton } from "@/components/help/help-button";

import React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ArrowLeft,
  ChevronLeft,
  Columns,
  Download,
  FolderDown,
  Package,
  FolderOpen,
  FolderPlus,
  Search,
  Trash2,
  Upload,
  VaultIcon,
} from "@/components/icons";
import type { VaultBrowserState } from "@/hooks/use-vault-browser";
import { useHoverIntent } from "@/hooks/use-hover-intent";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { AddToPackageDialog } from "@/components/share/add-to-package-dialog";
import { cn } from "@/lib/utils";
import { VAULT_ROOT_NAME, vaultHref } from "./vault-location";
import type { BreadcrumbEntry } from "./vault-types";

interface VaultToolbarProps {
  vault: VaultBrowserState;
}

// Human-readable metadata for each flat (cross-folder) view the vault can
// render. Keeping this map alongside the toolbar means adding a new flat
// view (e.g. "recent", "in WIP") is a single entry rather than a scatter
// of ad-hoc conditionals.
const FLAT_VIEW_META: Record<
  Exclude<VaultBrowserState["viewMode"], "folder">,
  { title: string; description: string }
> = {
  checkouts: {
    title: "My checked-out files",
    description: "Files you've checked out across every folder, oldest first.",
  },
  trash: {
    title: "Recently deleted",
    description:
      "Deleted files, newest first. Restoring puts a file back in the folder it came from.",
  },
};

export function VaultToolbar({ vault }: VaultToolbarProps) {
  const { can } = usePermissions();
  const canUpload = can(PERMISSIONS.FILE_UPLOAD);
  const canCreateFolder = can(PERMISSIONS.FOLDER_CREATE);
  const canDelete = can(PERMISSIONS.FILE_DELETE);
  const canShare = can(PERMISSIONS.SHARE_CREATE);
  const [packageOpen, setPackageOpen] = React.useState(false);
  const flatMeta = vault.viewMode !== "folder" ? FLAT_VIEW_META[vault.viewMode] : null;
  const isFlat = flatMeta !== null;
  const selected = vault.selectedFiles.size;

  return (
    <div className="space-y-4">
      {/* Header: where you are on a line of its own, then the title row. The
          title and the actions never share a line with the trail, so a long
          folder name wraps under its own heading instead of squeezing the
          trail and pushing the buttons onto a second row. */}
      <div>
        {isFlat ? (
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 mb-1 h-7 px-2 text-muted-foreground hover:text-foreground"
            onClick={vault.exitFlatView}
          >
            <ArrowLeft className="mr-1 size-4" />
            Back to vault
          </Button>
        ) : (
          <VaultTrail vault={vault} />
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            {isFlat && flatMeta ? (
              <>
                <h1 className="text-xl font-bold break-words sm:text-2xl">{flatMeta.title}</h1>
                <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">
                  {flatMeta.description}
                </p>
              </>
            ) : (
              <div className="flex items-start gap-2">
                <VaultTitle vault={vault} />
                <HelpButton
                  article="vault/check-out-and-check-in"
                  label="How the vault works"
                  className="mt-1"
                />
              </div>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {selected > 0 && (
              <>
                <ToolbarAction
                  label={vault.bulkDownloading ? "Preparing..." : `Download (${selected})`}
                  icon={Download}
                  onClick={vault.handleBulkDownload}
                  disabled={vault.bulkDownloading}
                />
                {/* Several files to one supplier: one link to a package. */}
                {canShare && (
                  <ToolbarAction
                    label={`Share (${selected})`}
                    icon={Package}
                    onClick={() => setPackageOpen(true)}
                  />
                )}
                {canDelete && (
                  <ToolbarAction
                    label={`Delete (${selected})`}
                    icon={Trash2}
                    variant="destructive"
                    onClick={() => vault.setShowBulkDeleteConfirm(true)}
                  />
                )}
              </>
            )}
            {/* Folder-scoped actions (download folder, create folder, upload)
                don't make sense in flat views — there's no single source/dest
                folder — so we hide them. Exiting the flat view brings them
                back. The folder-download button is also hidden at the vault
                root to discourage "download everything" misclicks. */}
            {!isFlat && vault.canDownloadFolder && (
              <ToolbarAction
                label={vault.folderDownloading ? "Preparing..." : "Download folder"}
                hint="Download this folder and everything inside it as a ZIP"
                icon={FolderDown}
                onClick={vault.handleFolderDownload}
                disabled={vault.folderDownloading}
              />
            )}
            {!isFlat && canCreateFolder && (
              <ToolbarAction
                label="New folder"
                icon={FolderPlus}
                onClick={() => vault.setShowCreateFolder(true)}
              />
            )}
            {!isFlat && canDelete && (
              <ToolbarAction
                label="Trash"
                hint="Files that have been deleted but can still be restored"
                icon={Trash2}
                onClick={() => vault.enterFlatView("trash")}
              />
            )}
            {!isFlat && canUpload && (
              <Button size="sm" aria-label="Upload" onClick={() => vault.setShowUpload(true)}>
                <Upload className="size-4 sm:mr-1" />
                <span className="hidden sm:inline">Upload</span>
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Search & Filter. Hidden in the trash: those controls filter the
          vault's own file list, which the trash view doesn't populate, so
          they would silently do nothing. */}
      {!vault.selectedFile && vault.viewMode !== "trash" && (
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              type="search"
              placeholder={
                vault.metadataFields.length > 0
                  ? "Search name, part number or properties"
                  : "Search name or part number"
              }
              value={vault.searchQuery}
              onChange={(e) => vault.setSearchQuery(e.target.value)}
              className="pl-9 h-9"
            />
          </div>
          {vault.lifecycleStates.length > 1 && (
            <Select
              value={vault.filterState}
              onValueChange={(v) => vault.setFilterState(v ?? "all")}
            >
              <SelectTrigger className="w-full sm:w-40 h-9">
                <SelectValue placeholder="All states">
                  {(v) => (v === "all" ? "All states" : (v as string))}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All states</SelectItem>
                {vault.lifecycleStates.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {vault.metadataFields.length > 0 && <PropertyColumnsMenu vault={vault} />}
        </div>
      )}
      <AddToPackageDialog
        open={packageOpen}
        onOpenChange={setPackageOpen}
        items={[...vault.selectedFiles].map((itemId) => ({ itemType: "file" as const, itemId }))}
        what={`${selected} file${selected === 1 ? "" : "s"}`}
        defaultName={`${selected} file${selected === 1 ? "" : "s"} for a supplier`}
      />
    </div>
  );
}

/**
 * Which custom properties the file list shows as columns. Up to four; the
 * rest of the list stays the same. Kept in this browser, per person.
 */
function PropertyColumnsMenu({ vault }: VaultToolbarProps) {
  const shown = new Set(vault.propertyColumns.map((f) => f.id));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 shrink-0"
            aria-label="Choose property columns"
          />
        }
      >
        <Columns className="size-4" />
        Columns
        {shown.size > 0 && <span className="text-muted-foreground">{shown.size}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            {vault.propertyColumnsFull ? "Four at most. Untick one to swap." : "Show as columns"}
          </DropdownMenuLabel>
          {vault.metadataFields.map((field) => (
            <DropdownMenuCheckboxItem
              key={field.id}
              checked={shown.has(field.id)}
              disabled={!shown.has(field.id) && vault.propertyColumnsFull}
              closeOnClick={false}
              onCheckedChange={() => vault.togglePropertyColumn(field.id)}
            >
              {field.name}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * A secondary toolbar action: a round icon button, like a Mac toolbar, until
 * the panel is wide enough (xl) for its label too. The label is always the
 * accessible name, and the tooltip when only the icon shows.
 */
function ToolbarAction({
  label,
  hint,
  icon: Icon,
  onClick,
  disabled,
  variant = "outline",
  className,
}: {
  label: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  disabled?: boolean;
  variant?: "outline" | "destructive";
  className?: string;
}) {
  return (
    <>
      <Button
        variant={variant}
        size="icon-sm"
        className={cn("xl:hidden", className)}
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        title={hint ?? label}
      >
        <Icon className="size-4" />
      </Button>
      <Button
        variant={variant}
        size="sm"
        className={cn("hidden xl:inline-flex", className)}
        onClick={onClick}
        disabled={disabled}
        title={hint}
      >
        <Icon className="mr-1 size-4" />
        {label}
      </Button>
    </>
  );
}

/**
 * Where the current folder sits: the folders above it, on a small line over
 * the title, the way Finder's path bar and an iOS large title do it. The
 * current folder is not repeated here — it is the `<h1>` below.
 *
 * Every folder above the current one is shown, however deep: in a PDM tree
 * the levels in between are often what tells two similar folders apart, so
 * none of them hide behind a menu. A long trail wraps onto a second line
 * rather than cutting names short.
 *
 * Ancestor crumbs are real links to the folder's URL, so they open in a new
 * tab and take keyboard focus; a plain click navigates in place, through the
 * unsaved-edits check. Resting the pointer on one starts that folder's
 * listing ahead of the click. Each crumb is also a drop target for files.
 *
 * On a phone the trail gives way to an iOS back button. It is a button, not
 * a link: the trail's links stay the one set of links to these folders.
 */
function VaultTrail({ vault }: VaultToolbarProps) {
  const items = vault.breadcrumbs;
  const hover = useHoverIntent(vault.prefetchFolder);
  if (items.length <= 1) return null;

  const root = items[0];
  // Every folder between the vault and the current one, in order.
  const ancestors = items.slice(1, -1);
  const up = items[items.length - 2];

  const hrefFor = (entry: BreadcrumbEntry) =>
    vaultHref({ viewMode: "folder", folderId: entry.id, fileId: null }, root.id);

  // A plain click navigates in place. A modified or middle click is the
  // browser's (new tab, new window), and the link's real href takes it there.
  const navigateOnClick = (index: number) => (e: React.MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    vault.navigateToBreadcrumb(index);
  };

  const dropTarget = (entry: BreadcrumbEntry) => ({
    onDragOver: (e: React.DragEvent) => vault.handleDragOver(e, entry.id),
    onDragLeave: vault.handleDragLeave,
    onDrop: (e: React.DragEvent) => vault.handleDrop(e, entry.id),
    className: cn("min-w-0", vault.dropTargetId === entry.id && "rounded px-1 ring-2 ring-primary"),
  });
  const prefetchOn = (entry: BreadcrumbEntry) => ({
    onPointerEnter: () => hover.begin(entry.id),
    onPointerLeave: hover.cancel,
  });
  const separator = <BreadcrumbSeparator className="shrink-0" />;

  return (
    <div className="mb-1">
      <button
        type="button"
        onClick={() => vault.navigateToBreadcrumb(items.length - 2)}
        aria-label={`Back to ${up.name}`}
        className="-ml-1.5 flex max-w-full items-center text-sm text-primary sm:hidden"
      >
        <ChevronLeft className="size-5 shrink-0" aria-hidden="true" />
        <span className="truncate">{up.name}</span>
      </button>
      <Breadcrumb className="hidden min-w-0 sm:block">
        <BreadcrumbList className="gap-x-1 gap-y-0.5 text-sm">
          <BreadcrumbItem {...dropTarget(root)}>
            <BreadcrumbLink
              href={hrefFor(root)}
              onClick={navigateOnClick(0)}
              aria-label={VAULT_ROOT_NAME}
              className="flex items-center gap-1.5 text-muted-foreground"
              {...prefetchOn(root)}
            >
              <VaultIcon className="size-4 shrink-0" aria-hidden="true" />
              <span aria-hidden="true">{VAULT_ROOT_NAME}</span>
            </BreadcrumbLink>
          </BreadcrumbItem>

          {ancestors.map((entry, i) => (
            <React.Fragment key={entry.id}>
              {separator}
              <BreadcrumbItem {...dropTarget(entry)}>
                <BreadcrumbLink
                  href={hrefFor(entry)}
                  onClick={navigateOnClick(i + 1)}
                  className="break-words text-muted-foreground"
                  {...prefetchOn(entry)}
                >
                  {entry.name}
                </BreadcrumbLink>
              </BreadcrumbItem>
            </React.Fragment>
          ))}
          {separator}
        </BreadcrumbList>
      </Breadcrumb>
    </div>
  );
}

/**
 * The current folder's name as the page's `<h1>`: the vault's own mark at
 * the root, a folder below it. It wraps rather than truncating — it is the
 * one name on the page that must always be read whole.
 */
function VaultTitle({ vault }: VaultToolbarProps) {
  const items = vault.breadcrumbs;
  const current = items[items.length - 1];
  const atRoot = items.length <= 1;
  const Icon = atRoot ? VaultIcon : FolderOpen;
  return (
    <h1
      aria-current="page"
      className="flex min-w-0 items-start gap-2 text-xl font-bold text-foreground sm:text-2xl"
    >
      <Icon
        className={cn("mt-1 size-5 shrink-0 sm:size-6", !atRoot && "text-info")}
        aria-hidden="true"
      />
      <span className="min-w-0 break-words">{current.name}</span>
    </h1>
  );
}
