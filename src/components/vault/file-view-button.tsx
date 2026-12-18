"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Eye, Loader2 } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { errorMessage, fetchJson } from "@/lib/api-client";
import { extensionOf, isSolidWorks, previewKindFor, type PreviewKind } from "@/lib/file-preview";
import { DocumentWindow } from "./document-window";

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
  return `No preview for .${preview.fileType || "unknown"} files.`;
}

/**
 * "View" on a file listed away from the vault (an ECO's affected items, a
 * release's files): asks the preview route for a link when it is pressed, so
 * a page left open does not hold an expired one, then opens the file over
 * the page. `version` opens that version; without it, the current one.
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
  } | null>(null);

  if (!mayPreview(fileName)) return null;

  async function handleClick() {
    setOpening(true);
    try {
      const preview = await fetchJson<Preview>(
        `/api/files/${fileId}/preview${version ? `?version=${version}` : ""}`
      );
      if (!preview.canPreview || !preview.previewType || !preview.url) {
        toast.info(noPreviewMessage(preview));
        return;
      }
      setOpen({
        previewType: preview.previewType,
        url: preview.url,
        fileType: preview.fileType ?? extensionOf(fileName),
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
          fileName={fileName}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}
