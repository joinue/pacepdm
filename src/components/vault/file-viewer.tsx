"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Box, FileText } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { PreviewKind } from "@/lib/file-preview";
import { useMediaQuery } from "@/hooks/use-media-query";
import { ImageViewer } from "@/components/ui/image-viewer";
import { CadViewer, CadWindow } from "./cad-viewer-lazy";
import { CadWindowFrame } from "./cad-window-frame";
import { PdfDocument, PdfFirstPage, PdfWindow } from "./pdf-viewer-lazy";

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
  /** The file's size in bytes, when known: says how much of a long text file is shown. */
  fileSize?: number | null;
  /** A picture that would not load even with a fresh link. */
  onImageBroken?: () => void;
  /**
   * A picture of a 3D model (its saved thumbnail). On a phone the model is
   * not loaded into the page: this and "View in 3D" stand in for it.
   */
  posterUrl?: string | null;
  /** The 3D viewer's thumbnail capture: see `CadViewer`. */
  fileId?: string;
  autoCaptureThumbnail?: boolean;
  onThumbnailCaptured?: () => void;
  className?: string;
}

/**
 * The 3D model's full window, for a caller that opens a model straight into
 * it (a share link's View). Handed out from here so this stays the one
 * module that reaches the renderers.
 */
export { CadWindow };

/** How much of a text file is fetched and shown: the first 256 KB, by a Range request. */
export const TEXT_PREVIEW_BYTES = 256 * 1024;

export const PRELIMINARY_LABEL = "PRELIMINARY: NOT FOR PRODUCTION";

export function FileViewer({
  previewType,
  url,
  fileType,
  fileName,
  isPreliminary = false,
  allowDownload = true,
  onLinkExpired,
  fileSize,
  onImageBroken,
  posterUrl,
  fileId,
  autoCaptureThumbnail,
  onThumbnailCaptured,
  className,
}: FileViewerProps) {
  const [current, refresh] = useFreshUrl(url, onLinkExpired);

  let body: React.ReactNode;
  if (previewType === "image") {
    body = (
      <PictureView
        url={current}
        fileName={fileName}
        isPreliminary={isPreliminary}
        allowDownload={allowDownload}
        className={className}
        onError={() => {
          void refresh().then((renewed) => {
            if (!renewed) onImageBroken?.();
          });
        }}
      />
    );
  } else if (previewType === "pdf") {
    body = (
      <PdfView
        url={current}
        refresh={refresh}
        fileName={fileName}
        isPreliminary={isPreliminary}
        allowDownload={allowDownload}
        className={className}
      />
    );
  } else if (previewType === "cad") {
    body = (
      <CadView
        url={current}
        fileType={fileType}
        fileName={fileName}
        isPreliminary={isPreliminary}
        posterUrl={posterUrl}
        className={className}
        fileId={fileId}
        autoCaptureThumbnail={autoCaptureThumbnail}
        onThumbnailCaptured={onThumbnailCaptured}
      />
    );
  } else {
    body = <TextView url={current} refresh={refresh} fileSize={fileSize} className={className} />;
  }

  // The PDF views draw the label themselves, clear of their controls.
  if (!isPreliminary || previewType === "pdf") return body;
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
  fileSize,
  className,
}: {
  url: string;
  refresh: () => Promise<boolean>;
  fileSize?: number | null;
  className?: string;
}) {
  const [state, setState] = useState<{ url: string; text: string; cut: boolean } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    // lint-conventions-allow: raw-fetch — a signed storage URL that answers
    // with the file's text; fetchJson would try to parse it as JSON. Only the
    // start is asked for: storage honours Range (docs/plans/file-viewing.md).
    fetch(url, {
      signal: controller.signal,
      headers: { Range: `bytes=0-${TEXT_PREVIEW_BYTES - 1}` },
    })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const bytes = new Uint8Array(await r.arrayBuffer()).subarray(0, TEXT_PREVIEW_BYTES);
        // A 206 is a part; a server that ignored Range sent it all.
        const cut =
          r.status === 206
            ? fileSize == null || fileSize > bytes.length
            : bytes.length >= TEXT_PREVIEW_BYTES;
        setState({ url, text: new TextDecoder().decode(bytes), cut });
      })
      .catch(async (err) => {
        if (err?.name === "AbortError") return;
        // A fresh link changes `url`, which runs this effect again.
        if (await refresh()) return;
        setState({ url, text: "This file could not be loaded.", cut: false });
      });
    return () => controller.abort();
  }, [url, refresh, fileSize]);

  if (state?.url !== url) {
    return <p className="text-sm text-muted-foreground text-center py-4">Loading...</p>;
  }
  return (
    <div className="w-full">
      <pre
        className={cn(
          "w-full text-xs bg-fill rounded-lg p-3 overflow-auto whitespace-pre-wrap font-mono",
          className
        )}
      >
        {state.text}
      </pre>
      {state.cut && (
        <p className="mt-1.5 text-xs text-muted-foreground">
          Showing the first 256 KB
          {fileSize ? ` of ${formatBytes(fileSize)}` : ""}. Download the file to read the rest.
        </p>
      )}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** A picture; a click or tap opens it in the zoom viewer. */
function PictureView({
  url,
  fileName,
  isPreliminary,
  allowDownload,
  className,
  onError,
}: {
  url: string;
  fileName: string;
  isPreliminary: boolean;
  allowDownload: boolean;
  className?: string;
  onError: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Zoom into ${fileName}`}
        className={cn(
          "flex w-full cursor-zoom-in items-center justify-center rounded-lg bg-fill p-2",
          className
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a signed storage URL; next/image would need every storage host configured */}
        <img
          src={url}
          alt={fileName}
          className="max-w-full max-h-full object-contain rounded"
          onError={onError}
        />
      </button>
      <ImageViewer
        images={[
          {
            id: "picture",
            src: url,
            // The viewer covers the page and its label, so it says it too.
            name: isPreliminary ? `${PRELIMINARY_LABEL} · ${fileName}` : fileName,
            downloadHref: allowDownload ? url : undefined,
          },
        ]}
        activeId={open ? "picture" : null}
        onActiveChange={(id) => setOpen(id !== null)}
      />
    </>
  );
}

/**
 * A PDF through pdf.js. At a desk, every page in the box with its controls
 * and a way to a full window. On a touch screen, page 1 as a picture that
 * scrolls with the page; a tap opens the full window. If pdf.js cannot open
 * the file (after one fresh link), the browser's own viewer, or a link to it.
 */
function PdfView({
  url,
  refresh,
  fileName,
  isPreliminary,
  allowDownload,
  className,
}: {
  url: string;
  refresh: () => Promise<boolean>;
  fileName: string;
  isPreliminary: boolean;
  allowDownload: boolean;
  className?: string;
}) {
  const touch = useMediaQuery("(pointer: coarse)");
  const [windowOpen, setWindowOpen] = useState(false);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = failedUrl === url;
  const onFailed = () => {
    void refresh().then((renewed) => {
      if (!renewed) setFailedUrl(url);
    });
  };

  if (failed) {
    if (touch) {
      return (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg bg-fill p-6 text-center">
          <FileText className="w-10 h-10 text-muted-foreground/30" />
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
      );
    }
    return (
      <object
        data={url}
        type="application/pdf"
        aria-label={fileName}
        className={cn("w-full min-h-100 rounded-lg", className)}
      >
        <div className="flex flex-col items-center justify-center h-full gap-3 p-4">
          <FileText className="w-10 h-10 text-muted-foreground/30" />
          <p className="text-sm text-muted-foreground">This browser cannot show the PDF here.</p>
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
      </object>
    );
  }

  return (
    <>
      {touch ? (
        <PdfFirstPage
          url={url}
          fileName={fileName}
          onOpen={() => setWindowOpen(true)}
          onFailed={onFailed}
        />
      ) : (
        <PdfDocument
          url={url}
          fileName={fileName}
          mode="inline"
          allowDownload={allowDownload}
          isPreliminary={isPreliminary}
          onExpand={() => setWindowOpen(true)}
          onFailed={onFailed}
          className={cn("w-full min-h-100", className)}
        />
      )}
      {windowOpen && (
        <PdfWindow
          url={url}
          fileName={fileName}
          allowDownload={allowDownload}
          isPreliminary={isPreliminary}
          onClose={() => setWindowOpen(false)}
          onFailed={onFailed}
        />
      )}
    </>
  );
}

/**
 * A 3D model. At a desk, the viewer in the box with its tools and a way to a
 * full window. On a touch screen, its picture and "View in 3D": a model in
 * the page would catch the finger that scrolls it, and parsing one costs a
 * phone more than a glance is worth (docs/plans/file-viewing.md, Stage 5).
 */
function CadView({
  url,
  fileType,
  fileName,
  isPreliminary,
  posterUrl,
  className,
  fileId,
  autoCaptureThumbnail,
  onThumbnailCaptured,
}: {
  url: string;
  fileType: string;
  fileName: string;
  isPreliminary: boolean;
  posterUrl?: string | null;
  className?: string;
  fileId?: string;
  autoCaptureThumbnail?: boolean;
  onThumbnailCaptured?: () => void;
}) {
  const touch = useMediaQuery("(pointer: coarse)");
  const [windowOpen, setWindowOpen] = useState(false);
  const capture = { fileId, autoCaptureThumbnail, onThumbnailCaptured };
  const close = useCallback(() => setWindowOpen(false), []);

  // At a desk the full window shows the same viewer, moved there, rather than
  // a second one: a large assembly is downloaded and read once, and the view,
  // hidden parts and section carry across. The viewer renders into `host`, a
  // node of its own, which goes into the page's slot or the window's body.
  const [host] = useState(() =>
    typeof document === "undefined" ? null : document.createElement("div")
  );
  const pageSlot = useRef<HTMLDivElement | null>(null);
  const windowSlot = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!host || touch) return;
    const slot = windowOpen ? windowSlot.current : pageSlot.current;
    if (!slot) return;
    // In the page it is laid out as if the viewer sat there directly.
    host.setAttribute("class", windowOpen ? "absolute inset-0" : "contents");
    slot.appendChild(host);
  }, [host, touch, windowOpen]);
  useEffect(() => () => host?.remove(), [host]);

  if (touch) {
    return (
      <>
        <div className="flex w-full flex-col items-center justify-center gap-3 rounded-lg bg-fill p-4">
          {posterUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- a signed storage URL; next/image would need every storage host configured
            <img
              src={posterUrl}
              alt={fileName}
              className="max-h-64 max-w-full rounded object-contain"
            />
          ) : (
            <Box className="size-12 text-muted-foreground/40" />
          )}
          <Button variant="outline" className="h-10" onClick={() => setWindowOpen(true)}>
            View in 3D
          </Button>
        </div>
        {windowOpen && (
          <CadWindow
            url={url}
            fileType={fileType}
            fileName={fileName}
            isPreliminary={isPreliminary}
            preliminaryLabel={PRELIMINARY_LABEL}
            onClose={close}
            {...capture}
          />
        )}
      </>
    );
  }

  return (
    <>
      <div ref={pageSlot} className="contents" />
      {/* Holds the viewer's place in the page while it is in the window. */}
      {windowOpen && <div className={cn("min-h-100 rounded-xl bg-fill", className)} />}
      {host &&
        createPortal(
          <CadViewer
            url={url}
            fileType={fileType}
            className={className}
            mode={windowOpen ? "window" : "inline"}
            onExpand={() => setWindowOpen(true)}
            {...capture}
          />,
          host
        )}
      {windowOpen && (
        <CadWindowFrame
          fileName={fileName}
          isPreliminary={isPreliminary}
          preliminaryLabel={PRELIMINARY_LABEL}
          onClose={close}
          bodyRef={windowSlot}
        />
      )}
    </>
  );
}
