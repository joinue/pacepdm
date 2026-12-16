import { withTenant, badRequest, forbidden, ApiFailure } from "@/lib/api-route";
import { logAudit } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { log } from "@/lib/log";
import { PASSWORD_MIN_LENGTH, PASSWORD_TOO_SHORT } from "@/lib/password";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { checkPassword } from "@/lib/supabase/verify-password";
import { z } from "@/lib/validation";

const Schema = z.object({
  currentPassword: z.string().min(1, "Enter your current password"),
  newPassword: z.string().min(PASSWORD_MIN_LENGTH, PASSWORD_TOO_SHORT),
});

/**
 * The signed-in person changing their own password.
 *
 * The settings page used to do this from the browser with
 * `supabase.auth.updateUser`: anyone at an unlocked screen could set a new
 * password without knowing the old one, nothing was recorded, and every other
 * device stayed signed in. So this route asks for the current password,
 * signs the other devices out, and writes an audit row.
 *
 * No permission and no id: the only account it can touch is the caller's.
 *
 * The check here guards this route. A session can still call Supabase
 * directly; the project's own "require current password" setting is what
 * refuses that, which is why `current_password` is sent along as well: the
 * update then works whether that setting is on or off.
 */
export const POST = withTenant({ body: Schema }, async ({ tenantUser, body }) => {
  // Someone who signs in through their company has no password here to change.
  if (tenantUser.ssoProvisioned === true) {
    throw forbidden("Your password is managed by your company sign-in.");
  }

  const email = (await getSession())?.email;
  if (!email) throw badRequest("This account does not sign in with a password.");

  if (body.newPassword === body.currentPassword) {
    throw badRequest("Choose a password different from your current one.");
  }

  const check = await checkPassword(email, body.currentPassword);
  if (check === "throttled") {
    throw new ApiFailure("Too many attempts. Wait a minute, then try again.", 429);
  }
  if (check === "wrong") {
    throw badRequest("Your current password is not right. Your password was not changed.");
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.auth.updateUser({
    password: body.newPassword,
    current_password: body.currentPassword,
  });
  // Supabase's own refusals are written for the person ("Password is known
  // to be weak and easy to guess"), the same as on the reset page.
  if (error) throw badRequest(error.message);

  // From here the password has changed, so nothing below may fail the request.
  const { error: signOutError } = await supabase.auth.signOut({ scope: "others" });
  if (signOutError) {
    log.warn("[password] changed, but other sessions were not signed out", {
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      reason: signOutError.message,
    });
  }

  await logAudit({
    tenantId: tenantUser.tenantId,
    userId: tenantUser.id,
    action: "user.password_change",
    entityType: "user",
    entityId: tenantUser.id,
    details: { otherSessionsSignedOut: !signOutError },
  });

  return { ok: true, otherSessionsSignedOut: !signOutError };
});
