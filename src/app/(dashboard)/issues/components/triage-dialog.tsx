"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RecordPicker } from "@/components/records/record-picker";
import { useFetch } from "@/hooks/use-fetch";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { ISSUE_CUSTOMER_MAX, ISSUE_RECORD_KINDS, type IssueCustomField } from "@/lib/issues";
import { changedRecordIds, refsToPicked, type PickedRecord } from "@/lib/record-refs";
import { issueUrl } from "../initial-requests";
import type { IssueSummary } from "../types";
import {
  CustomFieldInputs,
  customFieldChanges,
  customFieldValuesOf,
  type CustomFieldValues,
} from "./custom-field-inputs";

const NOBODY = "nobody";
const NO_SEVERITY = "none";

/**
 * The fields beside the report: who owns the issue, how severe it is, which
 * customer it came from, and which part, file or release it is about (the
 * reporter rarely knows the part number). Set by someone who manages issues.
 * They do not rewrite what the reporter wrote.
 */
export function TriageDialog({
  issue,
  severities,
  askCustomer,
  customFields,
  open,
  onOpenChange,
  onSaved,
}: {
  issue: IssueSummary;
  severities: readonly string[];
  /** False when the workspace has switched the customer field off. */
  askCustomer: boolean;
  /** The workspace's own fields, by name. None shows nothing. */
  customFields: readonly IssueCustomField[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (issue: Partial<IssueSummary>) => void;
}) {
  const [ownerId, setOwnerId] = useState(issue.ownerId ?? NOBODY);
  const [severity, setSeverity] = useState(issue.severity ?? NO_SEVERITY);
  const [customer, setCustomer] = useState(issue.customer ?? "");
  const [fieldValues, setFieldValues] = useState<CustomFieldValues>(() =>
    customFieldValuesOf(issue)
  );
  const [about, setAbout] = useState<PickedRecord[]>(() => refsToPicked(issue.about));
  const [saving, setSaving] = useState(false);

  // The people an issue can be given to, fetched when the dialog is opened
  // and not for everyone who only came to read.
  const { data } = useFetch<{ people: { id: string; fullName: string | null }[] }>(
    open ? "/api/issues/owners" : null
  );
  const people = data?.people ?? [];
  const nameOf = (id: string) => people.find((person) => person.id === id)?.fullName ?? "Someone";

  // A severity the workspace has since taken off its list still shows for
  // the issue that holds it.
  const options =
    issue.severity && !severities.includes(issue.severity)
      ? [...severities, issue.severity]
      : severities;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const changes: Record<string, unknown> = {};
    if (ownerId !== NOBODY && ownerId !== issue.ownerId) changes.ownerId = ownerId;
    const nextSeverity = severity === NO_SEVERITY ? null : severity;
    if (nextSeverity !== issue.severity) changes.severity = nextSeverity;
    const nextCustomer = customer.trim() || null;
    if (nextCustomer !== issue.customer) changes.customer = nextCustomer;
    Object.assign(changes, customFieldChanges(customFields, fieldValues, issue));
    Object.assign(changes, changedRecordIds(ISSUE_RECORD_KINDS, issue.about, about));
    if (Object.keys(changes).length === 0) {
      onOpenChange(false);
      return;
    }

    setSaving(true);
    try {
      const saved = await fetchJson<IssueSummary>(`${issueUrl(issue.id)}/triage`, {
        method: "PATCH",
        body: changes,
      });
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Issue details</DialogTitle>
          <DialogDescription>
            Naming an owner on an issue nobody has picked up tells the person who reported it that
            someone has it.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Owner</Label>
              <Select value={ownerId} onValueChange={(v) => setOwnerId(v ?? NOBODY)}>
                <SelectTrigger aria-label="Owner" className="w-full">
                  <SelectValue>
                    {(v) => (v === NOBODY ? "Nobody yet" : nameOf(String(v)))}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {!issue.ownerId && <SelectItem value={NOBODY}>Nobody yet</SelectItem>}
                  {people.map((person) => (
                    <SelectItem key={person.id} value={person.id}>
                      {person.fullName ?? "Someone"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {options.length > 0 && (
              <div className="space-y-2">
                <Label>Severity</Label>
                <Select value={severity} onValueChange={(v) => setSeverity(v ?? NO_SEVERITY)}>
                  <SelectTrigger aria-label="Severity" className="w-full">
                    <SelectValue>{(v) => (v === NO_SEVERITY ? "Not set" : String(v))}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_SEVERITY}>Not set</SelectItem>
                    {options.map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {/* Kept while the issue has a customer, so it can still be cleared. */}
            {(askCustomer || issue.customer) && (
              <div className="space-y-2">
                <Label htmlFor="triage-customer">Customer</Label>
                <Input
                  id="triage-customer"
                  value={customer}
                  maxLength={ISSUE_CUSTOMER_MAX}
                  onChange={(e) => setCustomer(e.target.value)}
                />
              </div>
            )}
            <CustomFieldInputs
              fields={customFields}
              values={fieldValues}
              onChange={setFieldValues}
              idPrefix="triage"
            />
            <div className="space-y-2">
              <Label>What it is about</Label>
              <RecordPicker
                kinds={ISSUE_RECORD_KINDS}
                value={about}
                onChange={setAbout}
                label="Part, file or release"
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="animate-spin" /> : null}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
