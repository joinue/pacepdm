"use client";

import { useRef, useState } from "react";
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
import { ImagePlus, Loader2, X } from "@/components/icons";
import { fetchJson, uploadFile, errorMessage } from "@/lib/api-client";
import {
  FEEDBACK_BODY_MAX,
  FEEDBACK_SCREENSHOTS_MAX,
  FEEDBACK_SCREENSHOT_MAX_BYTES,
  FEEDBACK_TITLE_MAX,
  type FeedbackKind,
} from "@/lib/platform-feedback";

/** A picked or pasted screenshot, with a local preview of it. */
interface Shot {
  id: string;
  file: File;
  preview: string;
}

const SHOT_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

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
  const [shots, setShots] = useState<Shot[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const takesShots = kind === "bug";

  /** Adds pictures up to the limit, refusing anything else with a reason. */
  function addShots(files: File[]) {
    const room = FEEDBACK_SCREENSHOTS_MAX - shots.length;
    const pictures = files.filter((f) => SHOT_TYPES.includes(f.type));
    if (pictures.length < files.length)
      toast.error("Only PNG, JPEG, GIF and WebP pictures can be sent.");
    const fitting = pictures.filter((f) => f.size <= FEEDBACK_SCREENSHOT_MAX_BYTES);
    if (fitting.length < pictures.length) {
      toast.error(`A screenshot can be up to ${FEEDBACK_SCREENSHOT_MAX_BYTES / 1024 / 1024} MB.`);
    }
    if (fitting.length > room) {
      toast.error(`A bug report can carry ${FEEDBACK_SCREENSHOTS_MAX} screenshots.`);
    }
    const added = fitting.slice(0, Math.max(0, room)).map((file) => ({
      id: crypto.randomUUID(),
      // A pasted picture is always called image.png; number them so they stay apart.
      file:
        file.name && file.name !== "image.png"
          ? file
          : new File([file], `screenshot-${Date.now()}.${file.type.split("/")[1] ?? "png"}`, {
              type: file.type,
            }),
      preview: URL.createObjectURL(file),
    }));
    if (added.length > 0) setShots((list) => [...list, ...added]);
  }

  function removeShot(id: string) {
    setShots((list) => {
      const gone = list.find((s) => s.id === id);
      if (gone) URL.revokeObjectURL(gone.preview);
      return list.filter((s) => s.id !== id);
    });
  }

  /** A screenshot on the clipboard goes straight in: the quickest way to send one. */
  function onPaste(e: React.ClipboardEvent) {
    if (!takesShots) return;
    const files = Array.from(e.clipboardData.files);
    if (files.length === 0) return;
    e.preventDefault();
    addShots(files);
  }
  const copy = COPY[kind ?? "bug"];

  function close() {
    onOpenChange(false);
    setTitle("");
    setBody("");
    shots.forEach((s) => URL.revokeObjectURL(s.preview));
    setShots([]);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!kind) return;
    setSending(true);
    try {
      const { id } = await fetchJson<{ id: string }>("/api/feedback", {
        method: "POST",
        body: JSON.stringify({
          kind,
          title,
          body,
          pageUrl: window.location.pathname + window.location.search,
        }),
      });
      // The report is in by now, so a screenshot that fails says so and
      // closes anyway: sending the words again would file it twice.
      let failed = 0;
      for (const shot of takesShots ? shots : []) {
        try {
          await uploadFile(`/api/feedback/${id}/screenshots`, shot.file);
        } catch (err) {
          failed++;
          toast.error(errorMessage(err));
        }
      }
      if (failed > 0) {
        toast.message(
          `The report was sent without ${failed === 1 ? "one screenshot" : `${failed} screenshots`}.`
        );
        close();
        return;
      }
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
        <form onSubmit={submit} onPaste={onPaste}>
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
            {takesShots && (
              <div className="space-y-2">
                <Label>Screenshots</Label>
                <div className="flex flex-wrap gap-2">
                  {shots.map((shot) => (
                    <div
                      key={shot.id}
                      className="relative size-20 overflow-hidden rounded-lg border border-border bg-muted"
                    >
                      {/* A local blob: next/image has nothing to optimise. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={shot.preview}
                        alt={shot.file.name}
                        className="size-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => removeShot(shot.id)}
                        aria-label={`Remove ${shot.file.name}`}
                        className="absolute right-1 top-1 rounded-full bg-background/80 p-0.5 text-foreground backdrop-blur-sm hover:bg-background"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                  {shots.length < FEEDBACK_SCREENSHOTS_MAX && (
                    <button
                      type="button"
                      onClick={() => fileInput.current?.click()}
                      className="flex size-20 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border text-xs text-muted-foreground transition-colors hover:bg-fill hover:text-foreground"
                    >
                      <ImagePlus className="size-5" aria-hidden="true" />
                      Add
                    </button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Up to {FEEDBACK_SCREENSHOTS_MAX}. You can also paste one here.
                </p>
                <input
                  ref={fileInput}
                  type="file"
                  accept={SHOT_TYPES.join(",")}
                  multiple
                  hidden
                  onChange={(e) => {
                    addShots(Array.from(e.target.files ?? []));
                    e.target.value = "";
                  }}
                />
              </div>
            )}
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
