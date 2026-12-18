"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { EventBus, PDFViewer } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import {
  ChevronDown,
  ChevronUp,
  Expand,
  ExternalLink,
  FileText,
  FitWidth,
  Loader2,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * PDFs through pdf.js, in our own page: every page, on every device. The
 * browser's own viewer showed an iPhone page 1 only.
 *
 * Import `pdf-viewer-lazy`, never this file: pdf.js is about half a megabyte
 * and only someone opening a PDF should pay for it.
 *
 * pdf.js runs from the legacy build (the one the server's thumbnail code
 * uses, and the one older iPhones can run), with its worker, fonts and
 * decoders served from /pdfjs/ (scripts/copy-pdfjs-assets.mjs).
 */

const ASSETS = "/pdfjs/";

/** Controls a thumb can hit: 40px on a touch screen (docs/decisions/ios-design.md). */
const TOUCH = "pointer-coarse:size-10";

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
type PdfJsViewer = typeof import("pdfjs-dist/legacy/web/pdf_viewer.mjs");

let loading: Promise<{ pdfjs: PdfJs; viewer: PdfJsViewer }> | null = null;

/**
 * pdf.js and its viewer, loaded once, straight from /pdfjs/ rather than
 * through the bundler (scripts/copy-pdfjs-assets.mjs says why). The viewer
 * reads `globalThis.pdfjsLib`, so pdf.js goes first.
 */
function loadPdfJs() {
  loading ??= (async () => {
    if (!document.querySelector("link[data-pdfjs]")) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = `${ASSETS}pdf_viewer.css`;
      link.dataset.pdfjs = "";
      document.head.append(link);
    }
    const pdfjs = (await import(
      /* webpackIgnore: true */ /* turbopackIgnore: true */ `${ASSETS}pdf.min.mjs`
    )) as PdfJs;
    pdfjs.GlobalWorkerOptions.workerSrc = `${ASSETS}pdf.worker.min.mjs`;
    const viewer = (await import(
      /* webpackIgnore: true */ /* turbopackIgnore: true */ `${ASSETS}pdf_viewer.mjs`
    )) as PdfJsViewer;
    return { pdfjs, viewer };
  })().catch((err) => {
    loading = null; // a failed load can be tried again
    throw err;
  });
  return loading;
}

/**
 * Open a PDF. The whole file is fetched at once (files here are small) so a
 * page turned after the signed link has expired does not fail.
 */
async function openDocument(url: string): Promise<PDFDocumentProxy> {
  const { pdfjs } = await loadPdfJs();
  return pdfjs.getDocument({
    url,
    disableRange: true,
    disableStream: true,
    isEvalSupported: false,
    cMapUrl: `${ASSETS}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${ASSETS}standard_fonts/`,
    wasmUrl: `${ASSETS}wasm/`,
    iccUrl: `${ASSETS}iccs/`,
  }).promise;
}

/**
 * A large drawing zoomed in can ask for a canvas bigger than an iPhone will
 * draw, which comes out blank. pdf.js caps the canvas and lets the browser
 * stretch it instead; this is that cap, kept under iOS Safari's limit.
 */
const MAX_CANVAS_PIXELS = 4096 * 4096;

export interface PdfDocumentProps {
  url: string;
  fileName: string;
  /** "inline" sits in the page; "window" fills the screen. */
  mode: "inline" | "window";
  /** False on a share link with downloads off: no "Open in the browser". */
  allowDownload?: boolean;
  isPreliminary?: boolean;
  /** A line under the controls about what is shown, e.g. which exported copy. */
  notice?: React.ReactNode;
  /** Inline only: open the full window. */
  onExpand?: () => void;
  /** Window only: close it. */
  onClose?: () => void;
  /** pdf.js could not open the file. */
  onFailed?: () => void;
  className?: string;
}

/** Every page of a PDF, with page, zoom and search controls. */
export function PdfDocument({
  url,
  fileName,
  mode,
  allowDownload = true,
  isPreliminary = false,
  notice,
  onExpand,
  onClose,
  onFailed,
  className,
}: PdfDocumentProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<PDFViewer | null>(null);
  const busRef = useRef<EventBus | null>(null);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<{ current: number; total: number } | null>(null);
  const failed = useRef(onFailed);
  useEffect(() => {
    failed.current = onFailed;
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let doc: PDFDocumentProxy | null = null;

    (async () => {
      try {
        const [{ viewer: lib }, opened] = await Promise.all([loadPdfJs(), openDocument(url)]);
        doc = opened;
        if (cancelled) return void opened.destroy();

        const eventBus = new lib.EventBus();
        const linkService = new lib.PDFLinkService({ eventBus });
        const findController = new lib.PDFFindController({ eventBus, linkService });
        const viewer = new lib.PDFViewer({
          container,
          eventBus,
          linkService,
          findController,
          maxCanvasPixels: MAX_CANVAS_PIXELS,
          // Links in a drawing open nothing here; forms are not filled in.
          annotationMode: 0,
          removePageBorders: true,
        });
        linkService.setViewer(viewer);
        eventBus.on("pagesinit", () => {
          viewer.currentScaleValue = "page-width";
        });
        eventBus.on("pagechanging", (e: { pageNumber: number }) => setPage(e.pageNumber));
        eventBus.on(
          "updatefindmatchescount",
          (e: { matchesCount: { current: number; total: number } }) => setMatches(e.matchesCount)
        );
        viewer.setDocument(opened);
        linkService.setDocument(opened);
        viewerRef.current = viewer;
        busRef.current = eventBus;
        setPages(opened.numPages);
      } catch {
        if (!cancelled) failed.current?.();
      }
    })();

    // Keep "fit to width" fitted when the box changes size (rotating a phone).
    const resize = new ResizeObserver(() => {
      const viewer = viewerRef.current;
      if (viewer && typeof viewer.currentScaleValue === "string") {
        viewer.currentScaleValue = viewer.currentScaleValue;
      }
    });
    resize.observe(container);

    return () => {
      cancelled = true;
      resize.disconnect();
      viewerRef.current?.cleanup();
      viewerRef.current = null;
      busRef.current = null;
      void doc?.destroy();
    };
  }, [url]);

  usePinchZoom(containerRef, viewerRef, mode === "window");

  const zoom = (factor: number) => {
    const viewer = viewerRef.current;
    if (viewer) viewer.currentScale = Math.min(10, Math.max(0.25, viewer.currentScale * factor));
  };
  const goTo = (n: number) => {
    const viewer = viewerRef.current;
    if (viewer && n >= 1 && n <= pages) viewer.currentPageNumber = n;
  };
  const find = (again = false, previous = false, text = query) => {
    busRef.current?.dispatch("find", {
      source: null,
      type: again ? "again" : "",
      query: text,
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious: previous,
      matchDiacritics: false,
    });
  };

  return (
    <div
      className={cn(
        "flex min-h-0 flex-col overflow-hidden",
        mode === "inline" ? "rounded-lg bg-fill" : "h-full bg-fill",
        className
      )}
    >
      {/*
        One row at a desk. On a phone the window's name, "open" and close sit
        on the first row and the page controls wrap to a second, full width.
      */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-1 gap-y-0.5 bg-card px-2 py-1.5 shadow-soft">
        {mode === "window" && (
          <span className="order-1 min-w-0 flex-1 truncate text-sm font-medium sm:max-w-[40ch] sm:flex-none">
            {fileName}
          </span>
        )}
        <div className="order-3 flex w-full items-center gap-1 sm:order-2 sm:w-auto">
          <div className="flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="icon-sm"
              className={TOUCH}
              aria-label="Previous page"
              disabled={page <= 1}
              onClick={() => goTo(page - 1)}
            >
              <ChevronUp />
            </Button>
            <span className="min-w-14 text-center text-xs tabular-nums" aria-live="polite">
              {pages ? `${page} / ${pages}` : "…"}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              className={TOUCH}
              aria-label="Next page"
              disabled={page >= pages}
              onClick={() => goTo(page + 1)}
            >
              <ChevronDown />
            </Button>
          </div>
          <div className="flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="icon-sm"
              className={TOUCH}
              aria-label="Zoom out"
              onClick={() => zoom(1 / 1.25)}
            >
              <ZoomOut />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className={TOUCH}
              aria-label="Zoom in"
              onClick={() => zoom(1.25)}
            >
              <ZoomIn />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className={TOUCH}
              aria-label="Fit to width"
              onClick={() => {
                if (viewerRef.current) viewerRef.current.currentScaleValue = "page-width";
              }}
            >
              <FitWidth />
            </Button>
          </div>
          <form
            className="hidden items-center gap-1 sm:flex"
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              find(true);
            }}
          >
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={query}
                aria-label="Search in the PDF"
                placeholder="Search"
                className="h-8 w-40 rounded-control bg-fill pl-7 pr-2 text-xs"
                onChange={(e) => {
                  setQuery(e.target.value);
                  setMatches(null);
                  find(false, false, e.target.value);
                }}
              />
            </div>
            {query && matches && (
              <span className="text-xs tabular-nums text-muted-foreground">
                {matches.total ? `${matches.current} of ${matches.total}` : "Not found"}
              </span>
            )}
          </form>
        </div>
        <div className="order-2 ml-auto flex items-center gap-0.5 sm:order-3">
          {allowDownload && mode === "window" && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open in the browser"
              className="inline-flex h-8 items-center gap-1.5 rounded-control px-2 text-xs hover:bg-fill-hover pointer-coarse:h-10"
            >
              <ExternalLink className="size-3.5" />
              <span className="hidden sm:inline">Open in the browser</span>
            </a>
          )}
          {mode === "inline" && onExpand && (
            <Button
              variant="ghost"
              size="icon-sm"
              className={TOUCH}
              aria-label="Open full window"
              onClick={onExpand}
            >
              <Expand />
            </Button>
          )}
          {mode === "window" && onClose && (
            <Button
              variant="ghost"
              size="icon-sm"
              className={TOUCH}
              aria-label="Close"
              onClick={onClose}
            >
              <X />
            </Button>
          )}
        </div>
      </div>
      {isPreliminary && (
        // Under the controls, not over them, in the page and in the window.
        <div className="shrink-0 bg-destructive/10 px-3 py-1 text-center text-2xs font-medium text-destructive">
          PRELIMINARY: NOT FOR PRODUCTION
        </div>
      )}
      {notice && <div className="shrink-0 bg-card px-3 py-1.5 text-xs">{notice}</div>}
      <div className="relative min-h-0 flex-1">
        <div
          ref={containerRef}
          className="pdf-container absolute inset-0 overflow-auto overscroll-contain"
          style={{ touchAction: mode === "window" ? "pan-x pan-y" : undefined }}
        >
          <div className="pdfViewer" />
        </div>
        {!pages && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Two fingers zoom the pages, in the full window only. pdf.js does not do
 * this itself, and without it the browser zooms the whole page instead.
 */
function usePinchZoom(
  containerRef: React.RefObject<HTMLDivElement | null>,
  viewerRef: React.RefObject<PDFViewer | null>,
  enabled: boolean
) {
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !enabled) return;
    let start: { distance: number; scale: number } | null = null;
    let frame = 0;
    const distance = (t: TouchList) =>
      Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

    const onStart = (e: TouchEvent) => {
      const viewer = viewerRef.current;
      if (e.touches.length === 2 && viewer) {
        start = { distance: distance(e.touches), scale: viewer.currentScale };
      }
    };
    const onMove = (e: TouchEvent) => {
      if (!start || e.touches.length !== 2) return;
      e.preventDefault();
      const ratio = distance(e.touches) / start.distance;
      const from = start.scale;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const viewer = viewerRef.current;
        if (viewer) viewer.currentScale = Math.min(10, Math.max(0.25, from * ratio));
      });
    };
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) start = null;
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [containerRef, viewerRef, enabled]);
}

/**
 * The full window: the PDF over everything, closed with the button or Esc.
 * An overlay rather than the browser's full-screen mode, which an iPhone
 * allows for video only.
 */
export function PdfWindow(
  props: Omit<PdfDocumentProps, "mode" | "onExpand"> & { onClose: () => void }
) {
  const { onClose } = props;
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
      aria-label={props.fileName}
      className="fixed inset-0 z-50 bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
    >
      <PdfDocument {...props} mode="window" />
    </div>,
    document.body
  );
}

/**
 * Page 1 as a picture, for a phone: it scrolls with the page instead of
 * catching the finger, and a tap opens the full window.
 */
export function PdfFirstPage({
  url,
  fileName,
  isPreliminary = false,
  onOpen,
  onFailed,
  className,
}: {
  url: string;
  fileName: string;
  isPreliminary?: boolean;
  onOpen: () => void;
  onFailed?: () => void;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [pages, setPages] = useState(0);
  const failed = useRef(onFailed);
  useEffect(() => {
    failed.current = onFailed;
  });

  useEffect(() => {
    let cancelled = false;
    let doc: PDFDocumentProxy | null = null;
    (async () => {
      try {
        doc = await openDocument(url);
        if (cancelled) return;
        const page = await doc.getPage(1);
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        const width = canvas.parentElement?.clientWidth || 360;
        const base = page.getViewport({ scale: 1 });
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: (width / base.width) * ratio });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        await page.render({ canvas, viewport }).promise;
        if (!cancelled) setPages(doc.numPages);
      } catch {
        if (!cancelled) failed.current?.();
      }
    })();
    return () => {
      cancelled = true;
      void doc?.destroy();
    };
  }, [url]);

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open ${fileName}`}
      className={cn(
        "relative block w-full overflow-hidden rounded-lg bg-fill text-left",
        className
      )}
    >
      <canvas ref={canvasRef} className="block h-auto w-full bg-white" />
      {isPreliminary && (
        <span className="absolute top-2 left-2 rounded bg-card px-1.5 py-0.5 text-2xs font-medium text-destructive shadow-soft whitespace-nowrap">
          PRELIMINARY: NOT FOR PRODUCTION
        </span>
      )}
      {!pages && (
        <span className="absolute inset-0 flex items-center justify-center">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </span>
      )}
      {pages > 0 && (
        <span className="absolute inset-x-2 bottom-2 flex items-center justify-between gap-2 rounded-control bg-card/90 px-3 py-2 text-xs shadow-soft backdrop-blur-md">
          <span className="flex items-center gap-1.5">
            <FileText className="size-3.5" />
            {pages === 1 ? "1 page" : `${pages} pages`}
          </span>
          <span className="font-medium text-primary">Tap to read</span>
        </span>
      )}
    </button>
  );
}
