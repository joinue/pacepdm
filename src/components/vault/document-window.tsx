"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { FileText, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ImageViewer } from "@/components/ui/image-viewer";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import { isSolidWorks, type PreviewKind } from "@/lib/file-preview";
import { CadWindow, FileViewer, PRELIMINARY_LABEL } from "./file-viewer";
import { PdfWindow } from "./pdf-viewer-lazy";

/**
 * One document over the whole page, opened from a list: a share link's part
 * or release documents (docs/plans/file-viewing.md, Stage 4). A PDF opens in
 * the PDF window, a picture in the zoom viewer and a 3D model in the 3D
 * window; a text file gets a window of the same shape. Closed with its button, Esc, or for a
 * picture a swipe.
 *
 * `url` may be a route that redirects to a short-lived storage link (the
 * share file route): each load asks it again, so nothing expires while the
 * window is open.
 */
export interface DocumentWindowProps {
  previewType: PreviewKind;
  url: string;
  fileType: string;
  fileName: string;
  isPreliminary?: boolean;
  /** False on a share link with downloads off: no "Open in the browser". */
  allowDownload?: boolean;
  /**
   * A line under the title about what is shown: which exported copy stands in
   * for a SOLIDWORKS file. PDF, 3D and text windows.
   */
  notice?: React.ReactNode;
  /** Picture window only: buttons in its header, e.g. "Open 3D model". */
  actions?: React.ReactNode;
  onClose: () => void;
}

export function DocumentWindow({
  previewType,
  url,
  fileType,
  fileName,
  isPreliminary = false,
  allowDownload = true,
  notice,
  actions,
  onClose,
}: DocumentWindowProps) {
  const [pdfFailed, setPdfFailed] = useState(false);

  if (previewType === "pdf" && !pdfFailed) {
    return (
      <PdfWindow
        url={url}
        fileName={fileName}
        allowDownload={allowDownload}
        isPreliminary={isPreliminary}
        notice={notice}
        onClose={onClose}
        onFailed={() => setPdfFailed(true)}
      />
    );
  }

  if (previewType === "cad") {
    return (
      <CadWindow
        url={url}
        fileType={fileType}
        fileName={fileName}
        isPreliminary={isPreliminary}
        preliminaryLabel={PRELIMINARY_LABEL}
        notice={notice}
        onClose={onClose}
      />
    );
  }

  if (previewType === "image") {
    // A SOLIDWORKS document is shown by the picture saved inside it. That
    // picture is not the document, so it is not offered as a download.
    const picture = isSolidWorks(fileType);
    const name = picture ? `${fileName} · preview picture saved in the file` : fileName;
    return (
      <ImageViewer
        images={[
          {
            id: "document",
            src: url,
            name: isPreliminary ? `${PRELIMINARY_LABEL} · ${name}` : name,
            downloadHref: allowDownload && !picture ? url : undefined,
          },
        ]}
        activeId="document"
        actions={actions}
        onActiveChange={(id) => {
          if (id === null) onClose();
        }}
      />
    );
  }

  return (
    <WindowFrame
      fileName={fileName}
      isPreliminary={isPreliminary}
      notice={notice}
      onClose={onClose}
    >
      {pdfFailed ? (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
          <FileText className="size-10 text-muted-foreground/30" />
          <p className="text-sm text-muted-foreground">This PDF could not be shown here.</p>
          {allowDownload && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm text-primary underline"
            >
              Open the PDF
            </a>
          )}
        </div>
      ) : (
        <div className="absolute inset-0 overflow-auto p-2">
          {/* The frame draws the PRELIMINARY band under its title, as the
              PDF window does, so the viewer is not asked to draw it again. */}
          <FileViewer
            previewType={previewType}
            url={url}
            fileType={fileType}
            fileName={fileName}
            allowDownload={allowDownload}
          />
        </div>
      )}
    </WindowFrame>
  );
}

/** The window around a text file: the same shape as the PDF and 3D windows. */
function WindowFrame({
  fileName,
  isPreliminary,
  notice,
  onClose,
  children,
}: {
  fileName: string;
  isPreliminary: boolean;
  notice?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={fileName}
      className="fixed inset-0 z-50 flex flex-col bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
    >
      <div className="flex shrink-0 items-center gap-1 bg-card px-2 py-1.5 shadow-soft">
        <MiddleTruncate text={fileName} className="min-w-0 flex-1 text-sm font-medium" />
        <Button
          variant="ghost"
          size="icon-sm"
          className="pointer-coarse:size-10"
          aria-label="Close"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      {isPreliminary && (
        <div className="shrink-0 bg-destructive/10 px-3 py-1 text-center text-2xs font-medium text-destructive">
          {PRELIMINARY_LABEL}
        </div>
      )}
      {notice && <div className="shrink-0 bg-card px-3 py-1.5 text-xs">{notice}</div>}
      <div className="relative min-h-0 flex-1">{children}</div>
    </div>,
    document.body
  );
}
