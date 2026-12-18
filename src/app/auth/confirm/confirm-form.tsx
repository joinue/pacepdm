"use client";

// Click-to-continue confirmation page for email links (recovery, invite, magic
// link, etc.). Why not verify on the GET request? Because email providers and
// corporate security scanners (Gmail, Outlook Safe Links, Proofpoint,
// Mimecast) prefetch URLs in messages, and verifying on GET would consume the
// single-use token before the real user ever clicks — producing the notorious
// "Email link is invalid or has expired" error. Requiring a user click (POST)
// sidesteps every prefetcher.

import { useEffect, useState } from "react";
import { forgetPersonInBrowser } from "@/lib/person-browser-state";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { safeNextPath } from "@/lib/safe-redirect";
import { fetchJson } from "@/lib/api-client";
import { AuthAlert, AuthFooter, AuthShell } from "@/components/auth/auth-shell";
import { AuthButton } from "@/components/auth/auth-fields";
import { CONFIRM_COPY, explainFailure, intentFor, type Failure } from "./confirm-intent";

export function ConfirmForm() {
  // Confirming signs in whoever the email was sent to (lib/person-browser-state.ts).
  useEffect(() => forgetPersonInBrowser(), []);
  const params = useSearchParams();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  const token_hash = params.get("token_hash");
  const type = params.get("type");
  const next = safeNextPath(params.get("next"));
  const intent = intentFor(next, type);
  const copy = CONFIRM_COPY[intent];

  async function handleConfirm() {
    if (!token_hash || !type) {
      setFailure({
        message: "This link is missing its verification token.",
        hint: "Open the link from your email again, or ask for a new one.",
      });
      return;
    }
    setLoading(true);
    setFailure(null);

    try {
      await fetchJson("/api/auth/verify-otp", { method: "POST", body: { token_hash, type } });
    } catch (err) {
      setFailure(explainFailure(err, intent));
      setLoading(false);
      return;
    }

    router.push(next);
    router.refresh();
  }

  return (
    <AuthShell heading={copy.heading} description={copy.body}>
      <div className="space-y-4">
        {failure && (
          <AuthAlert tone="error">
            <p className="font-medium">{failure.message}</p>
            {failure.hint && <p>{failure.hint}</p>}
          </AuthAlert>
        )}
        <AuthButton onClick={handleConfirm} disabled={loading || !token_hash || !type}>
          {loading ? "Verifying…" : copy.cta}
        </AuthButton>
      </div>
      {failure && (
        <AuthFooter>
          {intent === "recovery" ? (
            <Link href="/forgot-password" className="font-medium text-primary hover:underline">
              Send a new reset link
            </Link>
          ) : (
            <Link href="/login" className="font-medium text-primary hover:underline">
              Go to sign in
            </Link>
          )}
        </AuthFooter>
      )}
    </AuthShell>
  );
}
