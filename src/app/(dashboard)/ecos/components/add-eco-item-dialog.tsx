"use client";

import { BOM_STATUS_LABELS } from "@/lib/status-flows";
import { isReleasedState, WORK_IN_PROGRESS_STATE } from "@/lib/lifecycle-states";
import { StartRevisionButton } from "./start-revision-button";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { FileText, Layers, Loader2, Package, Search, X } from "@/components/icons";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { nextRevision } from "@/lib/revision";
import type { SearchFile, SearchPart } from "../types";

/** What the ECO item can point at. Mirrors the route's exactly-one rule. */
type EcoItemTarget = "part" | "bom" | "file";

/** The subset of a BOM the picker needs. */
interface BomOption {
  id: string;
  name: string;
  revision: string;
  status: string;
}

interface AddEcoItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ecoId: string;
  /** Called after a successful add so the parent can refresh its item list. */
  onAdded: () => void;
}

/** What each option reads as, in the menu and on the closed select. */
const CHANGE_TYPE_LABELS: Record<string, string> = {
  ADD: "Add — Newly introduced",
  MODIFY: "Modify — Existing item being changed",
  REMOVE: "Remove — Item being obsoleted",
};

/**
 * Adds an affected item to an ECO. Three tabs:
 *
 *   Part — the recommended path. A part carries revision metadata and
 *          cascades to all its linked files on implement.
 *   BOM  — the structure. A change order governs an item AND its structure;
 *          before migration 046 an ECO could carry the part revision but not
 *          the BOM revision that went with it, which is most of what a change
 *          order is for.
 *   File — loose documents not attached to any part.
 *
 * Each picker debounces search (2-char min). After selection the user
 * picks a change type (ADD/MODIFY/REMOVE) and an optional reason. Part
 * items also accept an optional toRevision — leave blank and submitting the
 * ECO writes the next one onto the item (lib/revision.ts), so approvers see
 * the revision they are approving.
 */
export function AddEcoItemDialog({ open, onOpenChange, ecoId, onAdded }: AddEcoItemDialogProps) {
  const [target, setTarget] = useState<EcoItemTarget>("part");

  const [partSearch, setPartSearch] = useState("");
  const [partResults, setPartResults] = useState<SearchPart[]>([]);
  const [searchingParts, setSearchingParts] = useState(false);
  const [partSearchError, setPartSearchError] = useState<string | null>(null);
  const [selectedPart, setSelectedPart] = useState<SearchPart | null>(null);
  const [toRevision, setToRevision] = useState("");

  // BOMs are few enough per tenant to list rather than search — the same
  // reasoning as the sub-assembly picker in the BOM AddItemDialog.
  const [boms, setBoms] = useState<BomOption[]>([]);
  const [loadingBoms, setLoadingBoms] = useState(false);
  const [selectedBom, setSelectedBom] = useState<BomOption | null>(null);

  const [fileSearch, setFileSearch] = useState("");
  const [fileResults, setFileResults] = useState<SearchFile[]>([]);
  const [searchingFiles, setSearchingFiles] = useState(false);
  const [fileSearchError, setFileSearchError] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<SearchFile | null>(null);

  const [changeType, setChangeType] = useState("MODIFY");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  /**
   * BOMs are loaded once when the dialog opens rather than searched. A
   * tenant has tens of them, not thousands, and the list endpoint already
   * returns only current revisions — a superseded revision is not something
   * you would attach a new change order to.
   */
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingBoms(true);
    fetchJson<BomOption[]>("/api/boms")
      .then((data) => {
        if (!cancelled) setBoms(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (!cancelled) toast.error(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingBoms(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  function reset() {
    setTarget("part");
    setPartSearch("");
    setPartResults([]);
    setPartSearchError(null);
    setSelectedPart(null);
    setToRevision("");
    setSelectedBom(null);
    setFileSearch("");
    setFileResults([]);
    setFileSearchError(null);
    setSelectedFile(null);
    setChangeType("MODIFY");
    setReason("");
  }

  function close() {
    onOpenChange(false);
    reset();
  }

  async function searchParts(q: string) {
    setPartSearch(q);
    if (q.length < 2) {
      setPartResults([]);
      return;
    }
    setSearchingParts(true);
    setPartSearchError(null);
    try {
      const data = await fetchJson<{ parts: SearchPart[] }>(
        `/api/parts?q=${encodeURIComponent(q)}`
      );
      setPartResults(data.parts.slice(0, 10));
    } catch (err) {
      setPartResults([]);
      setPartSearchError(errorMessage(err));
    } finally {
      setSearchingParts(false);
    }
  }

  async function searchFiles(q: string) {
    setFileSearch(q);
    if (q.length < 2) {
      setFileResults([]);
      return;
    }
    setSearchingFiles(true);
    setFileSearchError(null);
    try {
      // /api/search, not /api/files. The vault listing route answers 400
      // without a folderId, and the error was swallowed into "No files found",
      // so no loose file could ever be added to an ECO. Search also applies
      // folder access, so the picker offers only files the user can see.
      const data = await fetchJson<{ files?: SearchFile[] }>(
        `/api/search?q=${encodeURIComponent(q)}&type=files`
      );
      setFileResults((data.files ?? []).slice(0, 10));
    } catch (err) {
      setFileResults([]);
      setFileSearchError(errorMessage(err));
    } finally {
      setSearchingFiles(false);
    }
  }

  /** Remove makes the item obsolete at release; it becomes no revision. */
  const removing = changeType === "REMOVE";
  const canSubmit =
    target === "part" ? !!selectedPart : target === "bom" ? !!selectedBom : !!selectedFile;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || submitting) return;
    setSubmitting(true);
    try {
      const body: Record<string, unknown> = { changeType, reason };
      if (target === "part" && selectedPart) {
        body.partId = selectedPart.id;
        // A removed part is made obsolete at the revision it is at.
        if (toRevision.trim() && !removing) body.toRevision = toRevision.trim();
      } else if (target === "bom" && selectedBom) {
        body.bomId = selectedBom.id;
        // The server seeds fromRevision from the BOM itself; an explicit
        // toRevision is only meaningful when the user is naming the revision
        // this change will produce.
        if (toRevision.trim() && !removing) body.toRevision = toRevision.trim();
      } else if (target === "file" && selectedFile) {
        body.fileId = selectedFile.id;
      }
      await fetchJson(`/api/ecos/${ecoId}/items`, { method: "POST", body });
      toast.success("Item added");
      close();
      onAdded();
    } catch (err) {
      toast.error(errorMessage(err) || "Failed to add item");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add Affected Item</DialogTitle>
          <DialogDescription>
            Link a part (recommended) or a loose file to this ECO. Parts cascade their linked
            drawings, models, and specs on implement.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit}>
          <div className="space-y-4 py-4">
            <Tabs value={target} onValueChange={(v) => setTarget(v as EcoItemTarget)}>
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="part">
                  <Package className="w-3.5 h-3.5 mr-1.5" />
                  Part
                </TabsTrigger>
                <TabsTrigger value="bom">
                  <Layers className="w-3.5 h-3.5 mr-1.5" />
                  BOM
                </TabsTrigger>
                <TabsTrigger value="file">
                  <FileText className="w-3.5 h-3.5 mr-1.5" />
                  File
                </TabsTrigger>
              </TabsList>

              <TabsContent value="part" className="space-y-4 mt-4">
                <Field
                  label={
                    <>
                      Part <span className="text-destructive">*</span>
                    </>
                  }
                >
                  {selectedPart ? (
                    <div className="flex items-center gap-3 p-3 rounded-lg bg-fill">
                      <Package className="w-5 h-5 text-primary shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">
                          {selectedPart.partNumber} — {selectedPart.name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Rev {selectedPart.revision} &middot; {selectedPart.lifecycleState}{" "}
                          &middot; {selectedPart.category}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 w-7 p-0 shrink-0"
                        onClick={() => {
                          setSelectedPart(null);
                          setPartSearch("");
                        }}
                      >
                        <X className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="relative">
                        <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground" />
                        <Input
                          type="search"
                          value={partSearch}
                          onChange={(e) => searchParts(e.target.value)}
                          placeholder="Search by part number or name..."
                          className="pl-9"
                          autoFocus
                        />
                      </div>
                      {searchingParts && (
                        <div className="flex items-center gap-2 text-xs text-muted-foreground px-1">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          Searching...
                        </div>
                      )}
                      {partResults.length > 0 && (
                        <div className="rounded-lg bg-fill p-1 max-h-48 overflow-y-auto">
                          {partResults.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              className="w-full text-left rounded-md px-3 py-2.5 text-sm hover:bg-accent flex items-center gap-3 transition-colors"
                              onClick={() => {
                                setSelectedPart(p);
                                setPartResults([]);
                              }}
                            >
                              <Package className="w-4 h-4 text-muted-foreground shrink-0" />
                              <div className="min-w-0 flex-1">
                                <span className="font-medium">
                                  {p.partNumber} — {p.name}
                                </span>
                                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                  <span>Rev {p.revision}</span>
                                  <span>&middot;</span>
                                  <span>{p.lifecycleState}</span>
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                      {partSearchError && (
                        <p className="text-xs text-destructive px-1">{partSearchError}</p>
                      )}
                      {partSearch.length >= 2 &&
                        !searchingParts &&
                        !partSearchError &&
                        partResults.length === 0 && (
                          <p className="text-xs text-muted-foreground/60 px-1 italic">
                            No parts found matching &ldquo;{partSearch}&rdquo;
                          </p>
                        )}
                    </div>
                  )}
                </Field>

                <Field label="To Revision">
                  <Input
                    value={removing ? "" : toRevision}
                    onChange={(e) => setToRevision(e.target.value)}
                    disabled={removing}
                    placeholder={
                      removing
                        ? "Not used: the part is made obsolete"
                        : !selectedPart
                          ? "Leave blank for the next revision"
                          : selectedPart.lifecycleState !== "Released"
                            ? // Its first release: it keeps the revision it has.
                              "Leave blank to set it when the ECO is submitted"
                            : nextRevision(selectedPart.revision)
                              ? `Leave blank for ${nextRevision(selectedPart.revision)?.next}`
                              : `Rev ${selectedPart.revision || "—"} needs one entered`
                    }
                    maxLength={8}
                  />
                  <p className="text-2xs text-muted-foreground">
                    If blank, the next revision is set when the ECO is submitted — A → B, skipping
                    I, O, Q, S, X and Z, or R2 → R3.
                  </p>
                </Field>
              </TabsContent>

              <TabsContent value="bom" className="space-y-4 mt-4">
                <Field
                  label={
                    <>
                      BOM <span className="text-destructive">*</span>
                    </>
                  }
                >
                  {selectedBom ? (
                    <div className="flex items-center gap-3 p-3 rounded-lg bg-fill">
                      <Layers className="w-5 h-5 text-primary shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{selectedBom.name}</p>
                        <p className="text-xs text-muted-foreground">
                          Rev {selectedBom.revision} &middot;{" "}
                          {BOM_STATUS_LABELS[selectedBom.status] ?? selectedBom.status}
                        </p>
                        {selectedBom.status === "RELEASED" && (
                          <p className="mt-1 text-xs text-warning">
                            Already released, so this ECO will not change it. To change a released
                            BOM, revise it first and add the new revision.
                          </p>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 w-7 p-0 shrink-0"
                        onClick={() => setSelectedBom(null)}
                      >
                        <X className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  ) : loadingBoms ? (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground px-1 py-3">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Loading BOMs...
                    </div>
                  ) : boms.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-3">
                      No BOMs yet. Create one before adding it to an ECO.
                    </p>
                  ) : (
                    <div className="rounded-lg bg-fill p-1 max-h-48 overflow-y-auto">
                      {boms.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          className="w-full text-left rounded-md px-3 py-2.5 text-sm hover:bg-accent flex items-center gap-3 transition-colors"
                          onClick={() => setSelectedBom(b)}
                        >
                          <Layers className="w-4 h-4 text-muted-foreground shrink-0" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate">{b.name}</p>
                            <p className="text-xs text-muted-foreground">
                              Rev {b.revision} &middot; {BOM_STATUS_LABELS[b.status] ?? b.status}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </Field>
                <Field label="New revision">
                  <Input
                    value={removing ? "" : toRevision}
                    onChange={(e) => setToRevision(e.target.value)}
                    disabled={removing}
                    placeholder={
                      removing
                        ? "Not used: the BOM is made obsolete"
                        : "Leave blank to decide when the BOM is revised"
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    Recording the revision this change will produce. Creating it is a separate step
                    — use <span className="font-medium">Create next revision</span> on the released
                    BOM.
                  </p>
                </Field>
              </TabsContent>

              <TabsContent value="file" className="space-y-4 mt-4">
                <Field
                  label={
                    <>
                      File <span className="text-destructive">*</span>
                    </>
                  }
                >
                  {selectedFile ? (
                    <div className="flex items-center gap-3 p-3 rounded-lg bg-fill">
                      <FileText className="w-5 h-5 text-primary shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{selectedFile.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {selectedFile.partNumber || "No part number"} &middot;{" "}
                          {selectedFile.lifecycleState}
                        </p>
                        {isReleasedState(selectedFile.lifecycleState) && (
                          <div className="mt-1.5 space-y-1.5">
                            <p className="text-xs text-warning">
                              Released and unchanged, so this ECO will not change it. Start its next
                              revision, check in the change, then submit.
                            </p>
                            <StartRevisionButton
                              fileId={selectedFile.id}
                              fileName={selectedFile.name}
                              ecoId={ecoId}
                              onStarted={() =>
                                setSelectedFile({
                                  ...selectedFile,
                                  lifecycleState: WORK_IN_PROGRESS_STATE,
                                })
                              }
                            />
                          </div>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 w-7 p-0 shrink-0"
                        onClick={() => {
                          setSelectedFile(null);
                          setFileSearch("");
                        }}
                      >
                        <X className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="relative">
                        <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground" />
                        <Input
                          type="search"
                          value={fileSearch}
                          onChange={(e) => searchFiles(e.target.value)}
                          placeholder="Search files by name or part number..."
                          className="pl-9"
                        />
                      </div>
                      {searchingFiles && (
                        <div className="flex items-center gap-2 text-xs text-muted-foreground px-1">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          Searching...
                        </div>
                      )}
                      {fileResults.length > 0 && (
                        <div className="rounded-lg bg-fill p-1 max-h-48 overflow-y-auto">
                          {fileResults.map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              className="w-full text-left rounded-md px-3 py-2.5 text-sm hover:bg-accent flex items-center gap-3 transition-colors"
                              onClick={() => {
                                setSelectedFile(f);
                                setFileResults([]);
                              }}
                            >
                              <FileText className="w-4 h-4 text-muted-foreground shrink-0" />
                              <div className="min-w-0 flex-1">
                                <span className="font-medium">{f.name}</span>
                                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                  {f.partNumber && <span>{f.partNumber}</span>}
                                  {f.partNumber && <span>&middot;</span>}
                                  <span>{f.lifecycleState}</span>
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                      {fileSearchError && (
                        <p className="text-xs text-destructive px-1">{fileSearchError}</p>
                      )}
                      {fileSearch.length >= 2 &&
                        !searchingFiles &&
                        !fileSearchError &&
                        fileResults.length === 0 && (
                          <p className="text-xs text-muted-foreground/60 px-1 italic">
                            No files found matching &ldquo;{fileSearch}&rdquo;
                          </p>
                        )}
                    </div>
                  )}
                </Field>
              </TabsContent>
            </Tabs>

            <Field
              label={
                <>
                  Change Type <span className="text-destructive">*</span>
                </>
              }
            >
              <Select
                items={CHANGE_TYPE_LABELS}
                value={changeType}
                onValueChange={(v) => setChangeType(v ?? "MODIFY")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(CHANGE_TYPE_LABELS).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {removing && (
                <p className="text-xs text-muted-foreground" data-testid="remove-explained">
                  Releasing this ECO makes the {target === "bom" ? "BOM" : target} obsolete instead
                  of releasing it.
                  {target === "part" &&
                    " Its linked files are left as they are: add any that should be withdrawn as items of their own."}
                  {target === "bom" && " Only a released BOM can be removed this way."}
                </p>
              )}
            </Field>

            <Field label="Reason">
              <Textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Why is this item affected by the change?"
                rows={2}
              />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit || submitting}>
              {submitting && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
              Add to ECO
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
