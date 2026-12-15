import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { publicEnv, serverEnv } from "@/lib/env";

let client: SupabaseClient | null = null;

/**
 * The server-side Supabase client, authenticated with the service-role key.
 * It bypasses RLS and has full access to every tenant's rows: only use it on
 * the server, and in a route handler reach for the tenant-scoped `db` that
 * `withTenant` hands you instead (src/lib/tenant-db.ts).
 *
 * One client per server instance, created on first use.
 *
 * It used to build a new client on every call, and there are about 140 call
 * sites, several of them hit on a single request. That was not just waste.
 * Outside a browser, supabase-js starts a token-refresh timer for every client
 * it creates, ticking every 30 seconds for as long as the process lives. A
 * warm instance kept one more of those, and the client it belongs to, for
 * every call it had ever served. `autoRefreshToken: false` stops the timer;
 * creating the client once stops the pile.
 *
 * Sharing one client across requests is safe because it carries no per-user
 * state: there is no session to persist or refresh, only the service key.
 */
export function getServiceClient(): SupabaseClient {
  if (!client) {
    client = createClient(publicEnv.supabaseUrl, serverEnv.supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return client;
}
