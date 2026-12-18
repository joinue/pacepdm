"use client";

import { Fragment, useRef, useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { useFetch } from "@/hooks/use-fetch";
import { useWarnBeforeUnload } from "@/hooks/use-warn-before-unload";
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
 * `emailPrefs`). Turning a type off in the app does not stop it being
 * written: it arrives already read, so the email and the history on the
 * Notifications page still work.
 *
 * Each tick saves as it is clicked; there is no Save button to miss. The tick
 * shows at once, and a refused save puts back that one tick and says why.
 * Saves go out one at a time, in click order: the in-app column is stored as
 * a whole list, and both routes read before they write, so two in flight
 * together could each undo the other.
 */
export function NotificationPrefsCard() {
  const queue = useRef<Promise<void>>(Promise.resolve());
  // The muted list as the clicks so far leave it, read when its save goes out
  // so a queued save never sends a list older than the one on screen.
  const latestMuted = useRef<NotificationType[] | null>(null);
  const [pending, setPending] = useState(0);
  const [savedOnce, setSavedOnce] = useState(false);
  // Closing the tab mid-save would cancel it.
  useWarnBeforeUnload(pending > 0);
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

  const showEmail = (type: NotificationType, on: boolean) =>
    email.setData((prev) => ({
      prefs: { ...DEFAULT_EMAIL_PREFS, ...(prev?.prefs ?? {}), [type]: on },
    }));

  const showInApp = (type: NotificationType, on: boolean) => {
    const current = latestMuted.current ?? muted;
    const next = on ? current.filter((t) => t !== type) : [...current, type];
    latestMuted.current = next;
    mine.setData((prev) => ({
      preferences: readPreferences({ ...prev?.preferences, mutedInApp: next }),
    }));
  };

  function save(send: () => Promise<unknown>, undo: () => void) {
    setPending((n) => n + 1);
    queue.current = queue.current
      .then(send)
      .then(
        () => setSavedOnce(true),
        (err) => {
          undo();
          toast.error(errorMessage(err));
        }
      )
      .finally(() => setPending((n) => n - 1));
  }

  const setEmail = (type: NotificationType, on: boolean) => {
    showEmail(type, on);
    // The route merges over what is stored, so only this one type is sent.
    save(
      () => fetchJson(EMAIL_PREFS_URL, { method: "PATCH", body: { [type]: on } }),
      () => showEmail(type, !on)
    );
  };

  const setInApp = (type: NotificationType, on: boolean) => {
    showInApp(type, on);
    save(
      () =>
        fetchJson(PREFERENCES_URL, {
          method: "PATCH",
          body: { mutedInApp: latestMuted.current ?? [] },
        }),
      () => showInApp(type, !on)
    );
  };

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
            <p className="pt-2 text-xs text-muted-foreground" aria-live="polite">
              {pending > 0
                ? "Saving…"
                : savedOnce
                  ? "Saved. Each tick saves as you click it."
                  : "Each tick saves as you click it."}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
