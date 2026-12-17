"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { ArrowLeft, Mail } from "@/components/icons";
import { AuthAlert, AuthFooter, AuthShell } from "@/components/auth/auth-shell";
import { AuthButton, AuthField } from "@/components/auth/auth-fields";

function BackToSignIn() {
  return (
    <AuthFooter>
      <Link
        href="/login"
        className="inline-flex items-center gap-1.5 transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to sign in
      </Link>
    </AuthFooter>
  );
}

export function ForgotPasswordForm() {
  // The sign-in page passes the email already typed there.
  const [email, setEmail] = useState(useSearchParams().get("email") ?? "");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState("");

  async function send() {
    setLoading(true);
    setError("");
    try {
      await fetchJson("/api/auth/forgot-password", { method: "POST", body: { email } });
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (await send()) setSent(true);
  }

  if (sent) {
    return (
      <AuthShell heading="Check your email">
        <div className="space-y-4 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary/10">
            <Mail className="size-6 text-primary" aria-hidden="true" />
          </div>
          {/* Worded so it is true whether or not an account uses the address:
              the page must not tell a stranger who has an account. */}
          <p className="text-sm text-muted-foreground">
            If an account uses <span className="font-medium text-foreground">{email}</span>, a link
            to reset its password is on its way. You can open it on any device.
          </p>
          {error && (
            <AuthAlert tone="error" className="text-left">
              {error}
            </AuthAlert>
          )}
        </div>
        <AuthFooter>
          <p>
            {resent ? (
              "Sent again. Check your spam folder if it does not arrive."
            ) : (
              <>
                Didn&apos;t get it?{" "}
                <button
                  type="button"
                  onClick={async () => setResent(await send())}
                  disabled={loading}
                  className="font-medium text-primary hover:underline disabled:opacity-50"
                >
                  {loading ? "Sending…" : "Send it again"}
                </button>
              </>
            )}
          </p>
          <p>
            Wrong address?{" "}
            <button
              type="button"
              onClick={() => {
                setSent(false);
                setResent(false);
                setError("");
              }}
              className="font-medium text-primary hover:underline"
            >
              Use a different email
            </button>
          </p>
        </AuthFooter>
        <BackToSignIn />
      </AuthShell>
    );
  }

  return (
    <AuthShell
      heading="Reset your password"
      description="Enter your email and we'll send you a link to choose a new password."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <AuthAlert tone="error">{error}</AuthAlert>}
        <AuthField
          label="Email"
          type="email"
          placeholder="you@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoFocus
          autoComplete="email"
          inputMode="email"
        />
        <AuthButton type="submit" className="mt-2" disabled={loading}>
          {loading ? "Sending…" : "Send reset link"}
        </AuthButton>
      </form>
      <BackToSignIn />
    </AuthShell>
  );
}
