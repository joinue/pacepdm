"use client";

import dynamic from "next/dynamic";
import { Loader2 } from "@/components/icons";

/**
 * Lazy entry point for the CAD viewer. Import this, not `./cad-viewer`.
 *
 * `cad-viewer` statically imports all of three.js (~150 KB gzipped) and is
 * reachable from the file detail panel, which the vault browser renders
 * eagerly. Importing it directly pulled the entire WebGL renderer into the
 * vault page bundle, so every user downloaded it on first load whether or
 * not they ever opened a STEP file. Splitting it out defers that cost to the
 * first CAD preview.
 *
 * `ssr: false` because the viewer needs a real canvas and WebGL context —
 * there is nothing meaningful to prerender on the server.
 */
export const CadViewer = dynamic(() => import("./cad-viewer").then((m) => m.CadViewer), {
  ssr: false,
  // The same 400px box and message the viewer shows while it reads the
  // model, so fetching the bundle and loading the model read as one wait.
  // This used to be a shorter `min-h-64` row that jumped when the viewer
  // mounted.
  loading: () => (
    <div className="flex min-h-100 w-full flex-col items-center justify-center gap-2 rounded-xl bg-fill">
      <Loader2 className="size-5 animate-spin text-muted-foreground" />
      <p className="text-xs text-muted-foreground">Loading 3D model…</p>
    </div>
  ),
});

/** The full window, on the same chunk: nothing loads until a model is opened. */
export const CadWindow = dynamic(() => import("./cad-viewer").then((m) => m.CadWindow), {
  ssr: false,
});
