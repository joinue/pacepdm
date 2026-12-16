"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { DATE_REASON_MAX, PROJECT_HEALTH, UPDATE_FIELD_MAX, healthLabel } from "@/lib/projects";
import type { BoardProject } from "../board-model";
import { projectUrl } from "../initial-requests";

/** A weekly update as the API returns it. */
export interface ProjectUpdate {
  id: string;
  projectId: string;
  authorId: string | null;
  dueFor: string;
  health: string;
  changed: string;
  next: string | null;
  blockedOrDecision: string | null;
  noChange: boolean;
  createdAt: string;
  editedAt: string | null;
  /** The caller wrote it and its deadline has not passed (set by the project GET). */
  correctable?: boolean;
}

/**
 * The weekly update: the thing that replaces a status email.
 *
 * Three short fields, with health and target date on the same form so the
 * lead answers everything in one place. "No change" is a real answer and has
 * its own button; a few words typed first go with it ("waiting on parts").
 *
 * The budget is five minutes a week. Nothing here is required except saying
 * what changed, or saying that nothing did.
 */
export function UpdateForm({
  project,
  onPosted,
}: {
  project: BoardProject;
  onPosted: (result: { update: ProjectUpdate; project: Partial<BoardProject> }) => void;
}) {
  const [changed, setChanged] = useState("");
  const [next, setNext] = useState("");
  const [blocked, setBlocked] = useState("");
  const [health, setHealth] = useState<string>(project.health);
  const [targetDate, setTargetDate] = useState(project.targetDate);
  const [reason, setReason] = useState("");
  const [posting, setPosting] = useState(false);

  const dateChanged = targetDate !== "" && targetDate !== project.targetDate;
  // Until a card's first update its date is still being settled; from then on
  // a new date is a change on the record and needs its one line.
  const needsReason = dateChanged && project.lastUpdateAt !== null;
  const blockedByReason = needsReason && reason.trim() === "";

  async function post(noChange: boolean) {
    setPosting(true);
    try {
      const result = await fetchJson<{ update: ProjectUpdate; project: Partial<BoardProject> }>(
        `${projectUrl(project.id)}/updates`,
        {
          method: "POST",
          body: {
            changed: changed.trim() || undefined,
            next: next.trim() || null,
            blockedOrDecision: blocked.trim() || null,
            noChange,
            ...(health !== project.health ? { health } : {}),
            ...(dateChanged ? { targetDate, reason: needsReason ? reason.trim() : null } : {}),
          },
        }
      );
      setChanged("");
      setNext("");
      setBlocked("");
      setReason("");
      toast.success("Update posted");
      onPosted(result);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPosting(false);
    }
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (changed.trim() && !blockedByReason) void post(false);
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="update-changed">What changed this week</Label>
        <Textarea
          id="update-changed"
          value={changed}
          onChange={(e) => setChanged(e.target.value)}
          maxLength={UPDATE_FIELD_MAX}
          rows={3}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="update-next">What happens next</Label>
        <Textarea
          id="update-next"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          maxLength={UPDATE_FIELD_MAX}
          rows={2}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="update-blocked">What is blocking it, or what decision is needed</Label>
        <Textarea
          id="update-blocked"
          value={blocked}
          onChange={(e) => setBlocked(e.target.value)}
          maxLength={UPDATE_FIELD_MAX}
          rows={2}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label id="update-health">Health</Label>
          <Select value={health} onValueChange={(value) => value && setHealth(value)}>
            <SelectTrigger className="w-full" aria-labelledby="update-health">
              <SelectValue>{(value) => healthLabel(String(value))}</SelectValue>
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false} align="start">
              {PROJECT_HEALTH.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="update-target">Target date</Label>
          <Input
            id="update-target"
            type="date"
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
          />
        </div>
      </div>

      {needsReason && (
        <div className="space-y-1.5">
          <Label htmlFor="update-reason">Why the date is moving</Label>
          <Input
            id="update-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={DATE_REASON_MAX}
            placeholder="One line"
          />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={posting || !changed.trim() || blockedByReason}>
          {posting ? "Posting…" : "Post update"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={posting || blockedByReason}
          onClick={() => void post(true)}
        >
          No change
        </Button>
        <p className="text-xs text-muted-foreground">
          &ldquo;No change&rdquo; counts as this week&rsquo;s update.
        </p>
      </div>
    </form>
  );
}
