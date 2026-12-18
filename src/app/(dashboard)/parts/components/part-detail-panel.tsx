"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { Separator } from "@/components/ui/separator";
import { WhereUsedSection } from "@/components/where-used-section";
import { fileRoleLabel } from "@/lib/file-roles";
import { RecordHistory } from "@/components/history/record-history";
import type { PartWhereUsed } from "@/lib/where-used";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Download,
  FileText,
  Link,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  VendorsIcon,
  X,
  Package,
} from "@/components/icons";
import { ThumbnailPicker } from "@/components/ui/entity-thumbnail";
import { ShareDialog } from "@/components/share/share-dialog";
import { AddToPackageDialog } from "@/components/share/add-to-package-dialog";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { isReleasedState } from "@/lib/lifecycle-states";
import { pickPartDocumentVersion } from "@/lib/released-version";
import type { PartDetail, PartDocument, PartVendorLink } from "../parts-types";
import { CATEGORIES, categoryVariants } from "../parts-types";
import { documentStanding } from "../document-standing";

interface PartDetailPanelProps {
  detail: PartDetail | null;
  loading: boolean;
  partWhereUsed: PartWhereUsed | null;
  /** The where-used read failed: say so, never "not used anywhere". */
  whereUsedFailed?: boolean;
  onClose: () => void;
  /** Called with the chosen image; the page owns the upload. */
  onThumbnailUpload: (file: File) => void;
  onShowLinkFile: () => void;
  onShowAddVendor: () => void;
  onUnlinkFile: (fileId: string) => void;
  onDeleteVendorLink: (linkId: string) => void;
  onPreviewFile: (file: PartDocument) => void;
  onNavigatePartDetail: (partId: string) => void;
  /** Declare/undeclare the part as an end item. */
  onToggleEndItem: (isEndItem: boolean) => void;
  /** Open the part form on this part. Absent when the person cannot edit. */
  onEdit?: () => void;
  /** Delete this part. Absent when the person cannot edit. */
  onDelete?: () => void;
}

export function PartDetailPanel({
  detail,
  loading,
  partWhereUsed,
  whereUsedFailed = false,
  onClose,
  onThumbnailUpload,
  onShowLinkFile,
  onShowAddVendor,
  onUnlinkFile,
  onDeleteVendorLink,
  onPreviewFile,
  onNavigatePartDetail,
  onToggleEndItem,
  onEdit,
  onDelete,
}: PartDetailPanelProps) {
  const router = useRouter();
  const [shareOpen, setShareOpen] = useState(false);
  const [packageOpen, setPackageOpen] = useState(false);
  const { can } = usePermissions();
  // Hides a button the user cannot use. The server is the boundary — the
  // share route declares SHARE_CREATE itself.
  const canShare = can(PERMISSIONS.SHARE_CREATE);

  if (loading || !detail) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // What the document package will hold, by the rule the package itself uses
  // (lib/part-package.ts): each file at its released version, nothing for a
  // file never released or obsolete. Said before the download, because a zip
  // that is quietly one drawing short looks complete.
  const packaged = detail.files.filter(
    (pf) => pickPartDocumentVersion(pf.file, false) !== null
  ).length;
  const leftOut = detail.files.length - packaged;

  return (
    <div className="h-full overflow-y-auto">
      <div className="p-4 space-y-4">
        {/* Header with thumbnail */}
        <div className="flex items-start gap-3">
          <ThumbnailPicker
            src={detail.thumbnailUrl}
            kind="part"
            size="md"
            label={`Change image for ${detail.partNumber}`}
            onSelect={onThumbnailUpload}
          />
          <div className="min-w-0 flex-1">
            <p className="font-mono text-sm text-muted-foreground">{detail.partNumber}</p>
            <p className="font-semibold truncate">{detail.name}</p>
            <div className="flex items-center gap-1.5 mt-1">
              <Badge
                variant={categoryVariants[detail.category] || "secondary"}
                className="text-4xs"
              >
                {CATEGORIES.find((c) => c.value === detail.category)?.label}
              </Badge>
              <StatusBadge status={detail.lifecycleState} kind="lifecycle" className="text-4xs" />
              {/* The revision is what a reader checks first, so it sits with
                  the state rather than below as a lone property. */}
              <span className="font-mono text-xs text-muted-foreground">Rev {detail.revision}</span>
            </div>
          </div>
          {/* The part's own actions, here where the part is open. Edit used to
              be reachable only from the row's menu in the list behind. */}
          <div className="flex shrink-0 items-center gap-1">
            {onEdit && (
              <Button variant="outline" size="sm" onClick={onEdit}>
                <Pencil className="w-3.5 h-3.5 mr-1.5" /> Edit
              </Button>
            )}
            {(canShare || onDelete) && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button variant="ghost" size="icon-sm" aria-label="More actions">
                      <MoreHorizontal className="w-4 h-4" />
                    </Button>
                  }
                />
                <DropdownMenuContent align="end" className="w-auto min-w-52">
                  {/*
                    Supplier handoff. A share link resolves the part's released
                    documents at view time, so a supplier who bookmarks it sees
                    the revision that is current then. The zip is the same
                    package for anyone who would rather attach it to an email.
                    See src/lib/part-package.ts.
                  */}
                  {canShare && (
                    <DropdownMenuItem onClick={() => setShareOpen(true)}>
                      <Link className="w-3.5 h-3.5 mr-2" /> Share with supplier
                    </DropdownMenuItem>
                  )}
                  {/* Several parts to one supplier: one link to a package. */}
                  {canShare && (
                    <DropdownMenuItem onClick={() => setPackageOpen(true)}>
                      <Package className="w-3.5 h-3.5 mr-2" /> Add to package…
                    </DropdownMenuItem>
                  )}
                  {canShare && (
                    <DropdownMenuItem render={<a href={`/api/parts/${detail.id}/zip`} download />}>
                      <Download className="w-3.5 h-3.5 mr-2" /> Download document package
                    </DropdownMenuItem>
                  )}
                  {canShare && onDelete && <DropdownMenuSeparator />}
                  {onDelete && (
                    <DropdownMenuItem className="text-destructive" onClick={onDelete}>
                      <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <Button variant="ghost" size="icon-xs" onClick={onClose} aria-label="Close">
              <X className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>

        {detail.description && (
          <p className="text-sm text-muted-foreground">{detail.description}</p>
        )}

        {canShare && leftOut > 0 && (
          <p className="text-xs text-muted-foreground" data-testid="package-note">
            {packaged === 0
              ? "No document of this part has been released, so the package and a supplier link would be empty."
              : `The package holds ${packaged} released ${packaged === 1 ? "document" : "documents"}. ${leftOut} left out: not released, or obsolete.`}
          </p>
        )}

        {/*
          End item designation. Deliberately declared here rather than
          inferred from whether anything uses the part: a spare you sell is
          both a component and a product, and no arrangement of BOM rows can
          tell you which parts you sell. See
          docs/decisions/bom-structure.md.
        */}
        {/* Properties. End item is one of them: a yes/no about the part,
            with what it means on hover rather than in a card of its own. */}
        <div className="grid grid-cols-2 items-center gap-y-2 text-sm">
          <Tooltip>
            <TooltipTrigger
              render={
                <label
                  htmlFor="part-end-item"
                  className="w-fit cursor-help text-muted-foreground underline decoration-dotted underline-offset-4"
                >
                  End item
                </label>
              }
            />
            <TooltipContent className="max-w-64">
              Sold or shipped on its own. Its BOM is listed as a product, even when the part is also
              used inside something else.
            </TooltipContent>
          </Tooltip>
          <Checkbox
            id="part-end-item"
            checked={detail.isEndItem === true}
            onCheckedChange={(checked) => onToggleEndItem(checked === true)}
          />
          <span className="text-muted-foreground">Unit</span>
          <span>{detail.unit}</span>
          {detail.material && (
            <>
              <span className="text-muted-foreground">Material</span>
              <span>{detail.material}</span>
            </>
          )}
          {detail.unitCost != null && (
            <>
              <span className="text-muted-foreground">Cost</span>
              <span className="font-mono">${detail.unitCost.toFixed(2)}</span>
            </>
          )}
          {detail.weight != null && (
            <>
              <span className="text-muted-foreground">Weight</span>
              <span>
                {detail.weight} {detail.weightUnit}
              </span>
            </>
          )}
        </div>

        <Separator />

        {/* Linked Files */}
        <LinkedFilesSection
          files={detail.files}
          hiddenFiles={detail.hiddenFiles ?? 0}
          partIsReleased={isReleasedState(detail.lifecycleState)}
          onShowLinkFile={onShowLinkFile}
          onPreviewFile={onPreviewFile}
          onUnlinkFile={onUnlinkFile}
        />

        <Separator />

        {/* Vendors */}
        <VendorsSection
          vendors={detail.vendors}
          onShowAddVendor={onShowAddVendor}
          onDeleteVendorLink={onDeleteVendorLink}
        />

        <Separator />

        {/* Where Used */}
        {partWhereUsed &&
        partWhereUsed.boms.length + partWhereUsed.parentParts.length + partWhereUsed.ecos.length >
          0 ? (
          <WhereUsedSection
            boms={partWhereUsed.boms}
            parentParts={partWhereUsed.parentParts}
            ecos={partWhereUsed.ecos}
            onNavigateBom={(bomId) => router.push(`/boms/${bomId}`)}
            onNavigatePart={(partId) => onNavigatePartDetail(partId)}
            onNavigateEco={(ecoId) => router.push(`/ecos/${ecoId}`)}
          />
        ) : whereUsedFailed ? (
          <p role="alert" className="text-xs text-destructive">
            Where this part is used could not be loaded. Reopen the part to try again, and do not
            take this as &ldquo;not used anywhere&rdquo;.
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">Not used anywhere yet.</p>
        )}

        <Separator />

        {/* The part's own record: how it reached this revision, the ECOs that
            carried it, and its documents' releases. */}
        <div>
          <p className="mb-2 text-xs font-semibold text-muted-foreground">History</p>
          <RecordHistory
            key={`${detail.revision}:${detail.lifecycleState}:${detail.updatedAt}:${detail.files.length}`}
            url={`/api/parts/${detail.id}/history`}
          />
        </div>

        {detail.notes && (
          <>
            <Separator />
            <div>
              <p className="text-xs font-semibold text-muted-foreground mb-1">Notes</p>
              <p className="text-sm text-muted-foreground">{detail.notes}</p>
            </div>
          </>
        )}
      </div>

      <ShareDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        resourceType="part"
        resourceId={detail.id}
        resourceName={`${detail.partNumber} rev ${detail.revision}: ${detail.name}`}
      />
      <AddToPackageDialog
        open={packageOpen}
        onOpenChange={setPackageOpen}
        items={[{ itemType: "part", itemId: detail.id }]}
        what={detail.partNumber}
        defaultName={`${detail.partNumber} package`}
      />
    </div>
  );
}

function LinkedFilesSection({
  files,
  hiddenFiles,
  partIsReleased,
  onShowLinkFile,
  onPreviewFile,
  onUnlinkFile,
}: {
  files: PartDetail["files"];
  /** Linked documents in folders this person cannot open. */
  hiddenFiles: number;
  partIsReleased: boolean;
  onShowLinkFile: () => void;
  onPreviewFile: (file: PartDocument) => void;
  onUnlinkFile: (fileId: string) => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <p className="text-xs font-semibold text-muted-foreground">Files</p>
        <Button variant="ghost" size="icon-xs" aria-label="Link a file" onClick={onShowLinkFile}>
          <Plus className="w-3 h-3" />
        </Button>
      </div>
      {hiddenFiles > 0 && (
        <p className="mb-1.5 text-xs text-muted-foreground" data-testid="hidden-files">
          {hiddenFiles === 1
            ? "1 more document is linked, in a folder you cannot open."
            : `${hiddenFiles} more documents are linked, in folders you cannot open.`}
        </p>
      )}
      {files.length === 0 ? (
        hiddenFiles === 0 && <p className="text-xs text-muted-foreground">No files linked.</p>
      ) : (
        <div className="space-y-1.5">
          {files.map((pf) => {
            const f = pf.file;
            const standing = documentStanding(f, partIsReleased);
            return (
              <div key={pf.id} className="flex items-start gap-2 text-sm group">
                <FileText className="mt-0.5 w-3.5 h-3.5 text-muted-foreground shrink-0" />
                {/* Opens the released version when there is one: this is the
                    path someone building the part takes. */}
                <button className="min-w-0 flex-1 text-left" onClick={() => onPreviewFile(f)}>
                  <span className="block truncate hover:underline">{f.name}</span>
                  <span
                    className={`block text-xs ${standing.warn ? "text-destructive" : "text-muted-foreground"}`}
                  >
                    {standing.text}
                  </span>
                </button>
                <span className="mt-0.5 text-3xs text-muted-foreground">
                  {fileRoleLabel(pf.role)}
                </span>
                <button
                  onClick={() => onUnlinkFile(f.id)}
                  aria-label={`Unlink ${f.name}`}
                  className="mt-0.5 opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100 text-muted-foreground hover:text-destructive"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function VendorsSection({
  vendors,
  onShowAddVendor,
  onDeleteVendorLink,
}: {
  vendors: PartVendorLink[];
  onShowAddVendor: () => void;
  onDeleteVendorLink: (linkId: string) => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <p className="text-xs font-semibold text-muted-foreground">Vendors</p>
        <Button variant="ghost" size="icon-xs" onClick={onShowAddVendor}>
          <Plus className="w-3 h-3" />
        </Button>
      </div>
      {vendors.length === 0 ? (
        <p className="text-xs text-muted-foreground">No vendors added.</p>
      ) : (
        <div className="space-y-2">
          {vendors.map((v) => (
            <div key={v.id} className="text-sm bg-fill rounded-lg p-2 group relative">
              <div className="flex items-center gap-1.5">
                <VendorsIcon className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                <span className="font-medium">{v.vendor?.name ?? "(unknown vendor)"}</span>
                {v.isPrimary && (
                  <Badge variant="info" className="text-4xs px-1 py-0">
                    Primary
                  </Badge>
                )}
              </div>
              {v.vendorPartNumber && (
                <p className="text-xs text-muted-foreground mt-0.5 ml-5">
                  PN: {v.vendorPartNumber}
                </p>
              )}
              <div className="flex gap-3 ml-5 mt-0.5 text-xs text-muted-foreground">
                {v.unitCost != null && <span>${v.unitCost.toFixed(2)}</span>}
                {v.leadTimeDays != null && <span>{v.leadTimeDays}d lead</span>}
              </div>
              <button
                onClick={() => onDeleteVendorLink(v.id)}
                className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100 text-muted-foreground hover:text-destructive"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
