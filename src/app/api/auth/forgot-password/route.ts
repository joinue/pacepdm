import { requestOrigin } from "@/lib/app-url";
import { publicEnv } from "@/lib/env";
import { createClient } from "@supabase/supabase-js";
import { ApiFailure, serverError, withPublicRoute } from "@/lib/api-route";
import { z } from "@/lib/validation";

const Schema = z.object({
  email: z.string().trim().toLowerCase().email("Must be a valid email"),
});

/**
 * Email a password reset link. Public: the person cannot sign in.
 *
 * Answers the same whether or not an account uses the address, as Supabase
 * does, so the form cannot be used to find out who has an account. The page
 * says "if an account uses this address" for the same reason.
 */
export const POST = withPublicRoute({ body: Schema }, async ({ request, body }) => {
  // Plain client (no SSR cookies) so no PKCE code_verifier is stashed.
  // The resulting recovery email uses a non-PKCE token_hash, which means
  // the user can open the email on a different device than the one they
  // requested the reset from.
  const supabase = createClient(publicEnv.supabaseUrl, publicEnv.supabaseAnonKey, {
    auth: { autoRefreshToken: false, persistSession: false, flowType: "implicit" },
  });

  const origin = requestOrigin(request);
  const { error } = await supabase.auth.resetPasswordForEmail(body.email, {
    redirectTo: `${origin}/auth/confirm?next=/reset-password`,
  });

  if (error) {
    if (error.status === 429 || /rate.?limit|too.?many/i.test(`${error.code} ${error.message}`)) {
      throw new ApiFailure(
        "Too many reset requests. Wait a few minutes, or use the link in the email we already sent.",
        429
      );
    }
    throw serverError("We could not send the reset email. Try again in a minute.", error);
  }

  return { ok: true };
});
