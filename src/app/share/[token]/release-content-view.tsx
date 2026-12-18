"use client";

/**
 * A shared release: what it contains, with downloads.
 *
 * Part of the public share viewer. `share-viewer-client.tsx` resolves the
 * token and picks which of these to render.
 */

import { buttonVariants } from "@/components/ui/button";
import { Download, FileText, Layers, Package } from "@/components/icons";
import type { ReleaseContent } from "./share-types";
import { DocumentViewButton } from "./document-view-button";
import { ReleaseReason } from "@/components/releases/release-reason";

// ─── Release view ─────────────────────────────────────────────────────────

export function ReleaseContentView({ content, token }: { content: ReleaseContent; token: string }) {
  const { manifest } = content;
  const totalCounts = [
    `${manifest.parts.length} part${manifest.parts.length === 1 ? "" : "s"}`,
    `${manifest.files.length} file${manifest.files.length === 1 ? "" : "s"}`,
    ...(manifest.boms.length > 0
      ? [`${manifest.boms.length} BOM${manifest.boms.length === 1 ? "" : "s"}`]
      : []),
  ].join(" · ");
  // A row gets View when the browser can draw it, and Download when the link
  // allows it.
  const hasActions = content.allowDownload || manifest.files.some((f) => f.viewUrl);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="text-xs font-semibold text-muted-foreground">Release</div>
          <h1 className="text-2xl font-semibold tracking-tight truncate">{content.releaseName}</h1>
          <div className="text-sm text-muted-foreground">
            {content.ecoNumber} · released {new Date(content.releasedAt).toLocaleDateString()} ·{" "}
            {totalCounts}
          </div>
        </div>
        {content.allowDownload && (
          <a
            href={`/api/public/share/${token}/zip`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <Download className="w-4 h-4 mr-1.5" /> Download ZIP
          </a>
        )}
      </div>

      <ReleaseReason change={manifest.change} note={content.note} />

      {/* Parts */}
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground flex items-center gap-1.5">
          <Package className="w-4 h-4" /> Parts
        </h2>
        {manifest.parts.length === 0 ? (
          <div className="text-xs text-muted-foreground py-4 text-center bg-fill rounded-lg">
            No parts in this release.
          </div>
        ) : (
          <div className="rounded-card bg-card shadow-soft overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="text-left px-3 py-2 font-medium">Part #</th>
                  <th className="text-left px-3 py-2 font-medium">Name</th>
                  <th className="text-left px-3 py-2 font-medium">From</th>
                  <th className="text-left px-3 py-2 font-medium">To</th>
                  <th className="text-left px-3 py-2 font-medium">State</th>
                </tr>
              </thead>
              <tbody>
                {manifest.parts.map((p) => (
                  <tr key={p.partId} className="border-t">
                    <td className="px-3 py-2 font-mono text-xs">{p.partNumber}</td>
                    <td className="px-3 py-2">{p.name}</td>
                    <td className="px-3 py-2 font-mono text-xs text-muted-foreground">
                      {p.fromRevision ?? "—"}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{p.toRevision}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{p.lifecycleState}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Files */}
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground flex items-center gap-1.5">
          <FileText className="w-4 h-4" /> Files
        </h2>
        {manifest.files.length === 0 ? (
          <div className="text-xs text-muted-foreground py-4 text-center bg-fill rounded-lg">
            No files in this release.
          </div>
        ) : (
          <div className="rounded-card bg-card shadow-soft overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="text-left px-3 py-2 font-medium">Name</th>
                  <th className="hidden sm:table-cell text-left px-3 py-2 font-medium">Type</th>
                  <th className="text-left px-3 py-2 font-medium">Rev</th>
                  <th className="text-left px-3 py-2 font-medium">Version</th>
                  {hasActions && <th className="px-3 py-2 font-medium sr-only">Open</th>}
                </tr>
              </thead>
              <tbody>
                {manifest.files.map((f) => (
                  <tr key={f.fileId} className="border-t">
                    <td className="px-3 py-2 max-w-xs [overflow-wrap:anywhere]">{f.fileName}</td>
                    <td className="hidden sm:table-cell px-3 py-2 uppercase text-xs text-muted-foreground">
                      {f.fileType}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{f.revision}</td>
                    <td className="px-3 py-2 font-mono text-xs text-muted-foreground">
                      v{f.version}
                    </td>
                    {hasActions && (
                      <td className="px-3 py-2 text-right">
                        <span className="inline-flex items-center gap-3">
                          {f.previewType && f.viewUrl && (
                            <DocumentViewButton
                              previewType={f.previewType}
                              viewUrl={f.viewUrl}
                              fileType={f.fileType}
                              fileName={f.fileName}
                              allowDownload={content.allowDownload}
                            />
                          )}
                          {f.downloadUrl && (
                            <a
                              href={f.downloadUrl}
                              className="text-xs underline underline-offset-2 hover:text-foreground text-muted-foreground"
                            >
                              Download
                            </a>
                          )}
                        </span>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="text-2xs text-muted-foreground px-3 py-2 bg-fill">
              {content.allowDownload
                ? "Download ZIP, above, gets every file in one archive."
                : "The sender hasn't enabled downloads on this link."}
            </div>
          </div>
        )}
      </section>

      {/* BOMs: each with the lines it was released with. A release used to
          show a BOM as one row, a name and a count, with a cost total that a
          supplier has no business seeing. */}
      {manifest.boms.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-muted-foreground flex items-center gap-1.5">
            <Layers className="w-4 h-4" /> BOMs
          </h2>
          {manifest.boms.map((b) => (
            <details
              key={b.snapshotId}
              className="rounded-card bg-card shadow-soft overflow-hidden"
              open={manifest.boms.length === 1}
            >
              <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2 text-sm">
                <span className="font-medium">{b.bomName}</span>
                {b.bomRevision && <span className="font-mono text-xs">Rev {b.bomRevision}</span>}
                <span className="text-xs text-muted-foreground">
                  {b.itemCount} line{b.itemCount === 1 ? "" : "s"}
                </span>
              </summary>
              {b.lines.length === 0 ? (
                <p className="bg-fill px-3 py-2 text-xs text-muted-foreground">
                  The lines of this BOM are not in this release.
                </p>
              ) : (
                <div className="overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="text-left px-3 py-2 font-medium">Item</th>
                        <th className="text-left px-3 py-2 font-medium">Part #</th>
                        <th className="text-left px-3 py-2 font-medium">Name</th>
                        <th className="text-left px-3 py-2 font-medium">Rev</th>
                        <th className="text-right px-3 py-2 font-medium">Qty</th>
                        <th className="text-left px-3 py-2 font-medium">Unit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {b.lines.map((line, index) => (
                        <tr key={index} className="border-t">
                          <td className="px-3 py-2 font-mono text-xs">{line.itemNumber}</td>
                          <td className="px-3 py-2 font-mono text-xs">{line.partNumber ?? ""}</td>
                          <td className="px-3 py-2">{line.name}</td>
                          <td className="px-3 py-2 font-mono text-xs">{line.revision ?? ""}</td>
                          <td className="px-3 py-2 text-right">{line.quantity}</td>
                          <td className="px-3 py-2">{line.unit}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </details>
          ))}
        </section>
      )}

      <div className="text-2xs text-muted-foreground pt-4">
        This release is an immutable snapshot taken when {content.ecoNumber} was implemented.
      </div>
    </div>
  );
}
