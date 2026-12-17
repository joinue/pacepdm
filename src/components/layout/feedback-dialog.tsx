"use client";

import { useState } from "react";
import { toast } from "sonner";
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
import { Loader2 } from "@/components/icons";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { FEEDBACK_BODY_MAX, FEEDBACK_TITLE_MAX, type FeedbackKind } from "@/lib/platform-feedback";

const COPY: Record<
  FeedbackKind,
  { title: string; description: string; line: string; body: string; sent: string }
> = {
  bug: {
    title: "Report a bug",
    description: "Goes to the team that builds PACE, not to your workspace.",
    line: "What went wrong, in a line",
    body: "What did you do, what happened, and what did you expect?",
    sent: "Thanks. The bug report is with the PACE team.",
  },
  feature: {
    title: "Request a feature",
    description: "Goes to the team that builds PACE, not to your workspace.",
    line: "What you would like, in a line",
    body: "What would it do, and what would it save you?",
    sent: "Thanks. The request is with the PACE team.",
  },
};

/**
 * A bug report or feature request to the people who run PACE, sent from the
 * account menu. The page it was sent from rides along, so a report says where.
 */
export function FeedbackDialog({
  kind,
  onOpenChange,
}: {
  /** Which form is open; null when closed. */
  kind: FeedbackKind | null;
  onOpenChange: (open: boolean) => void;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const copy = COPY[kind ?? "bug"];

  function close() {
    onOpenChange(false);
    setTitle("");
    setBody("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!kind) return;
    setSending(true);
    try {
      await fetchJson("/api/feedback", {
        method: "POST",
        body: JSON.stringify({
          kind,
          title,
          body,
          pageUrl: window.location.pathname + window.location.search,
        }),
      });
      toast.success(copy.sent);
      close();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={kind !== null} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="feedback-title">{copy.line}</Label>
              <Input
                id="feedback-title"
                value={title}
                maxLength={FEEDBACK_TITLE_MAX}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="feedback-body">Details</Label>
              <Textarea
                id="feedback-body"
                value={body}
                rows={6}
                maxLength={FEEDBACK_BODY_MAX}
                onChange={(e) => setBody(e.target.value)}
                placeholder={copy.body}
                required
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={sending}>
              Cancel
            </Button>
            <Button type="submit" disabled={sending || !title.trim() || !body.trim()}>
              {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Send
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
