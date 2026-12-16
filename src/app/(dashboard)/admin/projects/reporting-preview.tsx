"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionLabel } from "@/components/ui/section-label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useHasMounted } from "@/hooks/use-has-mounted";
import { fetchJson, errorMessage } from "@/lib/api-client";
import type { ReportingFormState } from "@/lib/projects";
import type { TenantRun } from "@/lib/project-notices";

const KIND_LABEL: Record<string, string> = {
  REMINDER: "Reminder to the lead",
  CHASE: "Chase list",
  ESCALATION: "Escalation",
  DIGEST: "Weekly digest",
};

/** The moments that can be asked about: now, each scheduled one, or any other. */
type Moment = "now" | "reminder" | "chase" | "digest" | "other";

const MOMENT_LABEL: Record<Moment, string> = {
  now: "Right now",
  reminder: "When leads are reminded",
  chase: "When the chase list goes out",
  digest: "When the weekly digest goes out",
  other: "Another day and time…",
};

/** The next date, from today on, that falls on `dow` (0 = Sunday), as YYYY-MM-DD. */
export function nextDateOn(dow: number, today: Date): string {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  date.setDate(date.getDate() + ((dow - date.getDay() + 7) % 7));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "Mon, Dec 21, 9:00 AM" for a day and a time on the workspace's clock, as the reader writes dates. */
function momentText(date: string, time: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return new Date(year, month - 1, day, hour, minute).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * "What would go out?" — a dry run of the reminder job for this workspace,
 * before anyone is emailed.
 *
 * It runs against the saved settings (the form above says nothing changes
 * until you save, and that holds here too; with changes waiting it says so),
 * and it works with reporting off: the run is shown as if reporting were
 * switched on at that moment. That is the point of it.
 *
 * One question, "what would be sent, and when?", answered by one list and
 * one button. The moments used to be a row of buttons named after the
 * messages ("Remind the lead"), which read as buttons that send them.
 */
export function ReportingPreview({
  saved,
  unsaved = false,
}: {
  saved: ReportingFormState;
  /** The form above holds changes that are not saved, so not previewed. */
  unsaved?: boolean;
}) {
  const [moment, setMoment] = useState<Moment>("reminder");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ asked: string; run: TenantRun } | null>(null);
  // "Today" is the browser's, so the dates are worked out after mount.
  const mounted = useHasMounted();

  const scheduled: Partial<Record<Moment, { dow: number; time: string }>> = {
    reminder: { dow: saved.leadReminderDow, time: saved.leadReminderTime },
    chase: { dow: saved.chaseDow, time: saved.chaseTime },
    digest: { dow: saved.digestDow, time: saved.digestTime },
  };

  /** The day and time a choice stands for. Null for now, or for one not filled in yet. */
  const at = (choice: Moment): { date: string; time: string } | null => {
    const slot = scheduled[choice];
    if (slot) return { date: nextDateOn(slot.dow, new Date()), time: slot.time };
    return choice === "other" && date && time ? { date, time } : null;
  };

  const optionText = (choice: Moment) => {
    const when = mounted && scheduled[choice] ? at(choice) : null;
    return when
      ? `${MOMENT_LABEL[choice]} · ${momentText(when.date, when.time)}`
      : MOMENT_LABEL[choice];
  };

  const ready = moment !== "other" || Boolean(date && time);

  async function preview(event: React.FormEvent) {
    event.preventDefault();
    if (!ready) return;
    const when = at(moment);
    setLoading(true);
    setError(null);
    try {
      const query = when ? `?${new URLSearchParams(when).toString()}` : "";
      const run = await fetchJson<TenantRun>(`/api/project-settings/preview${query}`);
      setResult({ asked: when ? momentText(when.date, when.time) : "Right now", run });
    } catch (err) {
      setResult(null);
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  const run = result?.run;
  const wouldSend = run?.wouldSend ?? [];

  return (
    <section className="space-y-3">
      <SectionLabel>Preview</SectionLabel>
      <p className="text-sm text-muted-foreground">
        A dry run: see who would get what, without sending anything. It works while reporting is
        off, so the people can be checked before switching it on.
      </p>

      <Card>
        <CardContent className="space-y-4">
          <form className="flex flex-wrap items-end gap-x-3 gap-y-2" onSubmit={preview}>
            <div className="flex max-w-full flex-col gap-1.5">
              <Label id="preview-moment">Show what would be sent</Label>
              <Select value={moment} onValueChange={(next) => next && setMoment(next as Moment)}>
                <SelectTrigger className="max-w-full" aria-labelledby="preview-moment">
                  <SelectValue>{(value) => optionText(value as Moment)}</SelectValue>
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false} align="start">
                  {(Object.keys(MOMENT_LABEL) as Moment[]).map((choice) => (
                    <SelectItem key={choice} value={choice}>
                      {optionText(choice)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {moment === "other" && (
              <>
                <Input
                  type="date"
                  className="w-44"
                  aria-label="Day"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
                <Input
                  type="time"
                  className="w-36"
                  aria-label="Time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                />
              </>
            )}
            <Button type="submit" variant="outline" disabled={loading || !ready}>
              {loading ? "Checking…" : "Preview"}
            </Button>
          </form>
          <p className="text-xs text-muted-foreground">
            {unsaved
              ? "The changes above are not saved yet, so they are not in the preview. "
              : "Uses the saved settings. "}
            {saved.timezone ? `Times are on ${saved.timezone} time.` : ""}
          </p>

          {error && <p className="text-sm text-destructive">{error}</p>}

          {result && run && (
            <div className="space-y-3">
              <p className="text-sm font-medium">{result.asked}</p>
              {run.note && <p className="text-xs text-muted-foreground">{run.note}</p>}
              {!run.insideWorkHours ? (
                <EmptyState
                  title="Outside working hours"
                  description="Nothing scheduled goes out then. Try one of the scheduled moments."
                />
              ) : wouldSend.length === 0 ? (
                <EmptyState
                  title="Nothing would be sent"
                  description="Every live card is up to date for that moment, or nobody has been chosen to get the message."
                />
              ) : (
                <ul className="space-y-2">
                  {wouldSend.map((notice, index) => (
                    <li
                      key={`${notice.kind}:${notice.toId}:${index}`}
                      className="space-y-1 rounded-lg bg-fill p-3"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <Badge variant="outline">{KIND_LABEL[notice.kind] ?? notice.kind}</Badge>
                        <span className="font-medium">To {notice.to}</span>
                      </div>
                      <p className="text-sm font-medium">{notice.title}</p>
                      <p className="text-sm text-muted-foreground">{notice.message}</p>
                    </li>
                  ))}
                </ul>
              )}
              {run.alreadySent > 0 && (
                <p className="text-xs text-muted-foreground">
                  {run.alreadySent} already sent for that deadline, so not sent again.
                </p>
              )}
              {run.skipped.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs font-medium">Not sent</p>
                  <ul className="space-y-0.5 text-xs text-muted-foreground">
                    {run.skipped.map((skip, index) => (
                      <li key={`${skip.kind}:${index}`}>
                        {KIND_LABEL[skip.kind] ?? skip.kind}
                        {skip.to ? ` to ${skip.to}` : ""}: {skip.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
