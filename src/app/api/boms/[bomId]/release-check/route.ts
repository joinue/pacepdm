import { withTenant, notFound } from "@/lib/api-route";
import { describeUnreleasedLines, unreleasedBomLines } from "@/lib/bom-release-check";
import { z, uuid } from "@/lib/validation";

const ParamsSchema = z.object({ bomId: uuid });

/**
 * GET /api/boms/[bomId]/release-check: what the person releasing this BOM is
 * shown first. The lines that are not released, each with why, and the same
 * thing as one sentence. Reads only; releasing is the PUT on the BOM, which
 * runs the check again and refuses unless the lines were acknowledged.
 */
export const GET = withTenant({ params: ParamsSchema }, async ({ db, params }) => {
  const { data: bom } = await db
    .from("boms")
    .select("id")
    .eq("id", params.bomId)
    .is("deletedAt", null)
    .maybeSingle();
  if (!bom) throw notFound("BOM not found");

  const unreleased = await unreleasedBomLines(db, params.bomId);
  return { unreleased, summary: describeUnreleasedLines(unreleased) };
});
