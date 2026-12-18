"use client";

/**
 * A shared part: its details, files and vendors.
 *
 * Part of the public share viewer. `share-viewer-client.tsx` resolves the
 * token and picks which of these to render.
 */

import { fileRoleLabel } from "@/lib/file-roles";
import { BOM_STATUS_LABELS } from "@/lib/status-flows";
import { buttonVariants } from "@/components/ui/button";
import { AlertTriangle, Download, FileText, Layers } from "@/components/icons";
import type { PartContent } from "./share-types";
import { DocumentViewButton } from "./document-view-button";

// ─── Part view ─────────────────────────────────────────────────────────────
//
// The supplier-facing package. Unlike the release view, this is *not* a
// snapshot — it is resolved on every request, so a link bookmarked in
// March shows the revision that is current in August. The closing line
// says so, because a recipient who thinks they are looking at a frozen
// document will not come back to re-check it.

export function PartContentView({
  content,
  token,
  embedded = false,
}: {
  content: PartContent;
  token: string;
  /**
   * Inside a package: the package's own heading and "Download all" stand
   * above it, so this one's heading is a level down and has no zip of its own
   * (the link's zip is the package's).
   */
  embedded?: boolean;
}) {
  const Heading = embedded ? "h2" : "h1";
  const specs: Array<[string, string]> = [
    ["Revision", content.revision],
    ...(content.material ? ([["Material", content.material]] as Array<[string, string]>) : []),
    ...(content.unit ? ([["Unit", content.unit]] as Array<[string, string]>) : []),
    ...(content.weight !== null
      ? ([["Weight", `${content.weight} ${content.weightUnit ?? ""}`.trim()]] as Array<
          [string, string]
        >)
      : []),
    ...(content.category
      ? ([["Category", content.category.replace(/_/g, " ").toLowerCase()]] as Array<
          [string, string]
        >)
      : []),
  ];

  // A row gets View when the browser can draw it, and Download when the link
  // allows it.
  const hasActions = content.allowDownload || content.files.some((f) => f.viewUrl);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="text-xs font-semibold text-muted-foreground">Part</div>
          <Heading
            className={`${embedded ? "text-xl" : "text-2xl"} font-semibold tracking-tight truncate font-mono`}
          >
            {content.partNumber}
          </Heading>
          <div className="text-sm text-muted-foreground">
            {content.name}
            {" · "}rev {content.revision}
            {" · "}
            {content.lifecycleState}
          </div>
        </div>
        {!embedded && content.allowDownload && content.files.length > 0 && (
          <a
            href={`/api/public/share/${token}/zip`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <Download className="w-4 h-4 mr-1.5" /> Download all
          </a>
        )}
      </div>

      {/* Package-level warning. Placed above everything, before the specs
          and the document table, because a recipient who scrolls straight
          to the download must have passed it. */}
      {content.containsPreliminary && (
        <div className="rounded-xl bg-destructive/10 p-4">
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className="w-4 h-4 mt-0.5 shrink-0 text-destructive"
              aria-hidden="true"
            />
            <div className="text-sm space-y-1">
              <p className="font-semibold text-destructive">
                This package contains preliminary documents
              </p>
              <p className="text-muted-foreground">
                Documents marked <strong className="font-medium">PRELIMINARY</strong> have not been
                released. They are provided for quotation and planning only, are subject to change,
                and must not be used for production, tooling, or final inspection. Request a
                released package before committing to manufacture.
              </p>
            </div>
          </div>
        </div>
      )}

      {content.description && (
        <div className="rounded-card bg-card shadow-soft p-4 text-sm">{content.description}</div>
      )}

      {/* Specs */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {specs.map(([label, value]) => (
          <div key={label} className="rounded-xl bg-card shadow-soft p-3">
            <div className="text-xs font-semibold text-muted-foreground">{label}</div>
            <div className="text-sm mt-0.5 capitalize">{value}</div>
          </div>
        ))}
      </section>

      {/* Documents */}
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground flex items-center gap-1.5">
          <FileText className="w-4 h-4" /> Documents
        </h2>
        {content.files.length === 0 ? (
          <div className="text-xs text-muted-foreground py-4 text-center bg-fill rounded-lg">
            No documents are available for this part yet.
          </div>
        ) : (
          <div className="rounded-card bg-card shadow-soft overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="text-left px-3 py-2 font-medium">File</th>
                  <th className="hidden sm:table-cell text-left px-3 py-2 font-medium">Type</th>
                  <th className="text-left px-3 py-2 font-medium">Rev</th>
                  {hasActions && <th className="px-3 py-2 font-medium sr-only">Open</th>}
                </tr>
              </thead>
              <tbody>
                {content.files.map((f) => (
                  <tr key={f.fileId} className="border-t">
                    {/* On a phone the name wraps and its labels go under it,
                        so the row fits and View stays on screen. */}
                    <td className="px-3 py-2 [overflow-wrap:anywhere]">
                      <span>{f.fileName}</span>
                      {f.isPrimary && (
                        <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground">
                          primary
                        </span>
                      )}
                      {f.revisedSinceLastOpen && (
                        <span className="mt-1 inline-block rounded bg-muted px-1.5 py-0.5 text-2xs font-medium text-foreground whitespace-nowrap sm:mt-0 sm:ml-2">
                          Revised
                        </span>
                      )}
                      {f.isPreliminary && (
                        <span className="mt-1 inline-block rounded bg-destructive/15 px-1.5 py-0.5 text-2xs font-medium text-destructive whitespace-nowrap sm:mt-0 sm:ml-2">
                          PRELIMINARY: NOT FOR PRODUCTION
                        </span>
                      )}
                    </td>
                    <td className="hidden sm:table-cell px-3 py-2 text-xs text-muted-foreground">
                      {fileRoleLabel(f.role)}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{f.revision || "—"}</td>
                    {hasActions && (
                      <td className="px-3 py-2 text-right">
                        <span className="inline-flex items-center gap-3">
                          {f.previewType && f.viewUrl && (
                            <DocumentViewButton
                              previewType={f.previewType}
                              viewUrl={f.viewUrl}
                              fileType={f.fileType}
                              fileName={f.fileName}
                              isPreliminary={f.isPreliminary}
                              allowDownload={content.allowDownload}
                            />
                          )}
                          {content.allowDownload &&
                            (f.downloadUrl ? (
                              <a
                                href={f.downloadUrl}
                                className="text-xs underline underline-offset-2 hover:text-foreground text-muted-foreground"
                              >
                                Download
                              </a>
                            ) : (
                              <span className="text-2xs text-muted-foreground">unavailable</span>
                            ))}
                        </span>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* BOMs this part heads */}
      {content.boms.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-muted-foreground flex items-center gap-1.5">
            <Layers className="w-4 h-4" /> Bills of material
          </h2>
          <div className="rounded-card bg-card shadow-soft overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="text-left px-3 py-2 font-medium">Name</th>
                  <th className="text-left px-3 py-2 font-medium">Rev</th>
                  <th className="text-left px-3 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {content.boms.map((b) => (
                  <tr key={b.bomId} className="border-t">
                    <td className="px-3 py-2">{b.name}</td>
                    <td className="px-3 py-2 font-mono text-xs">{b.revision ?? "—"}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">
                      {b.status ? (BOM_STATUS_LABELS[b.status] ?? b.status) : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Inside a package, the package says this once, at the end. */}
      {!embedded && (
        <div className="text-2xs text-muted-foreground pt-4">
          This page always shows the current documents for {content.partNumber}. Check back here
          rather than saving a copy: if the part is revised, this link updates.
          {content.containsPreliminary &&
            " Preliminary documents in particular are expected to change."}
        </div>
      )}
    </div>
  );
}
