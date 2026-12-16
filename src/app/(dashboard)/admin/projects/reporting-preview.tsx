"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SectionLabel } from "@/components/ui/section-label";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { WEEKDAYS, type ReportingFormState } from "@/lib/projects";
import type { TenantRun } from "@/lib/project-notices";

const KIND_LABEL: Record<string, string> = {
  REMINDER: "Reminder to the lead",
  CHASE: "Chase list",
  ESCALATION: "Escalation",
  DIGEST: "Weekly digest",
};

/** The next date, from today on, that falls on `dow` (0 = Sunday), as YYYY-MM-DD. */
export function nextDateOn(dow: number, today: Date): string {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  date.setDate(date.getDate() + ((dow - date.getDay() + 7) % 7));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * "What would go out?" — a dry run of the reminder job for this workspace,
 * before anyone is emailed.
 *
 * It runs against the saved settings (the form above says nothing changes
 * until you save, and that holds here too), and it works with reporting off:
 * the run is shown as if reporting were switched on at that moment. That is
 * the point of it. Pick one of the scheduled moments, or any day and time on
 * the workspace's clock, and read who would get what. Nothing is sent and
 * nothing is marked as sent.
 */
export function ReportingPreview({ saved }: { saved: ReportingFormState }) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ asked: string; run: TenantRun } | null>(null);

  const presets = [
    { label: "Remind the lead", dow: saved.leadReminderDow, time: saved.leadReminderTime },
    { label: "Chase list", dow: saved.chaseDow, time: saved.chaseTime },
    { label: "Weekly digest", dow: saved.digestDow, time: saved.digestTime },
  ];

  async function preview(at: { date: string; time: string } | null, asked: string) {
    setLoading(true);
    setError(null);
    try {
      const query = at ? `?${new URLSearchParams(at).toString()}` : "";
      const run = await fetchJson<TenantRun>(`/api/project-settings/preview${query}`);
      setResult({ asked, run });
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
        See what the board would send at a given moment, and to whom, without sending anything.
        Works with reporting off, so the lists can be checked before switching it on. Uses the saved
        settings{saved.timezone ? `, on ${saved.timezone} time` : ""}.
      </p>

      <Card>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-2">
            {presets.map((preset) => {
              const day = nextDateOn(preset.dow, new Date());
              const asked = `${WEEKDAYS[preset.dow]} ${day} at ${preset.time}`;
              return (
                <Button
                  key={preset.label}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={loading}
                  onClick={() => void preview({ date: day, time: preset.time }, asked)}
                  title={asked}
                >
                  {preset.label}
                </Button>
              );
            })}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={() => void preview(null, "right now")}
            >
              Right now
            </Button>
          </div>

          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (date && time) void preview({ date, time }, `${date} at ${time}`);
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="preview-date">Another day</Label>
              <Input
                id="preview-date"
                type="date"
                className="w-44"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="preview-time">At</Label>
              <Input
                id="preview-time"
                type="time"
                className="w-36"
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
            </div>
            <Button type="submit" size="sm" disabled={loading || !date || !time}>
              {loading ? "Checking…" : "Preview"}
            </Button>
          </form>

          {error && <p className="text-sm text-destructive">{error}</p>}

          {result && run && (
            <div className="space-y-3">
              <p className="text-sm font-medium">At {result.asked}:</p>
              {run.note && <p className="text-xs text-muted-foreground">{run.note}</p>}
              {!run.insideWorkHours ? (
                <EmptyState
                  title="Outside working hours"
                  description="Nothing scheduled goes out then. Try one of the scheduled moments above."
                />
              ) : wouldSend.length === 0 ? (
                <EmptyState
                  title="Nothing would be sent"
                  description="Every live card is up to date for that moment, or no list has anyone on it."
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
