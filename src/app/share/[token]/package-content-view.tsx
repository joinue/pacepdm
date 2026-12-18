"use client";

/**
 * A shared package: several parts, files and BOMs behind one link.
 *
 * Part of the public share viewer. Each item is shown as its own link would
 * show it, resolved on every request, so the closing line says the page is
 * live: a recipient who thinks they hold a frozen set stops checking.
 */

import { AlertTriangle, Ban, Clock, Download, FileText } from "@/components/icons";
import { buttonVariants } from "@/components/ui/button";
import type { BomContent, PackageContent, PackageFileContent } from "./share-types";
import { BomContentView } from "./bom-content-view";
import { DocumentViewButton } from "./document-view-button";
import { PartContentView } from "./part-content-view";

function FileRows({
  files,
  allowDownload,
}: {
  files: PackageFileContent[];
  allowDownload: boolean;
}) {
  return (
    <section className="space-y-2">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold text-muted-foreground">
        <FileText className="size-4" /> Documents
      </h2>
      <div className="overflow-hidden rounded-card bg-card shadow-soft">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left font-medium">File</th>
              <th className="px-3 py-2 text-left font-medium">Rev</th>
              <th className="sr-only px-3 py-2 font-medium">Open</th>
            </tr>
          </thead>
          <tbody>
            {files.map((f) => (
              <tr key={f.fileId} className="border-t">
                <td className="px-3 py-2 [overflow-wrap:anywhere]">
                  <span>{f.fileName}</span>
                  {f.revisedSinceLastOpen && (
                    <span className="mt-1 inline-block whitespace-nowrap rounded bg-muted px-1.5 py-0.5 text-2xs font-medium text-foreground sm:ml-2 sm:mt-0">
                      Revised
                    </span>
                  )}
                  {f.isPreliminary && (
                    <span className="mt-1 inline-block whitespace-nowrap rounded bg-destructive/15 px-1.5 py-0.5 text-2xs font-medium text-destructive sm:ml-2 sm:mt-0">
                      PRELIMINARY: NOT FOR PRODUCTION
                    </span>
                  )}
                  {f.notReleased && (
                    <span className="block text-xs text-muted-foreground">
                      Not released yet. It will show here once it is.
                    </span>
                  )}
                  {f.withdrawn && (
                    <span className="block text-xs text-muted-foreground">
                      Withdrawn. Do not build from a copy you saved earlier.
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 font-mono text-xs">{f.revision || "—"}</td>
                <td className="px-3 py-2 text-right">
                  <span className="inline-flex items-center gap-3">
                    {f.previewType && f.viewUrl && (
                      <DocumentViewButton
                        previewType={f.previewType}
                        viewUrl={f.viewUrl}
                        fileType={f.fileType}
                        fileName={f.fileName}
                        isPreliminary={f.isPreliminary}
                        allowDownload={allowDownload}
                      />
                    )}
                    {allowDownload && f.downloadUrl && (
                      <a
                        href={f.downloadUrl}
                        className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                      >
                        Download
                      </a>
                    )}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** A BOM with nothing to show, as one line rather than a page. */
function UnavailableBom({ bom }: { bom: BomContent }) {
  const Icon = bom.withdrawn ? Ban : Clock;
  return (
    <div className="flex items-start gap-2.5 rounded-card bg-card p-4 text-sm shadow-soft">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div>
        <p className="font-semibold">BOM {bom.bomName}</p>
        <p className="text-muted-foreground">
          {bom.withdrawn
            ? "Withdrawn. Do not build from a copy you saved earlier."
            : "Not released yet. It will show here once it is."}
        </p>
      </div>
    </div>
  );
}

export function PackageContentView({ content, token }: { content: PackageContent; token: string }) {
  const files = content.items.filter((i): i is PackageFileContent => i.kind === "file");
  const hasDocuments =
    files.some((f) => f.downloadUrl) ||
    content.items.some((i) => i.kind === "part" && i.files.length > 0);

  return (
    <div className="space-y-8">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="text-xs font-semibold text-muted-foreground">Package</div>
          <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
            {content.name}
          </h1>
          <div className="text-sm text-muted-foreground">
            {content.items.length} item{content.items.length === 1 ? "" : "s"}
          </div>
        </div>
        {content.allowDownload && hasDocuments && (
          <a
            href={`/api/public/share/${token}/zip`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <Download className="mr-1.5 size-4" /> Download all
          </a>
        )}
      </div>

      {content.containsPreliminary && (
        <div className="rounded-xl bg-destructive/10 p-4">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
            <div className="space-y-1 text-sm">
              <p className="font-semibold text-destructive">
                This package contains preliminary documents
              </p>
              <p className="text-muted-foreground">
                Anything marked <strong className="font-medium">PRELIMINARY</strong> has not been
                released. It is for quotation and planning only, is subject to change, and must not
                be used for production, tooling or final inspection.
              </p>
            </div>
          </div>
        </div>
      )}

      {content.note && (
        <div className="whitespace-pre-line rounded-card bg-card p-4 text-sm shadow-soft">
          {content.note}
        </div>
      )}

      {content.items.length === 0 && (
        <div className="rounded-lg bg-fill py-4 text-center text-xs text-muted-foreground">
          Nothing is available in this package yet.
        </div>
      )}

      {content.items.map((item, i) =>
        item.kind === "part" ? (
          <section key={`part-${i}`} data-testid="package-part" className="space-y-6 border-t pt-6">
            <PartContentView content={item} token={token} embedded />
          </section>
        ) : item.kind === "bom" ? (
          <section key={`bom-${i}`} className="border-t pt-6">
            {item.notReleased || item.withdrawn ? (
              <UnavailableBom bom={item} />
            ) : (
              <BomContentView content={item} />
            )}
          </section>
        ) : null
      )}

      {files.length > 0 && (
        <div className="border-t pt-6">
          <FileRows files={files} allowDownload={content.allowDownload} />
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        This page always shows the current released revision of everything in it. Check back here
        rather than relying on a copy you saved.
      </p>
    </div>
  );
}
