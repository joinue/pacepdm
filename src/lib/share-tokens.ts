import { serverEnv } from "@/lib/env";
import { randomBytes, scrypt as scryptCb, createHmac, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { v4 as uuid } from "uuid";
import { getServiceClient } from "@/lib/db";
import { log } from "@/lib/log";
import { selectAllIn } from "@/lib/paged-query";

// Node's scrypt wrapped for async/await. We use scrypt (built in) instead
// of bcrypt so we don't add a new dependency just for share-link passwords.
// scrypt is memory-hard and a fine fit at this threat model — casual
// attackers fishing for shared drawings, not nation-state adversaries.
const scrypt = promisify(scryptCb) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number
) => Promise<Buffer>;

// ─── Types ────────────────────────────────────────────────────────────────

export type ShareResourceType = "file" | "bom" | "release" | "part";

export interface ShareTokenRow {
  id: string;
  tenantId: string;
  token: string;
  resourceType: ShareResourceType;
  resourceId: string;
  createdById: string | null;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  allowDownload: boolean;
  passwordHash: string | null;
  label: string | null;
  accessCount: number;
  lastAccessedAt: string | null;
  /** Part and file shares — include unreleased work, stamped PRELIMINARY. */
  includeWip: boolean;
}

export interface ResolveResult {
  ok: true;
  token: ShareTokenRow;
}

export interface ResolveFailure {
  ok: false;
  reason: "not_found" | "revoked" | "expired";
}

// ─── Token generation ─────────────────────────────────────────────────────

/**
 * Generate a URL-safe token for a new share link. 24 random bytes → ~32
 * characters of base64url. That's ~192 bits of entropy, so guessing a
 * valid token requires at least 2^96 attempts on average even against
 * a tenant with millions of links (birthday bound). The rate limiter
 * on the public endpoint caps attempts well below that.
 */
export function generateToken(): string {
  return randomBytes(24).toString("base64url");
}

// ─── Password hashing (scrypt) ────────────────────────────────────────────

/**
 * Hash a share-link password using scrypt. Stored format is `salt:hash`
 * where both parts are hex-encoded. Salt is 16 random bytes; derived
 * key is 64 bytes. These parameters match the node docs' default
 * recommendations for interactive logins.
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `${salt.toString("hex")}:${derived.toString("hex")}`;
}

/**
 * The exact shape `hashPassword` writes: 16 salt bytes and a 64-byte derived
 * key, both hex. Verification checks the stored record against this before
 * using any of it — see `verifyPassword`.
 */
const STORED_HASH_FORMAT = /^[0-9a-f]{32}:[0-9a-f]{128}$/i;

/**
 * Verify a password against a stored `salt:hash`. Uses timingSafeEqual
 * so incorrect passwords all take the same time to reject — no timing
 * oracle for attackers fishing for the first matching byte.
 *
 * The format check is load-bearing, not tidiness. Two ways a malformed
 * column would otherwise authenticate anything:
 *
 *   - `Buffer.from(s, "hex")` parses leniently: it stops at the first
 *     invalid character and returns what it had. `"nothex:nothex"` yields
 *     two empty buffers, scrypt derives a zero-length key, and
 *     timingSafeEqual compares nothing and answers true.
 *   - scrypt is prefix-stable — deriving 8 bytes gives the first 8 bytes of
 *     the 64-byte derivation. Taking `keylen` from the stored value means a
 *     truncated hash quietly shortens the comparison instead of failing it.
 *
 * Both come from letting the stored record decide how much to compare. The
 * length now comes from a record already checked against the format we write.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (!STORED_HASH_FORMAT.test(stored)) return false;
  const [saltHex, hashHex] = stored.split(":");
  try {
    const salt = Buffer.from(saltHex, "hex");
    const expected = Buffer.from(hashHex, "hex");
    const derived = await scrypt(password, salt, expected.length);
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

// ─── Unlock cookie signing (HMAC) ─────────────────────────────────────────
//
// When a visitor submits the correct password for a password-gated
// share link, we set a short-lived, path-scoped cookie that the content
// endpoint checks. We don't store per-unlock state in the DB — the
// signature is self-validating and the path-scope on the cookie keeps it
// isolated to that specific share URL.
//
// The value is `<expiry>.<hmac(token, expiry)>`, keyed by
// SUPABASE_SERVICE_ROLE_KEY. The expiry is inside the signature because
// the cookie's maxAge is only advice to the browser: a value signed over
// the token alone, once copied out of one browser, unlocked the link
// forever. Now it stops working at the same moment the cookie would have
// expired, wherever it is replayed from.

const UNLOCK_COOKIE_PREFIX = "share_unlock_";

/** How long a correct password unlocks a link for. Also the cookie maxAge. */
export const UNLOCK_TTL_SECONDS = 60 * 60;

function getSigningKey(): string {
  return serverEnv.supabaseServiceRoleKey;
}

function signUnlock(token: string, expiresAtSec: number): string {
  return createHmac("sha256", getSigningKey())
    .update(`${token}.${expiresAtSec}`)
    .digest("base64url");
}

export function unlockCookieName(token: string): string {
  // Path-scoping + a token-derived name so cookies from different
  // shares don't collide in the same browser profile.
  return `${UNLOCK_COOKIE_PREFIX}${token.slice(0, 12)}`;
}

export function unlockCookieValue(token: string, nowMs: number = Date.now()): string {
  const expiresAtSec = Math.floor(nowMs / 1000) + UNLOCK_TTL_SECONDS;
  return `${expiresAtSec}.${signUnlock(token, expiresAtSec)}`;
}

export function verifyUnlockCookie(
  token: string,
  cookieValue: string | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!cookieValue) return false;
  const match = /^(\d{1,12})\.([A-Za-z0-9_-]+)$/.exec(cookieValue);
  if (!match) return false;
  const expiresAtSec = Number(match[1]);
  if (expiresAtSec * 1000 <= nowMs) return false;
  const expected = Buffer.from(signUnlock(token, expiresAtSec));
  const actual = Buffer.from(match[2]);
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

// ─── Password lockout (per link, across every server instance) ────────────
//
// The per-IP limiter on the unlock route keeps its buckets in memory, so on
// several instances the real ceiling is the per-instance cap times the
// instance count. This counts wrong passwords for the link itself from the
// access log, which every instance writes to, so the ceiling holds however
// many instances and IPs an attacker spreads across.

export const UNLOCK_FAILURE_LIMIT = 10;
export const UNLOCK_FAILURE_WINDOW_MS = 15 * 60_000;

/**
 * Wrong-password attempts on this link inside the lockout window. Fails open
 * (0) when the count cannot be read: the per-IP limiter still applies, and a
 * logging outage should not lock a vendor out of a drawing.
 */
export async function recentFailedUnlocks(
  tokenId: string,
  nowMs: number = Date.now()
): Promise<number> {
  const db = getServiceClient();
  const since = new Date(nowMs - UNLOCK_FAILURE_WINDOW_MS).toISOString();
  const { count, error } = await db
    .from("share_token_access")
    .select("id", { count: "exact", head: true })
    .eq("tokenId", tokenId)
    .eq("action", "unlock")
    .eq("success", false)
    .gte("createdAt", since);
  if (error) {
    log.warn("share: could not count failed unlocks; allowing the attempt", {
      route: "recentFailedUnlocks",
      tokenId,
      error: error.message,
    });
    return 0;
  }
  return count ?? 0;
}

// ─── Which version a file link shows ──────────────────────────────────────

/** Lifecycle states a share may hand over without a PRELIMINARY stamp. */
export const SHAREABLE_STATES = ["Released"];

export interface ShareableFileFields {
  currentVersion: number;
  lifecycleState: string | null;
  /** Migration 074. Undefined until it is applied; null when never released. */
  releasedVersion?: number | null;
}

export interface SharedFileVersion {
  version: number;
  /** Not the released version: the viewer must say so. */
  isPreliminary: boolean;
}

/**
 * The version of a file a share link shows, or null when there is nothing
 * it may show.
 *
 * Released-only links get the version that was current when the file was
 * last Released — not whatever was checked in since. A link that opted into
 * work in progress gets the current version, flagged preliminary unless it
 * is that same released version.
 *
 * Before migration 074 there is no `releasedVersion`; a file that is
 * Released now is then the best evidence there is.
 */
export function pickSharedFileVersion(
  file: ShareableFileFields,
  includeWip: boolean
): SharedFileVersion | null {
  const releasedVersion =
    file.releasedVersion ??
    (SHAREABLE_STATES.includes(file.lifecycleState ?? "") ? file.currentVersion : null);
  if (!includeWip) {
    return releasedVersion === null ? null : { version: releasedVersion, isPreliminary: false };
  }
  return {
    version: file.currentVersion,
    isPreliminary: releasedVersion !== file.currentVersion,
  };
}

// ─── CRUD helpers ─────────────────────────────────────────────────────────

export interface CreateShareTokenInput {
  tenantId: string;
  createdById: string;
  resourceType: ShareResourceType;
  resourceId: string;
  expiresAt: Date | null;
  allowDownload: boolean;
  password: string | null;
  label: string | null;
  /**
   * Part and file shares. Include unreleased work, stamped PRELIMINARY.
   * Defaults false at the column, so omitting it is the safe behaviour.
   */
  includeWip?: boolean;
}

export async function createShareToken(input: CreateShareTokenInput): Promise<ShareTokenRow> {
  const db = getServiceClient();
  const row = {
    id: uuid(),
    tenantId: input.tenantId,
    token: generateToken(),
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    createdById: input.createdById,
    createdAt: new Date().toISOString(),
    expiresAt: input.expiresAt ? input.expiresAt.toISOString() : null,
    revokedAt: null,
    allowDownload: input.allowDownload,
    passwordHash: input.password ? await hashPassword(input.password) : null,
    label: input.label,
    accessCount: 0,
    lastAccessedAt: null,
    // Only ever true for part and file shares. The creation route refuses it
    // on any other resource type rather than storing a flag nothing reads.
    includeWip: input.includeWip === true,
  };
  const { data, error } = await db.from("share_tokens").insert(row).select().single();
  if (error) throw error;
  return data as ShareTokenRow;
}

export async function listShareTokensForResource(
  tenantId: string,
  resourceType: ShareResourceType,
  resourceId: string
): Promise<ShareTokenRow[]> {
  const db = getServiceClient();
  // lint-conventions-allow: unpaged-read — bounded by construction: the share links one person
  // made for one file, part or release.
  const { data, error } = await db
    .from("share_tokens")
    .select("*")
    .eq("tenantId", tenantId)
    .eq("resourceType", resourceType)
    .eq("resourceId", resourceId)
    .order("createdAt", { ascending: false });
  if (error) throw error;
  return (data ?? []) as ShareTokenRow[];
}

export async function revokeShareToken(
  tenantId: string,
  tokenId: string
): Promise<ShareTokenRow | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("share_tokens")
    .update({ revokedAt: new Date().toISOString() })
    .eq("id", tokenId)
    .eq("tenantId", tenantId)
    .select()
    .single();
  if (error) return null;
  return data as ShareTokenRow;
}

/**
 * Look up a token by its URL-safe public value. Returns a discriminated
 * result: the caller can distinguish "not found" from "revoked" from
 * "expired" so the public page can render specific error copy.
 *
 * Does NOT increment the access counter — that happens in
 * `bumpAccessCount` after the caller decides the content is actually
 * being delivered (so unlock-screen hits don't inflate the counter).
 */
export async function resolveToken(token: string): Promise<ResolveResult | ResolveFailure> {
  const db = getServiceClient();
  const { data, error } = await db.from("share_tokens").select("*").eq("token", token).single();
  if (error || !data) return { ok: false, reason: "not_found" };
  const row = data as ShareTokenRow;
  if (row.revokedAt) return { ok: false, reason: "revoked" };
  if (row.expiresAt && new Date(row.expiresAt) < new Date()) {
    return { ok: false, reason: "expired" };
  }
  return { ok: true, token: row };
}

/**
 * Increment access counter and stamp `lastAccessedAt`. Fire-and-forget
 * from the content endpoint — a failed bump shouldn't block delivery.
 *
 * One UPDATE in the database (migration 074), so two guests opening a link
 * together count twice. Until that migration is pasted the function does not
 * exist (PGRST202), and the old read-modify-write stands in.
 */
export async function bumpAccessCount(tokenId: string): Promise<void> {
  // Void-called by every public route, so it must never reject: an
  // unhandled rejection there outlives the response that caused it.
  try {
    await recordAccess(tokenId);
  } catch (err) {
    log.warn("share: could not bump the access count", {
      route: "bumpAccessCount",
      tokenId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

async function recordAccess(tokenId: string): Promise<void> {
  const db = getServiceClient();
  const { error } = await db.rpc("share_token_record_access", { p_token_id: tokenId });
  if (!error) return;
  if (error.code !== "PGRST202") {
    // A counter, not a control — never fail a guest's view over it. But a
    // share link that reports zero accesses when it has been opened is the
    // kind of wrong that gets believed.
    log.warn("share: could not bump the access count", {
      route: "bumpAccessCount",
      tokenId,
      error: error.message,
    });
    return;
  }
  // Migration 074 not pasted yet: the old read-modify-write stands in.
  const { data } = await db.from("share_tokens").select("accessCount").eq("id", tokenId).single();
  const current = (data?.accessCount as number | undefined) ?? 0;
  const { error: updateError } = await db
    .from("share_tokens")
    .update({
      accessCount: current + 1,
      lastAccessedAt: new Date().toISOString(),
    })
    .eq("id", tokenId);
  if (updateError) {
    log.warn("share: could not bump the access count", {
      route: "bumpAccessCount",
      tokenId,
      error: updateError.message,
    });
  }
}

// ─── Per-access audit log ─────────────────────────────────────────────────
//
// Records every public hit on a share link in `share_token_access`. Backs
// the activity panel in the share dialog and gives security a forensic
// trail. See migration-037-share-token-access-log.sql.

export type ShareAccessAction = "resolve" | "unlock" | "view-content" | "download" | "zip-download";

export type ShareAccessFailureReason =
  | "revoked"
  | "expired"
  | "wrong_password"
  | "not_allowed"
  /** A released-only file link whose file has no released version. */
  | "not_released";

export interface ShareAccessRow {
  id: string;
  tenantId: string;
  tokenId: string;
  resourceType: ShareResourceType;
  resourceId: string;
  action: ShareAccessAction;
  success: boolean;
  failureReason: string | null;
  fileId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

interface LogShareAccessInput {
  tenantId: string;
  tokenId: string;
  resourceType: ShareResourceType;
  resourceId: string;
  action: ShareAccessAction;
  success?: boolean;
  failureReason?: ShareAccessFailureReason | null;
  fileId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

/**
 * Insert a row in `share_token_access`. Designed to be `void`-called from
 * public routes — never throws, never blocks the response. A logger
 * outage shouldn't deny content to a guest viewer.
 *
 * The userAgent is truncated to 500 chars before insert to bound the row
 * size; some bots ship pathological UAs.
 */
export function logShareAccess(input: LogShareAccessInput): void {
  void (async () => {
    try {
      const db = getServiceClient();
      // The try/catch around this only ever caught a thrown error — a network
      // fault or a bad client. PostgREST *returns* a rejected write rather
      // than throwing, so a refused insert walked straight past the handler
      // below and logged nothing at all. Bind it.
      const { error } = await db.from("share_token_access").insert({
        id: uuid(),
        tenantId: input.tenantId,
        tokenId: input.tokenId,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        action: input.action,
        success: input.success ?? true,
        failureReason: input.failureReason ?? null,
        fileId: input.fileId ?? null,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ? input.userAgent.slice(0, 500) : null,
        createdAt: new Date().toISOString(),
      });
      if (error) {
        log.warn("share: access log insert was refused", {
          route: "logShareAccess",
          tenantId: input.tenantId,
          tokenId: input.tokenId,
          action: input.action,
          error: error.message,
        });
      }
    } catch (err) {
      // Logger failure is non-fatal; surface it for server logs.
      log.warn("share: access log insert failed", {
        route: "logShareAccess",
        tenantId: input.tenantId,
        tokenId: input.tokenId,
        action: input.action,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  })();
}

export interface ListShareTokenAccessOptions {
  /** Page size; capped at 100 by callers. */
  limit?: number;
  /** Exclusive cursor — return rows with createdAt < this ISO string. */
  before?: string | null;
}

export interface ShareAccessRowWithFile extends ShareAccessRow {
  /** Resolved file name when `fileId` is present and the file still exists. */
  fileName: string | null;
}

/**
 * Paginated read of access events for a single token, newest first. Joins
 * `files` to surface a friendly file name for download/view-content rows.
 *
 * Caller is responsible for tenant + permission gating. This helper trusts
 * its inputs and applies tenant scope as a defense-in-depth check.
 */
export async function listShareTokenAccess(
  tenantId: string,
  tokenId: string,
  options: ListShareTokenAccessOptions = {}
): Promise<ShareAccessRowWithFile[]> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const db = getServiceClient();
  let query = db
    .from("share_token_access")
    .select("*")
    .eq("tenantId", tenantId)
    .eq("tokenId", tokenId)
    .order("createdAt", { ascending: false })
    .limit(limit);
  if (options.before) {
    query = query.lt("createdAt", options.before);
  }
  const { data, error } = await query;
  if (error) throw error;
  const rows = (data ?? []) as ShareAccessRow[];

  const fileIds = Array.from(new Set(rows.map((r) => r.fileId).filter((id): id is string => !!id)));
  let fileNames: Map<string, string> = new Map();
  if (fileIds.length > 0) {
    // Chunked and paged (src/lib/paged-query.ts): more ids than one URL carries.
    const files = await selectAllIn<{ id: string; name: string }>(fileIds, (chunk, from, to) =>
      db
        .from("files")
        .select("id, name")
        .eq("tenantId", tenantId)
        .in("id", chunk)
        .order("id")
        .range(from, to)
    );
    fileNames = new Map(files.map((f) => [f.id, f.name]));
  }

  return rows.map((r) => ({
    ...r,
    fileName: r.fileId ? (fileNames.get(r.fileId) ?? null) : null,
  }));
}

/**
 * Fetch a single share token by id within a tenant. Returns null if not
 * found — used by the activity endpoint to authorize the caller without
 * needing a separate lookup.
 */
export async function getShareTokenById(
  tenantId: string,
  tokenId: string
): Promise<ShareTokenRow | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("share_tokens")
    .select("*")
    .eq("id", tokenId)
    .eq("tenantId", tenantId)
    .single();
  if (error || !data) return null;
  return data as ShareTokenRow;
}
