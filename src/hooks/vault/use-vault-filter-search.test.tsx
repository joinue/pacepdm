import { describe, it, expect } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { FileItem } from "@/components/vault/vault-types";
import { useVaultFilter } from "./use-vault-filter";

describe("useVaultFilter search", () => {
  it("finds a file by a property's value as well as its name", () => {
    const files = [
      { name: "Plate", partNumber: null, lifecycleState: "WIP", properties: { m: "Al 6061" } },
      { name: "Shaft", partNumber: null, lifecycleState: "WIP", properties: { m: "4140" } },
    ] as unknown as FileItem[];
    const { result } = renderHook(() => useVaultFilter(files));
    act(() => result.current.setSearchQuery("6061"));
    expect(result.current.filteredFiles.map((f) => f.name)).toEqual(["Plate"]);
  });
});
