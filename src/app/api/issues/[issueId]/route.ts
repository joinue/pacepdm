import { withTenant, badRequest, conflict, forbidden } from "@/lib/api-route";
import { logAudit } from "@/lib/audit";
import { selectAll } from "@/lib/paged-query";
import {
  ISSUE_BODY_MAX,
  ISSUE_CUSTOMER_MAX,
  ISSUE_TITLE_MAX,
  issueSeveritiesOf,
  namedIssueFields,
} from "@/lib/issues";
import {
  ISSUE_COLUMNS,
  ISSUE_ABOUT_NAMES,
  ISSUE_COMMENT_COLUMNS,
  ISSUE_FILE_COLUMNS,
  aboutFor,
  displayOf,
  checkedCustomFields,
  issueAboutFields,
  issueCustomFieldInputs,
  linksOf,
  loadIssue,
  type IssueRow,
} from "@/lib/issue-store";
import { checkedRecordIds } from "@/lib/record-refs-server";
import { z, nonEmptyString, optionalString, uuid } from "@/lib/validation";

/**
 * One issue: reading it, and the reporter's own changes to it.
 *
 * Reading needs a session and nothing more. Editing and withdrawing belong
 * to the reporter, and only until someone acknowledges the issue: after
 * that its words stand, because people will argue from them, and more
 * detail goes in a reply. A manager's changes (owner, severity, customer,
 * status) are in the routes beside this one.
 */

const ParamsSchema = z.object({ issueId: uuid });

const EditSchema = z
  .object({
    title: nonEmptyString
      .max(ISSUE_TITLE_MAX, `Keep the title under ${ISSUE_TITLE_MAX} characters`)
      .optional(),
    body: nonEmptyString
      .max(ISSUE_BODY_MAX, `Keep it under ${ISSUE_BODY_MAX} characters`)
      .optional(),
    customer: optionalString,
    severity: optionalString,
    ...issueCustomFieldInputs,
    ...issueAboutFields,
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), "Nothing to change");

/** GET /api/issues/[issueId]: the issue, its linked work, its thread and its files. */
export const GET = withTenant(
  { params: ParamsSchema },
  async ({ db, tenantUser, permissions, params }) => {
    const issue = await loadIssue(db, params.issueId);

    const [links, about, comments, attachments] = await Promise.all([
      linksOf(db, permissions, [issue.id]),
      aboutFor(db, tenantUser, [issue]),
      selectAll<Record<string, unknown>>((from, to) =>
        db
          .from("issue_comments")
          .select(ISSUE_COMMENT_COLUMNS)
          .eq("issueId", issue.id)
          .is("deletedAt", null)
          .order("createdAt")
          .order("id")
          .range(from, to)
      ),
      selectAll<Record<string, unknown>>((from, to) =>
        db
          .from("issue_files")
          .select(ISSUE_FILE_COLUMNS)
          .eq("issueId", issue.id)
          .order("createdAt")
          .order("id")
          .range(from, to)
      ),
    ]);
    const linked = links.get(issue.id) ?? [];

    return {
      ...issue,
      display: displayOf(issue, linked),
      about: about(issue),
      // Named for an ECO or project started from this issue to carry.
      fields: namedIssueFields(tenantUser.tenant?.settings, issue),
      links: linked,
      comments,
      attachments,
    };
  }
);

/** What only the reporter may do, and only while nobody has taken the issue on. */
function assertStillTheirs(
  issue: { reporterId: string | null; status: string },
  userId: string,
  verb: "edit" | "withdraw"
) {
  if (issue.reporterId !== userId) {
    throw forbidden(`Only the person who reported an issue can ${verb} it.`);
  }
  if (issue.status !== "OPEN") {
    throw conflict(
      verb === "edit"
        ? "This issue has been picked up, so its words stand. Add a reply to say more."
        : "This issue has been picked up, so it cannot be withdrawn. Add a reply to say it no longer matters."
    );
  }
}

export const PATCH = withTenant(
  { params: ParamsSchema, body: EditSchema },
  async ({ db, tenantUser, params, body }) => {
    const issue = await loadIssue(db, params.issueId);
    assertStillTheirs(issue, tenantUser.id, "edit");

    const values: Record<string, unknown> = {};
    if (body.title !== undefined) values.title = body.title;
    if (body.body !== undefined) values.body = body.body;
    if (body.customer !== undefined) {
      const customer = body.customer?.trim() || null;
      if (customer && customer.length > ISSUE_CUSTOMER_MAX) {
        throw badRequest(`Keep the customer's name under ${ISSUE_CUSTOMER_MAX} characters.`, {
          field: "customer",
        });
      }
      values.customer = customer;
    }
    if (body.severity !== undefined) {
      const severity = body.severity?.trim() || null;
      if (severity && !issueSeveritiesOf(tenantUser.tenant?.settings).includes(severity)) {
        throw badRequest(`"${severity}" is not one of this workspace's severities.`, {
          field: "severity",
        });
      }
      values.severity = severity;
    }
    Object.assign(values, checkedCustomFields(tenantUser.tenant?.settings, body));
    Object.assign(
      values,
      await checkedRecordIds(db, tenantUser, {
        partId: body.partId,
        fileId: body.fileId,
        releaseId: body.releaseId,
      })
    );

    const now = new Date().toISOString();
    const { data: updated, error } = await db
      .from("issues")
      .update({ ...values, editedAt: now, updatedAt: now })
      .eq("id", issue.id)
      .select(ISSUE_COLUMNS)
      .single();
    if (error) throw new Error(`Could not save the issue: ${error.message}`);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "issue.edit",
      entityType: "issue",
      entityId: issue.id,
      details: {
        number: issue.number,
        title: issue.title,
        changed: Object.keys(values).map((key) => ISSUE_ABOUT_NAMES[key] ?? key),
      },
    });

    const saved = updated as IssueRow;
    return { ...saved, about: (await aboutFor(db, tenantUser, [saved]))(saved) };
  }
);

/**
 * DELETE /api/issues/[issueId]: withdraw it. The row stays, with its number,
 * and nobody is shown it any more.
 */
export const DELETE = withTenant({ params: ParamsSchema }, async ({ db, tenantUser, params }) => {
  const issue = await loadIssue(db, params.issueId);
  assertStillTheirs(issue, tenantUser.id, "withdraw");

  const now = new Date().toISOString();
  const { error } = await db
    .from("issues")
    .update({ deletedAt: now, updatedAt: now })
    .eq("id", issue.id);
  if (error) throw new Error(`Could not withdraw the issue: ${error.message}`);

  await logAudit({
    tenantId: tenantUser.tenantId,
    userId: tenantUser.id,
    action: "issue.withdraw",
    entityType: "issue",
    entityId: issue.id,
    details: { number: issue.number, title: issue.title },
  });

  return { success: true };
});
