import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

/**
 * The State filters on Parts and Search listed four fixed states, although a
 * workspace can rename its states or add its own.
 */

const api = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock("@/lib/api-client", () => ({
  fetchJson: api.fetchJson,
  errorMessage: (err: unknown) => String(err),
  isAbortError: () => false,
}));

import { useLifecycleStateNames } from "./use-lifecycle-states";

beforeEach(() => vi.clearAllMocks());

describe("useLifecycleStateNames", () => {
  it("offers the workspace's own states, in lifecycle order, each once", async () => {
    api.fetchJson.mockResolvedValue([
      {
        states: [
          { name: "Released", sortOrder: 3 },
          { name: "Draft", sortOrder: 1 },
          { name: "Checked", sortOrder: 2 },
        ],
      },
      {
        states: [
          { name: "Draft", sortOrder: 1 },
          { name: "Withdrawn", sortOrder: 4 },
        ],
      },
    ]);
    const { result } = renderHook(() => useLifecycleStateNames());

    await waitFor(() =>
      expect(result.current).toEqual(["Draft", "Checked", "Released", "Withdrawn"])
    );
  });

  it("falls back to the seeded four until the list arrives, and if it cannot be read", async () => {
    api.fetchJson.mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => useLifecycleStateNames());

    expect(result.current).toEqual(["WIP", "In Review", "Released", "Obsolete"]);
    await waitFor(() => expect(api.fetchJson).toHaveBeenCalled());
    expect(result.current).toEqual(["WIP", "In Review", "Released", "Obsolete"]);
  });
});
