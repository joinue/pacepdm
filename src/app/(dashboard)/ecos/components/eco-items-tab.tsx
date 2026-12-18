"use client";

import { useState } from "react";
import { BOM_STATUS_LABELS } from "@/lib/status-flows";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ArrowRight, FileText, Layers, Loader2, Package, Plus, Trash2 } from "@/components/icons";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { changeTypeLabels } from "../constants";
import type { ECOItem } from "../types";
import { isReleasedState } from "@/lib/lifecycle-states";
import { describePartChanges } from "@/lib/eco-part-changes";
import { StartRevisionButton } from "./start-revision-button";
import { PartChangesDialog } from "./part-changes-dialog";
import { FileViewButton } from "@/components/vault/file-view-button";

/** A file or BOM on a not-yet-implemented ECO that is already released. */
export const UNCHANGED_NOTE = "Released, unchanged — this ECO will not change it";
/** An item added as Remove, on an ECO that has not been released yet. */
export const REMOVE_NOTE = "Made obsolete when this ECO is released";

interface EcoItemsTabProps {
  ecoId: string;
  ecoStatus: string;
  items: ECOItem[];
  loading: boolean;
  onAddClick: () => void;
  /** Reload the items: one was removed, or a file on one changed state. */
  onItemRemoved: () => void;
}

/**
 * "Affected Items" tab. Lists parts and files linked to the ECO. Parts
 * render with a revision transition badge (A → B); files render with
 * their current lifecycle state. Add/remove buttons only show in DRAFT.
 */
export function EcoItemsTab({
  ecoId,
  ecoStatus,
  items,
  loading,
  onAddClick,
  onItemRemoved,
}: EcoItemsTabProps) {
  const isDraft = ecoStatus === "DRAFT";
  // Until it is implemented, a Released file or BOM on the ECO is one the ECO
  // has not touched and will not: implementing releases from work in progress.
  const notYetImplemented = ecoStatus !== "IMPLEMENTED" && ecoStatus !== "CLOSED";
  /** The part item whose field changes are being edited. */
  const [editing, setEditing] = useState<ECOItem | null>(null);

  const [confirm, confirmDialog] = useConfirm();

  async function handleRemove(itemId: string) {
    // The item carries its reason and, for a part, the field changes typed
    // for it, which a stray click on the icon would lose.
    const ok = await confirm({
      title: "Remove this item from the ECO?",
      description:
        "Its reason and any field changes entered for it are deleted. The part or file itself is not changed.",
      confirmLabel: "Remove item",
    });
    if (!ok) return;
    try {
      await fetchJson(`/api/ecos/${ecoId}/items`, {
        method: "DELETE",
        body: { itemId },
      });
      toast.success("Item removed");
      onItemRemoved();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <ScrollArea className="sm:h-[calc(100vh-22rem)]">
      {confirmDialog}
      <div className="space-y-3 pr-1">
        {/* The order, said once where a first-time author will see it. An ECO
            raised against a released, untouched drawing used to go all the
            way to Implemented and change nothing. */}
        {isDraft && (
          <p className="rounded-lg bg-info/10 p-2.5 text-xs text-info">
            Make the change first: start the revision, check in the new version, then submit.
            Submitting locks the files.
          </p>
        )}
        {isDraft && (
          <div className="flex items-center justify-between">
            <p className="text-xs text-muted-foreground">
              {items.length} item{items.length !== 1 ? "s" : ""} affected by this change
            </p>
            <Button size="sm" variant="outline" onClick={onAddClick}>
              <Plus className="w-3.5 h-3.5 mr-1.5" />
              Add Item
            </Button>
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          </div>
        ) : items.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground">
            <Package className="w-10 h-10 mx-auto mb-3 opacity-30" />
            <p className="font-medium text-sm">No affected items</p>
            <p className="text-xs mt-1.5">
              {isDraft
                ? "Add the parts or files that this ECO will change, add, or remove."
                : "No items were linked to this ECO."}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {items.map((item) => {
              const ct = changeTypeLabels[item.changeType] || {
                label: item.changeType,
                variant: "info" as const,
              };
              const isPart = !!item.part;
              const isBom = !!item.bom;
              // Remove makes the item obsolete at release; nothing is released.
              const removing = item.changeType === "REMOVE";
              const pending = removing && notYetImplemented;
              const changeLines = item.part
                ? describePartChanges(item.changes ?? {}, item.part)
                : [];
              return (
                <div key={item.id} className="flex items-start gap-3 p-3 rounded-lg bg-fill group">
                  {isPart ? (
                    <Package className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
                  ) : isBom ? (
                    <Layers className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
                  ) : (
                    <FileText className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      {/* Wraps rather than truncates: an approver must be able to tell
                          "…-LH.SLDPRT" from "…-RH.SLDPRT". */}
                      <span className="min-w-0 text-sm font-medium wrap-anywhere">
                        {item.part
                          ? `${item.part.partNumber} — ${item.part.name}`
                          : (item.bom?.name ?? item.file?.name)}
                      </span>
                      <Badge variant={ct.variant} className="text-3xs shrink-0">
                        {ct.label}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2 mt-0.5 text-xs text-muted-foreground flex-wrap">
                      {item.part ? (
                        <>
                          <span>{item.part.category}</span>
                          <span>&middot;</span>
                          <span>{item.part.lifecycleState}</span>
                          <span>&middot;</span>
                          {removing ? (
                            <span>
                              Rev {item.fromRevision || item.part.revision}
                              {pending && <> &middot; {REMOVE_NOTE}</>}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              Rev {item.fromRevision || item.part.revision}
                              {item.toRevision && (
                                <>
                                  <ArrowRight className="w-3 h-3" />
                                  <span className="font-semibold text-foreground">
                                    {item.toRevision}
                                  </span>
                                </>
                              )}
                              {!item.toRevision && (
                                <span className="italic">(next revision, set on submit)</span>
                              )}
                            </span>
                          )}
                        </>
                      ) : item.bom ? (
                        <>
                          <span>BOM</span>
                          <span>&middot;</span>
                          <span>
                            {pending
                              ? REMOVE_NOTE
                              : notYetImplemented && item.bom.status === "RELEASED"
                                ? UNCHANGED_NOTE
                                : (BOM_STATUS_LABELS[item.bom.status] ?? item.bom.status)}
                          </span>
                          <span>&middot;</span>
                          {/* Same from → to shape as a part. The revision is
                              recorded here; creating it is a separate act on
                              the BOM itself, so there is no auto-bump to
                              promise. */}
                          <span className="inline-flex items-center gap-1">
                            Rev {item.fromRevision || item.bom.revision}
                            {item.toRevision && (
                              <>
                                <ArrowRight className="w-3 h-3" />
                                <span className="font-semibold text-foreground">
                                  {item.toRevision}
                                </span>
                              </>
                            )}
                          </span>
                        </>
                      ) : item.file ? (
                        <>
                          {item.file.partNumber && <span>{item.file.partNumber}</span>}
                          {item.file.partNumber && <span>&middot;</span>}
                          <span>
                            {pending
                              ? REMOVE_NOTE
                              : notYetImplemented && isReleasedState(item.file.lifecycleState)
                                ? UNCHANGED_NOTE
                                : item.file.lifecycleState}
                          </span>
                          <span>&middot;</span>
                          <span>version {item.file.currentVersion}</span>
                          {/* The current version: what an approver is approving. */}
                          <FileViewButton
                            fileId={item.file.id}
                            fileName={item.file.name}
                            className="-my-1"
                          />
                        </>
                      ) : null}
                    </div>
                    {/* The design fields this ECO changes on the part, old to
                        new: what an approver is approving. */}
                    {changeLines.length > 0 && (
                      <ul className="mt-1.5 space-y-0.5 text-xs" data-testid="item-changes">
                        {changeLines.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                    )}
                    {isDraft && item.part && item.changesSupported && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-2 h-7 text-xs"
                        onClick={() => setEditing(item)}
                      >
                        {changeLines.length > 0 ? "Edit what changes" : "Change its details"}
                      </Button>
                    )}
                    {item.reason && (
                      <p className="text-xs text-muted-foreground mt-1.5 italic">{item.reason}</p>
                    )}
                    {/* The way out of "this ECO will not change it": reopen the
                        file for this ECO, then check in the change. */}
                    {isDraft &&
                      !removing &&
                      item.file &&
                      isReleasedState(item.file.lifecycleState) && (
                        <div className="mt-2">
                          <StartRevisionButton
                            fileId={item.file.id}
                            fileName={item.file.name}
                            ecoId={ecoId}
                            onStarted={onItemRemoved}
                          />
                        </div>
                      )}
                  </div>
                  {isDraft && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0 opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100 text-destructive shrink-0"
                      onClick={() => handleRemove(item.id)}
                      aria-label="Remove item"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {editing?.part && (
        <PartChangesDialog
          ecoId={ecoId}
          item={editing}
          part={editing.part}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onItemRemoved();
          }}
        />
      )}
    </ScrollArea>
  );
}
