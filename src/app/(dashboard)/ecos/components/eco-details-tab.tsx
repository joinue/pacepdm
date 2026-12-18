"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge } from "@/components/ui/status-badge";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { FormattedDate } from "@/components/ui/formatted-date";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Pencil } from "@/components/icons";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { UnsavedChangesBar } from "@/components/ui/unsaved-changes-bar";
import { useUnsavedChangesGuard } from "@/hooks/use-unsaved-changes-guard";
import {
  EFFECTIVITY_LABELS,
  EFFECTIVITY_TYPES,
  deferralNote,
  formatEffectivity,
  fromDateInputValue,
  toDateInputValue,
  validateEffectivity,
  type EffectivityType,
} from "../effectivity";
import {
  reasonLabels,
  changeTypeLabelsEco,
  costImpactLabels,
  dispositionLabels,
} from "../constants";
import type { ECO } from "../types";

interface EcoDetailsTabProps {
  eco: ECO;
  /** Called with the updated ECO so the parent can refresh state. */
  onUpdated: (eco: ECO) => void;
  /**
   * Told whenever the form starts or stops holding an unsaved edit, so the
   * view can ask before switching ECO or tab, which would drop it.
   */
  onDirtyChange?: (dirty: boolean) => void;
}

/**
 * "Details" tab of the ECO detail panel. Shows the ECO's metadata in a
 * read-only grid by default; switching to edit mode replaces it with a
 * form. Edit is only allowed in DRAFT (server enforces this too).
 *
 * The form's Save and Cancel sit in a bar stuck to the bottom of the panel,
 * not below the last field, where they were easy to scroll past. Render it
 * keyed by the ECO's id: the form's fields belong to one ECO, and a form
 * carried over to the next would save one ECO's edits onto another.
 */
export function EcoDetailsTab({ eco, onUpdated, onDirtyChange }: EcoDetailsTabProps) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  // Form fields — initialised when editing starts
  const [title, setTitle] = useState(eco.title);
  const [description, setDescription] = useState(eco.description || "");
  const [priority, setPriority] = useState(eco.priority);
  const [reason, setReason] = useState(eco.reason || "");
  const [changeType, setChangeType] = useState(eco.changeType || "");
  const [costImpact, setCostImpact] = useState(eco.costImpact || "");
  const [disposition, setDisposition] = useState(eco.disposition || "");
  const [effectivity, setEffectivity] = useState(eco.effectivity || "");
  const [effectivityType, setEffectivityType] = useState<EffectivityType | "">(
    eco.effectivityType || ""
  );
  const [effectiveFrom, setEffectiveFrom] = useState(toDateInputValue(eco.effectiveFrom));
  const [effectiveSerial, setEffectiveSerial] = useState(eco.effectiveSerial || "");

  function startEditing() {
    setTitle(eco.title);
    setDescription(eco.description || "");
    setPriority(eco.priority);
    setReason(eco.reason || "");
    setChangeType(eco.changeType || "");
    setCostImpact(eco.costImpact || "");
    setDisposition(eco.disposition || "");
    setEffectivity(eco.effectivity || "");
    setEffectivityType(eco.effectivityType || "");
    setEffectiveFrom(toDateInputValue(eco.effectiveFrom));
    setEffectiveSerial(eco.effectiveSerial || "");
    setEditing(true);
  }

  const body = {
    title,
    description,
    priority,
    reason: reason || null,
    changeType: changeType || null,
    costImpact: costImpact || null,
    disposition: disposition || null,
    effectivity: effectivity || null,
    effectivityType: effectivityType || null,
    // Only send the field the chosen type uses. Leaving a stale serial
    // on a DATE ECO would make the row contradict itself.
    effectiveFrom: effectivityType === "DATE" ? fromDateInputValue(effectiveFrom) : null,
    effectiveSerial: effectivityType === "SERIAL" ? effectiveSerial.trim() || null : null,
  };
  // Compared as the form shows the ECO, so a stored date's time of day is not
  // a change.
  const shown: Record<string, unknown> = {
    title: eco.title,
    description: eco.description || "",
    priority: eco.priority,
    reason: eco.reason || null,
    changeType: eco.changeType || null,
    costImpact: eco.costImpact || null,
    disposition: eco.disposition || null,
    effectivity: eco.effectivity || null,
    effectivityType: eco.effectivityType || null,
    effectiveFrom:
      eco.effectivityType === "DATE"
        ? fromDateInputValue(toDateInputValue(eco.effectiveFrom))
        : null,
    effectiveSerial: eco.effectivityType === "SERIAL" ? eco.effectiveSerial || null : null,
  };
  const dirty =
    editing &&
    !Object.entries(body).every(([key, value]) => (shown[key] ?? null) === (value ?? null));

  useUnsavedChangesGuard(dirty || saving);
  const onDirtyChangeRef = useRef(onDirtyChange);
  useEffect(() => {
    onDirtyChangeRef.current = onDirtyChange;
  }, [onDirtyChange]);
  useEffect(() => {
    onDirtyChangeRef.current?.(dirty);
  }, [dirty]);
  useEffect(() => () => onDirtyChangeRef.current?.(false), []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    // Saving with nothing changed is just closing the editor.
    if (!dirty) {
      setEditing(false);
      return;
    }
    // Same two rules the API enforces, checked here so a missing date costs
    // a message rather than a round trip.
    const problem = validateEffectivity({
      effectivityType: effectivityType || null,
      effectiveFrom: fromDateInputValue(effectiveFrom),
      effectiveSerial,
    });
    if (problem) {
      toast.error(problem);
      return;
    }

    setSaving(true);
    try {
      const updated = await fetchJson<ECO>(`/api/ecos/${eco.id}`, {
        method: "PUT",
        body,
      });
      onUpdated(updated);
      setEditing(false);
      toast.success("ECO updated");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScrollArea className="sm:h-[calc(100vh-22rem)]">
      {editing ? (
        <form onSubmit={handleSave} className="space-y-4 pr-1">
          <Field label="Title">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Description">
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              placeholder="Describe the change and reason..."
            />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Priority">
              <Select value={priority} onValueChange={(v) => setPriority(v ?? priority)}>
                <SelectTrigger>
                  <SelectValue>
                    {(v) =>
                      (
                        ({
                          LOW: "Low",
                          MEDIUM: "Medium",
                          HIGH: "High",
                          CRITICAL: "Critical",
                        }) as Record<string, string>
                      )[v as string] ?? ""
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="LOW">Low</SelectItem>
                  <SelectItem value="MEDIUM">Medium</SelectItem>
                  <SelectItem value="HIGH">High</SelectItem>
                  <SelectItem value="CRITICAL">Critical</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Reason for Change">
              <Select value={reason} onValueChange={(v) => setReason(v ?? "")}>
                <SelectTrigger>
                  <SelectValue placeholder="Select reason...">
                    {(v) => reasonLabels[v as keyof typeof reasonLabels] ?? "Select reason..."}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(reasonLabels).map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Change Type">
              <Select value={changeType} onValueChange={(v) => setChangeType(v ?? "")}>
                <SelectTrigger>
                  <SelectValue placeholder="Select type...">
                    {(v) =>
                      changeTypeLabelsEco[v as keyof typeof changeTypeLabelsEco] ?? "Select type..."
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(changeTypeLabelsEco).map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Cost Impact">
              <Select value={costImpact} onValueChange={(v) => setCostImpact(v ?? "")}>
                <SelectTrigger>
                  <SelectValue placeholder="Select impact...">
                    {(v) =>
                      costImpactLabels[v as keyof typeof costImpactLabels] ?? "Select impact..."
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(costImpactLabels).map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Disposition">
              <Select value={disposition} onValueChange={(v) => setDisposition(v ?? "")}>
                <SelectTrigger>
                  <SelectValue placeholder="Select disposition...">
                    {(v) =>
                      dispositionLabels[v as keyof typeof dispositionLabels] ??
                      "Select disposition..."
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(dispositionLabels).map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Effectivity">
              <Select
                items={EFFECTIVITY_LABELS}
                value={effectivityType}
                onValueChange={(v) => setEffectivityType((v as EffectivityType) ?? "")}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Not specified" />
                </SelectTrigger>
                <SelectContent>
                  {EFFECTIVITY_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {EFFECTIVITY_LABELS[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {/* Only the field the chosen type uses is shown — an empty
                  serial box under a date ECO invites someone to fill it. */}
              {effectivityType === "DATE" && (
                <Input
                  type="date"
                  aria-label="Effective from"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                />
              )}
              {effectivityType === "SERIAL" && (
                <Input
                  aria-label="Effective from serial"
                  value={effectiveSerial}
                  onChange={(e) => setEffectiveSerial(e.target.value)}
                  placeholder="e.g., SN-500"
                />
              )}
              {/* SERIAL and USE_UP are declarations, not calculations: their
                  trigger is a unit serial or an inventory level, both of which
                  live in the ERP. Saying so at the point of choosing beats an
                  app that looks like it will work it out and then cannot.
                  See docs/decisions/erp-ownership.md. */}
              {deferralNote({ effectivityType: effectivityType || null }) && (
                <p className="text-xs text-muted-foreground">
                  {deferralNote({ effectivityType: effectivityType || null })}
                </p>
              )}
            </Field>
            <Field label="Effectivity notes" className="sm:col-span-2">
              <Input
                value={effectivity}
                onChange={(e) => setEffectivity(e.target.value)}
                placeholder="e.g., after existing stock is consumed"
              />
            </Field>
          </div>
          <UnsavedChangesBar
            keepOpen
            dirty={dirty}
            saving={saving}
            canSave={!!title.trim()}
            discardLabel="Cancel"
            onDiscard={() => setEditing(false)}
          />
        </form>
      ) : (
        <div className="space-y-5 pr-1">
          <div>
            <p className="text-xs font-semibold text-muted-foreground mb-1.5">Description</p>
            {eco.description ? (
              <p className="text-sm leading-relaxed whitespace-pre-wrap">{eco.description}</p>
            ) : (
              <p className="text-sm text-muted-foreground/60 italic">No description provided.</p>
            )}
          </div>

          <Separator />

          <div className="grid grid-cols-2 gap-x-6 gap-y-4">
            <MetadataField label="Priority">
              <StatusBadge status={eco.priority} kind="priority" />
            </MetadataField>
            <MetadataField label="Status">
              <StatusBadge status={eco.status} kind="eco" />
            </MetadataField>
            <MetadataField label="Reason for change">
              {eco.reason ? (
                <span className="text-sm">{reasonLabels[eco.reason] || eco.reason}</span>
              ) : (
                <span className="text-sm text-muted-foreground/60 italic">Not set</span>
              )}
            </MetadataField>
            <MetadataField label="Change type">
              {eco.changeType ? (
                <span className="text-sm">
                  {changeTypeLabelsEco[eco.changeType] || eco.changeType}
                </span>
              ) : (
                <span className="text-sm text-muted-foreground/60 italic">Not set</span>
              )}
            </MetadataField>
            <MetadataField label="Cost impact">
              {eco.costImpact ? (
                <span className="text-sm">
                  {costImpactLabels[eco.costImpact] || eco.costImpact}
                </span>
              ) : (
                <span className="text-sm text-muted-foreground/60 italic">Not set</span>
              )}
            </MetadataField>
            <MetadataField label="Disposition">
              {eco.disposition ? (
                <span className="text-sm">
                  {dispositionLabels[eco.disposition] || eco.disposition}
                </span>
              ) : (
                <span className="text-sm text-muted-foreground/60 italic">Not set</span>
              )}
            </MetadataField>
            <MetadataField label="Effectivity">
              {formatEffectivity(eco) || eco.effectivity ? (
                <span className="text-sm">
                  {formatEffectivity(eco)}
                  {/* The note supplements the typed value rather than
                      replacing it, and stands alone on older ECOs that only
                      ever had prose. */}
                  {eco.effectivity && (
                    <span className="text-muted-foreground">
                      {formatEffectivity(eco) ? " — " : ""}
                      {eco.effectivity}
                    </span>
                  )}
                </span>
              ) : (
                <span className="text-sm text-muted-foreground/60 italic">Not set</span>
              )}
            </MetadataField>
            <MetadataField label="Created">
              <span className="text-sm">
                <FormattedDate date={eco.createdAt} />
              </span>
            </MetadataField>
            <MetadataField label="Last updated">
              <span className="text-sm">
                <FormattedDate date={eco.updatedAt} />
              </span>
            </MetadataField>
            {eco.createdBy && (
              <div className="col-span-2">
                <p className="text-xs font-semibold text-muted-foreground mb-1">Created by</p>
                <p className="text-sm">
                  {eco.createdBy.fullName}{" "}
                  <span className="text-muted-foreground">({eco.createdBy.email})</span>
                </p>
              </div>
            )}
          </div>

          {eco.status === "DRAFT" && (
            <>
              <Separator />
              <Button size="sm" variant="outline" onClick={startEditing}>
                <Pencil className="w-3.5 h-3.5 mr-1.5" />
                Edit Details
              </Button>
            </>
          )}
        </div>
      )}
    </ScrollArea>
  );
}

function MetadataField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground mb-1">{label}</p>
      {children}
    </div>
  );
}
