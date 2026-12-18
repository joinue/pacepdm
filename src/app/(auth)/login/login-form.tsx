"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/safe-redirect";
import { forgetPersonInBrowser } from "@/lib/person-browser-state";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { KeyRound } from "@/components/icons";
import { AuthAlert, AuthDivider, AuthFooter, AuthShell } from "@/components/auth/auth-shell";
import { AuthButton, AuthField, PasswordField } from "@/components/auth/auth-fields";
import { explainSignInError, type SignInProblem } from "@/components/auth/sign-in-errors";

/**
 * /auth/callback lands here with `?error=` when a code exchange fails, so
 * someone whose confirmation link failed is told why, not shown a bare form.
 */
function explainCallbackError(raw: string): string {
  if (raw === "missing_code" || /code verifier|auth code|pkce/i.test(raw)) {
    return "That link could not be completed in this browser. Sign in below. If your email is not confirmed yet, you will be offered a new link.";
  }
  if (/expired|invalid/i.test(raw)) {
    return "That link has expired or was already used. Sign in below, or request a new one.";
  }
  return raw;
}

type SsoProbe = { useSso: boolean; domain?: string };

export function LoginForm() {
  const params = useSearchParams();
  const next = safeNextPath(params.get("next"));
  const callbackError = params.get("error");

  // Whoever signs in here may not be who was signed in last: a session that
  // expired never signed out (lib/person-browser-state.ts).
  useEffect(() => forgetPersonInBrowser(), []);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<SignInProblem | null>(
    callbackError ? { message: explainCallbackError(callbackError) } : null
  );
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [ssoLoading, setSsoLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const supabase = createClient();

  const forgotHref = email
    ? `/forgot-password?email=${encodeURIComponent(email)}`
    : "/forgot-password";

  /** Hands off to the company's sign-in page when the email's domain uses SSO. */
  async function trySso(): Promise<"redirected" | "not-sso"> {
    const probe = await fetchJson<SsoProbe>("/api/auth/sso/resolve", {
      method: "POST",
      body: { email },
    });
    if (!probe.useSso || !probe.domain) return "not-sso";
    const { data, error } = await supabase.auth.signInWithSSO({ domain: probe.domain });
    if (error) throw error;
    if (!data?.url) return "not-sso";
    window.location.href = data.url;
    return "redirected";
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setProblem(null);
    setNotice("");

    // Someone whose workspace uses SSO can type their email and press Enter;
    // the password is not asked for until we know they need one. SSO here is
    // best-effort: if the check fails, the password sign-in still runs.
    try {
      if ((await trySso()) === "redirected") return;
    } catch (err) {
      // Not worth stopping for: the password sign-in below still runs.
      console.warn("[login] SSO check failed; trying the password", err);
    }

    if (!password) {
      setProblem({ message: "Enter your password." });
      setLoading(false);
      passwordRef.current?.focus();
      return;
    }

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setProblem(explainSignInError(error));
      setLoading(false);
      return;
    }

    router.push(next);
    router.refresh();
  }

  async function handleSsoOnly() {
    if (!email) {
      setProblem({ message: "Enter your work email first." });
      return;
    }
    setSsoLoading(true);
    setProblem(null);
    try {
      if ((await trySso()) === "not-sso") {
        setProblem({
          message:
            "Single sign-on is not set up for this email's domain. Sign in with your password.",
        });
        setSsoLoading(false);
      }
    } catch (err) {
      setProblem({ message: errorMessage(err) });
      setSsoLoading(false);
    }
  }

  async function handleResendConfirmation() {
    setResending(true);
    try {
      const result = await fetchJson<{ status: "sent" | "already-confirmed" }>(
        "/api/auth/resend-confirmation",
        { method: "POST", body: { email } }
      );
      setProblem(null);
      setNotice(
        result.status === "already-confirmed"
          ? "Your email is already confirmed. Check your password, or reset it."
          : `We sent a new confirmation link to ${email}. You can open it on any device.`
      );
    } catch (err) {
      setProblem({ message: errorMessage(err) });
    } finally {
      setResending(false);
    }
  }

  return (
    <AuthShell heading="Sign in to your workspace">
      <form onSubmit={handleLogin} className="space-y-4">
        {problem && (
          <AuthAlert tone="error">
            <p>{problem.message}</p>
            {problem.offerReset && (
              <p>
                <Link href={forgotHref} className="font-medium underline underline-offset-4">
                  Reset your password
                </Link>
              </p>
            )}
            {problem.unconfirmed && (
              <AuthButton
                type="button"
                variant="outline"
                onClick={handleResendConfirmation}
                disabled={resending}
              >
                {resending ? "Sending…" : "Send a new confirmation link"}
              </AuthButton>
            )}
          </AuthAlert>
        )}
        {notice && <AuthAlert tone="notice">{notice}</AuthAlert>}

        <AuthField
          label="Email"
          type="email"
          placeholder="you@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoFocus
          autoComplete="username"
          inputMode="email"
        />

        <PasswordField
          ref={passwordRef}
          label="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          aside={
            <Link
              href={forgotHref}
              className="text-sm text-muted-foreground transition-colors hover:text-primary sm:text-xs"
            >
              Forgot password?
            </Link>
          }
        />

        <AuthButton type="submit" className="mt-2" disabled={loading || ssoLoading}>
          {loading ? "Signing in…" : "Sign in"}
        </AuthButton>

        <AuthDivider>or</AuthDivider>

        <AuthButton
          type="button"
          variant="outline"
          onClick={handleSsoOnly}
          disabled={loading || ssoLoading}
        >
          <KeyRound aria-hidden="true" />
          {ssoLoading ? "Redirecting…" : "Sign in with SSO"}
        </AuthButton>
      </form>

      <AuthFooter>
        <p>
          No account?{" "}
          <Link href="/register" className="font-medium text-primary hover:underline">
            Create a workspace
          </Link>
        </p>
        {/* The only other thing on this page was "Create workspace", so an
            invitee whose link had expired created a workspace of their own. */}
        <p>
          Invited to a workspace? Use the link in your invitation email. If it has expired, the
          person who invited you can resend it.
        </p>
      </AuthFooter>
    </AuthShell>
  );
}
