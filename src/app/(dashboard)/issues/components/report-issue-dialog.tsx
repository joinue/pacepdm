"use client";
import { HelpButton } from "@/components/help/help-button";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { Loader2, Paperclip, X } from "@/components/icons";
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
import { Textarea } from "@/components/ui/textarea";
import { RecordPicker } from "@/components/records/record-picker";
import { fetchJson, uploadFile, errorMessage } from "@/lib/api-client";
import { ATTACHMENT_ACCEPT } from "@/lib/change-log";
import {
  ATTACHMENTS_PER_ISSUE,
  ISSUE_BODY_MAX,
  ISSUE_CUSTOMER_MAX,
  ISSUE_RECORD_KINDS,
  ISSUE_TITLE_MAX,
  type IssueCustomField,
} from "@/lib/issues";
import { pickedToIds, type PickedRecord } from "@/lib/record-refs";
import type { IssueSummary } from "../types";
import {
  CustomFieldInputs,
  customFieldChanges,
  type CustomFieldValues,
} from "./custom-field-inputs";

const NO_SEVERITY = "none";

/**
 * Report an issue: what is wrong, in the reporter's own words, with the
 * customer it came from and any photos.
 *
 * Two things are asked for and the rest is optional, because the person
 * filling this in is usually on the phone with the customer. Severity is
 * only offered in a workspace that has chosen to rank its issues.
 */
export function ReportIssueDialog({
  open,
  onOpenChange,
  severities,
  askCustomer,
  customFields,
  onReported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The workspace's own severities. Empty hides the field. */
  severities: readonly string[];
  /** False when the workspace has switched the customer field off. */
  askCustomer: boolean;
  /** The workspace's own fields, by name. None shows nothing. */
  customFields: readonly IssueCustomField[];
  onReported: (issue: IssueSummary) => void;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [customer, setCustomer] = useState("");
  const [severity, setSeverity] = useState(NO_SEVERITY);
  const [fieldValues, setFieldValues] = useState<CustomFieldValues>({});
  const [files, setFiles] = useState<File[]>([]);
  const [about, setAbout] = useState<PickedRecord[]>([]);
  const [saving, setSaving] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  // One key for one report, kept across a retry: if the first answer was
  // lost on the way back, pressing Report again returns that issue instead
  // of making a second.
  const requestKey = useRef<string | null>(null);

  const overBy = body.length - ISSUE_BODY_MAX;
  const canSubmit = title.trim().length > 0 && body.trim().length > 0 && overBy <= 0 && !saving;

  function reset() {
    setTitle("");
    setBody("");
    setCustomer("");
    setSeverity(NO_SEVERITY);
    setFieldValues({});
    setFiles([]);
    setAbout([]);
    requestKey.current = null;
  }

  function close() {
    onOpenChange(false);
    reset();
  }

  /** Add to what is already picked, up to the cap. */
  function pickFiles(picked: File[]) {
    const fresh = picked.filter((file) => !files.some((f) => f.name === file.name));
    const room = ATTACHMENTS_PER_ISSUE - files.length;
    if (fresh.length > room) {
      toast.error(`An issue can carry ${ATTACHMENTS_PER_ISSUE} files. The rest were left off.`);
    }
    setFiles([...files, ...fresh.slice(0, Math.max(0, room))]);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSaving(true);
    requestKey.current ??= crypto.randomUUID();
    try {
      const issue = await fetchJson<IssueSummary>("/api/issues", {
        method: "POST",
        headers: { "idempotency-key": requestKey.current },
        body: {
          title: title.trim(),
          body: body.trim(),
          customer: customer.trim() || null,
          severity: severity === NO_SEVERITY ? null : severity,
          ...customFieldChanges(customFields, fieldValues),
          ...pickedToIds(ISSUE_RECORD_KINDS, about),
        },
      });

      // Files follow the issue: it has to exist before one can hang off it.
      // A failed upload leaves the issue, and the page it opens can retry.
      for (const file of files) {
        try {
          await uploadFile(`/api/issues/${issue.id}/attachments`, file);
        } catch (err) {
          toast.error(`${file.name}: ${errorMessage(err)}`);
        }
      }

      close();
      onReported(issue);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-1.5">
            <DialogTitle>Report an issue</DialogTitle>
            <HelpButton
              article="changes-and-approvals/issues"
              section="report-an-issue"
              label="How reporting an issue works"
            />
          </div>
          <DialogDescription>
            Engineering is told straight away, and you are told when someone picks it up and when it
            is closed.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="issue-title">What is wrong, in a line</Label>
              <Input
                id="issue-title"
                value={title}
                maxLength={ISSUE_TITLE_MAX}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Bracket cracks at the weld"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="issue-body">What happened</Label>
              <Textarea
                id="issue-body"
                value={body}
                rows={5}
                aria-invalid={overBy > 0 || undefined}
                onChange={(e) => setBody(e.target.value)}
                placeholder="What the customer said or what you saw, which machine or part, and how often."
                required
              />
              {overBy > 0 && <p className="text-xs text-destructive">{overBy} over the limit</p>}
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {askCustomer && (
                <div className="space-y-2">
                  <Label htmlFor="issue-customer">Customer, if it came from one</Label>
                  <Input
                    id="issue-customer"
                    value={customer}
                    maxLength={ISSUE_CUSTOMER_MAX}
                    onChange={(e) => setCustomer(e.target.value)}
                  />
                </div>
              )}
              {severities.length > 0 && (
                <div className="space-y-2">
                  <Label>Severity</Label>
                  <Select value={severity} onValueChange={(v) => setSeverity(v ?? NO_SEVERITY)}>
                    <SelectTrigger aria-label="Severity" className="w-full">
                      <SelectValue>
                        {(v) => (v === NO_SEVERITY ? "Not set" : String(v))}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_SEVERITY}>Not set</SelectItem>
                      {severities.map((option) => (
                        <SelectItem key={option} value={option}>
                          {option}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
            <CustomFieldInputs
              fields={customFields}
              values={fieldValues}
              onChange={setFieldValues}
              idPrefix="issue"
            />

            <div className="space-y-2">
              <Label>What it is about, if you know</Label>
              <RecordPicker
                kinds={ISSUE_RECORD_KINDS}
                value={about}
                onChange={setAbout}
                label="Part, file or release"
              />
            </div>

            <div className="space-y-2">
              <input
                ref={fileInput}
                type="file"
                multiple
                className="hidden"
                accept={ATTACHMENT_ACCEPT}
                onChange={(e) => {
                  pickFiles(Array.from(e.target.files ?? []));
                  // Cleared so picking the same file again after removing it fires.
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={files.length >= ATTACHMENTS_PER_ISSUE}
                onClick={() => fileInput.current?.click()}
              >
                <Paperclip />
                Attach photos or files
              </Button>
              {files.length > 0 && (
                <ul className="flex flex-wrap gap-1.5">
                  {files.map((file) => (
                    <li
                      key={file.name}
                      className="inline-flex max-w-full items-center gap-1 rounded-md bg-fill py-0.5 pr-1 pl-2 text-xs"
                    >
                      <Paperclip className="size-3 shrink-0 text-muted-foreground" />
                      <span className="truncate">{file.name}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Remove ${file.name}`}
                        onClick={() => setFiles((prev) => prev.filter((f) => f.name !== file.name))}
                      >
                        <X />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {saving ? <Loader2 className="animate-spin" /> : null}
              Report
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
