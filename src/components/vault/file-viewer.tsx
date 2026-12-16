"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText } from "@/components/icons";
import { cn } from "@/lib/utils";
import type { PreviewKind } from "@/lib/file-preview";
import { CadViewer } from "./cad-viewer-lazy";

/**
 * One file, drawn in the browser: a PDF, a picture, the start of a text file
 * or a 3D model. The only component that draws a file's contents; the vault
 * panel, the inline preview (parts, approvals) and the share page all render
 * it (docs/plans/file-viewing.md, Stage 0).
 *
 * Callers keep what is theirs: fetching the preview, the "no preview" state
 * and its buttons, and the page around it. `className` sizes the box the file
 * is drawn in.
 */
export interface FileViewerProps {
  previewType: PreviewKind;
  /** A short-lived signed URL for the file (or its preview picture). */
  url: string;
  /** The file's extension; the 3D viewer parses by it. */
  fileType: string;
  fileName: string;
  /**
   * Not the released version. The viewer labels it itself, so the label
   * survives any page or full-window view it is put in
   * (docs/decisions/supplier-access.md: every renderer must stamp it).
   */
  isPreliminary?: boolean;
  /**
   * False on a share link with downloads turned off: the viewer then offers
   * no way to open or save the file, not even as an error fallback.
   */
  allowDownload?: boolean;
  /**
   * Signed URLs expire after five minutes. When loading fails, the viewer
   * asks for a fresh one once, through this, before giving up.
   */
  onLinkExpired?: () => Promise<string | null>;
  /** A picture that would not load even with a fresh link. */
  onImageBroken?: () => void;
  /** The 3D viewer's thumbnail capture: see `CadViewer`. */
  fileId?: string;
  autoCaptureThumbnail?: boolean;
  onThumbnailCaptured?: () => void;
  className?: string;
}

/** How much of a text file is shown. The whole file is still downloaded. */
export const TEXT_PREVIEW_CHARS = 200_000;

export const PRELIMINARY_LABEL = "PRELIMINARY — NOT FOR PRODUCTION";

export function FileViewer({
  previewType,
  url,
  fileType,
  fileName,
  isPreliminary = false,
  allowDownload = true,
  onLinkExpired,
  onImageBroken,
  fileId,
  autoCaptureThumbnail,
  onThumbnailCaptured,
  className,
}: FileViewerProps) {
  const [current, refresh] = useFreshUrl(url, onLinkExpired);

  let body: React.ReactNode;
  if (previewType === "image") {
    body = (
      <div
        className={cn("flex w-full items-center justify-center rounded-lg bg-fill p-2", className)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a signed storage URL; next/image would need every storage host configured */}
        <img
          src={current}
          alt={fileName}
          className="max-w-full max-h-full object-contain rounded"
          onError={() => {
            void refresh().then((renewed) => {
              if (!renewed) onImageBroken?.();
            });
          }}
        />
      </div>
    );
  } else if (previewType === "pdf") {
    body = (
      <object
        data={current}
        type="application/pdf"
        aria-label={fileName}
        className={cn("w-full min-h-100 rounded-lg", className)}
      >
        <div className="flex flex-col items-center justify-center h-full gap-3 p-4">
          <FileText className="w-10 h-10 text-muted-foreground/30" />
          <p className="text-sm text-muted-foreground">This browser cannot show the PDF here.</p>
          {allowDownload && (
            <a
              href={current}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm text-primary underline"
            >
              Open the PDF
            </a>
          )}
        </div>
      </object>
    );
  } else if (previewType === "cad") {
    body = (
      <CadViewer
        url={current}
        fileType={fileType}
        className={className}
        fileId={fileId}
        autoCaptureThumbnail={autoCaptureThumbnail}
        onThumbnailCaptured={onThumbnailCaptured}
      />
    );
  } else {
    body = <TextView url={current} refresh={refresh} className={className} />;
  }

  if (!isPreliminary) return body;
  return (
    <div className="relative w-full">
      {body}
      <span className="pointer-events-none absolute top-2 left-2 rounded bg-card px-1.5 py-0.5 text-2xs font-medium text-destructive shadow-soft whitespace-nowrap">
        {PRELIMINARY_LABEL}
      </span>
    </div>
  );
}

/**
 * The URL to load from, and a way to swap it for a fresh one. `refresh`
 * resolves true when there is a new URL to try; it asks once per URL the
 * caller passes in, so a file that is genuinely broken does not loop.
 */
function useFreshUrl(
  url: string,
  onLinkExpired?: () => Promise<string | null>
): [string, () => Promise<boolean>] {
  const [renewed, setRenewed] = useState<{ from: string; to: string } | null>(null);
  const asked = useRef<string | null>(null);
  // Callers pass an inline function; holding it in a ref keeps `refresh`
  // stable, so the text view's fetch does not re-run on every render.
  const ask = useRef(onLinkExpired);
  useEffect(() => {
    ask.current = onLinkExpired;
  });
  const current = renewed?.from === url ? renewed.to : url;

  const refresh = useCallback(async () => {
    if (!ask.current || asked.current === url) return false;
    asked.current = url;
    const fresh = await ask.current().catch(() => null);
    if (!fresh || fresh === url) return false;
    setRenewed({ from: url, to: fresh });
    return true;
  }, [url]);

  return [current, refresh];
}

function TextView({
  url,
  refresh,
  className,
}: {
  url: string;
  refresh: () => Promise<boolean>;
  className?: string;
}) {
  const [state, setState] = useState<{ url: string; text: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    // lint-conventions-allow: raw-fetch — a signed storage URL that answers
    // with the file's text; fetchJson would try to parse it as JSON.
    fetch(url, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then((t) => setState({ url, text: t.slice(0, TEXT_PREVIEW_CHARS) }))
      .catch(async (err) => {
        if (err?.name === "AbortError") return;
        // A fresh link changes `url`, which runs this effect again.
        if (await refresh()) return;
        setState({ url, text: "This file could not be loaded." });
      });
    return () => controller.abort();
  }, [url, refresh]);

  if (state?.url !== url) {
    return <p className="text-sm text-muted-foreground text-center py-4">Loading...</p>;
  }
  return (
    <pre
      className={cn(
        "w-full text-xs bg-fill rounded-lg p-3 overflow-auto whitespace-pre-wrap font-mono",
        className
      )}
    >
      {state.text}
    </pre>
  );
}
