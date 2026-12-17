import { errorResponse } from "@/lib/api-route";
import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/db";
import { getApiTenantUser, hasPermission, PERMISSIONS } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { fieldChanges } from "@/lib/audit-changes";
import { z, parseBody, optionalString } from "@/lib/validation";

const UpdateWorkflowSchema = z
  .object({
    name: z.string().trim().min(1).optional(),
    description: optionalString,
    isActive: z.boolean().optional(),
  })
  .refine((v) => v.name !== undefined || v.description !== undefined || v.isActive !== undefined, {
    message: "At least one field is required",
  });

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ workflowId: string }> }
) {
  try {
    const tenantUser = await getApiTenantUser();
    if (!tenantUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const permissions = tenantUser.role.permissions as string[];
    if (!hasPermission(permissions, PERMISSIONS.ADMIN_SETTINGS)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const parsed = await parseBody(request, UpdateWorkflowSchema);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;

    const { workflowId } = await params;
    const db = getServiceClient();

    // What it was, for the audit row's before and after.
    const { data: before } = await db
      .from("approval_workflows")
      .select("name, description, isActive")
      .eq("id", workflowId)
      .eq("tenantId", tenantUser.tenantId)
      .maybeSingle();

    const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    if (body.name !== undefined) updates.name = body.name;
    if (body.description !== undefined) updates.description = body.description;
    if (body.isActive !== undefined) updates.isActive = body.isActive;

    const { data, error } = await db
      .from("approval_workflows")
      .update(updates)
      .eq("id", workflowId)
      .eq("tenantId", tenantUser.tenantId)
      .select()
      .single();

    if (error) {
      if (error.code === "23505")
        return NextResponse.json({ error: "Name already exists" }, { status: 409 });
      throw error;
    }
    if (!data) return NextResponse.json({ error: "Workflow not found" }, { status: 404 });

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "workflow.update",
      entityType: "workflow",
      entityId: workflowId,
      details: {
        name: data.name,
        changes: fieldChanges(before ?? {}, updates, ["name", "description", "isActive"]),
      },
    });

    return NextResponse.json(data);
  } catch (err) {
    return errorResponse(err, "Failed to update workflow");
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ workflowId: string }> }
) {
  try {
    const tenantUser = await getApiTenantUser();
    if (!tenantUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const permissions = tenantUser.role.permissions as string[];
    if (!hasPermission(permissions, PERMISSIONS.ADMIN_SETTINGS)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { workflowId } = await params;
    const db = getServiceClient();

    const { data: workflow } = await db
      .from("approval_workflows")
      .select("id, tenantId, name")
      .eq("id", workflowId)
      .single();
    if (!workflow || workflow.tenantId !== tenantUser.tenantId) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // Pending requests are a hard block — there's a real user waiting
    // on this workflow to resolve right now.
    const { count: pendingCount } = await db
      .from("approval_requests")
      .select("*", { count: "exact", head: true })
      .eq("workflowId", workflowId)
      .eq("status", "PENDING");

    if (pendingCount && pendingCount > 0) {
      return NextResponse.json(
        {
          error: `${pendingCount} pending approval request(s) use this workflow, so it cannot be deleted.`,
        },
        { status: 400 }
      );
    }

    // Historical (non-pending) requests preserve the audit trail. If
    // any exist we soft-delete (deactivate) so the request → workflow
    // linkage stays resolvable forever. Only never-used workflows are
    // removed outright.
    const { count: historyCount } = await db
      .from("approval_requests")
      .select("*", { count: "exact", head: true })
      .eq("workflowId", workflowId);

    if (historyCount && historyCount > 0) {
      // Checked for the same reason the assignment delete below is: an
      // archive that reports success while `isActive` stays true leaves the
      // workflow in every picker it was meant to leave.
      const { error: archiveError } = await db
        .from("approval_workflows")
        .update({ isActive: false, updatedAt: new Date().toISOString() })
        .eq("id", workflowId);
      if (archiveError) {
        return NextResponse.json(
          { error: `Could not archive the workflow: ${archiveError.message}` },
          { status: 409 }
        );
      }

      // Drop the assignments so it's no longer wired to any transition
      // or ECO trigger — archiving means "don't use for new requests".
      // Checked, because an archive that left the assignments in place would
      // report success while the workflow kept firing on every transition.
      const { error: assignmentsError } = await db
        .from("approval_workflow_assignments")
        .delete()
        .eq("workflowId", workflowId);
      if (assignmentsError) {
        return NextResponse.json(
          { error: `Could not clear workflow assignments: ${assignmentsError.message}` },
          { status: 409 }
        );
      }

      await logAudit({
        tenantId: tenantUser.tenantId,
        userId: tenantUser.id,
        action: "workflow.archive",
        entityType: "workflow",
        entityId: workflowId,
        details: { name: workflow.name, historyCount },
      });

      return NextResponse.json({
        success: true,
        archived: true,
        message: `Workflow archived — preserves ${historyCount} historical approval request(s).`,
      });
    }

    const { error: deleteError } = await db
      .from("approval_workflows")
      .delete()
      .eq("id", workflowId)
      .eq("tenantId", tenantUser.tenantId);
    if (deleteError) {
      return NextResponse.json(
        { error: `Could not delete workflow: ${deleteError.message}` },
        { status: 409 }
      );
    }

    await logAudit({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      action: "workflow.delete",
      entityType: "workflow",
      entityId: workflowId,
      details: { name: workflow.name },
    });

    return NextResponse.json({ success: true, archived: false });
  } catch (err) {
    return errorResponse(err, "Failed to delete workflow");
  }
}
