"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { forgetPersonInBrowser } from "@/lib/person-browser-state";
import { PASSWORD_HINT, PASSWORD_MIN_LENGTH } from "@/lib/password";
import { Mail } from "@/components/icons";
import { AuthAlert, AuthFooter, AuthShell } from "@/components/auth/auth-shell";
import { AuthButton, AuthField, PasswordField } from "@/components/auth/auth-fields";
import { siteUrl } from "@/components/auth/site-urls";

type RegisterResult = { status: "sent" } | { status: "exists" } | { status: "signed-in" };

export function RegisterForm() {
  // A new person on this browser: forget the last one's (lib/person-browser-state.ts).
  useEffect(() => forgetPersonInBrowser(), []);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [exists, setExists] = useState(false);
  const [loading, setLoading] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [resent, setResent] = useState(false);
  const router = useRouter();
  const supabase = createClient();

  async function register(): Promise<RegisterResult> {
    return fetchJson<RegisterResult>("/api/auth/register", {
      method: "POST",
      body: { email, password, fullName, companyName },
    });
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setExists(false);

    // Through the server, which issues the token and sends the email itself.
    // supabase.auth.signUp from here produced a link that only worked in this
    // browser, and a "check your email" screen for addresses that already had
    // an account. See /api/auth/register.
    let result: RegisterResult;
    try {
      result = await register();
    } catch (err) {
      setError(errorMessage(err));
      setLoading(false);
      return;
    }

    if (result.status === "exists") {
      setExists(true);
      setLoading(false);
      return;
    }

    if (result.status === "signed-in") {
      // Confirmations are off in this environment. The server may have set the
      // session cookies already; signing in here covers the case where it
      // only created the account. The dashboard layout redirects to
      // /onboarding until a tenant exists.
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        setError(error.message);
        setLoading(false);
        return;
      }
      router.push("/onboarding");
      router.refresh();
      return;
    }

    setEmailSent(true);
    setLoading(false);
  }

  async function handleResend() {
    setLoading(true);
    setError("");
    try {
      // The route reissues the token for an account that has not confirmed
      // yet, so re-registering is the resend.
      const result = await register();
      if (result.status === "exists") {
        setError("This email is already confirmed. Sign in instead.");
      } else {
        setResent(true);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  if (emailSent) {
    return (
      <AuthShell heading="Check your email">
        <div className="space-y-4 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary/10">
            <Mail className="size-6 text-primary" aria-hidden="true" />
          </div>
          <p className="text-sm text-muted-foreground">
            We sent a confirmation link to{" "}
            <span className="font-medium text-foreground">{email}</span>. Open it to confirm your
            address and finish setting up your workspace. It works on any device.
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
                  onClick={handleResend}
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
                setEmailSent(false);
                setResent(false);
                setError("");
              }}
              className="font-medium text-primary hover:underline"
            >
              Change it
            </button>
          </p>
          <p>
            Already confirmed?{" "}
            <Link href="/login" className="font-medium text-primary hover:underline">
              Sign in
            </Link>
          </p>
        </AuthFooter>
      </AuthShell>
    );
  }

  return (
    <AuthShell heading="Create your workspace" description="Free while PACE PDM is in beta.">
      <form onSubmit={handleRegister} className="space-y-4">
        {error && <AuthAlert tone="error">{error}</AuthAlert>}
        {exists && (
          <AuthAlert tone="error">
            <p className="font-medium">An account already uses {email}.</p>
            <p>
              <Link href="/login" className="font-medium underline underline-offset-4">
                Sign in
              </Link>{" "}
              instead, or{" "}
              <Link
                href={`/forgot-password?email=${encodeURIComponent(email)}`}
                className="font-medium underline underline-offset-4"
              >
                reset your password
              </Link>{" "}
              if you don&apos;t remember it. If a teammate invited you, use the link in their email.
            </p>
          </AuthAlert>
        )}

        <AuthField
          label="Your name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          required
          autoFocus
          autoComplete="name"
        />
        <AuthField
          label="Work email"
          type="email"
          placeholder="you@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoComplete="email"
          inputMode="email"
        />
        <AuthField
          label="Company name"
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
          required
          autoComplete="organization"
          hint="Your workspace is named after it. You can change it later."
        />
        <PasswordField
          label="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={PASSWORD_MIN_LENGTH}
          required
          autoComplete="new-password"
          hint={PASSWORD_HINT}
        />

        <AuthButton type="submit" className="mt-2" disabled={loading}>
          {loading ? "Creating your workspace…" : "Create workspace"}
        </AuthButton>

        <p className="text-center text-xs text-muted-foreground">
          By creating a workspace you agree to the{" "}
          <a
            href={siteUrl("/terms")}
            className="underline underline-offset-4 hover:text-foreground"
          >
            Terms
          </a>{" "}
          and{" "}
          <a
            href={siteUrl("/privacy")}
            className="underline underline-offset-4 hover:text-foreground"
          >
            Privacy Policy
          </a>
          .
        </p>
      </form>

      <AuthFooter>
        <p>
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-primary hover:underline">
            Sign in
          </Link>
        </p>
        <p>Joining a team that already uses PACE PDM? Ask them to invite you instead.</p>
      </AuthFooter>
    </AuthShell>
  );
}
