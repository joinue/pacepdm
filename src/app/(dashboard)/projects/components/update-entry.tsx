"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Pencil } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormattedDate } from "@/components/ui/formatted-date";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { UPDATE_FIELD_MAX } from "@/lib/projects";
import { projectUrl } from "../initial-requests";
import { HealthBadge } from "./health-badge";
import type { ProjectUpdate } from "./update-form";

/**
 * One past weekly update, and its correction.
 *
 * The author may correct the text of an update until the deadline it counts
 * toward has passed; after that it is the record (the weekly digest may have
 * quoted it). The server marks which updates the caller may still correct, so
 * the deadline rule lives in one place. Health and the target date are not
 * correctable here: they changed the card, and a change to them is a new
 * update with its own history row.
 */
export function UpdateEntry({
  update,
  authorName,
  canEdit,
  onCorrected,
}: {
  update: ProjectUpdate;
  authorName: string;
  /** The caller holds `project.edit`. */
  canEdit: boolean;
  onCorrected: (update: ProjectUpdate) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [changed, setChanged] = useState(update.changed);
  const [next, setNext] = useState(update.next ?? "");
  const [blocked, setBlocked] = useState(update.blockedOrDecision ?? "");
  const [saving, setSaving] = useState(false);

  function startEditing() {
    setChanged(update.changed);
    setNext(update.next ?? "");
    setBlocked(update.blockedOrDecision ?? "");
    setEditing(true);
  }

  async function save() {
    // Saving with nothing changed is just closing the editor.
    if (
      changed.trim() === update.changed.trim() &&
      (next.trim() || null) === (update.next?.trim() || null) &&
      (blocked.trim() || null) === (update.blockedOrDecision?.trim() || null)
    ) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      const saved = await fetchJson<ProjectUpdate>(
        `${projectUrl(update.projectId)}/updates/${update.id}`,
        {
          method: "PATCH",
          body: {
            changed: changed.trim(),
            next: next.trim() || null,
            blockedOrDecision: blocked.trim() || null,
          },
        }
      );
      // The PATCH answers with the row alone; the update stays correctable
      // until the next load says otherwise.
      onCorrected({ ...saved, correctable: update.correctable });
      setEditing(false);
      toast.success("Update corrected");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const correctable = canEdit && update.correctable === true;

  return (
    <article className="space-y-2 rounded-lg bg-fill p-3">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{authorName}</span>
        <FormattedDate date={update.createdAt} />
        <HealthBadge health={update.health} />
        {update.noChange && <Badge variant="outline">No change</Badge>}
        {update.editedAt && <span>edited</span>}
        {correctable && !editing && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={startEditing}
            title="Fix this update. Possible until its week's deadline."
          >
            <Pencil aria-hidden="true" />
            Correct
          </Button>
        )}
      </header>

      {editing ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (changed.trim()) void save();
          }}
        >
          <Field label="What changed this week" htmlFor={`correct-changed-${update.id}`}>
            <Textarea
              id={`correct-changed-${update.id}`}
              value={changed}
              onChange={(e) => setChanged(e.target.value)}
              maxLength={UPDATE_FIELD_MAX}
              rows={3}
            />
          </Field>
          <Field label="What happens next" htmlFor={`correct-next-${update.id}`}>
            <Textarea
              id={`correct-next-${update.id}`}
              value={next}
              onChange={(e) => setNext(e.target.value)}
              maxLength={UPDATE_FIELD_MAX}
              rows={2}
            />
          </Field>
          <Field
            label="What is blocking it, or what decision is needed"
            htmlFor={`correct-blocked-${update.id}`}
          >
            <Textarea
              id={`correct-blocked-${update.id}`}
              value={blocked}
              onChange={(e) => setBlocked(e.target.value)}
              maxLength={UPDATE_FIELD_MAX}
              rows={2}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={saving || !changed.trim()}>
              {saving ? "Saving…" : "Save correction"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => setEditing(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <>
          <p className="text-sm whitespace-pre-line">{update.changed}</p>
          {update.next && (
            <p className="text-sm whitespace-pre-line">
              <span className="text-xs text-muted-foreground">Next: </span>
              {update.next}
            </p>
          )}
          {update.blockedOrDecision && (
            <p className="text-sm whitespace-pre-line">
              <span className="text-xs text-muted-foreground">Blocking, or decision needed: </span>
              {update.blockedOrDecision}
            </p>
          )}
        </>
      )}
    </article>
  );
}
