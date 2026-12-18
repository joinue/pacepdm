"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useFetch } from "@/hooks/use-fetch";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { isTimeZone } from "@/lib/timezone";
import { readPreferences, type UserPreferences } from "@/lib/user-preferences";
import { useClock } from "@/components/providers/time-zone-provider";
import { browserTimeZone } from "@/components/providers/time-zone-cookie";
import { TimeZoneInput } from "@/components/timezone/time-zone-input";

export const PREFERENCES_URL = "/api/profile/preferences";

/**
 * The clock PACE shows you times on (docs/plans/timezones.md).
 *
 * Automatic (nothing stored) follows the browser you are on. A chosen zone is
 * used everywhere instead, on every device: for someone who travels and wants
 * their office's clock. After a save the page is rendered again, so every
 * date on it moves to the new clock.
 */
export function TimeZoneCard() {
  const { data, loading, error, refetch } = useFetch<{ preferences: UserPreferences }>(
    PREFERENCES_URL
  );
  if (error && !data) {
    // Never show "Automatic" for a setting that could not be read.
    return (
      <Card>
        <CardHeader>
          <CardTitle>Timezone</CardTitle>
          <CardDescription>The clock times are shown on</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center gap-3 text-sm">
          <span className="text-destructive">{errorMessage(error)}</span>
          <Button type="button" variant="outline" size="sm" onClick={refetch}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }
  if (loading && !data) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Timezone</CardTitle>
          <CardDescription>The clock times are shown on</CardDescription>
        </CardHeader>
        <CardContent>
          <Skeleton className="h-9 w-64" />
        </CardContent>
      </Card>
    );
  }
  return (
    <TimeZoneForm
      key={data?.preferences.timezone ?? ""}
      saved={readPreferences(data?.preferences).timezone}
      onSaved={refetch}
    />
  );
}

function TimeZoneForm({ saved, onSaved }: { saved: string | null; onSaved: () => void }) {
  const router = useRouter();
  const clock = useClock();
  const [value, setValue] = useState(saved ?? "");
  const [saving, setSaving] = useState(false);
  const browser = browserTimeZone();
  const typed = value.trim();
  const next = typed === "" ? null : typed;
  const changed = next !== saved;
  const valid = next === null || isTimeZone(next);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!changed || !valid) return;
    setSaving(true);
    try {
      await fetchJson(PREFERENCES_URL, { method: "PATCH", body: { timezone: next } });
      toast.success(next ? `Times now show on ${next} time.` : "Times now follow this browser.");
      onSaved();
      // Every date on the page was rendered with the old zone.
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Timezone</CardTitle>
        <CardDescription>The clock times are shown on</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="space-y-2">
          <Label htmlFor="profile-timezone">Timezone</Label>
          <div className="flex flex-wrap items-start gap-2">
            <TimeZoneInput
              id="profile-timezone"
              value={value}
              onChange={setValue}
              placeholder={browser ? `Automatic (${browser})` : "Automatic"}
            />
            <Button type="submit" disabled={saving || !changed || !valid}>
              {saving ? "Saving…" : "Save"}
            </Button>
            {saved && (
              <Button type="button" variant="ghost" disabled={saving} onClick={() => setValue("")}>
                Use automatic
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Leave it empty to follow the browser you are on
            {clock && !saved ? `, now ${clock.timeZone}` : ""}. Choose one to see that clock
            everywhere, on every device. Whether a project is late is judged on the workspace&apos;s
            clock, so everyone agrees.
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
