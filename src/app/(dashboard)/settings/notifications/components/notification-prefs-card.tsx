"use client";

import { Fragment, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { useFetch } from "@/hooks/use-fetch";
import { fetchJson, errorMessage } from "@/lib/api-client";
import {
  DEFAULT_EMAIL_PREFS,
  NOTIFICATION_TYPES,
  NOTIFICATION_TYPE_INFO,
  type EmailPrefs,
  type NotificationType,
} from "@/lib/notification-types";
import { readPreferences, type UserPreferences } from "@/lib/user-preferences";
import { EMAIL_PREFS_URL, PREFERENCES_URL, WORKSPACE_SETTINGS_URL } from "../initial-requests";
import { NotificationPrefsSkeleton } from "./notification-prefs-skeleton";
import { useWorkspaceSections } from "@/components/providers/tenant-provider";
import { notificationTypeIsOn } from "@/lib/workspace-sections";

// One row per notification type, in the order the shared list gives them,
// with the label and hint the type declares for itself. This card used to
// keep its own copy of both, so a type added on the server was missing here,
// or described here as something it was not.
const ROWS = NOTIFICATION_TYPES.map((key) => ({ key, ...NOTIFICATION_TYPE_INFO[key] }));

/**
 * What reaches you, and how: per notification type, whether it raises a
 * badge in the app and whether it is also emailed.
 *
 * The two columns are stored apart (`preferences.mutedInApp` and
 * `emailPrefs`) and saved together. Turning a type off in the app does not
 * stop it being written: it arrives already read, so the email and the
 * history on the Notifications page still work.
 */
export function NotificationPrefsCard() {
  const [saving, setSaving] = useState(false);
  // A type from a section the workspace has switched off cannot arrive, so it
  // is not offered as something to mute.
  const sections = useWorkspaceSections();
  const email = useFetch<{ prefs: EmailPrefs }>(EMAIL_PREFS_URL);
  const mine = useFetch<{ preferences: UserPreferences }>(PREFERENCES_URL);
  const workspace = useFetch<{ settings: { emailNotifications?: boolean } }>(
    WORKSPACE_SETTINGS_URL
  );

  const loading = email.loading || mine.loading;
  const error = email.error ?? mine.error;
  // If the workspace's setting could not be read, the choices are still the
  // person's to make; the column just carries no warning.
  const emailOff = workspace.data?.settings?.emailNotifications === false;

  const emailPrefs: EmailPrefs = { ...DEFAULT_EMAIL_PREFS, ...(email.data?.prefs ?? {}) };
  const muted = readPreferences(mine.data?.preferences).mutedInApp;

  const setEmail = (type: NotificationType, on: boolean) =>
    email.setData((prev) => ({
      prefs: { ...DEFAULT_EMAIL_PREFS, ...(prev?.prefs ?? {}), [type]: on },
    }));

  const setInApp = (type: NotificationType, on: boolean) =>
    mine.setData((prev) => {
      const current = readPreferences(prev?.preferences).mutedInApp;
      const next = on ? current.filter((t) => t !== type) : [...current, type];
      return { preferences: readPreferences({ ...prev?.preferences, mutedInApp: next }) };
    });

  async function handleSave() {
    setSaving(true);
    try {
      await Promise.all([
        fetchJson(EMAIL_PREFS_URL, { method: "PATCH", body: emailPrefs }),
        fetchJson(PREFERENCES_URL, { method: "PATCH", body: { mutedInApp: muted } }),
      ]);
      toast.success("Notification preferences saved");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Notifications</CardTitle>
        <CardDescription>
          Choose what raises a badge in the app, and what is also emailed to you. Anything you turn
          off in the app is still kept on the Notifications page.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <NotificationPrefsSkeleton rows={ROWS.length} />
        ) : error ? (
          <p className="text-sm text-destructive">{errorMessage(error)}</p>
        ) : (
          <>
            {emailOff && (
              <p className="text-sm text-muted-foreground">
                Your workspace has turned email notifications off, so nothing is emailed whatever is
                ticked here.
              </p>
            )}
            <div className="grid grid-cols-[1fr_auto_auto] items-start gap-x-6">
              <span />
              <span className="text-xs font-medium text-muted-foreground">In app</span>
              <span className="text-xs font-medium text-muted-foreground">Email</span>
              {ROWS.filter((row) => notificationTypeIsOn(row.key, sections)).map((row) => (
                <Fragment key={row.key}>
                  <Separator className="col-span-3 my-3" />
                  <div>
                    <p className="text-sm font-medium">{row.label}</p>
                    <p className="text-xs text-muted-foreground">{row.hint}</p>
                  </div>
                  <Checkbox
                    aria-label={`${row.label}: in app`}
                    checked={!muted.includes(row.key)}
                    onCheckedChange={(v) => setInApp(row.key, !!v)}
                    className="mt-0.5 justify-self-center"
                  />
                  <Checkbox
                    aria-label={`${row.label}: email`}
                    checked={emailPrefs[row.key]}
                    onCheckedChange={(v) => setEmail(row.key, !!v)}
                    disabled={emailOff}
                    className="mt-0.5 justify-self-center"
                  />
                </Fragment>
              ))}
            </div>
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
