"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { formatIssueNumber, issueSeedDescription, type IssueSeed } from "@/lib/issues";
import { DATE_REASON_MAX, PROJECT_NAME_MAX, PROJECT_SOURCING } from "@/lib/projects";
import {
  nameIn,
  stagesOfType,
  type BoardListEntry,
  type BoardPerson,
  type BoardProject,
} from "../board-model";
import { PROJECTS_URL, projectUrl } from "../initial-requests";

const NO_SOURCING = "none";

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/**
 * Create a card, or edit one.
 *
 * Five things are required, the same five the server requires: a name, a
 * product line, a stage, a lead and a target date. Everything else is
 * optional and stays that way. A card has to take under five minutes a week
 * to keep, and each required field is a minute of someone's Friday.
 *
 * Type and stage are chosen here only when creating, and the type only
 * where the workspace has more than one. After that both change from the
 * card's menu, because a stage move is recorded and may name who approved
 * it.
 *
 * Mounted only while open, so the fields start from the card being edited.
 */
export function ProjectFormDialog({
  project,
  lines,
  types,
  stages,
  people,
  names,
  defaultLineId,
  fromIssue = null,
  meId,
  onClose,
  onSaved,
}: {
  /** The card to edit, or null to create one. */
  project: BoardProject | null;
  lines: readonly BoardListEntry[];
  /** Live project types. A new project's stage is one of its type's. */
  types: readonly BoardListEntry[];
  stages: readonly BoardListEntry[];
  /** Who can be chosen: active people who can see the board. */
  people: readonly BoardPerson[];
  /** Everyone the board can name, including people who can no longer be chosen. */
  names: readonly BoardPerson[];
  defaultLineId?: string;
  /**
   * The issue a new project is being started from: its title, description and
   * customer fill the form, and the route links the card to it.
   */
  fromIssue?: IssueSeed | null;
  meId: string;
  onClose: () => void;
  onSaved: (saved: BoardProject) => void;
}) {
  const [name, setName] = useState(
    project?.name ?? fromIssue?.title.slice(0, PROJECT_NAME_MAX) ?? ""
  );
  const [description, setDescription] = useState(
    project?.description ?? (fromIssue ? issueSeedDescription(fromIssue) : "")
  );
  const [productLineId, setProductLineId] = useState(
    project?.productLineId ?? defaultLineId ?? lines[0]?.id ?? ""
  );
  // Start on the first type that has a stage to start in.
  const [typeId, setTypeId] = useState(
    () => (types.find((type) => stagesOfType(stages, type.id).length > 0) ?? types[0])?.id ?? ""
  );
  // With no types to choose between, every stage is offered, as it always was.
  const stageOptions = types.length > 0 ? stagesOfType(stages, typeId) : stages;
  const [stageId, setStageId] = useState(project?.stageId ?? stageOptions[0]?.id ?? "");
  const chooseType = (next: string) => {
    setTypeId(next);
    setStageId(stagesOfType(stages, next)[0]?.id ?? "");
  };
  const [leadId, setLeadId] = useState(
    project?.leadId ?? (people.some((person) => person.id === meId) ? meId : "")
  );
  const [targetDate, setTargetDate] = useState(project?.targetDate ?? "");
  const [reason, setReason] = useState("");
  const [memberIds, setMemberIds] = useState<string[]>(project?.memberIds ?? []);
  const [customerName, setCustomerName] = useState(
    project?.customerName ?? fromIssue?.customer ?? ""
  );
  const [sourcing, setSourcing] = useState(project?.sourcing ?? NO_SOURCING);
  const [isAccessory, setIsAccessory] = useState(project?.isAccessory ?? false);
  const [saving, setSaving] = useState(false);
  // One key per opening of the dialog: a retried create returns the card the
  // first attempt made instead of a second one.
  const [requestKey] = useState(() => crypto.randomUUID());

  // Once a card has had its first weekly update its date is on the record,
  // and moving it needs the one-line reason. Before that it is a correction.
  const needsReason =
    project !== null && project.lastUpdateAt !== null && targetDate !== project.targetDate;

  const ready =
    name.trim() !== "" &&
    productLineId !== "" &&
    stageId !== "" &&
    leadId !== "" &&
    targetDate !== "" &&
    (!needsReason || reason.trim() !== "");

  const toggleMember = (id: string, on: boolean) =>
    setMemberIds((prev) => (on ? [...new Set([...prev, id])] : prev.filter((m) => m !== id)));

  async function create(): Promise<BoardProject> {
    const created = await fetchJson<BoardProject>(PROJECTS_URL, {
      method: "POST",
      headers: { "idempotency-key": requestKey },
      body: {
        name: name.trim(),
        description: description.trim(),
        productLineId,
        stageId,
        leadId,
        targetDate,
        memberIds: memberIds.filter((id) => id !== leadId),
        customerName: customerName.trim(),
        sourcing: sourcing === NO_SOURCING ? null : sourcing,
        isAccessory,
        ...(fromIssue ? { issueId: fromIssue.id } : {}),
      },
    });
    return { ...created, updateOverdue: false };
  }

  /** Sends only what changed, so the card's history records only what changed. */
  async function edit(card: BoardProject): Promise<{ saved: BoardProject; changed: boolean }> {
    const body: Record<string, unknown> = {};
    if (name.trim() !== card.name) body.name = name.trim();
    if (description.trim() !== (card.description ?? "")) body.description = description.trim();
    if (customerName.trim() !== (card.customerName ?? "")) body.customerName = customerName.trim();
    if (productLineId !== card.productLineId) body.productLineId = productLineId;
    if (leadId !== card.leadId) body.leadId = leadId;
    if (isAccessory !== card.isAccessory) body.isAccessory = isAccessory;
    const tag = sourcing === NO_SOURCING ? null : sourcing;
    if (tag !== card.sourcing) body.sourcing = tag;
    if (targetDate !== card.targetDate) {
      body.targetDate = targetDate;
      if (needsReason) body.reason = reason.trim();
    }

    let saved = card;
    if (Object.keys(body).length > 0) {
      const row = await fetchJson<Partial<BoardProject>>(projectUrl(card.id), {
        method: "PATCH",
        body,
      });
      saved = { ...saved, ...row };
    }

    // The lead is a column on the card, never also a contributor.
    const wanted = memberIds.filter((id) => id !== leadId);
    const current = card.memberIds.filter((id) => id !== leadId);
    if (!sameSet(wanted, current)) {
      const result = await fetchJson<{ memberIds: string[] }>(`${projectUrl(card.id)}/members`, {
        method: "PUT",
        body: { memberIds: wanted },
      });
      return { saved: { ...saved, memberIds: result.memberIds }, changed: true };
    }
    return {
      saved: { ...saved, memberIds: current },
      changed: Object.keys(body).length > 0,
    };
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!ready) return;
    setSaving(true);
    try {
      if (project) {
        const { saved, changed } = await edit(project);
        // Saving with nothing changed is just closing the dialog.
        if (changed) toast.success(`${saved.name} saved`);
        onSaved(saved);
      } else {
        const saved = await create();
        toast.success(`${saved.name} created`);
        onSaved(saved);
      }
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const pick = (
    id: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    options: ReadonlyArray<{ id: string; name: string }>,
    placeholder: string
  ) => (
    <div className="space-y-2">
      <Label id={id}>{label}</Label>
      <Select value={value} onValueChange={(next) => next && onChange(next)}>
        <SelectTrigger className="w-full" aria-labelledby={id}>
          <SelectValue placeholder={placeholder}>
            {(current) => options.find((option) => option.id === current)?.name ?? null}
          </SelectValue>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} align="start">
          {options.map((option) => (
            <SelectItem key={option.id} value={option.id}>
              {option.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  const personOptions = people.map((person) => ({
    id: person.id,
    name: person.fullName ?? "Unnamed",
  }));
  // A lead who can no longer be chosen (deactivated, or lost access) still
  // shows as the card's lead until someone picks another.
  if (leadId && !personOptions.some((option) => option.id === leadId)) {
    personOptions.unshift({ id: leadId, name: nameIn(names, leadId) });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{project ? `Edit ${project.name}` : "New project"}</DialogTitle>
          <DialogDescription>
            {fromIssue && !project
              ? `Started from ${formatIssueNumber(fromIssue.number)}. The project is linked to the issue, which stays open until someone resolves it.`
              : "A name, a product line, a stage, a lead and a target date. The rest is optional."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Name" htmlFor="project-name">
            <Input
              id="project-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={PROJECT_NAME_MAX}
              placeholder="What the work is, in a few words"
              required
              autoFocus
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            {pick(
              "project-line",
              "Product line",
              productLineId,
              setProductLineId,
              lines,
              "Choose a product line"
            )}
            {!project &&
              types.length > 1 &&
              pick("project-type", "Type", typeId, chooseType, types, "Choose a type")}
            {!project &&
              pick(
                "project-stage",
                "Stage",
                stageId,
                setStageId,
                stageOptions,
                stageOptions.length > 0 ? "Choose a stage" : "This type has no stages yet"
              )}
            {pick(
              "project-lead",
              "Lead",
              leadId,
              setLeadId,
              personOptions,
              "Who owns the weekly update"
            )}
            <Field label="Target date" htmlFor="project-target">
              <Input
                id="project-target"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                required
              />
            </Field>
          </div>

          {needsReason && (
            <Field label="Why the date is moving" htmlFor="project-reason">
              <Input
                id="project-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={DATE_REASON_MAX}
                placeholder="One line. It is shown on the card's history."
                required
              />
            </Field>
          )}

          <div className="space-y-2">
            <Label id="project-contributors">Contributors</Label>
            <div
              role="group"
              aria-labelledby="project-contributors"
              className="max-h-40 space-y-1 overflow-y-auto rounded-lg bg-fill p-2"
            >
              {people.filter((person) => person.id !== leadId).length === 0 && (
                <p className="p-1 text-xs text-muted-foreground">
                  Nobody else can see the board yet.
                </p>
              )}
              {people
                .filter((person) => person.id !== leadId)
                .map((person) => (
                  <label key={person.id} className="flex items-center gap-2 p-1 text-sm">
                    <Checkbox
                      checked={memberIds.includes(person.id)}
                      onCheckedChange={(checked) => toggleMember(person.id, checked === true)}
                    />
                    {person.fullName ?? "Unnamed"}
                  </label>
                ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Each person added is told. Only people who can see the board are listed.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Customer (optional)" htmlFor="project-customer">
              <Input
                id="project-customer"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
              />
            </Field>
            <div className="space-y-2">
              <Label id="project-sourcing">Built or sourced (optional)</Label>
              <Select value={sourcing} onValueChange={(next) => setSourcing(next ?? NO_SOURCING)}>
                <SelectTrigger className="w-full" aria-labelledby="project-sourcing">
                  <SelectValue>
                    {(current) =>
                      PROJECT_SOURCING.find((option) => option.value === current)?.label ??
                      "Not set"
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false} align="start">
                  <SelectItem value={NO_SOURCING}>Not set</SelectItem>
                  {PROJECT_SOURCING.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={isAccessory}
              onCheckedChange={(checked) => setIsAccessory(checked === true)}
            />
            This is an accessory
          </label>

          <Field label="Description (optional)" htmlFor="project-description">
            <Textarea
              id="project-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
            />
          </Field>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !ready}>
              {saving ? "Saving…" : project ? "Save" : "Create project"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
