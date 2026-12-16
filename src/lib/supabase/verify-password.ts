import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import { log } from "@/lib/log";

export type PasswordCheck = "correct" | "wrong" | "throttled";

/**
 * Whether `password` is the one `email` signs in with.
 *
 * Supabase has no "is this the password" call, so this signs in. It does so
 * on a client of its own that keeps nothing: the cookie-bound server client
 * would swap the caller's session for the new one, which is the opposite of a
 * check. The session this opens is ended again straight away; nobody ever
 * holds a token for it.
 *
 * "throttled" is Supabase refusing to try, not a verdict on the password.
 * Anything else it cannot answer is thrown, so a caller never reads a broken
 * check as "wrong" or, worse, as "correct".
 */
export async function checkPassword(email: string, password: string): Promise<PasswordCheck> {
  const client = createClient(publicEnv.supabaseUrl, publicEnv.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.status === 429) return "throttled";
    if (error.status === 400) return "wrong";
    throw error;
  }

  const { error: signOutError } = await client.auth.signOut({ scope: "local" });
  if (signOutError) {
    log.warn("[password] the session opened to check a password was not ended", {
      reason: signOutError.message,
    });
  }
  return "correct";
}
