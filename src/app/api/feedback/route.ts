import { v4 as newId } from "uuid";
import { NextResponse } from "next/server";
import { withTenant } from "@/lib/api-route";
import { z } from "@/lib/validation";
import { FEEDBACK_BODY_MAX, FEEDBACK_KINDS, FEEDBACK_TITLE_MAX } from "@/lib/platform-feedback";

const FeedbackSchema = z.object({
  kind: z.enum(FEEDBACK_KINDS),
  title: z.string().trim().min(1, "Say what it is in a line").max(FEEDBACK_TITLE_MAX),
  body: z.string().trim().min(1, "Add a few words of detail").max(FEEDBACK_BODY_MAX),
  pageUrl: z.string().max(2000).optional(),
});

/**
 * A bug report or feature request from the account menu, sent to the people
 * who run PACE (the platform admin portal), not to the workspace. Any
 * signed-in user may send one; no permission is needed to tell us something
 * is broken. Not audit-logged: it changes nothing a workspace can see.
 */
export const POST = withTenant({ body: FeedbackSchema }, async ({ db, tenantUser, body }) => {
  const id = newId();
  const { error } = await db.from("platform_feedback").insert({
    id,
    reporterId: tenantUser.id,
    reporterName: tenantUser.fullName,
    reporterEmail: tenantUser.email,
    kind: body.kind,
    title: body.title,
    body: body.body,
    pageUrl: body.pageUrl || null,
  });
  if (error) throw error;
  // The id is what a bug report's screenshots are then sent to.
  return NextResponse.json({ id }, { status: 201 });
});
