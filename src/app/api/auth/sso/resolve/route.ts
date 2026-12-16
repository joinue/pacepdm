import { withPublicRoute } from "@/lib/api-route";
import { emailDomain } from "@/lib/sso-jit";
import { z } from "@/lib/validation";

/**
 * Public (unauthenticated) endpoint — given an email address, answer
 * whether the login page should route the user to SSO and with what
 * domain. The response never reveals tenant identity: we only say
 * "yes, use SSO with domain X" or "no, use password".
 *
 * The `domain` is simply the part after the `@` (lowercased); we only
 * return it when we have a matching `tenant_sso_domains` row. The
 * client then calls `supabase.auth.signInWithSSO({ domain })` which
 * requires Supabase to have its own domain→provider registration — see
 * docs/sso-setup.md.
 *
 * Public because it runs on the login page, before there is a session or
 * a tenant: `withPublicRoute`, whose raw client reads one row by domain.
 */

const ResolveSchema = z.object({
  email: z.string().email(),
});

export const POST = withPublicRoute({ body: ResolveSchema }, async ({ db, body }) => {
  const domain = emailDomain(body.email);
  if (!domain) return { useSso: false };

  const { data: mapping } = await db
    .from("tenant_sso_domains")
    .select("domain, status")
    .eq("domain", domain)
    .eq("status", "active")
    .maybeSingle();

  return mapping ? { useSso: true, domain } : { useSso: false };
});
