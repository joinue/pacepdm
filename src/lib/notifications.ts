import { reopenNotice } from "@/lib/file-reopen";
import { after } from "next/server";
import { getServiceClient } from "@/lib/db";
import { sendNotificationEmail } from "@/lib/email/send";
import type { EmailSection } from "@/lib/email/templates";
import { canViewFolder, getFolderAccessScope } from "@/lib/folder-access";
import type { NotificationType } from "@/lib/notification-types";
import { hasPermission } from "@/lib/permissions";
import { readPreferences } from "@/lib/user-preferences";
import { log } from "@/lib/log";

/**
 * Wrap a promise that represents a non-critical side effect
 * (notifications, mention processing, etc.) so failures are *logged*
 * rather than silently swallowed. The main flow always continues.
 *
 * Use instead of `.catch(() => {})`:
 *   await sideEffect(notify({...}), "notify ECO submitter");
 */
export async function sideEffect<T>(promise: Promise<T>, context: string): Promise<T | undefined> {
  try {
    return await promise;
  } catch (err) {
    log.error(`side effect failed: ${context}`, err);
    return undefined;
  }
}

/**
 * Run work after the response has been sent, and keep the function alive
 * until it finishes.
 *
 * A bare unawaited promise is not enough on Vercel: once the response is
 * returned the instance can be frozen, and whatever was still in flight —
 * notification emails, here — is simply dropped. `after` is Next's way of
 * telling the platform to wait.
 *
 * `after` throws outside a request (a script, a test). Nothing will cut the
 * work short there, so it just runs.
 */
export function runAfterResponse(task: () => Promise<unknown>, context: string): void {
  try {
    after(() => sideEffect(task(), context));
  } catch {
    void sideEffect(task(), context);
  }
}

/** Someone a notification is about to be written for. */
interface Recipient {
  id: string;
  /** Types this person does not want raising a badge. */
  mutedInApp: readonly NotificationType[];
}

/**
 * The subset of `userIds` who are active members of `tenantId`, each with
 * what they have muted.
 *
 * Every recipient list passes through here, so no caller has to remember.
 * Approval-group members, ECO approvers and the reminder cron all used to
 * be read straight off their join tables: a deactivated user kept collecting
 * unread rows, and nothing checked that an id even belonged to the tenant
 * whose notification it was about to receive. The email sender skipped
 * inactive users, but the in-app row was already written.
 *
 * The preferences ride on the same read, so honouring a mute costs no query.
 */
async function activeRecipients(tenantId: string, userIds: string[]): Promise<Recipient[]> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return [];
  const db = getServiceClient();
  const { data, error } = await db
    .from("tenant_users")
    .select("id, preferences")
    .eq("tenantId", tenantId)
    .eq("isActive", true)
    .in("id", unique);
  if (error) {
    // Fail open on the membership check rather than drop the notification:
    // a transient read error should not cost an approver the request that
    // was just routed to them. The worst case is the old behaviour — an
    // inactive user gets a row they will never read, and a muted type shows
    // a badge once.
    log.warn("[notify] could not check recipients", { tenantId, reason: error.message });
    return unique.map((id) => ({ id, mutedInApp: [] }));
  }
  const active = new Map(
    (data ?? []).map((u) => [u.id as string, readPreferences(u.preferences).mutedInApp])
  );
  return unique
    .filter((id) => active.has(id))
    .map((id) => ({ id, mutedInApp: active.get(id) ?? [] }));
}

// In-app notifications, stored in the database and shown in the UI, with an
// email per recipient sent after the response.

export async function notify({
  tenantId,
  userIds,
  title,
  message,
  type,
  link,
  refId,
  actorId,
  emailSections,
}: {
  tenantId: string;
  userIds: string[];
  title: string;
  message: string;
  type: NotificationType;
  link?: string;
  refId?: string;
  /** The user whose action triggered this notification. Omit for system events. */
  actorId?: string;
  /**
   * Lists that go under the message in the email only — a digest's detail.
   * The in-app notification stays the one line in `message`.
   */
  emailSections?: EmailSection[];
}) {
  const db = getServiceClient();
  const now = new Date().toISOString();
  const { v4: uuid } = await import("uuid");

  // Don't notify the actor about their own action — saves every caller
  // from having to filter themselves out.
  const requested = actorId ? userIds.filter((id) => id !== actorId) : userIds;
  const recipients = await activeRecipients(tenantId, requested);

  const notifications = recipients.map((recipient) => ({
    id: uuid(),
    tenantId,
    userId: recipient.id,
    title,
    message,
    type,
    link: link || null,
    refId: refId || null,
    actorId: actorId || null,
    // A muted type is written already read, not skipped. The email below is
    // sent off this row and writes its outcome back to it, and the
    // notifications page keeps the history; all a mute takes away is the
    // badge, which counts unread rows.
    isRead: recipient.mutedInApp.includes(type),
    createdAt: now,
  }));

  if (notifications.length > 0) {
    const { error } = await db.from("notifications").insert(notifications);
    // Non-fatal — a notification that cannot be written must not fail the
    // action that triggered it. Logged rather than swallowed: without this,
    // an entire tenant silently stops receiving approval notifications and
    // the only symptom is people saying nobody told them.
    //
    // The email loop below is skipped rather than attempted anyway.
    // sendNotificationEmail writes emailSentAt/emailError back onto the
    // notification row, and those rows do not exist.
    if (error) {
      log.error(`[notify] failed to write ${notifications.length} ${type} notification(s)`, error, {
        tenantId,
      });
      return;
    }

    // One email per recipient, after the response. sendNotificationEmail
    // enforces user/tenant opt-out and writes emailSentAt/emailError back to
    // the notification row. Sent one at a time rather than all at once, which
    // ran straight into Resend's rate limit for any group of more than two.
    runAfterResponse(async () => {
      for (const n of notifications) {
        await sideEffect(
          sendNotificationEmail({
            notificationId: n.id,
            tenantId: n.tenantId,
            userId: n.userId,
            type: n.type,
            title: n.title,
            message: n.message,
            link: n.link,
            sections: emailSections,
          }),
          `email notification ${n.id}`
        );
      }
    }, `emails for ${notifications.length} ${type} notification(s)`);
  }
}

/**
 * Notify about a file lifecycle transition. Consolidates the "broadcast
 * on Released/Obsolete, otherwise notify the creator" rule so every
 * code path that transitions a file (direct, workflow engine, legacy)
 * produces the same notification shape.
 *
 * Caller must already know the file's `createdById`, its `folderId` and
 * the acting user's id — we don't re-query them here.
 */
export async function notifyFileTransition({
  tenantId,
  fileId,
  fileName,
  folderId,
  toStateName,
  actorId,
  actorFullName,
  createdById,
  excludeUserIds = [],
  reopened,
  reason,
}: {
  tenantId: string;
  fileId: string;
  fileName: string;
  /** Where the file lives; the broadcast goes only to people who can see it. */
  folderId: string | null;
  toStateName: string;
  actorId: string;
  actorFullName: string;
  createdById: string | null;
  /** People already told by another notification about the same event. */
  excludeUserIds?: string[];
  /**
   * The file was released and has been reopened for its next revision. That
   * is news for everyone who can see it, exactly as its release was: they may
   * be building from the revision it just left. It used to reach one person.
   */
  reopened?: { releasedRevision: string | null; nextRevision: string | null };
  /** Why, for a reopen or an obsolete (lib/file-reopen.ts). */
  reason?: string | null;
}) {
  const excluded = new Set(excludeUserIds);
  if (reopened) {
    const userIds = (await usersWhoCanSeeFolder(tenantId, folderId)).filter(
      (id) => !excluded.has(id)
    );
    if (userIds.length === 0) return;
    await notify({
      tenantId,
      userIds,
      ...reopenNotice({
        actor: actorFullName,
        fileName,
        releasedRevision: reopened.releasedRevision,
        nextRevision: reopened.nextRevision,
        reason: reason ?? null,
      }),
      type: "transition",
      link: `/vault?fileId=${fileId}`,
      refId: fileId,
      actorId,
    });
    return;
  }
  const broadcastStates = ["Released", "Obsolete"];
  if (broadcastStates.includes(toStateName)) {
    const userIds = (await usersWhoCanSeeFolder(tenantId, folderId)).filter(
      (id) => !excluded.has(id)
    );
    if (userIds.length === 0) return;
    await notify({
      tenantId,
      userIds,
      title: `File ${toStateName.toLowerCase()}`,
      message: `${actorFullName} moved "${fileName}" to ${toStateName}${reason ? `: ${reason}` : ""}`,
      type: "transition",
      link: `/vault?fileId=${fileId}`,
      refId: fileId,
      actorId,
    });
    return;
  }
  if (!createdById || excluded.has(createdById)) return;
  await notify({
    tenantId,
    userIds: [createdById],
    title: `File moved to ${toStateName}`,
    message: `${actorFullName} moved "${fileName}" to ${toStateName}`,
    type: "transition",
    // `fileId` is what the vault reads. Rows written before this carry
    // `?file=`, which the vault still accepts as an alias.
    link: `/vault?fileId=${fileId}`,
    refId: fileId,
    actorId,
  });
}

/**
 * Mark all unread notifications for a given user that reference the
 * given entity (by refId) as read. Used when a user handles an approval
 * before they've opened the notification that told them about it —
 * the notification should no longer nag.
 */
export async function markNotificationsReadByRef({
  tenantId,
  userId,
  refId,
}: {
  tenantId: string;
  userId: string;
  refId: string;
}) {
  const db = getServiceClient();
  const { error } = await db
    .from("notifications")
    .update({ isRead: true })
    .eq("tenantId", tenantId)
    .eq("userId", userId)
    .eq("refId", refId)
    .eq("isRead", false);
  // Clearing a nag that has been acted on. Not worth failing the decision
  // that just succeeded, but a silent failure means the approver keeps being
  // asked for a decision they already made.
  if (error) {
    log.warn("[notify] could not clear notifications", { tenantId, refId, reason: error.message });
  }
}

/**
 * Mark every unread notification about an entity as read, for everyone in
 * the tenant. For when the thing being nagged about is over: a request was
 * decided, recalled or moved past the step, so the people who did not act
 * should stop being asked to. `markNotificationsReadByRef` clears only the
 * actor's own row, which left everyone else's "Approval Required" unread
 * for good.
 *
 * Call it before inserting whatever notification announces the outcome, or
 * that one is cleared too.
 */
export async function clearNotificationsByRef({
  tenantId,
  refId,
}: {
  tenantId: string;
  refId: string;
}) {
  const db = getServiceClient();
  const { error } = await db
    .from("notifications")
    .update({ isRead: true })
    .eq("tenantId", tenantId)
    .eq("refId", refId)
    .eq("isRead", false);
  if (error) {
    log.warn("[notify] could not clear notifications", { tenantId, refId, reason: error.message });
  }
}

/**
 * Active members of the tenant who can view `folderId` — the audience for
 * a "this file was released" broadcast.
 *
 * The broadcast used to go to every row in `tenant_users`, deactivated or
 * not, and regardless of folder access. In a tenant with restricted folders
 * that told people the name of a file in a folder they cannot open, with a
 * link that did not work for them.
 *
 * Folder scope is resolved per user through the same RPC the vault uses.
 * One call establishes whether the tenant has any access rules at all; only
 * when it does is every other member resolved.
 */
/**
 * A reopen was taken back before anything was checked in. The people told it
 * had been reopened are told it is released again, as it was.
 */
export async function notifyReopenCancelled(input: {
  tenantId: string;
  fileId: string;
  fileName: string;
  folderId: string | null;
  revision: string;
  actorId: string;
  actorFullName: string;
}) {
  const userIds = await usersWhoCanSeeFolder(input.tenantId, input.folderId);
  if (userIds.length === 0) return;
  await notify({
    tenantId: input.tenantId,
    userIds,
    title: "Reopen cancelled",
    message:
      `${input.actorFullName} cancelled the reopen of "${input.fileName}". ` +
      `Rev ${input.revision} is the released version, as before.`,
    type: "transition",
    link: `/vault?fileId=${input.fileId}`,
    refId: input.fileId,
    actorId: input.actorId,
  });
}

async function usersWhoCanSeeFolder(tenantId: string, folderId: string | null): Promise<string[]> {
  const db = getServiceClient();
  const { data: members, error } = await db
    .from("tenant_users")
    .select("id, roleId, role:roles!inner(permissions)")
    .eq("tenantId", tenantId)
    .eq("isActive", true);
  if (error) {
    log.warn("[notify] could not list tenant members", { tenantId, reason: error.message });
    return [];
  }
  const users = (members ?? []).map((m) => ({
    id: m.id,
    tenantId,
    roleId: m.roleId,
    role: m.role as unknown as { permissions: unknown },
  }));
  if (users.length === 0 || !folderId) return users.map((u) => u.id);

  const first = await getFolderAccessScope(users[0]);
  if (!first.restrictedAny && !first.bypass) return users.map((u) => u.id);

  const allowed: string[] = [];
  if (canViewFolder(first, folderId)) allowed.push(users[0].id);
  for (const user of users.slice(1)) {
    const scope = await getFolderAccessScope(user);
    if (canViewFolder(scope, folderId)) allowed.push(user.id);
  }
  return allowed;
}

export async function notifyApprovalGroupMembers({
  tenantId,
  groupIds,
  title,
  message,
  link,
  refId,
  actorId,
}: {
  tenantId: string;
  groupIds: string[];
  title: string;
  message: string;
  link?: string;
  refId?: string;
  actorId?: string;
}) {
  const db = getServiceClient();

  // Get all unique members across the groups
  const { data: members } = await db
    .from("approval_group_members")
    .select("userId")
    .in("groupId", groupIds);

  const uniqueUserIds = [...new Set((members || []).map((m) => m.userId))];

  if (uniqueUserIds.length > 0) {
    await notify({
      tenantId,
      userIds: uniqueUserIds,
      title,
      message,
      type: "approval",
      link,
      refId,
      actorId,
    });
  }
}

/**
 * Notify everyone in a tenant whose role holds a permission.
 *
 * For news that has no natural recipient among the people involved: something
 * went wrong that only someone who runs the setup can put right. The recipients
 * are found by permission, never by role name, because tenants create their
 * own roles (docs/decisions/system-roles.md).
 *
 * Never throws. Every caller runs this after the thing it reports, so a failed
 * lookup is logged and the notification is lost, which is the lesser harm.
 */
export async function notifyPermissionHolders({
  tenantId,
  permission,
  title,
  message,
  type,
  link,
  refId,
  actorId,
}: {
  tenantId: string;
  permission: string;
  title: string;
  message: string;
  type: NotificationType;
  link?: string;
  refId?: string;
  /** Leave unset to include the person whose action triggered it. */
  actorId?: string;
}) {
  const db = getServiceClient();

  const { data: roles, error: rolesError } = await db
    .from("roles")
    .select("id, permissions")
    .eq("tenantId", tenantId);
  if (rolesError) {
    log.error(`[notify] could not read roles to find ${permission} holders`, rolesError, {
      tenantId,
    });
    return;
  }
  const roleIds = (roles ?? [])
    .filter((role) => hasPermission((role.permissions as string[] | null) ?? [], permission))
    .map((role) => role.id as string);
  if (roleIds.length === 0) return;

  const { data: holders, error: holdersError } = await db
    .from("tenant_users")
    .select("id")
    .eq("tenantId", tenantId)
    .eq("isActive", true)
    .in("roleId", roleIds);
  if (holdersError) {
    log.error(`[notify] could not read ${permission} holders`, holdersError, { tenantId });
    return;
  }
  const userIds = (holders ?? []).map((holder) => holder.id as string);
  if (userIds.length === 0) return;

  await notify({ tenantId, userIds, title, message, type, link, refId, actorId });
}
