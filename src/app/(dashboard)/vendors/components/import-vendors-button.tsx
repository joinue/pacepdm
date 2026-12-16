"use client";

import { useRef, useState } from "react";
import { Loader2, Upload } from "@/components/icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { errorMessage, uploadFile } from "@/lib/api-client";
import type { VendorImportResult } from "@/lib/vendor-import";

/** "3 created, 1 filled in" from the counts that are not zero. */
export function importSummary(r: VendorImportResult): string {
  const parts = [
    r.created && `${r.created} created`,
    r.filled && `${r.filled} filled in`,
    r.unchanged && `${r.unchanged} already up to date`,
    r.skipped && `${r.skipped} skipped`,
    r.failed && `${r.failed} failed`,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "Nothing to import";
}

/**
 * The Vendors page's "Import CSV": upload, then say what happened. A clean
 * import is a toast; anything skipped or failed opens a list of those rows,
 * since a toast cannot hold which ones and why.
 */
export function ImportVendorsButton({ onImported }: { onImported: () => void }) {
  const { can } = usePermissions();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<VendorImportResult | null>(null);

  if (!can(PERMISSIONS.FILE_EDIT)) return null;

  async function onFile(file: File) {
    setBusy(true);
    try {
      const r = await uploadFile<VendorImportResult>("/api/vendors/import", file);
      onImported();
      if (r.skipped || r.failed || r.ignoredColumns.length) setResult(r);
      else toast.success(`Vendors imported: ${importSummary(r)}.`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const problems = result?.rows.filter((r) => r.outcome === "skipped" || r.outcome === "failed");

  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        aria-label="Vendor CSV file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void onFile(file);
        }}
      />
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => input.current?.click()}
        title="Columns: name, website, contactName, contactEmail, contactPhone, notes"
      >
        {busy ? (
          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
        ) : (
          <Upload className="w-4 h-4 mr-2" />
        )}
        Import CSV
      </Button>

      <Dialog open={result !== null} onOpenChange={(open) => !open && setResult(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Vendor import</DialogTitle>
            <DialogDescription>{result ? `${importSummary(result)}.` : ""}</DialogDescription>
          </DialogHeader>
          {result?.ignoredColumns.length ? (
            <p className="text-sm text-muted-foreground">
              Columns not imported: {result.ignoredColumns.join(", ")}.
            </p>
          ) : null}
          {problems?.length ? (
            <ul className="max-h-72 space-y-1.5 overflow-y-auto text-sm">
              {problems.map((p) => (
                <li key={p.row}>
                  <span className="text-muted-foreground">Row {p.row}</span>
                  {p.name ? ` · ${p.name}` : ""}: {p.detail}
                </li>
              ))}
            </ul>
          ) : null}
          <DialogFooter>
            <Button onClick={() => setResult(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
