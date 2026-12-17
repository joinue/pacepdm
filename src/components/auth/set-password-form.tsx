"use client";

import { useState } from "react";
import { PASSWORD_HINT, PASSWORD_MIN_LENGTH, PASSWORD_TOO_SHORT } from "@/lib/password";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { AuthAlert } from "./auth-shell";
import { AuthButton, PasswordField } from "./auth-fields";

/**
 * Choose a password, through /api/auth/set-password. Shared by the reset and
 * invitation pages, which differ only in their words and where they go after.
 */
export function SetPasswordForm({
  submitLabel,
  busyLabel,
  onDone,
}: {
  submitLabel: string;
  busyLabel: string;
  onDone: () => void;
}) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password.length < PASSWORD_MIN_LENGTH) {
      setError(PASSWORD_TOO_SHORT);
      return;
    }
    if (password !== confirmPassword) {
      setError("The two passwords don't match.");
      return;
    }

    setLoading(true);
    try {
      await fetchJson("/api/auth/set-password", { method: "POST", body: { password } });
    } catch (err) {
      setError(errorMessage(err));
      setLoading(false);
      return;
    }
    onDone();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && <AuthAlert tone="error">{error}</AuthAlert>}
      <PasswordField
        label="New password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        shown={shown}
        onShownChange={setShown}
        minLength={PASSWORD_MIN_LENGTH}
        required
        autoFocus
        autoComplete="new-password"
        hint={PASSWORD_HINT}
      />
      <PasswordField
        label="Confirm new password"
        value={confirmPassword}
        onChange={(e) => setConfirmPassword(e.target.value)}
        shown={shown}
        onShownChange={setShown}
        required
        autoComplete="new-password"
      />
      <AuthButton type="submit" className="mt-2" disabled={loading}>
        {loading ? busyLabel : submitLabel}
      </AuthButton>
    </form>
  );
}
