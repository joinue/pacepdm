"use client";

import { useState, useEffect, useCallback } from "react";
import { AlertTriangle, Layers, Loader2 } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { fetchJson, errorMessage } from "@/lib/api-client";

interface RollupLine {
  path: string;
  bomId: string;
  bomName: string;
  itemId: string;
  itemNumber: string;
  partNumber: string | null;
  name: string;
  effectiveQuantity: number;
  unit: string;
  unitCost: number | null;
  /** "line" | "part" | "estimate" | null — see src/lib/bom-rollup.ts. */
  costBasis: "line" | "part" | "estimate" | null;
  extendedCost: number | null;
  depth: number;
  isSubAssembly: boolean;
  optionGroup: string | null;
}

interface RollupResponse {
  bomId: string;
  bomName: string;
  bomRevision: string;
  totalCost: number;
  /** What every option variant would cost together — an upper bound, not a
   *  buildable configuration. See `src/lib/bom-rollup.ts`. */
  optionCost: number;
  optionItemCount: number;
  leafItemCount: number;
  totalLineCount: number;
  maxDepth: number;
  itemsMissingCost: number;
  /** Base-configuration lines priced from an engineer's estimate. */
  itemsUsingEstimate: number;
  lines: RollupLine[];
}

/**
 * BOM rollup panel — shows totals and a flattened tree walk for the
 * selected BOM. Sub-assemblies are followed via `linkedBomId` and child
 * quantities multiply through (1 frame × 2 wheels × 32 spokes = 64 spokes).
 *
 * Designed to be collapsed by default and only fetched when the user
 * actually opens it — rollup queries can touch dozens of BOMs for a
 * deep tree, and most page loads don't need them.
 */
export function BomRollupPanel({
  bomId,
  /** Bumped by the parent when items change so we know to re-fetch. */
  refreshKey,
}: {
  bomId: string;
  refreshKey?: number;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<RollupResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchJson<RollupResponse>(`/api/boms/${bomId}/rollup`);
      setData(result);
    } catch (err) {
      setError(errorMessage(err) || "Failed to compute rollup");
    } finally {
      setLoading(false);
    }
  }, [bomId]);

  // Reset cached data when the BOM changes or items mutate. The panel
  // re-fetches lazily next time the user opens it — no point in burning
  // a query if they aren't looking.
  useEffect(() => {
    setData(null);
    setError(null);
  }, [bomId, refreshKey]);

  // Auto-load on first open per BOM, but not on every toggle.
  useEffect(() => {
    if (open && !data && !loading && !error) {
      void load();
    }
  }, [open, data, loading, error, load]);

  return (
    <div className="rounded-card bg-card shadow-soft overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-accent transition-colors"
      >
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-muted-foreground" />
          <span className="font-medium text-sm">Rollup (with sub-assemblies)</span>
          {data && (
            <Badge variant="secondary" className="text-3xs px-1.5 py-0">
              ${data.totalCost.toFixed(2)}
            </Badge>
          )}
        </div>
        <span className="text-xs text-muted-foreground">{open ? "Hide" : "Show"}</span>
      </button>

      {open && (
        <div className="px-4 pb-4 pt-1 space-y-4">
          {loading && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" />
              Computing rollup...
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 text-sm text-destructive bg-destructive/10 rounded p-3">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-2">
                <p>{error}</p>
                <Button variant="outline" size="sm" onClick={load}>
                  Retry
                </Button>
              </div>
            </div>
          )}

          {data && !loading && (
            <>
              {/* Aggregate totals */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                <Stat
                  label={data.optionItemCount > 0 ? "Base cost" : "Total cost"}
                  value={`$${data.totalCost.toFixed(2)}`}
                />
                <Stat label="Leaf items" value={data.leafItemCount.toString()} />
                <Stat label="Total lines" value={data.totalLineCount.toString()} />
                <Stat
                  label="Max depth"
                  value={data.maxDepth === 0 ? "Flat" : `${data.maxDepth + 1} levels`}
                />
              </div>

              {/* Configure-to-order content, kept out of the base total. A
                  machine ships with one member of each group, so summing every
                  variant into the headline figure would overstate it. Shown
                  only when the BOM actually has options. */}
              {data.optionItemCount > 0 && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground bg-muted/40 rounded p-2">
                  <span>
                    Plus <strong className="text-foreground">{data.optionItemCount}</strong>{" "}
                    configurable line{data.optionItemCount !== 1 ? "s" : ""} totalling{" "}
                    <strong className="text-foreground">${data.optionCost.toFixed(2)}</strong> if
                    every variant were fitted.
                  </span>
                  <span>One option per group ships, so these are excluded from the base cost.</span>
                </div>
              )}

              {data.itemsMissingCost > 0 && (
                <div className="flex items-center gap-2 text-xs text-warning bg-warning/10 rounded p-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  {data.itemsMissingCost} item{data.itemsMissingCost !== 1 ? "s" : ""} missing unit
                  cost — totals may be understated.
                </div>
              )}

              {/* A missing cost visibly understates a total. An estimate blends
                  in: $48,000 with $8,000 of guesswork looks exactly like
                  $48,000 of real cost. Saying so is what keeps this number from
                  being quoted as though an ERP stood behind all of it. */}
              {data.itemsUsingEstimate > 0 && (
                <div className="flex items-center gap-2 text-xs text-warning bg-warning/10 rounded p-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  {data.itemsUsingEstimate} item{data.itemsUsingEstimate !== 1 ? "s" : ""} priced
                  from an engineering estimate — not a quotable total.
                </div>
              )}

              {/* Flattened tree walk */}
              {data.lines.length > 0 && (
                <div className="rounded-lg bg-fill overflow-hidden">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/40">
                      <tr className="text-left">
                        <th className="px-2 py-1.5 font-medium">Path</th>
                        <th className="px-2 py-1.5 font-medium">Item</th>
                        <th className="px-2 py-1.5 font-medium text-right">Qty</th>
                        <th className="px-2 py-1.5 font-medium text-right">Unit Cost</th>
                        <th className="px-2 py-1.5 font-medium text-right">Ext. Cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.lines.map((line) => (
                        <tr
                          key={`${line.bomId}:${line.itemId}`}
                          className={`border-t ${line.isSubAssembly ? "bg-muted/20 font-medium" : ""}`}
                        >
                          <td className="px-2 py-1 font-mono text-muted-foreground">
                            <span style={{ paddingLeft: `${line.depth * 12}px` }}>{line.path}</span>
                          </td>
                          <td className="px-2 py-1">
                            {line.partNumber && (
                              <span className="font-mono text-muted-foreground mr-1.5">
                                {line.partNumber}
                              </span>
                            )}
                            {line.name}
                            {line.isSubAssembly && (
                              <Badge variant="outline" className="text-4xs ml-1.5 px-1 py-0">
                                sub
                              </Badge>
                            )}
                            {line.optionGroup && (
                              <Badge
                                variant="secondary"
                                className="text-4xs ml-1.5 px-1 py-0 font-normal"
                                title={`One of the ${line.optionGroup} options — not in the base cost`}
                              >
                                {line.optionGroup}
                              </Badge>
                            )}
                          </td>
                          <td className="px-2 py-1 text-right font-mono">
                            {line.effectiveQuantity} {line.unit}
                          </td>
                          <td className="px-2 py-1 text-right font-mono">
                            {line.unitCost !== null ? `$${line.unitCost.toFixed(2)}` : "—"}
                            {/* Marks which figures are guesses, so the warning
                                above is actionable rather than just alarming. */}
                            {line.costBasis === "estimate" && (
                              <span
                                className="ml-1 text-3xs text-warning"
                                title="Engineering estimate"
                              >
                                est.
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1 text-right font-mono">
                            {line.extendedCost !== null ? `$${line.extendedCost.toFixed(2)}` : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-fill rounded-lg px-3 py-2">
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p className="font-mono font-semibold tabular-nums">{value}</p>
    </div>
  );
}
