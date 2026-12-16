"use client";

/**
 * A shared BOM: the released revision in effect, and its lines.
 *
 * Part of the public share viewer. `share-viewer-client.tsx` resolves the
 * token and picks which of these to render.
 *
 * A BOM link is live, like a file link (docs/decisions/supplier-access.md):
 * it shows the released revision and follows the BOM when a newer one is
 * released. The page says so, and it never names the internal status.
 */

import { Button } from "@/components/ui/button";
import { AlertTriangle, Ban, Clock, Download } from "@/components/icons";
import { toCsv } from "@/lib/csv";
import { PRELIMINARY_LABEL } from "@/components/vault/file-viewer";
import type { BomContent } from "./share-types";

// ─── BOM view ──────────────────────────────────────────────────────────────

export function BomContentView({ content }: { content: BomContent }) {
  // A released-only link to a BOM with nothing released. The link is valid
  // and starts working at release, so this is not an error page.
  if (content.notReleased) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6">
        <div className="max-w-md space-y-3 text-center">
          <Clock className="mx-auto w-10 h-10 text-muted-foreground" aria-hidden="true" />
          <h1 className="text-lg font-semibold">{content.bomName}</h1>
          <p className="text-sm text-muted-foreground">
            This bill of materials hasn&apos;t been released yet. This link will show it once it is.
            If you need it sooner, ask the person who sent you the link.
          </p>
        </div>
      </div>
    );
  }

  if (content.withdrawn) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6">
        <div className="max-w-md space-y-3 text-center">
          <Ban className="mx-auto w-10 h-10 text-muted-foreground" aria-hidden="true" />
          <h1 className="text-lg font-semibold">{content.bomName}</h1>
          <p className="text-sm text-muted-foreground">
            This bill of materials has been withdrawn and is no longer available here. Do not build
            from a copy you saved earlier. Ask the person who sent you the link what replaces it.
          </p>
        </div>
      </div>
    );
  }

  function handleCsvDownload() {
    // Built in the browser from what the page already holds, so a large BOM
    // is not streamed through the public API a second time.
    const csv = toCsv(
      ["Item", "Part #", "Name", "Rev", "Qty", "Unit", "Material", "Vendor"],
      content.items.map((i) => [
        i.itemNumber ?? "",
        i.partNumber ?? "",
        i.name ?? "",
        i.revision ?? "",
        i.quantity ?? "",
        i.unit ?? "",
        i.material ?? "",
        i.vendor ?? "",
      ])
    );
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    // The revision goes in the name, and a preliminary copy says so: once it
    // is on someone's desktop the name is all that is left.
    const stem = content.bomName.replace(/[^a-z0-9]+/gi, "-");
    const rev = content.revision ? `_Rev${content.revision.replace(/[^a-z0-9-]/gi, "")}` : "";
    a.download = `${content.isPreliminary ? "PRELIMINARY-" : ""}${stem}${rev}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight truncate">{content.bomName}</h1>
          <p className="text-xs text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            {!content.isPreliminary && (
              <span className="rounded bg-success/15 px-1.5 py-0.5 text-2xs font-medium text-success">
                Released
              </span>
            )}
            {content.revision && <span>Rev {content.revision}</span>}
            <span>
              {content.items.length} item{content.items.length === 1 ? "" : "s"}
            </span>
            {content.isPreliminary && (
              <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-2xs font-medium text-destructive whitespace-nowrap">
                {PRELIMINARY_LABEL}
              </span>
            )}
          </p>
        </div>
        {content.allowDownload && (
          <Button variant="outline" size="sm" onClick={handleCsvDownload}>
            <Download className="w-4 h-4 mr-1.5" /> Download CSV
          </Button>
        )}
      </div>

      {/* Above the table, so a guest who goes straight for the lines has
          passed it. Same wording as the file and part pages. */}
      {content.isPreliminary && (
        <div className="rounded-xl bg-destructive/10 p-4">
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className="w-4 h-4 mt-0.5 shrink-0 text-destructive"
              aria-hidden="true"
            />
            <div className="text-sm space-y-1">
              <p className="font-semibold text-destructive">
                This is a preliminary bill of materials
              </p>
              <p className="text-muted-foreground">
                It has not been released. It is provided for quotation and planning only, is subject
                to change, and must not be used for production or purchasing. Request the released
                bill of materials before committing to manufacture.
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-card bg-card shadow-soft overflow-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="text-left px-3 py-2 font-medium">Item</th>
              <th className="text-left px-3 py-2 font-medium">Part #</th>
              <th className="text-left px-3 py-2 font-medium">Name</th>
              <th className="text-left px-3 py-2 font-medium">Rev</th>
              <th className="text-right px-3 py-2 font-medium">Qty</th>
              <th className="text-left px-3 py-2 font-medium">Unit</th>
              <th className="text-left px-3 py-2 font-medium">Material</th>
              <th className="text-left px-3 py-2 font-medium">Vendor</th>
            </tr>
          </thead>
          <tbody>
            {content.items.length === 0 ? (
              <tr>
                <td colSpan={8} className="text-center text-muted-foreground py-8">
                  This BOM has no items.
                </td>
              </tr>
            ) : (
              content.items.map((i, idx) => (
                <tr key={idx} className="border-t">
                  <td className="px-3 py-2 font-mono text-xs">{i.itemNumber}</td>
                  <td className="px-3 py-2 font-mono text-xs">{i.partNumber}</td>
                  <td className="px-3 py-2">{i.name}</td>
                  <td className="px-3 py-2 font-mono text-xs">{i.revision ?? ""}</td>
                  <td className="px-3 py-2 text-right">{i.quantity}</td>
                  <td className="px-3 py-2">{i.unit}</td>
                  <td className="px-3 py-2">{i.material}</td>
                  <td className="px-3 py-2">{i.vendor}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* The file and part pages say the same. A guest who thinks this is a
          frozen copy will save it and stop checking. */}
      <div className="text-2xs text-muted-foreground">
        {content.isPreliminary
          ? "This page always shows the latest revision of this bill of materials, which is expected to change. Check back here rather than saving a copy."
          : "This page always shows the current released revision of this bill of materials. Check back here rather than saving a copy: when a new revision is released, this link updates."}
      </div>
    </div>
  );
}
