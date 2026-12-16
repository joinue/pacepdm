"use client";

/**
 * A shared BOM: its header and items.
 *
 * Part of the public share viewer. `share-viewer-client.tsx` resolves the
 * token and picks which of these to render.
 */

import { BOM_STATUS_LABELS } from "@/lib/status-flows";
import { Button } from "@/components/ui/button";
import { Download } from "@/components/icons";
import type { BomContent } from "./share-types";

// ─── BOM view ──────────────────────────────────────────────────────────────

export function BomContentView({ content, token }: { content: BomContent; token: string }) {
  function handleCsvDownload() {
    // Client-side CSV so we don't need a separate server route just for
    // this (and so we never stream a large BOM through the public API).
    const headers = ["Item", "Part #", "Name", "Qty", "Unit", "Material", "Vendor"];
    const rows = content.items.map((i) => [
      i.itemNumber ?? "",
      i.partNumber ?? "",
      i.name ?? "",
      i.quantity?.toString() ?? "",
      i.unit ?? "",
      i.material ?? "",
      i.vendor ?? "",
    ]);
    const csv = [headers, ...rows]
      .map((row) =>
        row
          .map((cell) => {
            const s = cell.toString();
            return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
          })
          .join(",")
      )
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${content.bomName.replace(/[^a-z0-9]+/gi, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    // Reference token so the signature is non-confusing — downloads are
    // tied to the share link even though the CSV is built client-side.
    void token;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight truncate">{content.bomName}</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            {content.revision && <>Rev {content.revision}</>}
            {content.status && <> &middot; {BOM_STATUS_LABELS[content.status] ?? content.status}</>}
            &middot; {content.items.length} item{content.items.length === 1 ? "" : "s"}
          </p>
        </div>
        {content.allowDownload && (
          <Button variant="outline" size="sm" onClick={handleCsvDownload}>
            <Download className="w-4 h-4 mr-1.5" /> Download CSV
          </Button>
        )}
      </div>

      <div className="rounded-card bg-card shadow-soft overflow-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="text-left px-3 py-2 font-medium">Item</th>
              <th className="text-left px-3 py-2 font-medium">Part #</th>
              <th className="text-left px-3 py-2 font-medium">Name</th>
              <th className="text-right px-3 py-2 font-medium">Qty</th>
              <th className="text-left px-3 py-2 font-medium">Unit</th>
              <th className="text-left px-3 py-2 font-medium">Material</th>
              <th className="text-left px-3 py-2 font-medium">Vendor</th>
            </tr>
          </thead>
          <tbody>
            {content.items.length === 0 ? (
              <tr>
                <td colSpan={7} className="text-center text-muted-foreground py-8">
                  This BOM has no items.
                </td>
              </tr>
            ) : (
              content.items.map((i, idx) => (
                <tr key={idx} className="border-t">
                  <td className="px-3 py-2 font-mono text-xs">{i.itemNumber}</td>
                  <td className="px-3 py-2 font-mono text-xs">{i.partNumber}</td>
                  <td className="px-3 py-2">{i.name}</td>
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
    </div>
  );
}
