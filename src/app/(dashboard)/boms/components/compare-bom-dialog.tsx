"use client";

import { useState, useEffect, useMemo } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Loader2 } from "@/components/icons";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { useFetch } from "@/hooks/use-fetch";
import { bomRevisionsUrl } from "../initial-requests";
import type { BOM, CompareResult } from "../types";

interface CompareBomDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  boms: BOM[];
  /** The BOM on screen. Its earlier revisions are offered too. */
  currentBomId?: string | null;
}

interface RevisionRow {
  id: string;
  name: string;
  revision: string;
}

interface Choice {
  id: string;
  label: string;
}

/**
 * What the two pickers offer, and what they start on.
 *
 * The BOM list leaves out superseded revisions, so once Rev B was released
 * Rev A could not be picked and "what changed in this revision" had no
 * answer. The open BOM's whole lineage is offered beside the list, and the
 * pickers start on the revision before it against it: the comparison people
 * open this dialog for.
 */
export function compareChoices(
  boms: Pick<BOM, "id" | "name" | "revision">[],
  lineage: RevisionRow[],
  currentBomId: string | null | undefined
): { revisions: Choice[]; others: Choice[]; a: string; b: string } {
  const label = (b: { name: string; revision: string }) => `${b.name} (Rev ${b.revision})`;
  const inLineage = new Set(lineage.map((r) => r.id));
  const revisions = lineage.length > 1 ? lineage.map((r) => ({ id: r.id, label: label(r) })) : [];
  const others = boms
    .filter((b) => revisions.length === 0 || !inLineage.has(b.id))
    .map((b) => ({ id: b.id, label: label(b) }));

  const at = lineage.findIndex((r) => r.id === currentBomId);
  if (revisions.length > 0 && at > 0) {
    return { revisions, others, a: lineage[at - 1].id, b: lineage[at].id };
  }
  if (revisions.length > 0 && at === 0) {
    return { revisions, others, a: lineage[0].id, b: lineage[1].id };
  }
  const all = [...revisions, ...others];
  return { revisions, others, a: all[0]?.id ?? "", b: all[1]?.id ?? "" };
}

/**
 * BOM diff viewer. Lets the user pick two BOMs and renders a side-by-side
 * change report (added/removed/changed items, cost delta).
 *
 * Pre-selects the first two BOMs when opened to save a click in the common case.
 */
export function CompareBomDialog({
  open,
  onOpenChange,
  boms,
  currentBomId,
}: CompareBomDialogProps) {
  const [compareA, setCompareA] = useState("");
  const [compareB, setCompareB] = useState("");
  const [result, setResult] = useState<CompareResult | null>(null);
  const [comparing, setComparing] = useState(false);

  // The same request the revisions panel makes, so it is already cached.
  const { data: lineage } = useFetch<RevisionRow[]>(
    open && currentBomId ? bomRevisionsUrl(currentBomId) : null
  );
  const choices = useMemo(
    () => compareChoices(boms, lineage ?? [], currentBomId),
    [boms, lineage, currentBomId]
  );

  // Pre-fill the pickers each time the dialog opens, and again when the
  // open BOM's revisions arrive.
  useEffect(() => {
    if (!open) return;
    setCompareA(choices.a);
    setCompareB(choices.b);
  }, [open, choices.a, choices.b]);

  const options = (
    <>
      {choices.revisions.length > 0 && (
        <optgroup label="Revisions of this BOM">
          {choices.revisions.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </optgroup>
      )}
      {choices.revisions.length > 0 && choices.others.length > 0 ? (
        <optgroup label="Other BOMs">
          {choices.others.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </optgroup>
      ) : (
        choices.others.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))
      )}
    </>
  );
  const nothingToCompare = choices.revisions.length + choices.others.length < 2;

  function close() {
    onOpenChange(false);
    setResult(null);
  }

  async function handleCompare() {
    if (!compareA || !compareB || compareA === compareB) return;
    setComparing(true);
    try {
      const data = await fetchJson<CompareResult>(`/api/boms/compare?a=${compareA}&b=${compareB}`);
      setResult(data);
    } catch (err) {
      toast.error(errorMessage(err) || "Failed to compare");
    } finally {
      setComparing(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Compare BOMs</DialogTitle>
          <DialogDescription>
            Pick two BOMs, or two revisions of one, to see what differs between them.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">BOM A (baseline)</Label>
              <select
                className="w-full h-8 rounded-control bg-fill px-2 text-sm"
                value={compareA}
                onChange={(e) => setCompareA(e.target.value)}
              >
                {options}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">BOM B (compare to)</Label>
              <select
                className="w-full h-8 rounded-control bg-fill px-2 text-sm"
                value={compareB}
                onChange={(e) => setCompareB(e.target.value)}
              >
                {options}
              </select>
            </div>
          </div>
          {nothingToCompare && (
            <p className="text-sm text-muted-foreground">
              There is nothing to compare yet: this is the only BOM, and it has no earlier revision.
            </p>
          )}
          <Button
            onClick={handleCompare}
            disabled={comparing || !compareA || !compareB || compareA === compareB}
            size="sm"
          >
            {comparing ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Comparing...
              </>
            ) : (
              "Compare"
            )}
          </Button>

          {result && <CompareResultView result={result} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Renders the result of a BOM comparison: summary counts, cost delta,
 * and the per-item changes table. Extracted as a sub-component so the
 * top-level dialog stays focused on form state.
 */
function CompareResultView({ result }: { result: CompareResult }) {
  const visibleChanges = result.changes.filter((c) => c.type !== "unchanged");
  const costDelta = result.bomB.totalCost - result.bomA.totalCost;
  const costDeltaSign = costDelta > 0 ? "+" : "";

  return (
    <div className="space-y-3 mt-2">
      {/* Summary chips */}
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
        <SummaryChip color="bg-success" count={result.summary.added} label="added" />
        <SummaryChip color="bg-destructive" count={result.summary.removed} label="removed" />
        <SummaryChip color="bg-warning" count={result.summary.changed} label="changed" />
        <SummaryChip
          color="bg-muted-foreground"
          count={result.summary.unchanged}
          label="unchanged"
        />
      </div>

      {/* Cost delta */}
      <div className="text-sm text-muted-foreground">
        Cost: ${result.bomA.totalCost.toFixed(2)} → ${result.bomB.totalCost.toFixed(2)}
        {costDelta !== 0 && (
          <span className={costDelta > 0 ? "text-destructive ml-1" : "text-success ml-1"}>
            ({costDeltaSign}
            {costDelta.toFixed(2)})
          </span>
        )}
      </div>

      {/* Per-item changes table */}
      <div className="rounded-lg bg-fill max-h-64 overflow-y-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">Status</TableHead>
              <TableHead>Item #</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Changes</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleChanges.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="text-center py-4 text-muted-foreground text-sm">
                  No differences found. The BOMs are identical.
                </TableCell>
              </TableRow>
            ) : (
              visibleChanges.map((change, i) => (
                <TableRow
                  key={i}
                  className={
                    change.type === "added"
                      ? "bg-success/5"
                      : change.type === "removed"
                        ? "bg-destructive/5"
                        : "bg-warning/5"
                  }
                >
                  <TableCell>
                    <Badge
                      variant={
                        change.type === "added"
                          ? "success"
                          : change.type === "removed"
                            ? "error"
                            : "warning"
                      }
                      className="text-4xs"
                    >
                      {change.type}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{change.itemNumber}</TableCell>
                  <TableCell className="text-sm">{change.name}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {change.diffs.join(", ")}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function SummaryChip({ color, count, label }: { color: string; count: number; label: string }) {
  return (
    <div className="flex items-center gap-1.5 whitespace-nowrap">
      <span className={`w-2 h-2 rounded-full ${color}`} />
      <span>
        {count} {label}
      </span>
    </div>
  );
}
