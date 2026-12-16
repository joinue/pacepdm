"use client";

import dynamic from "next/dynamic";
import { Loader2 } from "@/components/icons";

/**
 * Lazy entry points for the PDF viewer. Import these, not `./pdf-viewer`:
 * pdf.js is about half a megabyte, and the vault panel that can show a PDF
 * renders eagerly, so a static import would ship it to everyone. The same
 * reasoning as `cad-viewer-lazy.tsx`.
 */

function Waiting() {
  return (
    <div className="flex min-h-40 w-full items-center justify-center rounded-lg bg-fill">
      <Loader2 className="size-5 animate-spin text-muted-foreground" />
    </div>
  );
}

export const PdfDocument = dynamic(() => import("./pdf-viewer").then((m) => m.PdfDocument), {
  ssr: false,
  loading: Waiting,
});

export const PdfWindow = dynamic(() => import("./pdf-viewer").then((m) => m.PdfWindow), {
  ssr: false,
});

export const PdfFirstPage = dynamic(() => import("./pdf-viewer").then((m) => m.PdfFirstPage), {
  ssr: false,
  loading: Waiting,
});
