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
import { reportError } from "@/lib/log";

export function register() {
  // Nothing to start yet. When an error tracker is chosen
  // (docs/plans/production-readiness.md, item 3), initialise it here and pass
  // its capture function to `setErrorReporter` from "@/lib/log".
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
