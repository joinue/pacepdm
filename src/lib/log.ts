/**
 * The one place code reports a failure.
 *
 * Until this existed, a production failure was a `console.error` line in a
 * function log: no tenant, no user, no route, a different shape at each of
 * 150 call sites, and no way to send it anywhere a person would see it. The
 * route wrapper, `sideEffect`, the audit writer and the approval engine all
 * ended that way, and those are exactly the places built to keep going after
 * something has gone wrong.
 *
 * `log.error` does two things:
 *
 *   1. Writes one line. In production it is a single JSON object, so the
 *      platform's log search can filter on `tenantId`, `route` or `level`.
 *      Everywhere else it is a readable line.
 *   2. Hands the error to a reporter, if one has been registered. None is.
 *      The decision (2026-12-15) is to rely on the host's own logs for now,
 *      so the line from step 1 is what gets read; docs/ENGINEERING.md says
 *      how. If an error tracker is added later, `setErrorReporter` in
 *      `src/instrumentation.ts` is the one call to make.
 *
 * It never throws. Everything that calls it is already handling a failure,
 * and a logger that can fail turns one problem into two.
 *
 * No Node imports, so it loads in the browser and in any server runtime.
 *
 * New server code uses this, never bare `console.*`; `npm run
 * lint:conventions` enforces it (`raw-console`).
 */

export interface LogContext {
  tenantId?: string;
  userId?: string;
  /** Where it happened: "POST /api/boms", or the function doing the work. */
  route?: string;
  [key: string]: unknown;
}

export interface ReportedError {
  message: string;
  error: unknown;
  context: LogContext;
}

export type ErrorReporter = (event: ReportedError) => void | Promise<void>;

let reporter: ErrorReporter | null = null;

/**
 * Send every `log.error` to an error tracker as well as the log. Pass null to
 * stop. A reporter that does network I/O should not rely on running after the
 * response: use `reportError`, which can be awaited, where that matters.
 */
export function setErrorReporter(next: ErrorReporter | null): void {
  reporter = next;
}

/** An error as plain data, whatever was actually thrown. */
function describe(error: unknown): Record<string, unknown> | undefined {
  if (error === undefined || error === null) return undefined;
  if (error instanceof Error) {
    const described: Record<string, unknown> = {
      name: error.name,
      message: error.message,
      stack: error.stack,
    };
    // React replaces a server-render error with one carrying only a digest.
    if ("digest" in error) described.digest = String(error.digest);
    return described;
  }
  // Supabase and PostgREST return errors as plain objects, not Error instances.
  if (typeof error === "object") {
    const { message, code, details, hint } = error as Record<string, unknown>;
    if (message !== undefined) return { message: String(message), code, details, hint };
  }
  return { message: String(error) };
}

/** JSON that cannot throw: a circular context still produces a line. */
function toJson(value: Record<string, unknown>): string {
  try {
    return JSON.stringify(value);
  } catch {
    return JSON.stringify({
      level: value.level,
      message: value.message,
      note: "context could not be serialised",
    });
  }
}

function write(level: "error" | "warn", message: string, error: unknown, context: LogContext) {
  const sink = level === "error" ? console.error : console.warn;
  if (process.env.NODE_ENV === "production") {
    sink(toJson({ level, message, ...context, error: describe(error) }));
    return;
  }
  const rest: unknown[] = [];
  if (error !== undefined) rest.push(error);
  if (Object.keys(context).length > 0) rest.push(context);
  sink(message, ...rest);
}

/**
 * Log an error and wait for the reporter to take it. For the few places that
 * must not lose the report when the function is frozen after responding,
 * such as `onRequestError`. Everywhere else, `log.error` is enough.
 */
export async function reportError(
  message: string,
  error?: unknown,
  context: LogContext = {}
): Promise<void> {
  write("error", message, error, context);
  if (!reporter) return;
  try {
    await reporter({ message, error, context });
  } catch (reporterError) {
    console.error("[log] the error reporter itself failed:", reporterError);
  }
}

export const log = {
  /**
   * Something failed. Pass the error as thrown or returned, and whatever is
   * known about where: tenant, user, route, the id of the thing being worked
   * on.
   */
  error(message: string, error?: unknown, context: LogContext = {}): void {
    void reportError(message, error, context);
  },

  /** Something is off but was handled: a fallback was taken, a step skipped. */
  warn(message: string, context: LogContext = {}): void {
    write("warn", message, undefined, context);
  },
};
