"use client";

import { useState } from "react";
import { DocumentWindow } from "@/components/vault/document-window";
import type { PreviewKind } from "@/lib/file-preview";

/**
 * "View" on a document row of a part or release link: opens the document over
 * the page. `viewUrl` is the share file route, which signs a storage link at
 * the moment it is asked, so a page left open for an hour still opens.
 */
export function DocumentViewButton({
  previewType,
  viewUrl,
  fileType,
  fileName,
  isPreliminary = false,
  allowDownload,
}: {
  previewType: PreviewKind;
  viewUrl: string;
  fileType: string;
  fileName: string;
  isPreliminary?: boolean;
  allowDownload: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`View ${fileName}`}
        className="text-xs underline underline-offset-2 hover:text-foreground text-muted-foreground pointer-coarse:py-2"
      >
        View
      </button>
      {open && (
        <DocumentWindow
          previewType={previewType}
          url={viewUrl}
          fileType={fileType}
          fileName={fileName}
          isPreliminary={isPreliminary}
          allowDownload={allowDownload}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
