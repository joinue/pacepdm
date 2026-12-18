import { conflict, withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { v4 as uuid } from "uuid";
import { logAudit } from "@/lib/audit";
import { z, nonEmptyString, optionalString } from "@/lib/validation";

const CreateWorkflowSchema = z.object({
  name: nonEmptyString,
  description: optionalString,
});

/**
 * GET /api/workflows: the tenant's approval workflows, each with its steps (in
 * step order, with the group's name) and its assignments.
 *
 * Read is gated the same as write. The workflow builder is the only consumer,
 * and it already requires ADMIN_SETTINGS to change anything; leaving the read
 * open let any authenticated user enumerate the tenant's approval structure —
 * who signs what, at which step.
 */
export const GET = withTenant({ permission: PERMISSIONS.ADMIN_SETTINGS }, async ({ db }) => {
  // Workflows, their steps and their assignments are tenant configuration,
  // bounded by construction (docs/decisions/postgrest-row-cap.md).
  const { data: workflows, error } = await db
    .from("approval_workflows")
    .select(
      "*, steps:approval_workflow_steps(*, group:approval_groups!approval_workflow_steps_groupId_fkey(id, name)), assignments:approval_workflow_assignments(*)"
    )
    .order("name");
  if (error) throw error;

  return ((workflows ?? []) as Array<{ steps?: { stepOrder: number }[] | null }>).map((w) => ({
    ...w,
    steps: [...(w.steps ?? [])].sort((a, b) => a.stepOrder - b.stepOrder),
  }));
});

/** POST /api/workflows: create an empty, active workflow. */
export const POST = withTenant(
  { permission: PERMISSIONS.ADMIN_SETTINGS, body: CreateWorkflowSchema },
  async ({ db, tenantUser, body }) => {
    const { name, description } = body;
    const now = new Date().toISOString();

    const { data: workflow, error } = await db
      .from("approval_workflows")
      .insert({
        id: uuid(),
        name,
        description: description ?? null,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
      .select()
      .single();

    if (error) {
      if (error.code === "23505") throw conflict("A workflow with this name already exists");
      throw error;
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "workflow.create",
      entityType: "workflow",
      entityId: workflow.id,
      details: { name },
    });

    return workflow;
  }
);
