import { NextResponse } from "next/server";
import { badRequest, serverError, withPublicRoute } from "@/lib/api-route";
import { resolveHelpRef } from "@/lib/help";
import { HelpSignalSchema } from "@/lib/help/signals";
import { enforceRateLimit } from "@/lib/rate-limit";

// "Was this helpful?" under an article, and a search in the help center that
// found nothing. Public, because most help readers are not signed in, so it
// is rate-limited by IP and accepts only an article that exists. It stores no
// tenant, no person and no IP (migration 087). docs/decisions/help-center.md.

/** A reader answering a few articles and searching a while stays well under
 * this; a script filling the table does not. */
const LIMIT = { capacity: 20, refillPerSec: 0.2 };

export const POST = withPublicRoute(
  { name: "POST /api/help/signals", body: HelpSignalSchema },
  async ({ request, body, db }) => {
    const limited = enforceRateLimit(request, "help-signals", LIMIT);
    if (limited) return limited;

    const row =
      body.kind === "no_results"
        ? { kind: body.kind, searchText: body.searchText }
        : {
            kind: body.kind,
            articleRef: body.articleRef,
            note: body.kind === "not_helpful" && body.note ? body.note : null,
          };
    if (body.kind !== "no_results" && !resolveHelpRef(body.articleRef)) {
      throw badRequest("There is no help article with that name.");
    }

    const { error } = await db.from("help_signals").insert(row);
    if (error) throw serverError("Could not send that. Nothing was saved.", error);
    return new NextResponse(null, { status: 204 });
  }
);
