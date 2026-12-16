import { describe, it, expect } from "vitest";
import { firstReleaseKeepsRevision } from "./eco-capabilities";

/**
 * Migrations are pasted by hand, so the app can be ahead of the database. It
 * asks what the installed implement_eco can do before relying on it.
 */
describe("firstReleaseKeepsRevision", () => {
  const db = (answer: unknown) => ({ rpc: () => answer }) as never;

  it("is true once the database says so (migration 081)", async () => {
    expect(
      await firstReleaseKeepsRevision(
        db(Promise.resolve({ data: { firstReleaseKeepsRevision: true }, error: null }))
      )
    ).toBe(true);
  });

  it("is false while the function is not there yet", async () => {
    expect(
      await firstReleaseKeepsRevision(
        db(Promise.resolve({ data: null, error: { code: "PGRST202", message: "not found" } }))
      )
    ).toBe(false);
  });

  it("is false for any other answer, or none: the stricter rule is the safe side", async () => {
    expect(await firstReleaseKeepsRevision(db(Promise.resolve({ data: {}, error: null })))).toBe(
      false
    );
    expect(await firstReleaseKeepsRevision(db(Promise.reject(new Error("network"))))).toBe(false);
  });
});
