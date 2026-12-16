/**
 * Unsubscribe links in notification emails.
 *
 * The footer used to offer only the settings page, which needs a sign-in: on
 * a phone, or for someone who left the workspace's SSO behind, that is no way
 * out at all. Each email now carries a link that turns off that one type of
 * email for that one person, with no session, and the same URL as the
 * `List-Unsubscribe` header mail clients show as their own "Unsubscribe".
 *
 * The token is `<payload>.<hmac>`, payload `<tenant_users id>:<type>` in
 * base64url, signed with the service-role key as share unlock cookies are
 * (lib/share-tokens.ts). It does not expire: an unsubscribe link in a year-old
 * email must still work. What it can do is narrow: switch email off for the
 * person it was sent to. Holding the email is the proof, as it is everywhere
 * else this is done.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/env";
import { isNotificationType, type NotificationType } from "@/lib/notification-types";

/** The domain separator, so this signature can never stand in for another. */
const PURPOSE = "email-unsubscribe:v1";

export interface UnsubscribeClaim {
  tenantUserId: string;
  type: NotificationType;
}

function sign(payload: string): string {
  return createHmac("sha256", serverEnv.supabaseServiceRoleKey)
    .update(`${PURPOSE}.${payload}`)
    .digest("base64url");
}

export function unsubscribeToken(claim: UnsubscribeClaim): string {
  const payload = Buffer.from(`${claim.tenantUserId}:${claim.type}`).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

/** The claim a token carries, or null when it is malformed or not ours. */
export function verifyUnsubscribeToken(token: string | null | undefined): UnsubscribeClaim | null {
  if (!token) return null;
  const match = /^([A-Za-z0-9_-]{1,200})\.([A-Za-z0-9_-]{1,100})$/.exec(token);
  if (!match) return null;
  const [, payload, signature] = match;
  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return readClaim(payload);
}

/**
 * What a token says, unverified. For the page that asks "stop these emails?"
 * to name the type before anything is changed; the change itself goes through
 * verifyUnsubscribeToken.
 */
export function peekUnsubscribeType(token: string | null | undefined): NotificationType | null {
  const payload = token?.split(".")[0];
  return payload ? (readClaim(payload)?.type ?? null) : null;
}

function readClaim(payload: string): UnsubscribeClaim | null {
  const decoded = Buffer.from(payload, "base64url").toString("utf8");
  const sep = decoded.lastIndexOf(":");
  if (sep <= 0) return null;
  const tenantUserId = decoded.slice(0, sep);
  const type = decoded.slice(sep + 1);
  return isNotificationType(type) ? { tenantUserId, type } : null;
}

/** The page a person lands on from the link in an email's footer. */
export function unsubscribePageUrl(appUrl: string, token: string): string {
  return `${appUrl}/unsubscribe?token=${encodeURIComponent(token)}`;
}

/**
 * Where a mail client posts RFC 8058's one-click unsubscribe. A plain GET of
 * this URL changes nothing (link scanners fetch every URL in an email).
 */
export function oneClickUnsubscribeUrl(appUrl: string, token: string): string {
  return `${appUrl}/api/public/unsubscribe?token=${encodeURIComponent(token)}`;
}
