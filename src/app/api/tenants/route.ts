import { newWorkspaceSectionSettings } from "@/lib/workspace-sections";
import { conflict, serverError, unauthorized, withPublicRoute } from "@/lib/api-route";
import { DEFAULT_ROLES, DEFAULT_METADATA_FIELDS, getSession } from "@/lib/auth";
import { DEFAULT_PROJECT_STAGES, DEFAULT_PROJECT_TYPE } from "@/lib/projects";
import { logAudit } from "@/lib/audit";
import { log } from "@/lib/log";
import { v4 as uuid } from "uuid";
import { z, nonEmptyString } from "@/lib/validation";
import { TIMEZONE_COOKIE, isTimeZone } from "@/lib/timezone";
import type { NextRequest } from "next/server";

/** The creator's browser zone, from the cookie the sign-up page wrote, if it is a real one. */
function creatorZone(request: NextRequest): { timezone?: string } {
  // Next has already decoded the cookie's value; `isTimeZone` rejects one
  // that was never a zone, so a bad cookie cannot fail workspace creation.
  const zone = request.cookies.get(TIMEZONE_COOKIE)?.value;
  return isTimeZone(zone) ? { timezone: zone } : {};
}

// authUserId / email are derived from the verified session, not the
// request body. Letting the client name them lets a logged-in user
// plant a tenant_users row keyed to *another* user's auth identity.
const CreateTenantSchema = z.object({
  companyName: nonEmptyString,
  fullName: nonEmptyString,
});

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .trim();
}

/**
 * Run one write in the tenant setup sequence, and stop the whole thing if it
 * did not land.
 *
 * Every step below depends on the ones before it — roles are referenced by
 * the Admin user, the lifecycle by its states, the states by the transitions,
 * the group and workflow by the assignment. A discarded failure anywhere in
 * that chain produced a workspace that looked created and was not: a tenant
 * with no Admin cannot be signed into, a lifecycle with no states renders as
 * an empty dropdown, and a missing assignment means the release workflow
 * never fires and files transition unreviewed.
 *
 * The label is what the message names, because "workspace setup failed" with
 * no step is not something anyone can act on.
 */
async function setupStep(
  label: string,
  write: PromiseLike<{ error: { message: string } | null }>
): Promise<void> {
  const { error } = await write;
  if (error) {
    throw serverError(`Workspace setup failed while creating ${label}.`, error);
  }
}

/**
 * Create the caller's workspace, with them as its Admin. Reached from
 * /onboarding straight after sign-up.
 *
 * Public in the wrapper's sense because the caller has no workspace yet, so
 * `withTenant` has nothing to scope to. The session is the authorisation and
 * is checked first; `db` is the service client, which this route needs to
 * write the new tenant's rows.
 */
export const POST = withPublicRoute({ body: CreateTenantSchema }, async ({ body, db, request }) => {
  const user = await getSession();
  if (!user || !user.email) throw unauthorized("Sign in to create a workspace.");

  const { companyName, fullName } = body;
  const authUserId = user.id;
  const email = user.email;

  // One tenant per auth identity. Without this an authenticated user
  // can hit the onboarding endpoint repeatedly and spam tenants — and
  // the second one would silently orphan their tenant_users row from
  // the first since findTenantUser uses .single().
  const { data: existingMembership } = await db
    .from("tenant_users")
    .select("tenantId")
    .eq("authUserId", authUserId)
    .eq("isActive", true)
    .maybeSingle();
  if (existingMembership) throw conflict("You're already a member of a workspace");

  const now = new Date().toISOString();

  // Generate unique slug
  let slug = slugify(companyName);
  const { data: existing } = await db.from("tenants").select("id").eq("slug", slug).single();
  if (existing) {
    slug = `${slug}-${Date.now().toString(36)}`;
  }

  // 1. Create tenant
  const tenantId = uuid();
  const creatorId = uuid();
  const { error: tenantError } = await db.from("tenants").insert({
    id: tenantId,
    name: companyName,
    slug,
    // A new workspace starts with the optional sections (Projects, Updates,
    // Lead Times) switched off; an admin turns on the ones the team wants.
    // Its clock is its creator's browser's, so it never starts without one
    // (docs/plans/timezones.md); an admin can change it in Settings.
    settings: { ...newWorkspaceSectionSettings(), ...creatorZone(request) },
    createdAt: now,
    updatedAt: now,
  });
  if (tenantError) throw tenantError;

  // Everything from here on depends on the tenant row, and every FK to it
  // is ON DELETE CASCADE. So a failure part-way is cleaned up by removing
  // that one row — which matters because this is the signup path: without
  // it the caller is left holding a tenant they cannot sign into, under a
  // slug that stops them retrying.
  try {
    // 2. Create default roles
    const roles: Record<string, string> = {};
    for (const [roleName, roleData] of Object.entries(DEFAULT_ROLES)) {
      const roleId = uuid();
      await setupStep(
        `the ${roleName} role`,
        db.from("roles").insert({
          id: roleId,
          tenantId,
          name: roleName,
          description: roleData.description,
          permissions: roleData.permissions,
          isSystem: true,
          createdAt: now,
          updatedAt: now,
        })
      );
      roles[roleName] = roleId;
    }

    // 3. Create the user as Admin. The creator is signed in already, so
    //    there is no invitation to accept.
    await setupStep(
      "your user account",
      db.from("tenant_users").insert({
        id: creatorId,
        tenantId,
        authUserId,
        email,
        fullName,
        roleId: roles["Admin"],
        isActive: true,
        acceptedAt: now,
        createdAt: now,
        updatedAt: now,
      })
    );

    // 4. Create root folder
    await setupStep(
      "the root folder",
      db.from("folders").insert({
        id: uuid(),
        tenantId,
        name: "Vault",
        parentId: null,
        path: "/",
        createdAt: now,
        updatedAt: now,
      })
    );

    // 5. Create default lifecycle
    const lifecycleId = uuid();
    await setupStep(
      "the default lifecycle",
      db.from("lifecycles").insert({
        id: lifecycleId,
        tenantId,
        name: "Standard",
        isDefault: true,
        createdAt: now,
        updatedAt: now,
      })
    );

    const wipId = uuid();
    const inReviewId = uuid();
    const releasedId = uuid();
    const obsoleteId = uuid();

    await setupStep(
      "the lifecycle states",
      // lint-conventions-allow: child-table-direct-query — an insert into the tenant
      // this request just created, keyed to a parent id made above; nothing is read.
      db.from("lifecycle_states").insert([
        {
          id: wipId,
          lifecycleId,
          name: "WIP",
          color: "#F59E0B",
          isInitial: true,
          isFinal: false,
          sortOrder: 0,
        },
        {
          id: inReviewId,
          lifecycleId,
          name: "In Review",
          color: "#3B82F6",
          isInitial: false,
          isFinal: false,
          sortOrder: 1,
        },
        {
          id: releasedId,
          lifecycleId,
          name: "Released",
          color: "#10B981",
          isInitial: false,
          isFinal: false,
          sortOrder: 2,
        },
        {
          id: obsoleteId,
          lifecycleId,
          name: "Obsolete",
          color: "#EF4444",
          isInitial: false,
          isFinal: true,
          sortOrder: 3,
        },
      ])
    );

    const approveReleaseId = uuid();
    await setupStep(
      "the lifecycle transitions",
      // lint-conventions-allow: child-table-direct-query — an insert into the tenant
      // this request just created, keyed to a parent id made above; nothing is read.
      db.from("lifecycle_transitions").insert([
        {
          id: uuid(),
          lifecycleId,
          fromStateId: wipId,
          toStateId: inReviewId,
          name: "Submit for Review",
          requiresApproval: false,
        },
        {
          id: uuid(),
          lifecycleId,
          fromStateId: inReviewId,
          toStateId: wipId,
          name: "Return to WIP",
          requiresApproval: false,
        },
        {
          id: approveReleaseId,
          lifecycleId,
          fromStateId: inReviewId,
          toStateId: releasedId,
          name: "Approve & Release",
          requiresApproval: true,
          approvalRoles: ["Admin", "Engineer"],
        },
        {
          id: uuid(),
          lifecycleId,
          fromStateId: releasedId,
          toStateId: wipId,
          name: "Revise",
          requiresApproval: false,
        },
        {
          id: uuid(),
          lifecycleId,
          fromStateId: releasedId,
          toStateId: obsoleteId,
          name: "Mark Obsolete",
          requiresApproval: false,
        },
      ])
    );

    // Default approval group, workflow, and assignment so a fresh tenant
    // can release files immediately. The Admin (creator) is the initial
    // sole member of "Approvers"; they can add real reviewers later.
    // Migration 018 backfills the same shape for existing tenants.
    const approversGroupId = uuid();
    await setupStep(
      "the default approval group",
      db.from("approval_groups").insert({
        id: approversGroupId,
        tenantId,
        name: "Approvers",
        description: "Default approval group. Add members in Admin → Approval Groups.",
        createdAt: now,
        updatedAt: now,
      })
    );

    await setupStep(
      "your membership of the Approvers group",
      // lint-conventions-allow: child-table-direct-query — an insert into the tenant
      // this request just created, keyed to a parent id made above; nothing is read.
      db.from("approval_group_members").insert({
        id: uuid(),
        groupId: approversGroupId,
        userId: creatorId,
        createdAt: now,
      })
    );

    const defaultWorkflowId = uuid();
    await setupStep(
      "the default release workflow",
      db.from("approval_workflows").insert({
        id: defaultWorkflowId,
        tenantId,
        name: "Standard Release Approval",
        description: "Default single-step release approval. Edit in Admin → Workflows.",
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
    );

    await setupStep(
      "the release workflow's approval step",
      // lint-conventions-allow: child-table-direct-query — an insert into the tenant
      // this request just created, keyed to a parent id made above; nothing is read.
      db.from("approval_workflow_steps").insert({
        id: uuid(),
        workflowId: defaultWorkflowId,
        groupId: approversGroupId,
        stepOrder: 1,
        approvalMode: "ANY",
        signatureLabel: "Released",
        deadlineHours: null,
        createdAt: now,
      })
    );

    // Without this row `findWorkflowForTrigger` finds nothing and falls
    // through to a direct status update — the file reaches Released with
    // nobody approving it. Losing it silently is finding 2 of
    // docs/plans/functional-audit.md, in a workspace that looked set up.
    await setupStep(
      "the release workflow's assignment",
      db.from("approval_workflow_assignments").insert({
        id: uuid(),
        tenantId,
        workflowId: defaultWorkflowId,
        transitionId: approveReleaseId,
        ecoTrigger: null,
        createdAt: now,
      })
    );

    // ECOs go through Approvals from the first day. Without a workflow on
    // the ECO trigger an ECO is decided by status buttons: one person could
    // click it from Draft to Implemented, and nothing recorded an approval.
    // A workflow of its own, not the release one: that one's signature label
    // would make an ECO sign-off read `Sign off as "Released"`.
    const ecoWorkflowId = uuid();
    await setupStep(
      "the default ECO approval workflow",
      db.from("approval_workflows").insert({
        id: ecoWorkflowId,
        tenantId,
        name: "Standard ECO Approval",
        description:
          "Default single-step ECO approval: any one member of Approvers. Edit in Admin → Workflows.",
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
    );

    await setupStep(
      "the ECO workflow's approval step",
      // lint-conventions-allow: child-table-direct-query — an insert into the tenant
      // this request just created, keyed to a parent id made above; nothing is read.
      db.from("approval_workflow_steps").insert({
        id: uuid(),
        workflowId: ecoWorkflowId,
        groupId: approversGroupId,
        stepOrder: 1,
        approvalMode: "ANY",
        signatureLabel: "Approved",
        deadlineHours: null,
        createdAt: now,
      })
    );

    await setupStep(
      "the ECO workflow's assignment",
      db.from("approval_workflow_assignments").insert({
        id: uuid(),
        tenantId,
        workflowId: ecoWorkflowId,
        transitionId: null,
        ecoTrigger: "SUBMITTED",
        createdAt: now,
      })
    );

    // 6. Create default metadata fields
    for (const field of DEFAULT_METADATA_FIELDS) {
      await setupStep(
        `the "${field.name}" metadata field`,
        db.from("metadata_fields").insert({
          id: uuid(),
          tenantId,
          name: field.name,
          fieldType: field.fieldType,
          options: field.options ?? null,
          unit: field.unit ?? null,
          isRequired: false,
          isSystem: false,
          sortOrder: field.sortOrder,
          appliesTo: [],
          createdAt: now,
          updatedAt: now,
        })
      );
    }

    // 7. The project board's first project type and its stages. A card
    // cannot be created without a stage, and a stage belongs to a type, so
    // a workspace with neither has a board it cannot use. Migrations 066
    // and 068 gave the same to every workspace that existed before them.
    const projectTypeId = uuid();
    await setupStep(
      "the project board's first project type",
      db.from("project_types").insert({
        id: projectTypeId,
        tenantId,
        name: DEFAULT_PROJECT_TYPE.name,
        tone: DEFAULT_PROJECT_TYPE.tone,
        stageApproval: DEFAULT_PROJECT_TYPE.stageApproval,
        sortOrder: 0,
        createdAt: now,
        updatedAt: now,
      })
    );
    await setupStep(
      "the project board's stages",
      db.from("project_stages").insert(
        DEFAULT_PROJECT_STAGES.map((stage) => ({
          id: uuid(),
          tenantId,
          projectTypeId,
          name: stage.name,
          tone: stage.tone,
          sortOrder: stage.sortOrder,
          isDone: stage.isDone,
          createdAt: now,
          updatedAt: now,
        }))
      )
    );
  } catch (setupError) {
    // Undo the half-built workspace. Every tenant-scoped FK cascades from
    // this row, so removing it takes the roles, user, folder, lifecycle and
    // workflow with it — and frees the slug, so the caller can just try
    // again rather than being stuck outside a workspace that half exists.
    const { error: cleanupError } = await db.from("tenants").delete().eq("id", tenantId);
    if (cleanupError) {
      log.error(
        "Workspace setup failed and the partial workspace could not be removed",
        cleanupError,
        {
          tenantId,
          route: "/api/tenants",
        }
      );
    }
    throw setupError;
  }

  // The workspace's first audit row: who founded it, and under what name.
  await logAudit({
    tenantId,
    userId: creatorId,
    action: "tenant.create",
    entityType: "tenant",
    entityId: tenantId,
    details: { name: companyName },
  });

  return { tenantId, slug };
});
