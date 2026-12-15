/**
 * PDF: rasterise the first page.
 *
 * Part of thumbnail extraction. Import from "@/lib/thumbnail", which is the
 * public surface and holds the dispatcher; this file is one of its internals.
 */

import { THUMBNAIL_MAX_DIMENSION } from "./shared";
import type { ThumbnailResult } from "./shared";
import { log } from "@/lib/log";

/**
 * Rasterize the first page of a PDF to a 400px-bounded PNG thumbnail.
 *
 * Uses `pdfjs-dist` (Mozilla pdf.js) for parsing + rendering and
 * `@napi-rs/canvas` as the canvas backend. Both are pulled in via
 * dynamic import so Next.js only includes them in the server bundle
 * for routes that actually call this function — the client never sees
 * them.
 *
 * Why this stack vs. alternatives:
 *   - `sharp` (libvips) can rasterize PDFs *only if* libvips was built
 *     with poppler support. The sharp npm package isn't, and adding
 *     poppler means shipping a native binary. Ruled out.
 *   - `pdf-lib` can only extract existing embedded thumbnails, not
 *     render pages from scratch. Ruled out.
 *   - An external conversion service (CloudConvert etc.) handles every
 *     format but costs per render and adds an uptime dependency. Reserved
 *     for the long tail (DWG, STEP) if it ever becomes a priority.
 *
 * Known limitations:
 *   - Font rendering may be imperfect since we're not loading system
 *     fonts. Acceptable for a thumbnail — fuzzy text is fine at 400px.
 *   - Very complex PDFs (scanned images, heavy vector graphics) take
 *     longer; a 5-page engineering drawing typically renders in 200-600ms.
 *   - Runs synchronously inside the upload/check-in route, adding that
 *     latency to the request. Move to a background job if it becomes a UX
 *     problem; the dispatcher itself doesn't need to change.
 */
export async function generatePdfThumbnail(buffer: ArrayBuffer): Promise<ThumbnailResult | null> {
  try {
    // Dynamic imports keep these modules out of the client bundle. Next
    // 16 traces dynamic imports during build and moves them to a
    // server-only chunk, so the ~15 MB pdf.js payload never ships to
    // browsers. The legacy build is Node-friendly and works without a
    // worker setup.
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    await providePdfWorker();
    const { createCanvas } = await import("@napi-rs/canvas");

    // pdf.js creates canvases internally for each render pass. The
    // factory tells it how — the default (`DOMCanvasFactory`) assumes a
    // browser, so we supply a Node-backed one using @napi-rs/canvas.
    //
    // In pdfjs-dist 5.x, `CanvasFactory` is a class passed to
    // `getDocument` (pdf.js instantiates it internally with `new`), NOT
    // a render-time option as in earlier majors. We define the class
    // inline so `createCanvas` is closed over without a module-level
    // variable, keeping the rest of the file free of top-level
    // native-binding imports.
    class NodeCanvasFactory {
      create(width: number, height: number) {
        const canvas = createCanvas(width, height);
        return { canvas, context: canvas.getContext("2d") };
      }
      reset(
        canvasAndContext: { canvas: { width: number; height: number } },
        width: number,
        height: number
      ) {
        canvasAndContext.canvas.width = width;
        canvasAndContext.canvas.height = height;
      }
      destroy(canvasAndContext: {
        canvas: { width: number; height: number } | null;
        context: unknown;
      }) {
        if (canvasAndContext.canvas) {
          canvasAndContext.canvas.width = 0;
          canvasAndContext.canvas.height = 0;
        }
        canvasAndContext.canvas = null;
        canvasAndContext.context = null;
      }
    }

    const doc = await pdfjs.getDocument({
      data: new Uint8Array(buffer),
      // No DOM means no @font-face; stick with the built-in fallback.
      disableFontFace: true,
      // We're not loading system fonts in this environment.
      useSystemFonts: false,
      // Suppress pdf.js's noisy "Indexing:..." progress logs in server logs.
      verbosity: 0,
      // Node-backed canvas factory class for all internal canvas allocations.
      CanvasFactory: NodeCanvasFactory,
    }).promise;

    // Keep an instance around for the explicit output-canvas allocation
    // below. pdf.js uses its own instance internally (via the class we
    // passed above); this one is just ours.
    const canvasFactory = new NodeCanvasFactory();

    try {
      const page = await doc.getPage(1);

      // Compute a scale that bounds the long edge at THUMBNAIL_MAX_DIMENSION.
      // PDF pages can be any aspect ratio (landscape engineering drawings,
      // portrait datasheets) so scaling uniformly is the safest default.
      const baseViewport = page.getViewport({ scale: 1 });
      const scale = THUMBNAIL_MAX_DIMENSION / Math.max(baseViewport.width, baseViewport.height);
      const viewport = page.getViewport({ scale });

      // Allocate our own output canvas for the final render. pdf.js will
      // still use the factory above for any internal scratch canvases.
      const canvasAndContext = canvasFactory.create(
        Math.ceil(viewport.width),
        Math.ceil(viewport.height)
      );

      // Fill with white so transparent PDFs (yes, they exist) don't come
      // out as a black square in the file list.
      const ctx = canvasAndContext.context as unknown as {
        fillStyle: string;
        fillRect: (x: number, y: number, w: number, h: number) => void;
      };
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, viewport.width, viewport.height);

      // pdfjs-dist 5.x requires a `canvas` field on RenderParameters
      // (earlier majors only needed canvasContext). @napi-rs/canvas's
      // Canvas isn't structurally HTMLCanvasElement, so we double-cast
      // through unknown — at runtime pdf.js reads width/height and uses
      // the context we provide, both of which @napi-rs/canvas satisfies.
      await page.render({
        canvas: canvasAndContext.canvas as unknown as HTMLCanvasElement,
        canvasContext: canvasAndContext.context as unknown as CanvasRenderingContext2D,
        viewport,
      }).promise;

      // @napi-rs/canvas returns a Buffer with image/png encoding.
      const pngBuffer = (
        canvasAndContext.canvas as unknown as {
          toBuffer: (mime: "image/png") => Buffer;
        }
      ).toBuffer("image/png");

      return {
        data: new Uint8Array(pngBuffer),
        mimeType: "image/png",
        ext: "png",
      };
    } finally {
      // Always release pdf.js resources, even if render() threw.
      await doc.destroy();
    }
  } catch (err) {
    log.error("[thumbnail] PDF thumbnail generation failed", err);
    return null;
  }
}

/**
 * Hand pdf.js its worker module, rather than letting it import one by path.
 *
 * Node has no Worker, so pdf.js runs its worker in-process ("fake worker")
 * and loads it with `import(GlobalWorkerOptions.workerSrc)` — a path computed
 * at runtime, defaulting to "./pdf.worker.mjs". The build's file tracer cannot
 * follow a computed import, so `pdf.worker.mjs` was never copied into the
 * Vercel function, and every PDF thumbnail failed there with "Setting up fake
 * worker failed: Cannot find module …/pdf.worker.mjs" — while working locally,
 * where node_modules is whole.
 *
 * pdf.js looks for `globalThis.pdfjsWorker` before importing anything, and a
 * literal import specifier is one the tracer can see, so this fixes both the
 * missing file and the lookup. Idempotent: the module is cached after the
 * first call.
 */
async function providePdfWorker(): Promise<void> {
  const g = globalThis as { pdfjsWorker?: unknown };
  if (g.pdfjsWorker) return;
  g.pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
}
