import { withTenant, notFound, forbidden } from "@/lib/api-route";
import { PERMISSIONS, hasPermission } from "@/lib/permissions";
import { z, uuid } from "@/lib/validation";
import { getShareTokenById, listShareTokenAccess } from "@/lib/share-tokens";

// Cap on a single page of activity rows. The recursive resolve+view+download
// triple per visit means a busy link can rack up rows fast; a 100-row cap
// keeps the response payload bounded and the index scan cheap.
const MAX_PAGE = 100;

const ParamsSchema = z.object({ id: uuid });

const QuerySchema = z.object({
  limit: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? 50 : Number(v)))
    .pipe(z.number().int().min(1).max(MAX_PAGE)),
  before: z
    .string()
    .datetime()
    .optional()
    .transform((v) => v ?? null),
});

export const GET = withTenant(
  // No `permission` here: the creator of a link may read its activity
  // without SHARE_CREATE, so the check depends on the row and runs below.
  { params: ParamsSchema, query: QuerySchema },
  async ({ tenantUser, permissions, params, query }) => {
    const token = await getShareTokenById(tenantUser.tenantId, params.id);
    if (!token) throw notFound("Share link not found");

    // Authorize: token creator can always see; otherwise require the same
    // SHARE_CREATE permission that gates revoke. This keeps the permission
    // surface small (no new permission concept) while still preventing
    // random viewers from reading PII (IP/UA) on links they didn't create.
    const isCreator = token.createdById === tenantUser.id;
    if (!isCreator && !hasPermission(permissions, PERMISSIONS.SHARE_CREATE)) {
      throw forbidden();
    }

    const rows = await listShareTokenAccess(tenantUser.tenantId, params.id, {
      limit: query.limit,
      before: query.before,
    });

    // Cursor for the next page: only return one when we filled the page.
    // A short page means we hit the end and there's nothing more to fetch.
    const nextBefore = rows.length === query.limit ? rows[rows.length - 1].createdAt : null;

    return { rows, nextBefore };
  }
);
