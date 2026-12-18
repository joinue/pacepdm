"use client";

import { useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Eye, Loader2 } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { errorMessage, fetchJson } from "@/lib/api-client";
import { extensionOf, isSolidWorks, previewKindFor, type PreviewKind } from "@/lib/file-preview";
import { DocumentWindow } from "./document-window";
import type { FileCopy } from "./neutral-copy-notice";

interface Preview {
  canPreview: boolean;
  previewType?: PreviewKind;
  fileType?: string;
  url?: string;
  reason?: string;
}

/** Whether a file of this name has anything the viewer could show. */
export function mayPreview(fileName: string): boolean {
  const ext = extensionOf(fileName);
  return previewKindFor(ext) !== null || isSolidWorks(ext);
}

/** What to say when the server has no preview for a file. */
export function noPreviewMessage(preview: Pick<Preview, "reason" | "fileType">): string {
  if (preview.reason === "thumbnail-is-current-version") {
    return "No preview for this version: the picture saved in the file shows the current one.";
  }
  if (isSolidWorks(preview.fileType ?? "")) {
    return "No preview: no picture is saved in this file, and no exported copy was found.";
  }
  return `No preview for .${preview.fileType || "unknown"} files.`;
}

/**
 * "View" on a file listed away from the vault (an ECO's affected items, a
 * release's files): asks the preview route for a link when it is pressed, so
 * a page left open does not hold an expired one, then opens the file over
 * the page. `version` opens that version; without it, the current one.
 *
 * A SOLIDWORKS drawing opens its exported PDF when the vault panel would show
 * it (`/api/files/[fileId]/copies`, `showFirst`), and says so above the PDF,
 * with a warning when the copy is older than the drawing's latest change.
 * Only for the drawing's current version: copies are matched to that one.
 *
 * Renders nothing for a type the viewer cannot show.
 */
export function FileViewButton({
  fileId,
  fileName,
  version,
  className,
}: {
  fileId: string;
  fileName: string;
  version?: number;
  className?: string;
}) {
  const [opening, setOpening] = useState(false);
  const [open, setOpen] = useState<{
    previewType: PreviewKind;
    url: string;
    fileType: string;
    name: string;
    copy: FileCopy | null;
  } | null>(null);

  if (!mayPreview(fileName)) return null;

  async function handleClick() {
    setOpening(true);
    try {
      const drawing = extensionOf(fileName) === "slddrw";
      const [preview, copies] = await Promise.all([
        fetchJson<Preview>(`/api/files/${fileId}/preview${version ? `?version=${version}` : ""}`),
        drawing
          ? fetchJson<{ copies: FileCopy[]; showFirst: boolean }>(`/api/files/${fileId}/copies`)
          : null,
      ]);
      // The preview route says when `version` is not the current one; the
      // copies stand beside the current version only.
      const copy =
        copies?.showFirst && preview.reason !== "thumbnail-is-current-version"
          ? (copies.copies[0] ?? null)
          : null;
      if (copy) {
        const copyPreview = await fetchJson<Preview>(`/api/files/${copy.id}/preview`);
        if (copyPreview.canPreview && copyPreview.previewType && copyPreview.url) {
          setOpen({
            previewType: copyPreview.previewType,
            url: copyPreview.url,
            fileType: copyPreview.fileType ?? extensionOf(copy.name),
            name: copy.name,
            copy,
          });
          return;
        }
      }
      if (!preview.canPreview || !preview.previewType || !preview.url) {
        toast.info(noPreviewMessage(preview));
        return;
      }
      setOpen({
        previewType: preview.previewType,
        url: preview.url,
        fileType: preview.fileType ?? extensionOf(fileName),
        name: fileName,
        copy: null,
      });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setOpening(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className={className}
        onClick={handleClick}
        disabled={opening}
        aria-label={`View ${fileName}`}
      >
        {opening ? <Loader2 className="animate-spin" /> : <Eye />}
        View
      </Button>
      {open && (
        <DocumentWindow
          previewType={open.previewType}
          url={open.url}
          fileType={open.fileType}
          fileName={open.name}
          notice={open.copy && <CopyNotice copy={open.copy} drawingName={fileName} />}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

/** Above an exported copy shown for a drawing: never a silent swap. */
function CopyNotice({ copy, drawingName }: { copy: FileCopy; drawingName: string }) {
  return (
    <div className="space-y-0.5">
      <p className="wrap-anywhere">
        The exported copy of {drawingName}
        {copy.revision ? `, rev ${copy.revision}` : ""}
        {copy.folderPath ? `, from ${copy.folderPath}` : ""}.
      </p>
      {copy.stale && (
        <p className="flex items-start gap-1.5 font-medium text-warning">
          <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          This copy was checked in before the latest change to the drawing. It may not match it.
        </p>
      )}
    </div>
  );
}
