import { NextResponse } from "next/server";
import { withPublicRoute } from "@/lib/api-route";
import { z } from "@/lib/validation";
import {
  resolveToken,
  verifyPassword,
  unlockCookieName,
  unlockCookieValue,
  logShareAccess,
  recentFailedUnlocks,
  UNLOCK_FAILURE_LIMIT,
  UNLOCK_TTL_SECONDS,
} from "@/lib/share-tokens";
import { enforceRateLimit, getClientIp } from "@/lib/rate-limit";

const UnlockSchema = z.object({
  password: z.string().min(1).max(200),
});

export const POST = withPublicRoute({ body: UnlockSchema }, async ({ request, params, body }) => {
  // Tighter limit on unlock — this is the endpoint someone would hit
  // to brute-force a password. 10 attempts per minute per IP, refilling
  // slowly. The buckets live in each instance's memory, so the per-link
  // lockout below is what holds across instances and IPs.
  const limited = enforceRateLimit(request, "share-unlock", {
    capacity: 10,
    refillPerSec: 10 / 60,
  });
  if (limited) return limited;

  const { token } = params;
  const result = await resolveToken(token);
  if (!result.ok || !result.token.passwordHash) {
    return NextResponse.json({ error: "Invalid share link" }, { status: 404 });
  }
  const row = result.token;

  // Per-link lockout, counted from the access log every instance writes to.
  // Checked before the password, so a locked link answers the same way
  // whether the guess was right or wrong.
  if ((await recentFailedUnlocks(row.id)) >= UNLOCK_FAILURE_LIMIT) {
    return NextResponse.json(
      {
        error:
          "Too many incorrect passwords for this link. Wait 15 minutes and try again, or ask the sender for a new link.",
      },
      { status: 429, headers: { "Retry-After": "900" } }
    );
  }

  const ok = await verifyPassword(body.password, row.passwordHash!);
  logShareAccess({
    tenantId: row.tenantId,
    tokenId: row.id,
    resourceType: row.resourceType,
    resourceId: row.resourceId,
    action: "unlock",
    success: ok,
    failureReason: ok ? null : "wrong_password",
    ipAddress: getClientIp(request),
    userAgent: request.headers.get("user-agent"),
  });
  if (!ok) {
    return NextResponse.json({ error: "Incorrect password" }, { status: 401 });
  }

  // One-hour cookie scoped to this share URL path so cookies from
  // different shared links don't leak across each other in the same
  // browser profile. The value carries its own signed expiry, so it stops
  // working after the hour even if copied out of the browser.
  const response = NextResponse.json({ ok: true });
  response.cookies.set(unlockCookieName(token), unlockCookieValue(token), {
    path: `/api/public/share/${token}`,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: UNLOCK_TTL_SECONDS,
  });
  // Also set a cookie scoped to the viewer page so the client knows
  // it's unlocked on subsequent navigations without re-submitting.
  response.cookies.set(`${unlockCookieName(token)}_page`, "1", {
    path: `/share/${token}`,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: UNLOCK_TTL_SECONDS,
  });
  return response;
});
