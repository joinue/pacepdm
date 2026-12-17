/**
 * Every environment variable the app reads, in one place.
 *
 * They used to be read where they were needed, 38 times across 19 files,
 * mostly as `process.env.X!`. The `!` tells TypeScript the value is there and
 * tells nobody when it is not: a missing key surfaced as "supabaseKey is
 * required" from deep inside a client library, on whichever request happened
 * to need it first.
 *
 * Two rules follow from how this is used:
 *
 *   - **Values are read when asked for, not when this module loads.** Tests set
 *     variables per case, and `next build` runs without the secrets, so nothing
 *     here may throw at import.
 *   - **A required variable throws, by name, when it is read and missing.** An
 *     optional one returns `undefined`; an empty string counts as missing for
 *     both, because that is what an unset variable in a dashboard becomes.
 *
 * `missingEnv()` lists what is absent without throwing. `src/instrumentation.ts`
 * logs it when a server instance starts, so a bad deploy says what is wrong
 * before the first request finds out.
 *
 * The `NEXT_PUBLIC_*` reads below are written out as literal
 * `process.env.NEXT_PUBLIC_X` expressions on purpose. Next inlines those into
 * the browser bundle by matching that exact text; reading them through a
 * variable name would leave them undefined in the browser.
 *
 * `process.env.NODE_ENV` is the one variable still read directly elsewhere.
 * The bundler replaces it at build time and dead-code elimination depends on
 * seeing it in place.
 *
 * `npm run lint:conventions` enforces all of this (`raw-env`). See
 * `.env.example` for what each variable is for.
 */

import { httpsUnlessLocal } from "./app-url";

function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing environment variable ${name}. See .env.example.`);
  }
  return value;
}

function optional(value: string | undefined): string | undefined {
  return value || undefined;
}

/**
 * An origin variable, never `http` for a real host: a variable typed as
 * `http://app.example.com` once put that on every share link. See app-url.ts.
 */
function origin(value: string | undefined): string | undefined {
  return value ? httpsUnlessLocal(value) : undefined;
}

/** Safe in the browser: these are public by definition. */
export const publicEnv = {
  /** The Supabase project URL. */
  get supabaseUrl(): string {
    return required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);
  },
  /** The anon key. It ships in the JS bundle; RLS is what it is held back by. */
  get supabaseAnonKey(): string {
    return required("NEXT_PUBLIC_SUPABASE_ANON_KEY", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  },
  /** The origin the app is served from. Callers fall back when it is unset. */
  get appUrl(): string | undefined {
    return origin(process.env.NEXT_PUBLIC_APP_URL);
  },
  /** The marketing site, when it is not simply the apex of the app's domain. */
  get marketingUrl(): string | undefined {
    return optional(process.env.NEXT_PUBLIC_MARKETING_URL);
  },
};

/** Server only. None of these is inlined into the browser bundle. */
export const serverEnv = {
  /** Full database access, bypassing RLS. Never hand it to the client. */
  get supabaseServiceRoleKey(): string {
    return required("SUPABASE_SERVICE_ROLE_KEY", process.env.SUPABASE_SERVICE_ROLE_KEY);
  },
  /** Shared secret for /api/cron/*. Without it those routes refuse every call. */
  get cronSecret(): string | undefined {
    return optional(process.env.CRON_SECRET);
  },
  /** Without it no notification email is sent; the app still runs. */
  get resendApiKey(): string | undefined {
    return optional(process.env.RESEND_API_KEY);
  },
  /** The from-address for system email. Needed whenever the Resend key is set. */
  get emailFrom(): string | undefined {
    return optional(process.env.EMAIL_FROM);
  },
  /** Server-side origin for links in email. Falls back to the public one. */
  get appUrl(): string | undefined {
    return origin(process.env.APP_URL);
  },
  /**
   * The people who run PACE itself, by sign-in email, comma-separated. Only
   * they open the platform admin portal (admin.<domain>), which reads across every
   * workspace. Unset, nobody does.
   */
  get operatorEmails(): string[] {
    return (optional(process.env.PACE_OPERATOR_EMAILS) ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean);
  },
};

/**
 * The names of variables that should be set and are not. Never throws.
 *
 * Required: the three Supabase values, without which no signed-in page works.
 * Conditional: `EMAIL_FROM`, once `RESEND_API_KEY` is set, because a key with
 * no from-address sends nothing and says so only in a log.
 *
 * Everything else is optional by design and is not reported.
 */
export function missingEnv(): string[] {
  const missing: string[] = [];
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) missing.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) missing.push("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  if (process.env.RESEND_API_KEY && !process.env.EMAIL_FROM) missing.push("EMAIL_FROM");
  return missing;
}
