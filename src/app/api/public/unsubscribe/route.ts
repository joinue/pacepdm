import { badRequest, withPublicRoute } from "@/lib/api-route";
import { verifyUnsubscribeToken } from "@/lib/email/unsubscribe";
import {
  DEFAULT_EMAIL_PREFS,
  NOTIFICATION_TYPES,
  NOTIFICATION_TYPE_INFO,
  type EmailPrefs,
} from "@/lib/notification-types";
import { z } from "@/lib/validation";

const QuerySchema = z.object({
  token: z.string().max(400),
  /** `all` turns off every notification email, not only the link's type. */
  scope: z.enum(["type", "all"]).optional(),
});

/**
 * Turn off a notification email from the link in its footer, signed in or not.
 *
 * Authorised by the signed token alone (lib/email/unsubscribe.ts), which can
 * only ever switch email off for the person it was sent to. Two callers: the
 * /unsubscribe page's button, and a mail client's one-click unsubscribe
 * (RFC 8058), which posts `List-Unsubscribe=One-Click` as a form body that
 * nothing here reads. A GET changes nothing, because link scanners open every
 * URL in an email.
 */
export const POST = withPublicRoute({ query: QuerySchema }, async ({ db, query }) => {
  const claim = verifyUnsubscribeToken(query.token);
  if (!claim) {
    throw badRequest(
      "This unsubscribe link is not valid. Choose what is emailed to you in your notification settings instead."
    );
  }

  // Scoped by the signed id alone: the token names one tenant_users row, and
  // that row's own tenant is the one whose emails stop.
  const { data: member, error } = await db
    .from("tenant_users")
    .select("id, tenantId, emailPrefs, tenant:tenants(name)")
    .eq("id", claim.tenantUserId)
    .maybeSingle();
  if (error) throw new Error(`Could not read email preferences: ${error.message}`);
  if (!member) {
    // The account is gone, so nothing will be emailed to it anyway.
    return { scope: query.scope ?? "type", type: claim.type, workspace: null };
  }

  const current: EmailPrefs = {
    ...DEFAULT_EMAIL_PREFS,
    ...((member.emailPrefs as Partial<EmailPrefs> | null) ?? {}),
  };
  const prefs: EmailPrefs =
    query.scope === "all"
      ? (Object.fromEntries(NOTIFICATION_TYPES.map((t) => [t, false])) as EmailPrefs)
      : { ...current, [claim.type]: false };

  const { error: updateError } = await db
    .from("tenant_users")
    .update({ emailPrefs: prefs, updatedAt: new Date().toISOString() })
    .eq("id", member.id)
    .eq("tenantId", member.tenantId);
  if (updateError) throw new Error(`Could not save email preferences: ${updateError.message}`);

  const tenant = member.tenant as unknown as { name: string } | null;
  return {
    scope: query.scope ?? "type",
    type: claim.type,
    label: NOTIFICATION_TYPE_INFO[claim.type].label,
    workspace: tenant?.name ?? null,
  };
});
