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
import { Textarea } from "@/components/ui/textarea";
import { RecordPicker } from "@/components/records/record-picker";
import { fetchJson, errorMessage } from "@/lib/api-client";
import {
  ISSUE_BODY_MAX,
  ISSUE_CUSTOMER_MAX,
  ISSUE_RECORD_KINDS,
  ISSUE_TITLE_MAX,
  type IssueCustomField,
} from "@/lib/issues";
import { changedRecordIds, refsToPicked, type PickedRecord } from "@/lib/record-refs";
import { issueUrl } from "../initial-requests";
import type { IssueSummary } from "../types";
import {
  CustomFieldInputs,
  customFieldChanges,
  customFieldValuesOf,
  type CustomFieldValues,
} from "./custom-field-inputs";

/**
 * The reporter correcting their own report, while nobody has picked it up.
 * After that its words stand, and more detail goes in a reply.
 */
export function EditIssueDialog({
  issue,
  askCustomer,
  customFields,
  open,
  onOpenChange,
  onSaved,
}: {
  issue: IssueSummary;
  /** False when the workspace has switched the customer field off. */
  askCustomer: boolean;
  /** The workspace's own fields, by name. None shows nothing. */
  customFields: readonly IssueCustomField[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (issue: Partial<IssueSummary>) => void;
}) {
  const [title, setTitle] = useState(issue.title);
  const [body, setBody] = useState(issue.body);
  const [customer, setCustomer] = useState(issue.customer ?? "");
  const [fieldValues, setFieldValues] = useState<CustomFieldValues>(() =>
    customFieldValuesOf(issue)
  );
  const [about, setAbout] = useState<PickedRecord[]>(() => refsToPicked(issue.about));
  const [saving, setSaving] = useState(false);
  const overBy = body.length - ISSUE_BODY_MAX;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await fetchJson<IssueSummary>(issueUrl(issue.id), {
        method: "PATCH",
        body: {
          title: title.trim(),
          body: body.trim(),
          customer: customer.trim() || null,
          ...customFieldChanges(customFields, fieldValues, issue),
          ...changedRecordIds(ISSUE_RECORD_KINDS, issue.about, about),
        },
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
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit your report</DialogTitle>
          <DialogDescription>
            You can change it until someone picks it up. After that, add a reply instead.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="edit-issue-title">What is wrong, in a line</Label>
              <Input
                id="edit-issue-title"
                value={title}
                maxLength={ISSUE_TITLE_MAX}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-issue-body">What happened</Label>
              <Textarea
                id="edit-issue-body"
                value={body}
                rows={6}
                aria-invalid={overBy > 0 || undefined}
                onChange={(e) => setBody(e.target.value)}
                required
              />
              {overBy > 0 && <p className="text-xs text-destructive">{overBy} over the limit</p>}
            </div>
            {/* Kept while the issue has a customer, so it can still be cleared. */}
            {(askCustomer || issue.customer) && (
              <div className="space-y-2">
                <Label htmlFor="edit-issue-customer">Customer, if it came from one</Label>
                <Input
                  id="edit-issue-customer"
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
              idPrefix="edit-issue"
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
            <Button type="submit" disabled={saving || !title.trim() || !body.trim() || overBy > 0}>
              {saving ? <Loader2 className="animate-spin" /> : null}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
