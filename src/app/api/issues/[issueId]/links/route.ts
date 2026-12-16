import { withTenant, notFound } from "@/lib/api-route";
import { logAudit } from "@/lib/audit";
import { PERMISSIONS } from "@/lib/permissions";
import { displayOf, linkWorkToIssue, linksOf, loadIssue } from "@/lib/issue-store";
import { z, uuid } from "@/lib/validation";

/**
 * The work that answers an issue: an ECO, a project, or several of each.
 *
 * An issue never changes anything in the library itself. It points at the
 * record that does, which is what keeps it from becoming a second change
 * record beside the ECO. One project often answers several complaints, and
 * one complaint can go from a project that investigates to an ECO that
 * changes the part, so a link is a row and not a column.
 *
 * Linking never closes the issue, and neither does the work finishing: the
 * reporter's question is whether their problem is solved, and only a person
 * can say that.
 */

const ParamsSchema = z.object({ issueId: uuid });

const LinkSchema = z
  .object({ ecoId: uuid.optional(), projectId: uuid.optional() })
  .refine(
    (value) => Number(!!value.ecoId) + Number(!!value.projectId) === 1,
    "Link one ECO or one project"
  );

const UnlinkSchema = z.object({ linkId: uuid });

export const POST = withTenant(
  { permission: PERMISSIONS.ISSUE_MANAGE, params: ParamsSchema, body: LinkSchema },
  async ({ db, tenantUser, permissions, params, body }) => {
    const { issue } = await linkWorkToIssue(
      db,
      tenantUser,
      permissions,
      params.issueId,
      body.ecoId ? { ecoId: body.ecoId } : { projectId: body.projectId as string }
    );

    const links = (await linksOf(db, permissions, [issue.id])).get(issue.id) ?? [];
    return { ...issue, display: displayOf(issue, links), links };
  }
);

export const DELETE = withTenant(
  { permission: PERMISSIONS.ISSUE_MANAGE, params: ParamsSchema, body: UnlinkSchema },
  async ({ db, tenantUser, permissions, params, body }) => {
    const issue = await loadIssue(db, params.issueId);

    const { data: link } = await db
      .from("issue_links")
      .select("id, ecoId, projectId")
      .eq("id", body.linkId)
      .eq("issueId", issue.id)
      .maybeSingle();
    if (!link) throw notFound("That link is no longer on this issue");

    const { error } = await db.from("issue_links").delete().eq("id", link.id);
    if (error) throw new Error(`Could not remove the link: ${error.message}`);

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "issue.unlink",
      entityType: "issue",
      entityId: issue.id,
      details: {
        number: issue.number,
        title: issue.title,
        ...(link.ecoId ? { ecoId: link.ecoId } : { projectId: link.projectId }),
      },
    });

    const links = (await linksOf(db, permissions, [issue.id])).get(issue.id) ?? [];
    return { ...issue, display: displayOf(issue, links), links };
  }
);
