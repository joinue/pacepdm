/**
 * Next.js instrumentation: `register` runs once when a server instance starts,
 * and `onRequestError` is told about the errors the framework itself catches.
 *
 * What reaches `onRequestError`, and what does not:
 *
 *   - It DOES see errors thrown while rendering a server component or layout,
 *     and from any route handler that lets an error escape.
 *   - It does NOT see errors from routes wrapped in `withTenant`,
 *     `withPublicRoute` or `withCron`. Those wrappers catch everything and
 *     return a response, so the framework never knows. They report through
 *     `log.error` in `handleError` (src/lib/api-route.ts) instead.
 *
 * Both paths end in src/lib/log.ts, which is where an error tracker plugs in.
 *
 * See node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/instrumentation.md
 */

import type { Instrumentation } from "next";
import { missingEnv } from "@/lib/env";
import { log, reportError } from "@/lib/log";

export function register() {
  // Say what is missing before the first request finds out. Logged, not
  // thrown: a throw here fails every route, including the login and marketing
  // pages that need none of it, and each variable already fails by name where
  // it is actually read (src/lib/env.ts).
  const missing = missingEnv();
  if (missing.length > 0) {
    log.error(
      `Missing environment variable(s): ${missing.join(", ")}. ` +
        `Whatever needs them will fail when it is first used. See .env.example.`
    );
  }

  // No error tracker, by decision (2026-12-15): the host's logs are the
  // record, and docs/ENGINEERING.md says how to read them. If one is added,
  // initialise it here and pass its capture function to `setErrorReporter`
  // from "@/lib/log".
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  // Awaited, so a reporter that makes a network call is not cut off when the
  // function is frozen after the response.
  await reportError("request failed", error, {
    route: `${request.method} ${request.path}`,
    routePath: context.routePath,
    routeType: context.routeType,
  });
};
