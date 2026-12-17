import { v4 as newId } from "uuid";
import { withTenant, badRequest, conflict, forbidden } from "@/lib/api-route";
import { PERMISSIONS, hasPermission } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { notify, sideEffect } from "@/lib/notifications";
import {
  DEFAULT_ISSUE_TAB,
  ISSUES_PAGE_SIZE,
  ISSUE_BODY_MAX,
  ISSUE_CUSTOMER_MAX,
  ISSUE_SEARCH_MAX,
  ISSUE_TITLE_MAX,
  formatIssueNumber,
  issueHref,
  issueCustomFieldsOf,
  issueNumberIn,
  issueSeveritiesOf,
} from "@/lib/issues";
import {
  ISSUE_COLUMNS,
  aboutFor,
  displayOf,
  highestIssueNumber,
  checkedCustomFields,
  issueAboutFields,
  issueCustomFieldInputs,
  issuesAnsweredBy,
  isIssueNumberCollision,
  issueManagers,
  linksOf,
  type IssueRow,
} from "@/lib/issue-store";
import { ISSUE_CLOSED_STATUSES } from "@/lib/status-flows";
import { checkedRecordIds } from "@/lib/record-refs-server";
import { z, ilikeContains, nonEmptyString, optionalString, uuid } from "@/lib/validation";

/**
 * Issues: a problem reported to engineering, and the list of them.
 *
 * Reporting and reading need a session and nothing more. The people this is
 * for hold read-only roles, some of them roles a workspace made itself, so a
 * permission to report would be one more box somebody has to remember to
 * tick before sales can say a customer is unhappy. Acting on an issue is what
 * is gated (`issue.manage`), in the routes under `[issueId]`.
 *
 * An issue changes nothing in the library. It points at the ECO or project
 * that does (docs/plans/issues.md).
 */

const ListQuerySchema = z.object({
  tab: z.enum(["new", "handled", "closed", "reported", "assigned"]).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).optional(),
  /**
   * A search across every issue, whatever its tab: number, title, customer
   * and the issue fields the workspace has named. Overrides `tab`.
   */
  q: z.string().trim().max(ISSUE_SEARCH_MAX).optional(),
  /** The issues this ECO answers, for the ECO's own page. */
  eco: uuid.optional(),
  /** The issues this project answers. Needs `project.view`. */
  project: uuid.optional(),
});

const NewIssueSchema = z.object({
  title: nonEmptyString.max(ISSUE_TITLE_MAX, `Keep the title under ${ISSUE_TITLE_MAX} characters`),
  body: nonEmptyString.max(ISSUE_BODY_MAX, `Keep it under ${ISSUE_BODY_MAX} characters`),
  customer: optionalString,
  severity: optionalString,
  ...issueCustomFieldInputs,
  ...issueAboutFields,
});

const NUMBER_ATTEMPTS = 5;

/**
 * GET /api/issues?tab=&offset=: one tab of the list, fifty at a time.
 *
 * Every tab filters on stored columns, which is what lets `/api/issues/count`
 * count them. "In progress" is not a tab: it is worked out from each issue's
 * linked work, for the rows on this page.
 */
export const GET = withTenant(
  { query: ListQuerySchema },
  async ({ db, tenantUser, permissions, query }) => {
    // The reverse view: what an ECO or a project answers. Served from here
    // and not from `/api/ecos` or `/api/projects`, so that switching Issues
    // off closes it along with everything else under this prefix.
    if (query.eco || query.project) {
      if (query.project && !hasPermission(permissions, PERMISSIONS.PROJECT_VIEW)) {
        throw forbidden("Seeing a project's issues needs access to the project board.");
      }
      const answered = await issuesAnsweredBy(
        db,
        query.eco ? { ecoId: query.eco } : { projectId: query.project as string }
      );
      const [linksOfThese, aboutThese] = await Promise.all([
        linksOf(
          db,
          permissions,
          answered.map((issue) => issue.id)
        ),
        aboutFor(db, tenantUser, answered),
      ]);
      return {
        issues: answered.map((issue) => {
          const linked = linksOfThese.get(issue.id) ?? [];
          return {
            ...issue,
            display: displayOf(issue, linked),
            linkCount: linked.length,
            about: aboutThese(issue),
          };
        }),
        hasMore: false,
      };
    }

    const tab = query.tab ?? DEFAULT_ISSUE_TAB;
    const offset = query.offset ?? 0;

    let list = db.from("issues").select(ISSUE_COLUMNS).is("deletedAt", null);
    if (query.q) {
      // Every tab at once: "has this serial number come up before?" is asked
      // of closed issues as much as open ones. Only named fields are searched:
      // a value in a field with no name is not shown, so it should not match.
      const term = ilikeContains(query.q);
      const columns = [
        "title",
        "customer",
        ...issueCustomFieldsOf(tenantUser.tenant?.settings).map((field) => field.key),
      ];
      const conditions = columns.map((column) => `${column}.ilike.${term}`);
      const number = issueNumberIn(query.q);
      if (number !== null) conditions.push(`number.eq.${number}`);
      list = list.or(conditions.join(",")).order("createdAt", { ascending: false });
    } else if (tab === "new") {
      // Oldest first: the one that has waited longest is the one to pick up.
      list = list.eq("status", "OPEN").order("createdAt", { ascending: true });
    } else if (tab === "handled") {
      list = list.eq("status", "ACKNOWLEDGED").order("updatedAt", { ascending: false });
    } else if (tab === "closed") {
      list = list.in("status", [...ISSUE_CLOSED_STATUSES]).order("closedAt", { ascending: false });
    } else if (tab === "reported") {
      list = list.eq("reporterId", tenantUser.id).order("createdAt", { ascending: false });
    } else {
      list = list
        .eq("ownerId", tenantUser.id)
        .in("status", ["OPEN", "ACKNOWLEDGED"])
        .order("updatedAt", { ascending: false });
    }

    // One past the page, to know whether there is another.
    const { data, error } = await list.order("id").range(offset, offset + ISSUES_PAGE_SIZE);
    if (error) throw new Error(`Could not load the issues: ${error.message}`);
    const fetched = (data ?? []) as unknown as IssueRow[];
    const page = fetched.slice(0, ISSUES_PAGE_SIZE);

    const about = await aboutFor(db, tenantUser, page);
    const links = await linksOf(
      db,
      permissions,
      page.map((issue) => issue.id)
    );

    return {
      issues: page.map((issue) => {
        const linked = links.get(issue.id) ?? [];
        return {
          ...issue,
          display: displayOf(issue, linked),
          linkCount: linked.length,
          about: about(issue),
        };
      }),
      hasMore: fetched.length > ISSUES_PAGE_SIZE,
    };
  }
);

/**
 * POST /api/issues: report one. Numbered ISS-0001 upward per workspace, and
 * everyone who can manage issues is told, so the first step does not depend
 * on someone remembering to look at a list.
 *
 * Accepts an `idempotency-key` header: a retried report returns the issue
 * the first attempt made. `src/app/api/ecos/route.ts` is the reference for
 * numbering and idempotency together.
 */
export const POST = withTenant(
  { body: NewIssueSchema },
  async ({ db, tenantUser, body, request }) => {
    const customer = body.customer?.trim() || null;
    if (customer && customer.length > ISSUE_CUSTOMER_MAX) {
      throw badRequest(`Keep the customer's name under ${ISSUE_CUSTOMER_MAX} characters.`, {
        field: "customer",
      });
    }
    const severity = body.severity?.trim() || null;
    if (severity && !issueSeveritiesOf(tenantUser.tenant?.settings).includes(severity)) {
      throw badRequest(`"${severity}" is not one of this workspace's severities.`, {
        field: "severity",
      });
    }

    const customFields = checkedCustomFields(tenantUser.tenant?.settings, body);

    // What it is about, checked before anything is written: an id from another
    // workspace, or a file the reporter cannot open, is refused here.
    const about = await checkedRecordIds(db, tenantUser, {
      partId: body.partId,
      fileId: body.fileId,
      releaseId: body.releaseId,
    });

    const idempotencyKey = request.headers.get("idempotency-key") || null;
    const existingForKey = async (): Promise<IssueRow | null> => {
      if (!idempotencyKey) return null;
      // Not filtered by deletedAt: the index is unique across withdrawn rows
      // too, so skipping them would turn a retry into an insert that can only
      // fail.
      const { data } = await db
        .from("issues")
        .select(ISSUE_COLUMNS)
        .eq("clientRequestKey", idempotencyKey)
        .maybeSingle();
      return (data as IssueRow | null) ?? null;
    };
    const shaped = async (issue: IssueRow) => ({
      ...issue,
      display: displayOf(issue),
      linkCount: 0,
      about: (await aboutFor(db, tenantUser, [issue]))(issue),
    });

    const replay = await existingForKey();
    if (replay) return shaped(replay);

    const now = new Date().toISOString();
    let number = (await highestIssueNumber(db)) + 1;
    let issue: IssueRow | null = null;

    for (let attempt = 1; ; attempt++) {
      const { data, error } = await db
        .from("issues")
        .insert({
          id: newId(),
          number,
          title: body.title,
          body: body.body,
          status: "OPEN",
          customer,
          severity,
          ...customFields,
          ...about,
          reporterId: tenantUser.id,
          clientRequestKey: idempotencyKey,
          createdAt: now,
          updatedAt: now,
        })
        .select(ISSUE_COLUMNS)
        .single();

      if (!error) {
        issue = data as IssueRow;
        break;
      }

      // Two reports read the same highest number and both took the next one.
      // The loser moves past whatever is there now and tries again.
      if (isIssueNumberCollision(error)) {
        if (attempt >= NUMBER_ATTEMPTS) {
          throw conflict("Could not give the issue a number. Please try again.");
        }
        number = Math.max(number, await highestIssueNumber(db)) + 1;
        continue;
      }

      // Another request with the same idempotency key landed first.
      if (error.code === "23505" && idempotencyKey) {
        const raced = await existingForKey();
        if (raced) return shaped(raced);
      }
      throw new Error(`Could not report the issue: ${error.message}`);
    }

    const label = formatIssueNumber(issue.number);
    const managers = await issueManagers(db);

    // An issue nobody is told about is a list people are expected to remember
    // to visit. notify() leaves out the reporter and anyone deactivated.
    await sideEffect(
      notify({
        tenantId: tenantUser.tenantId,
        userIds: managers.map((person) => person.id),
        title: `New issue ${label}: ${issue.title.slice(0, 80)}`,
        message: `${tenantUser.fullName ?? "Someone"} reported an issue${
          customer ? ` from ${customer}` : ""
        }. Nobody has picked it up yet.`,
        type: "issue",
        link: issueHref(issue.id),
        refId: issue.id,
        actorId: tenantUser.id,
      }),
      `notify issue managers about ${label}`
    );

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "issue.report",
      entityType: "issue",
      entityId: issue.id,
      details: {
        number: issue.number,
        title: issue.title,
        ...(customer ? { customer } : {}),
        told: managers.length,
      },
    });

    return shaped(issue);
  }
);
