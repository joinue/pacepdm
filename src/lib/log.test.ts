import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { log, reportError, setErrorReporter } from "./log";

let errorSpy: ReturnType<typeof vi.spyOn>;
let warnSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  setErrorReporter(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("log.error outside production", () => {
  it("writes a readable line with the error and the context", () => {
    const boom = new Error("boom");
    log.error("could not save", boom, { tenantId: "t-1", route: "POST /api/boms" });
    expect(errorSpy).toHaveBeenCalledWith("could not save", boom, {
      tenantId: "t-1",
      route: "POST /api/boms",
    });
  });

  it("leaves out an empty context and a missing error", () => {
    log.error("nothing else known");
    expect(errorSpy).toHaveBeenCalledWith("nothing else known");
  });
});

describe("log.error in production", () => {
  beforeEach(() => vi.stubEnv("NODE_ENV", "production"));

  function line(): Record<string, unknown> {
    return JSON.parse(errorSpy.mock.calls[0][0] as string);
  }

  it("writes one JSON object, so log search can filter on its fields", () => {
    log.error("could not save", new Error("boom"), { tenantId: "t-1", route: "POST /api/boms" });
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(line()).toMatchObject({
      level: "error",
      message: "could not save",
      tenantId: "t-1",
      route: "POST /api/boms",
      error: { name: "Error", message: "boom" },
    });
  });

  /** Supabase returns `{ message, code }`, not an Error. */
  it("keeps the code of an error that is a plain object", () => {
    log.error("insert failed", { message: "duplicate key", code: "23505" });
    expect(line().error).toMatchObject({ message: "duplicate key", code: "23505" });
  });

  it("keeps the digest React leaves on a server-render error", () => {
    log.error("render failed", Object.assign(new Error("hidden"), { digest: "abc123" }));
    expect(line().error).toMatchObject({ digest: "abc123" });
  });

  it("still writes a line when the context cannot be serialised", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => log.error("odd context", undefined, { circular })).not.toThrow();
    expect(line()).toMatchObject({ message: "odd context" });
  });
});

describe("the error reporter", () => {
  it("receives every error with its context", async () => {
    const reporter = vi.fn();
    setErrorReporter(reporter);
    const boom = new Error("boom");

    await reportError("could not save", boom, { tenantId: "t-1" });

    expect(reporter).toHaveBeenCalledWith({
      message: "could not save",
      error: boom,
      context: { tenantId: "t-1" },
    });
  });

  it("is not called for a warning", () => {
    const reporter = vi.fn();
    setErrorReporter(reporter);
    log.warn("took the fallback", { tenantId: "t-1" });
    expect(reporter).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith("took the fallback", { tenantId: "t-1" });
  });

  it("cannot break the caller by failing", async () => {
    setErrorReporter(() => {
      throw new Error("tracker is down");
    });
    await expect(reportError("could not save", new Error("boom"))).resolves.toBeUndefined();
    // The original failure is still logged, and so is the reporter's.
    expect(errorSpy).toHaveBeenCalledTimes(2);
  });

  it("is waited for by reportError, so a report is not lost after the response", async () => {
    let delivered = false;
    setErrorReporter(async () => {
      await Promise.resolve();
      delivered = true;
    });
    await reportError("could not save");
    expect(delivered).toBe(true);
  });
});
