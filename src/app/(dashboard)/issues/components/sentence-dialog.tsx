"use client";

import { useState } from "react";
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/**
 * A step that needs a sentence before it happens: closing an issue, saying it
 * will not be fixed, reopening one. The sentence is not a formality. It is
 * what the person on the other side is sent.
 */
export function SentenceDialog({
  open,
  onOpenChange,
  title,
  description,
  label,
  placeholder,
  submitLabel,
  maxLength,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  label: string;
  placeholder?: string;
  submitLabel: string;
  maxLength: number;
  /** Resolves true when the step happened, so the dialog can close. */
  onSubmit: (text: string) => Promise<boolean>;
}) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const overBy = text.length - maxLength;

  function close() {
    onOpenChange(false);
    setText("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || overBy > 0 || saving) return;
    setSaving(true);
    const done = await onSubmit(text.trim());
    setSaving(false);
    if (done) close();
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <div className="space-y-2 py-4">
            <Label htmlFor="issue-sentence">{label}</Label>
            <Textarea
              id="issue-sentence"
              value={text}
              rows={4}
              placeholder={placeholder}
              aria-invalid={overBy > 0 || undefined}
              onChange={(e) => setText(e.target.value)}
              required
            />
            {overBy > 0 && <p className="text-xs text-destructive">{overBy} over the limit</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={!text.trim() || overBy > 0 || saving}>
              {saving ? <Loader2 className="animate-spin" /> : null}
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
