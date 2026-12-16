import { afterEach, describe, expect, it, vi } from "vitest";

const notFound = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});
vi.mock("next/navigation", () => ({ notFound: () => notFound() }));
vi.mock("../admin-gate", () => ({
  AdminGate: ({ children }: { children: React.ReactNode }) => children,
}));

import Layout from "./layout";

describe("kitchen sink layout", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    notFound.mockClear();
  });

  it("does not exist in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => Layout({ children: "page" })).toThrow("NEXT_NOT_FOUND");
  });

  it("does not exist in a test or preview build either", () => {
    vi.stubEnv("NODE_ENV", "test");
    expect(() => Layout({ children: "page" })).toThrow("NEXT_NOT_FOUND");
  });

  it("renders behind the admin gate under next dev", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(() => Layout({ children: "page" })).not.toThrow();
    expect(notFound).not.toHaveBeenCalled();
  });
});
