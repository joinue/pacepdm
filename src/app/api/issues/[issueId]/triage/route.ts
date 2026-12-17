import { withTenant, badRequest, conflict } from "@/lib/api-route";
import { logAudit } from "@/lib/audit";
import { PERMISSIONS } from "@/lib/permissions";
import { ISSUE_CUSTOMER_MAX, issueCustomFieldsOf, issueSeveritiesOf } from "@/lib/issues";
import {
  ISSUE_ABOUT_NAMES,
  ISSUE_COLUMNS,
  aboutFor,
  checkedCustomFields,
  issueAboutFields,
  issueCustomFieldInputs,
  loadIssue,
  takeOn,
  type IssueRow,
} from "@/lib/issue-store";
import { checkedRecordIds } from "@/lib/record-refs-server";
import { issueIsClosed } from "@/lib/status-flows";
import { z, optionalString, uuid } from "@/lib/validation";

/**
 * PATCH /api/issues/[issueId]/triage: the fields beside the report.
 *
 * A manager sets who owns an issue, how severe it is, which customer it came
 * from and which part, file or release it is about. They do not rewrite what
 * the reporter wrote: that is the
 * reporter's, and after acknowledgement nobody's.
 *
 * Naming an owner on an issue nobody has picked up acknowledges it, the same
 * as the status route would.
 */

const ParamsSchema = z.object({ issueId: uuid });

const TriageSchema = z
  .object({
    ownerId: uuid.optional(),
    severity: optionalString,
    customer: optionalString,
    ...issueCustomFieldInputs,
    ...issueAboutFields,
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), "Nothing to change");

export const PATCH = withTenant(
  { permission: PERMISSIONS.ISSUE_MANAGE, params: ParamsSchema, body: TriageSchema },
  async ({ db, tenantUser, params, body }) => {
    let issue: IssueRow = await loadIssue(db, params.issueId);
    if (issueIsClosed(issue.status)) {
      throw conflict("This issue is closed. Reopen it before changing it.");
    }

    const values: Record<string, unknown> = {};
    if (body.severity !== undefined) {
      const severity = body.severity?.trim() || null;
      if (severity && !issueSeveritiesOf(tenantUser.tenant?.settings).includes(severity)) {
        throw badRequest(`"${severity}" is not one of this workspace's severities.`, {
          field: "severity",
        });
      }
      values.severity = severity;
    }
    if (body.customer !== undefined) {
      const customer = body.customer?.trim() || null;
      if (customer && customer.length > ISSUE_CUSTOMER_MAX) {
        throw badRequest(`Keep the customer's name under ${ISSUE_CUSTOMER_MAX} characters.`, {
          field: "customer",
        });
      }
      values.customer = customer;
    }
    Object.assign(values, checkedCustomFields(tenantUser.tenant?.settings, body));
    // What it is about is beside the report too: the reporter rarely knows
    // the part number, and whoever picks the issue up does.
    Object.assign(
      values,
      await checkedRecordIds(db, tenantUser, {
        partId: body.partId,
        fileId: body.fileId,
        releaseId: body.releaseId,
      })
    );

    if (Object.keys(values).length > 0) {
      const { data, error } = await db
        .from("issues")
        .update({ ...values, updatedAt: new Date().toISOString() })
        .eq("id", issue.id)
        .select(ISSUE_COLUMNS)
        .single();
      if (error) throw new Error(`Could not save the issue: ${error.message}`);
      issue = data as IssueRow;

      const fieldNames = new Map<string, string>(
        issueCustomFieldsOf(tenantUser.tenant?.settings).map((field) => [field.key, field.label])
      );
      await logAudit({
        tenantId: tenantUser.tenantId,
        userId: tenantUser.id,
        action: "issue.triage",
        entityType: "issue",
        entityId: issue.id,
        details: {
          number: issue.number,
          title: issue.title,
          // A workspace field by the name it has today ("serial number").
          changed: Object.keys(values).map(
            (key) => ISSUE_ABOUT_NAMES[key] ?? fieldNames.get(key)?.toLowerCase() ?? key
          ),
        },
      });
    }

    // The owner last: it tells people, and should tell them about the issue
    // as it now reads.
    if (body.ownerId !== undefined && body.ownerId !== issue.ownerId) {
      issue = await takeOn(db, tenantUser, issue, body.ownerId);
    }

    return { ...issue, about: (await aboutFor(db, tenantUser, [issue]))(issue) };
  }
);
