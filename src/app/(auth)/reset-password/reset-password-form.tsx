"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AuthAlert, AuthFooter, AuthShell } from "@/components/auth/auth-shell";
import { AuthButton } from "@/components/auth/auth-fields";
import { SetPasswordForm } from "@/components/auth/set-password-form";
import { useLinkSession } from "@/components/auth/use-link-session";

/**
 * Where a reset link lands, through /auth/confirm, which signs the person in.
 * Without that session there is nothing to set a password on, so the page
 * says so up front rather than after the password has been typed twice.
 *
 * Saving goes through the server, not supabase.auth.updateUser in the
 * browser: the route also marks a pending invitation accepted, for an invitee
 * whose link expired and who got here through "Forgot password?".
 */
export function ResetPasswordForm() {
  const session = useLinkSession();
  const router = useRouter();

  if (session === "none") {
    return (
      <AuthShell heading="This reset link has expired">
        <div className="space-y-4">
          <AuthAlert tone="error">
            Reset links work once, for a limited time. Ask for a new one and use the newest email.
          </AuthAlert>
          <AuthButton nativeButton={false} render={<Link href="/forgot-password" />}>
            Send a new reset link
          </AuthButton>
        </div>
        <AuthFooter>
          <Link href="/login" className="font-medium text-primary hover:underline">
            Back to sign in
          </Link>
        </AuthFooter>
      </AuthShell>
    );
  }

  return (
    <AuthShell heading="Set a new password" description="Choose the password you'll sign in with.">
      {session === "checking" ? (
        <div className="h-40" aria-busy="true" />
      ) : (
        <SetPasswordForm
          submitLabel="Save password"
          busyLabel="Saving…"
          onDone={() => {
            toast.success("Password saved. You're signed in.");
            router.push("/");
            router.refresh();
          }}
        />
      )}
    </AuthShell>
  );
}
