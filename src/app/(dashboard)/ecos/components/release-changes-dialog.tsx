"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useFetch } from "@/hooks/use-fetch";
import { errorMessage } from "@/lib/api-client";
import { describePartChanges, type PartChanges } from "@/lib/eco-part-changes";

/** What `GET /api/ecos/[ecoId]/implement` answers with. */
export interface ReleasePreview {
  ecoNumber: string;
  files: { id: string; name: string }[];
  parts: { id: string; partNumber: string; toRevision: string; changes?: PartChanges }[];
  boms: { id: string; name: string }[];
  /** What an item added as Remove makes obsolete. Absent on an older response. */
  obsolete?: {
    parts: { id: string; partNumber: string }[];
    files: { id: string; name: string }[];
    boms: { id: string; name: string }[];
  };
  unchanged: { id: string; name: string }[];
  blockers: string[];
  /** BOMs it will release that have lines not released, with those lines. */
  bomWarnings?: { id: string; name: string; lines: string[] }[];
}

/**
 * "Release changes" on an approved ECO: what it will release, before it does.
 *
 * The button was "Mark Implemented", which reads as ticking a box. It is the
 * moment the ECO changes the vault: every file, part and BOM listed here
 * becomes Released, and none of it can be taken back. So it is named for what
 * it does and says exactly what it will touch, from the same plan the server
 * acts on.
 *
 * Mount it only while the question is open.
 */
export function ReleaseChangesDialog({
  ecoId,
  ecoNumber,
  submitting,
  onCancel,
  onConfirm,
}: {
  ecoId: string;
  ecoNumber: string;
  submitting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { data, loading, error } = useFetch<ReleasePreview>(`/api/ecos/${ecoId}/implement`);
  const blocked = (data?.blockers.length ?? 0) > 0;
  const obsolete = [
    ...(data?.obsolete?.parts ?? []).map((p) => ({ id: p.id, text: `Part ${p.partNumber}` })),
    ...(data?.obsolete?.boms ?? []).map((b) => ({ id: b.id, text: `BOM ${b.name}` })),
    ...(data?.obsolete?.files ?? []).map((f) => ({ id: f.id, text: f.name })),
  ];
  const releases = !!data && data.files.length + data.parts.length + data.boms.length > 0;
  const nothing = !!data && !releases && obsolete.length === 0;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onCancel();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Release the changes on {ecoNumber}?</DialogTitle>
          <DialogDescription>
            This is the step that changes the vault. {ecoNumber} becomes Implemented and a release
            is recorded.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2 text-sm" data-testid="release-preview">
          {loading && <p className="text-muted-foreground">Working out what will be released…</p>}
          {error && <p className="text-destructive">{errorMessage(error)}</p>}
          {data && blocked && (
            <div className="rounded-lg bg-destructive/10 p-2.5">
              <p className="font-medium">It cannot be released yet:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {data.blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>
          )}
          {data && !blocked && (
            <>
              {nothing && <p>Nothing on this ECO is waiting to be released.</p>}
              {releases && <p className="font-medium">This will release:</p>}
              <PreviewList
                label="Parts"
                rows={data.parts.map((p) => ({
                  id: p.id,
                  text: `${p.partNumber}, as Rev ${p.toRevision}`,
                  // The design fields this release changes on the part.
                  detail: p.changes ? describePartChanges(p.changes) : undefined,
                }))}
              />
              <PreviewList
                label="Files"
                rows={data.files.map((f) => ({ id: f.id, text: f.name }))}
              />
              <PreviewList label="BOMs" rows={data.boms.map((b) => ({ id: b.id, text: b.name }))} />
              {/* Items added as Remove: made obsolete, not released. */}
              {obsolete.length > 0 && (
                <div data-testid="release-obsolete">
                  <p className="font-medium">This will make obsolete:</p>
                  <PreviewList label="Withdrawn" rows={obsolete} />
                </div>
              )}
              {(data.bomWarnings ?? []).map((bom) => (
                <div
                  key={bom.id}
                  className="rounded-lg bg-warning/10 p-2.5 text-xs"
                  data-testid="bom-warning"
                >
                  <p className="font-medium">
                    {bom.name} will be released with {bom.lines.length} line
                    {bom.lines.length === 1 ? "" : "s"} that {bom.lines.length === 1 ? "is" : "are"}{" "}
                    not released:
                  </p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">
                    {bom.lines.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              ))}
              {data.unchanged.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  Already released and unchanged, so left as{" "}
                  {data.unchanged.length === 1 ? "it is" : "they are"}:{" "}
                  {data.unchanged.map((f) => f.name).join(", ")}.
                </p>
              )}
              <p className="rounded-lg bg-warning/10 p-2.5 text-xs">
                This cannot be undone. A released revision stays released; changing it again takes a
                new revision and a new ECO.
              </p>
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant="success"
            onClick={onConfirm}
            disabled={submitting || loading || !data || blocked}
          >
            {submitting ? "Releasing…" : "Release changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PreviewList({
  label,
  rows,
}: {
  label: string;
  rows: { id: string; text: string; detail?: string[] }[];
}) {
  if (rows.length === 0) return null;
  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground">
        {label} ({rows.length})
      </p>
      <ul className="mt-0.5 max-h-40 list-disc space-y-0.5 overflow-y-auto pl-5">
        {rows.map((row) => (
          <li key={row.id}>
            {row.text}
            {row.detail?.map((line) => (
              <span key={line} className="block text-xs text-muted-foreground">
                {line}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}
