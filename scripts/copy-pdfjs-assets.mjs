// Copy the files pdf.js loads at run time from node_modules into
// public/pdfjs/, so the browser's PDF viewer can fetch them from our own
// origin (the content security policy allows workers and fetches from 'self').
//
//   pdf.min.mjs         pdf.js itself
//   pdf.worker.min.mjs  the worker that parses PDFs off the main thread
//   pdf_viewer.mjs/.css the page viewer (layout, text layer, search) and
//                       its stylesheet, with images/ that the stylesheet uses
//   standard_fonts/     the 14 standard PDF fonts; without them a drawing
//                       whose fonts are not embedded draws with wrong text
//   cmaps/              character maps for CJK and other encodings
//   wasm/               image decoders (JPEG 2000, JBIG2) for scanned pages
//   iccs/               colour profiles
//
// The browser loads pdf.js from here with a plain import(), not through the
// bundler: webpack re-bundling pdf.js's own webpack output breaks at load
// ("Object.defineProperty called on non-object"), and its stylesheet stays
// out of the app's CSS build. The legacy build, the one the server-side
// thumbnail code uses, so browser and server run one pdf.js version. Kept out of git like the 3D
// engine (scripts/copy-occt-wasm.mjs); runs after `npm install`.

import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = join(repoRoot, "node_modules", "pdfjs-dist");
const dest = join(repoRoot, "public", "pdfjs");

if (!existsSync(pkg)) {
  console.warn(`[copy-pdfjs-assets] ${pkg} not found; skipping`);
  process.exit(0);
}

rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
for (const file of ["pdf.min.mjs", "pdf.worker.min.mjs"]) {
  cpSync(join(pkg, "legacy", "build", file), join(dest, file));
}
for (const file of ["pdf_viewer.mjs", "pdf_viewer.css"]) {
  cpSync(join(pkg, "legacy", "web", file), join(dest, file));
}
cpSync(join(pkg, "legacy", "web", "images"), join(dest, "images"), { recursive: true });
for (const dir of ["standard_fonts", "cmaps", "wasm", "iccs"]) {
  cpSync(join(pkg, dir), join(dest, dir), { recursive: true });
}
console.info(`[copy-pdfjs-assets] copied pdf.js assets -> ${dest}`);
