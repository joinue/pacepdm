"use client";

import { useState } from "react";
import { useFetch } from "@/hooks/use-fetch";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { useTenantUser } from "@/components/providers/tenant-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";
import { PageHeader } from "@/components/ui/page-header";
import { PageContainer } from "@/components/ui/page-container";
import {
  DEFAULT_EMAIL_PREFS as DEFAULT_PREFS,
  NOTIFICATION_TYPES,
  NOTIFICATION_TYPE_INFO,
  type EmailPrefs,
} from "@/lib/notification-types";
import { EMAIL_PREFS_URL } from "./initial-requests";
import { AvatarCard } from "./components/avatar-card";
import { PasswordCard } from "./components/password-card";
import { ReminderPauseCard } from "./components/reminder-pause-card";
import { EmailPrefsSkeleton } from "./components/profile-skeleton";

// One checkbox per notification type, in the order the shared list gives
// them, with the label and hint the type declares for itself. This page
// used to keep its own copy of both, so a type added on the server was
// missing here, or described here as something it was not.
const PREF_ROWS = NOTIFICATION_TYPES.map((key) => ({ key, ...NOTIFICATION_TYPE_INFO[key] }));

export function ProfileView({ passwordManagedBySso }: { passwordManagedBySso: boolean }) {
  const user = useTenantUser();
  const [savingPrefs, setSavingPrefs] = useState(false);

  // The saved prefs are the source of truth; the checkboxes edit them in
  // place through `setData` until the user saves.
  const {
    data: prefsData,
    loading: prefsLoading,
    error: prefsError,
    setData: setPrefsData,
  } = useFetch<{ prefs: EmailPrefs }>(EMAIL_PREFS_URL);

  const prefs: EmailPrefs = { ...DEFAULT_PREFS, ...(prefsData?.prefs ?? {}) };

  const setPrefs = (updater: (prev: EmailPrefs) => EmailPrefs) =>
    setPrefsData((prev) => ({
      prefs: updater({ ...DEFAULT_PREFS, ...(prev?.prefs ?? {}) }),
    }));

  async function handleSavePrefs() {
    setSavingPrefs(true);
    try {
      await fetchJson(EMAIL_PREFS_URL, { method: "PATCH", body: prefs });
      toast.success("Email preferences saved");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSavingPrefs(false);
    }
  }

  return (
    <PageContainer width="narrow">
      <PageHeader title="Profile" />
      <AvatarCard />
      <Card>
        <CardHeader>
          <CardTitle>Account Details</CardTitle>
          <CardDescription>Your workspace and role information</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-y-3 text-sm">
            <span className="text-muted-foreground">Name</span>
            <span className="font-medium">{user.fullName}</span>
            <span className="text-muted-foreground">Email</span>
            <span className="font-medium">{user.email}</span>
            <span className="text-muted-foreground">Role</span>
            <span>
              <Badge variant="secondary">{user.role}</Badge>
            </span>
            <span className="text-muted-foreground">Workspace</span>
            <span className="font-medium">{user.tenantName}</span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Email Notifications</CardTitle>
          <CardDescription>
            Pick which in-app notifications also arrive by email. Your workspace admin can disable
            all emails from settings.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {prefsLoading ? (
            <EmailPrefsSkeleton rows={PREF_ROWS.length} />
          ) : prefsError ? (
            <p className="text-sm text-destructive">{errorMessage(prefsError)}</p>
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
                <Button onClick={handleSavePrefs} disabled={savingPrefs}>
                  {savingPrefs ? "Saving…" : "Save preferences"}
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <ReminderPauseCard />

      <PasswordCard managedBySso={passwordManagedBySso} />
    </PageContainer>
  );
}
