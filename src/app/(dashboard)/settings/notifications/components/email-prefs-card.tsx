"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { useFetch } from "@/hooks/use-fetch";
import { fetchJson, errorMessage } from "@/lib/api-client";
import {
  DEFAULT_EMAIL_PREFS as DEFAULT_PREFS,
  NOTIFICATION_TYPES,
  NOTIFICATION_TYPE_INFO,
  type EmailPrefs,
} from "@/lib/notification-types";
import { EMAIL_PREFS_URL } from "../initial-requests";
import { EmailPrefsSkeleton } from "./email-prefs-skeleton";

// One checkbox per notification type, in the order the shared list gives
// them, with the label and hint the type declares for itself. This card
// used to keep its own copy of both, so a type added on the server was
// missing here, or described here as something it was not.
const PREF_ROWS = NOTIFICATION_TYPES.map((key) => ({ key, ...NOTIFICATION_TYPE_INFO[key] }));

/** Which notification types also arrive by email. */
export function EmailPrefsCard() {
  const [saving, setSaving] = useState(false);

  // The saved prefs are the source of truth; the checkboxes edit them in
  // place through `setData` until the person saves.
  const { data, loading, error, setData } = useFetch<{ prefs: EmailPrefs }>(EMAIL_PREFS_URL);

  const prefs: EmailPrefs = { ...DEFAULT_PREFS, ...(data?.prefs ?? {}) };

  const setPrefs = (updater: (prev: EmailPrefs) => EmailPrefs) =>
    setData((prev) => ({
      prefs: updater({ ...DEFAULT_PREFS, ...(prev?.prefs ?? {}) }),
    }));

  async function handleSave() {
    setSaving(true);
    try {
      await fetchJson(EMAIL_PREFS_URL, { method: "PATCH", body: prefs });
      toast.success("Email preferences saved");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Email Notifications</CardTitle>
        <CardDescription>
          Pick which in-app notifications also arrive by email. Your workspace admin can disable all
          emails from settings.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <EmailPrefsSkeleton rows={PREF_ROWS.length} />
        ) : error ? (
          <p className="text-sm text-destructive">{errorMessage(error)}</p>
        ) : (
          <>
            {PREF_ROWS.map((p, i) => (
              <div key={p.key}>
                {i > 0 && <Separator className="my-3" />}
                <label className="flex items-start gap-3 cursor-pointer">
                  <Checkbox
                    checked={prefs[p.key]}
                    onCheckedChange={(v) => setPrefs((prev) => ({ ...prev, [p.key]: !!v }))}
                    className="mt-0.5"
                  />
                  <div>
                    <p className="text-sm font-medium">{p.label}</p>
                    <p className="text-xs text-muted-foreground">{p.hint}</p>
                  </div>
                </label>
              </div>
            ))}
            <div className="pt-2">
              <Button onClick={handleSave} disabled={saving}>
                {saving ? "Saving…" : "Save preferences"}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
