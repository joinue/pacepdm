"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AuthAlert, AuthFooter, AuthShell } from "@/components/auth/auth-shell";
import { SetPasswordForm } from "@/components/auth/set-password-form";
import { useLinkSession } from "@/components/auth/use-link-session";

/**
 * The last step of an invitation: the link has signed the invitee in, and
 * this sets their password. Setting it is what marks the invitation accepted
 * (see /api/auth/set-password), and until then the dashboard sends a signed-in
 * invitee back here, so leaving early does not strand someone with a session
 * and no password.
 */
export function AcceptInviteForm() {
  const session = useLinkSession();
  const router = useRouter();

  if (session === "none") {
    return (
      <AuthShell heading="This invitation link has expired">
        <AuthAlert tone="error">
          Ask the person who invited you to resend it from their Users page. If you already set a
          password, sign in instead.
        </AuthAlert>
        <AuthFooter>
          <Link href="/login" className="font-medium text-primary hover:underline">
            Go to sign in
          </Link>
        </AuthFooter>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      heading="Accept your invitation"
      description="Choose a password to finish setting up your account."
    >
      {session === "checking" ? (
        <div className="h-40" aria-busy="true" />
      ) : (
        <SetPasswordForm
          submitLabel="Accept and continue"
          busyLabel="Setting up your account…"
          onDone={() => {
            toast.success("Welcome! Your account is ready.");
            router.push("/");
            router.refresh();
          }}
        />
      )}
    </AuthShell>
  );
}
