import { NextResponse } from "next/server";
import { notFound, withPlatformAdmin } from "@/lib/api-route";
import { z, uuid } from "@/lib/validation";
import { FEEDBACK_STATUSES } from "@/lib/platform-feedback";

/**
 * Moves a bug report or feature request along (open → triaged → resolved or
 * dismissed). Platform admins only; the report is cross-workspace by nature.
 */
export const PATCH = withPlatformAdmin(
  {
    params: z.object({ feedbackId: uuid }),
    body: z.object({ status: z.enum(FEEDBACK_STATUSES) }),
  },
  async ({ db, params, body }) => {
    const { data, error } = await db
      .from("platform_feedback")
      .update({ status: body.status, updatedAt: new Date().toISOString() })
      .eq("id", params.feedbackId)
      .select("id, status")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound("That report is not there any more.");
    return NextResponse.json(data);
  }
);
