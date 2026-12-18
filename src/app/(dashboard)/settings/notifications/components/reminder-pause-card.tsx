"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Field } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useFetch } from "@/hooks/use-fetch";
import { usePermissions } from "@/hooks/use-permissions";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { NOTIFICATION_TYPE_INFO } from "@/lib/notification-types";
import { PERMISSIONS } from "@/lib/permissions";
import { REMINDER_PAUSE_DAYS_MAX } from "@/lib/projects";
import { REMINDERS_URL } from "../initial-requests";
import { PauseFormSkeleton } from "./reminder-pause-skeleton";

const NO_COVER = "none";

interface ReminderSettings {
  pausedUntil: string | null;
  coverId: string | null;
  covers: Array<{ id: string; fullName: string | null }>;
  /** Today and the latest allowed date, on the workspace's reporting clock. */
  today: string;
  latest: string;
}

/** "Fri 15 Jan" from `YYYY-MM-DD`, read as a calendar date, not an instant. */
function dayLabel(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

/**
 * Pausing your own project board reminders while you are away.
 *
 * It is each person's own job (the board does not know about leave). A pause
 * stops the weekly reminder for the cards you lead, until a date. It does not
 * move their deadlines, and the chase list still sees a card that misses one.
 * Naming a cover sends them the reminders instead.
 *
 * Shown only to people who can see the board; nobody else can lead a card.
 */
export function ReminderPauseCard() {
  const { can } = usePermissions();
  const onBoard = can(PERMISSIONS.PROJECT_VIEW);
  const { data, loading, error, setData } = useFetch<ReminderSettings>(
    onBoard ? REMINDERS_URL : null
  );
  const [until, setUntil] = useState<string | null>(null);
  const [cover, setCover] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // The form starts from what is saved, and keeps the person's edits after.
  const untilValue = until ?? data?.pausedUntil ?? "";
  const coverValue = cover ?? data?.coverId ?? NO_COVER;

  async function save(pausedUntil: string | null, coverId: string | null) {
    setSaving(true);
    try {
      const saved = await fetchJson<{ pausedUntil: string | null; coverId: string | null }>(
        REMINDERS_URL,
        { method: "PUT", body: { pausedUntil, coverId } }
      );
      setData((prev) => (prev ? { ...prev, ...saved } : prev));
      setUntil(null);
      setCover(null);
      toast.success(
        saved.pausedUntil
          ? `Reminders paused until ${dayLabel(saved.pausedUntil)}`
          : "Reminders are back on"
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (!onBoard) return null;

  const nameOf = (id: string) => data?.covers.find((p) => p.id === id)?.fullName ?? "Unnamed";

  return (
    <Card>
      <CardHeader>
        <CardTitle>Project Board Reminders</CardTitle>
        <CardDescription>
          Away for a while? Pause the weekly reminder for the projects you lead. Their deadlines
          don&rsquo;t move: a missed week still reaches the chase list. Name a cover to send the
          reminders to them instead.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading && !data ? (
          <PauseFormSkeleton />
        ) : error ? (
          <p className="text-sm text-destructive">{errorMessage(error)}</p>
        ) : data ? (
          <>
            {data.pausedUntil && (
              <p className="text-sm">
                Paused until <span className="font-medium">{dayLabel(data.pausedUntil)}</span>
                {data.coverId ? <>, with {nameOf(data.coverId)} covering</> : null}. Reminders
                resume the day after.
              </p>
            )}
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (untilValue) void save(untilValue, coverValue === NO_COVER ? null : coverValue);
              }}
            >
              <Field label="Pause until" htmlFor="pause-until">
                <Input
                  id="pause-until"
                  type="date"
                  className="w-44"
                  min={data.today}
                  max={data.latest}
                  value={untilValue}
                  onChange={(e) => setUntil(e.target.value)}
                  required
                />
              </Field>
              <div className="space-y-1.5">
                <Label id="pause-cover">Cover (optional)</Label>
                <Select value={coverValue} onValueChange={(value) => value && setCover(value)}>
                  <SelectTrigger className="w-48" aria-labelledby="pause-cover">
                    <SelectValue>
                      {(value) => (value === NO_COVER ? "No cover" : nameOf(String(value)))}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false} align="start">
                    <SelectItem value={NO_COVER}>No cover</SelectItem>
                    {data.covers.map((person) => (
                      <SelectItem key={person.id} value={person.id}>
                        {person.fullName ?? "Unnamed"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button type="submit" disabled={saving || !untilValue}>
                {saving ? "Saving…" : data.pausedUntil ? "Update pause" : "Pause reminders"}
              </Button>
              {data.pausedUntil && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => void save(null, null)}
                >
                  Resume now
                </Button>
              )}
            </form>
            <p className="text-xs text-muted-foreground">
              At most {REMINDER_PAUSE_DAYS_MAX} days. For longer, hand your projects to another
              lead. Unticking &ldquo;{NOTIFICATION_TYPE_INFO.project.label}&rdquo; under Email
              Notifications stops every board email for good, and missed weeks still count.
            </p>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
