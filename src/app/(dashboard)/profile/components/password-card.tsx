"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { PASSWORD_HINT, PASSWORD_MIN_LENGTH, PASSWORD_TOO_SHORT } from "@/lib/password";

export const PASSWORD_URL = "/api/profile/password";

/**
 * Changing your own password.
 *
 * It goes through the server, which asks for the current password, signs
 * the other devices out and records the change. The page used to call
 * Supabase from the browser, which did none of the three.
 *
 * Someone who signs in through their company has no password here, so they
 * are told that instead of being shown a form that cannot work.
 */
export function PasswordCard({ managedBySso }: { managedBySso: boolean }) {
  if (managedBySso) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Password</CardTitle>
          <CardDescription>
            You sign in through your company, so your password is managed there, not in PACE.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }
  return <PasswordForm />;
}

function PasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (next !== confirm) {
      toast.error("New passwords do not match");
      return;
    }
    if (next.length < PASSWORD_MIN_LENGTH) {
      toast.error(PASSWORD_TOO_SHORT);
      return;
    }

    setSaving(true);
    try {
      const result = await fetchJson<{ otherSessionsSignedOut: boolean }>(PASSWORD_URL, {
        method: "POST",
        body: { currentPassword: current, newPassword: next },
      });
      toast.success(
        result.otherSessionsSignedOut
          ? "Password changed. Your other devices have been signed out."
          : "Password changed."
      );
      setCurrent("");
      setNext("");
      setConfirm("");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Change Password</CardTitle>
        <CardDescription>
          You stay signed in here. Your other devices are signed out.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="currentPassword">Current Password</Label>
            <Input
              id="currentPassword"
              type="password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="newPassword">New Password</Label>
            <Input
              id="newPassword"
              type="password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              placeholder={PASSWORD_HINT}
              minLength={PASSWORD_MIN_LENGTH}
              autoComplete="new-password"
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirmPassword">Confirm New Password</Label>
            <Input
              id="confirmPassword"
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Re-enter new password"
              autoComplete="new-password"
              required
            />
          </div>
          <Button type="submit" disabled={saving}>
            {saving ? "Updating..." : "Update Password"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
