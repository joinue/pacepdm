"use client";
import { HelpButton } from "@/components/help/help-button";

import React, { useState, useRef, useCallback, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { Separator } from "@/components/ui/separator";
import { FileText, Loader2, Search, Upload, X } from "@/components/icons";
import { ThumbnailPicker } from "@/components/ui/entity-thumbnail";
import { fetchJson, uploadFile, errorMessage } from "@/lib/api-client";
import { toast } from "sonner";
import { uploadNewFile } from "@/lib/vault-upload-client";
import { reservedLetterWarning, startingRevisionProblem } from "@/lib/revision";
import type { Part } from "../parts-types";
import { CATEGORIES, FILE_ROLE_LABELS } from "../parts-types";

function useDebounce<T extends (...args: Parameters<T>) => void>(fn: T, delay: number): T {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  return useCallback(
    (...args: Parameters<T>) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => fn(...args), delay);
    },
    [fn, delay]
  ) as T;
}

interface PartFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingPart: Part | null;
  partNumberMode: "AUTO" | "MANUAL";
  /**
   * LOCKED when the tenant has a connected source of cost truth, which makes
   * `unitCost` read-only here. An affordance only — the route enforces it.
   */
  costSource?: "OPEN" | "LOCKED";
  onSaved: () => void;
}

export function PartFormDialog({
  open,
  onOpenChange,
  editingPart,
  partNumberMode,
  costSource = "OPEN",
  onSaved,
}: PartFormDialogProps) {
  const costLocked = costSource === "LOCKED";
  const [formData, setFormData] = useState({
    partNumber: "",
    name: "",
    description: "",
    category: "MANUFACTURED",
    material: "",
    unitCost: "",
    estimatedCost: "",
    unit: "EA",
    notes: "",
  });
  const [saving, setSaving] = useState(false);
  // A new part's starting revision: A, unless it already exists at a later
  // one elsewhere. Not shown when editing: a part's revision moves by ECO.
  const [startingRevision, setStartingRevision] = useState("A");

  // Thumbnail state
  const [dialogThumbnailFile, setDialogThumbnailFile] = useState<File | null>(null);
  const [dialogThumbnailPreview, setDialogThumbnailPreview] = useState<string | null>(null);
  const [dialogThumbnailExistingUrl, setDialogThumbnailExistingUrl] = useState<string | null>(null);
  const [dialogThumbnailRemoved, setDialogThumbnailRemoved] = useState(false);

  // Attach file on part create
  const [attachFile, setAttachFile] = useState<File | null>(null);
  const [attachFileRole, setAttachFileRole] = useState("DRAWING");
  const attachFileRef = useRef<HTMLInputElement>(null);
  const [attachMode, setAttachMode] = useState<"upload" | "link">("upload");
  const [attachLinkFileId, setAttachLinkFileId] = useState<string | null>(null);
  const [attachLinkFileName, setAttachLinkFileName] = useState<string>("");
  const [attachLinkSearch, setAttachLinkSearch] = useState("");
  const [attachLinkResults, setAttachLinkResults] = useState<
    { id: string; name: string; partNumber: string | null }[]
  >([]);
  const [attachLinkSearching, setAttachLinkSearching] = useState(false);

  const resetThumbnail = useCallback(() => {
    setDialogThumbnailFile(null);
    setDialogThumbnailPreview((prev) => {
      if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
      return null;
    });
    setDialogThumbnailExistingUrl(null);
    setDialogThumbnailRemoved(false);
  }, []);

  // Populate form when dialog opens. queueMicrotask avoids synchronous
  // setState inside an effect body (react-hooks/set-state-in-effect).
  useEffect(() => {
    if (!open) return;
    queueMicrotask(() => {
      if (editingPart) {
        setFormData({
          partNumber: editingPart.partNumber,
          name: editingPart.name,
          description: editingPart.description || "",
          category: editingPart.category,
          material: editingPart.material || "",
          unitCost: editingPart.unitCost != null ? String(editingPart.unitCost) : "",
          estimatedCost: editingPart.estimatedCost != null ? String(editingPart.estimatedCost) : "",
          unit: editingPart.unit,
          notes: editingPart.notes || "",
        });
        setDialogThumbnailExistingUrl(editingPart.thumbnailUrl || null);
      } else {
        setFormData({
          partNumber: "",
          name: "",
          description: "",
          category: "MANUFACTURED",
          material: "",
          unitCost: "",
          estimatedCost: "",
          unit: "EA",
          notes: "",
        });
        setStartingRevision("A");
        resetThumbnail();
      }
    });
  }, [open, editingPart, resetThumbnail]);

  function resetAttach() {
    setAttachFile(null);
    setAttachFileRole("DRAWING");
    setAttachMode("upload");
    setAttachLinkFileId(null);
    setAttachLinkFileName("");
    setAttachLinkSearch("");
    setAttachLinkResults([]);
  }

  const doAttachLinkSearch = useCallback(async (q: string) => {
    if (q.length < 2) {
      setAttachLinkResults([]);
      setAttachLinkSearching(false);
      return;
    }
    setAttachLinkSearching(true);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      const files = Array.isArray(data) ? data : (data.files ?? []);
      setAttachLinkResults(files.slice(0, 8));
    } catch {
      setAttachLinkResults([]);
    }
    setAttachLinkSearching(false);
  }, []);

  const debouncedAttachLinkSearch = useDebounce(doAttachLinkSearch, 300);

  function handleThumbnailPick(file: File) {
    if (dialogThumbnailPreview?.startsWith("blob:")) {
      URL.revokeObjectURL(dialogThumbnailPreview);
    }
    setDialogThumbnailFile(file);
    setDialogThumbnailPreview(URL.createObjectURL(file));
    setDialogThumbnailRemoved(false);
  }

  function handleThumbnailRemove() {
    if (dialogThumbnailPreview?.startsWith("blob:")) {
      URL.revokeObjectURL(dialogThumbnailPreview);
    }
    setDialogThumbnailFile(null);
    setDialogThumbnailPreview(null);
    setDialogThumbnailExistingUrl(null);
    setDialogThumbnailRemoved(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);

    const payload: Record<string, unknown> = {
      ...formData,
      unitCost: formData.unitCost ? parseFloat(formData.unitCost) : null,
      estimatedCost: formData.estimatedCost ? parseFloat(formData.estimatedCost) : null,
      description: formData.description || null,
      material: formData.material || null,
      notes: formData.notes || null,
    };
    if (!editingPart && partNumberMode === "AUTO" && !formData.partNumber.trim()) {
      delete payload.partNumber;
    }
    if (!editingPart && startingRevision.trim() && startingRevision.trim() !== "A") {
      payload.revision = startingRevision.trim();
    }
    // A locked unit cost is not the form's to send. The field is disabled, but
    // it still held the part's figure, and sending it back made the route
    // refuse the whole edit — every part became uneditable once cost was
    // locked.
    if (costLocked) {
      delete payload.unitCost;
    }

    const url = editingPart ? `/api/parts/${editingPart.id}` : "/api/parts";
    const method = editingPart ? "PUT" : "POST";

    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const d = await res.json();
      toast.error(d.error);
      setSaving(false);
      return;
    }

    const partData = await res.json();

    // Thumbnail mutations. Reported separately from the part save: the part
    // itself is already written, so a failure here must not read as "nothing
    // was saved".
    if (dialogThumbnailFile) {
      try {
        await uploadFile(`/api/parts/${partData.id}/thumbnail`, dialogThumbnailFile);
      } catch (err) {
        toast.error(`Part saved, but the image did not upload: ${errorMessage(err)}`);
      }
    } else if (editingPart && dialogThumbnailRemoved) {
      try {
        await fetchJson(`/api/parts/${partData.id}/thumbnail`, { method: "DELETE" });
      } catch (err) {
        toast.error(`Part saved, but the image was not removed: ${errorMessage(err)}`);
      }
    }

    // Attach a file on create. The part is already written, so a failure here
    // is an error that says so: the part exists, the file did not attach, and
    // why. It used to be a green toast.
    if (!editingPart && attachFile) {
      try {
        // The same three steps the vault's upload dialog takes (prepare, PUT
        // to storage, commit). This form used to post multipart to
        // `POST /api/files`, which stopped reading multipart, so every attach
        // failed.
        const folders = await fetchJson<{ id: string }[]>("/api/folders");
        const rootFolder = folders[0];
        if (!rootFolder) throw new Error("the vault has no folder to put it in");
        const uploaded = await uploadNewFile<{ id: string }>(rootFolder.id, attachFile, {
          partNumber: partData.partNumber,
          description: typeof payload.description === "string" ? payload.description : undefined,
        });
        await fetchJson(`/api/parts/${partData.id}/files`, {
          method: "POST",
          body: { fileId: uploaded.id, role: attachFileRole, isPrimary: true },
        });
        toast.success("Part created with file attached");
      } catch (err) {
        toast.error(
          `Part ${partData.partNumber} was created, but the file did not attach: ${errorMessage(err)}`
        );
      }
    } else if (!editingPart && attachLinkFileId) {
      try {
        await fetchJson(`/api/parts/${partData.id}/files`, {
          method: "POST",
          body: { fileId: attachLinkFileId, role: attachFileRole, isPrimary: true },
        });
        toast.success("Part created with file linked");
      } catch (err) {
        toast.error(
          `Part ${partData.partNumber} was created, but the file was not linked: ${errorMessage(err)}`
        );
      }
    } else {
      toast.success(editingPart ? "Part updated" : "Part created");
    }

    resetThumbnail();
    resetAttach();
    setSaving(false);
    onOpenChange(false);
    onSaved();
  }

  const previewSrc = dialogThumbnailPreview || dialogThumbnailExistingUrl;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          resetThumbnail();
          resetAttach();
          onOpenChange(false);
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <div className="flex items-center gap-1.5">
            <DialogTitle>{editingPart ? "Edit Part" : "New Part"}</DialogTitle>
            <HelpButton article="parts-and-boms/create-a-part" label="How parts work" />
          </div>
          <DialogDescription>
            {editingPart ? "Update this part's properties." : "Add a new part to your library."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSave}>
          <div className="space-y-4 py-4">
            {/* Thumbnail */}
            <div className="flex items-start gap-3">
              <ThumbnailPicker
                src={previewSrc}
                kind="part"
                size="lg"
                label="Choose a part image"
                onSelect={handleThumbnailPick}
                onRemove={handleThumbnailRemove}
              />
              <div className="flex-1 min-w-0 space-y-1">
                <Label className="text-xs">Thumbnail</Label>
                <p className="text-2xs text-muted-foreground">
                  Click the image to {previewSrc ? "replace" : "upload"}. It is kept when you save
                  the part.
                </p>
              </div>
            </div>

            {/* Core fields */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="part-number" className="text-xs">
                  Part Number
                  {!editingPart && partNumberMode === "AUTO" && (
                    <span className="ml-1 text-muted-foreground font-normal">(optional)</span>
                  )}
                </Label>
                <Input
                  id="part-number"
                  value={formData.partNumber}
                  onChange={(e) => setFormData({ ...formData, partNumber: e.target.value })}
                  placeholder={
                    !editingPart && partNumberMode === "AUTO" ? "Auto-generated" : "PACE-1001"
                  }
                  className="h-8 text-sm"
                  required={editingPart != null || partNumberMode === "MANUAL"}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Category</Label>
                <Select
                  value={formData.category}
                  onValueChange={(v) => setFormData({ ...formData, category: v ?? "MANUFACTURED" })}
                >
                  <SelectTrigger className="h-8 text-sm">
                    <SelectValue>
                      {(v) => CATEGORIES.find((c) => c.value === v)?.label ?? ""}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((c) => (
                      <SelectItem key={c.value} value={c.value}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="part-name" className="text-xs">
                Name
              </Label>
              <Input
                id="part-name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="Motor Housing"
                className="h-8 text-sm"
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="part-description" className="text-xs">
                Description
              </Label>
              <Textarea
                id="part-description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="Optional description..."
                className="text-sm"
                rows={2}
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label htmlFor="part-material" className="text-xs">
                  Material
                </Label>
                <Input
                  id="part-material"
                  value={formData.material}
                  onChange={(e) => setFormData({ ...formData, material: e.target.value })}
                  placeholder="304 SS"
                  className="h-8 text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="part-estimated-cost" className="text-xs">
                  Est. Cost ($)
                </Label>
                <Input
                  id="part-estimated-cost"
                  type="number"
                  value={formData.estimatedCost}
                  onChange={(e) => setFormData({ ...formData, estimatedCost: e.target.value })}
                  placeholder="0.00"
                  className="h-8 text-sm"
                  min="0"
                  step="0.01"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="part-unit-cost" className="text-xs">
                  Unit Cost ($)
                </Label>
                <Input
                  id="part-unit-cost"
                  type="number"
                  value={formData.unitCost}
                  onChange={(e) => setFormData({ ...formData, unitCost: e.target.value })}
                  placeholder={costLocked ? "Set by cost system" : "0.00"}
                  className="h-8 text-sm"
                  min="0"
                  step="0.01"
                  disabled={costLocked}
                />
                {costLocked && (
                  <p className="text-2xs text-muted-foreground">
                    Locked — set by the connected cost system. Put your own figure in Est. Cost.
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <Label htmlFor="part-unit" className="text-xs">
                  Unit
                </Label>
                <Input
                  id="part-unit"
                  value={formData.unit}
                  onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                  placeholder="EA"
                  className="h-8 text-sm"
                />
              </div>
              {!editingPart && (
                <div className="space-y-1">
                  <Label htmlFor="part-revision" className="text-xs">
                    Revision
                  </Label>
                  <Input
                    id="part-revision"
                    value={startingRevision}
                    onChange={(e) => setStartingRevision(e.target.value)}
                    placeholder="A"
                    title="Where this part's revisions start. Leave it at A for a new part; type the revision it already has if it exists elsewhere."
                    className="h-8 text-sm font-mono"
                  />
                </div>
              )}
            </div>
            {!editingPart && startingRevisionProblem(startingRevision, { allowReserved: true }) && (
              <p role="alert" className="text-2xs text-destructive">
                {startingRevisionProblem(startingRevision, { allowReserved: true })}
              </p>
            )}
            {!editingPart && reservedLetterWarning(startingRevision) && (
              <p role="status" className="text-2xs text-warning">
                {reservedLetterWarning(startingRevision)}
              </p>
            )}
            <div className="space-y-1">
              <Label htmlFor="part-notes" className="text-xs">
                Notes
              </Label>
              <Textarea
                id="part-notes"
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                placeholder="Internal notes..."
                className="text-sm"
                rows={2}
              />
            </div>

            {/* Attach file on create */}
            {!editingPart && (
              <>
                <Separator />
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold text-muted-foreground">
                      Attach file (optional)
                    </Label>
                    <div className="flex gap-0.5 rounded-control bg-fill p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setAttachMode("upload");
                          setAttachLinkFileId(null);
                          setAttachLinkFileName("");
                          setAttachLinkSearch("");
                          setAttachLinkResults([]);
                        }}
                        className={`rounded-lg px-2 py-1 transition-colors ${attachMode === "upload" ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground"}`}
                      >
                        Upload
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAttachMode("link");
                          setAttachFile(null);
                        }}
                        className={`rounded-lg px-2 py-1 transition-colors ${attachMode === "link" ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground"}`}
                      >
                        Link from Vault
                      </button>
                    </div>
                  </div>

                  {attachMode === "upload" ? (
                    <>
                      {attachFile ? (
                        <div className="flex items-center gap-2 bg-fill rounded-lg p-2.5">
                          <FileText className="w-4 h-4 text-muted-foreground shrink-0" />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium truncate">{attachFile.name}</p>
                            <p className="text-xs text-muted-foreground">
                              {(attachFile.size / 1048576).toFixed(2)} MB
                            </p>
                          </div>
                          <Select
                            value={attachFileRole}
                            onValueChange={(v) => setAttachFileRole(v ?? "DRAWING")}
                          >
                            <SelectTrigger className="h-7 text-xs w-28">
                              <SelectValue>
                                {(v) => FILE_ROLE_LABELS[v as string] ?? ""}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="DRAWING">Drawing</SelectItem>
                              <SelectItem value="MODEL_3D">3D Model</SelectItem>
                              <SelectItem value="SPEC_SHEET">Spec Sheet</SelectItem>
                              <SelectItem value="DATASHEET">Datasheet</SelectItem>
                              <SelectItem value="OTHER">Other</SelectItem>
                            </SelectContent>
                          </Select>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0 shrink-0"
                            onClick={() => setAttachFile(null)}
                          >
                            <X className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      ) : (
                        <div
                          className="border-2 border-dashed border-input rounded-lg p-4 text-center cursor-pointer hover:border-primary/50 transition-colors"
                          onClick={() => attachFileRef.current?.click()}
                        >
                          <Upload className="w-5 h-5 mx-auto text-muted-foreground mb-1" />
                          <p className="text-xs text-muted-foreground">
                            Click to attach a file from your computer
                          </p>
                          <p className="text-3xs text-muted-foreground/60 mt-0.5">
                            Uploads to vault root and links to this part
                          </p>
                        </div>
                      )}
                      <input
                        ref={attachFileRef}
                        type="file"
                        className="hidden"
                        onChange={(e) => setAttachFile(e.target.files?.[0] || null)}
                      />
                    </>
                  ) : (
                    <div>
                      {attachLinkFileId ? (
                        <div className="flex items-center gap-2 bg-fill rounded-lg p-2.5">
                          <FileText className="w-4 h-4 text-muted-foreground shrink-0" />
                          <p className="text-sm font-medium truncate flex-1">
                            {attachLinkFileName}
                          </p>
                          <Select
                            value={attachFileRole}
                            onValueChange={(v) => setAttachFileRole(v ?? "DRAWING")}
                          >
                            <SelectTrigger className="h-7 text-xs w-28">
                              <SelectValue>
                                {(v) => FILE_ROLE_LABELS[v as string] ?? ""}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="DRAWING">Drawing</SelectItem>
                              <SelectItem value="MODEL_3D">3D Model</SelectItem>
                              <SelectItem value="SPEC_SHEET">Spec Sheet</SelectItem>
                              <SelectItem value="DATASHEET">Datasheet</SelectItem>
                              <SelectItem value="OTHER">Other</SelectItem>
                            </SelectContent>
                          </Select>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0 shrink-0"
                            onClick={() => {
                              setAttachLinkFileId(null);
                              setAttachLinkFileName("");
                            }}
                          >
                            <X className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <div className="relative">
                            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                            <Input
                              type="search"
                              value={attachLinkSearch}
                              onChange={(e) => {
                                setAttachLinkSearch(e.target.value);
                                debouncedAttachLinkSearch(e.target.value);
                              }}
                              placeholder="Search vault files..."
                              className="pl-8 h-8 text-sm"
                            />
                          </div>
                          {attachLinkSearching && (
                            <div className="flex items-center justify-center py-3 rounded-lg bg-fill">
                              <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                            </div>
                          )}
                          {!attachLinkSearching && attachLinkResults.length > 0 && (
                            <div className="rounded-lg bg-fill p-1 max-h-40 overflow-y-auto">
                              {attachLinkResults.map((f) => (
                                <button
                                  key={f.id}
                                  type="button"
                                  className="w-full text-left px-3 py-2 text-sm rounded-lg hover:bg-accent transition-colors flex items-center gap-2"
                                  onClick={() => {
                                    setAttachLinkFileId(f.id);
                                    setAttachLinkFileName(f.name);
                                    setAttachLinkSearch("");
                                    setAttachLinkResults([]);
                                  }}
                                >
                                  <FileText className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                                  <span className="truncate flex-1">{f.name}</span>
                                  {f.partNumber && (
                                    <span className="text-xs text-muted-foreground shrink-0">
                                      {f.partNumber}
                                    </span>
                                  )}
                                </button>
                              ))}
                            </div>
                          )}
                          {attachLinkSearch.length >= 2 &&
                            !attachLinkSearching &&
                            attachLinkResults.length === 0 && (
                              <p className="text-xs text-muted-foreground text-center py-2">
                                No files found
                              </p>
                            )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                saving ||
                !formData.name.trim() ||
                ((editingPart != null || partNumberMode === "MANUAL") &&
                  !formData.partNumber.trim())
              }
            >
              {saving ? "Saving..." : editingPart ? "Save Changes" : "Create Part"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
