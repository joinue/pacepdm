import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

/**
 * One lifecycle move, made from the Change State dialog or straight from a
 * button on the file's panel. Both run the same thing.
 */

const fetchJson = vi.fn();
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/lib/api-client", () => ({
  fetchJson: (...args: unknown[]) => fetchJson(...args),
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
}));
vi.mock("sonner", () => ({ toast }));

const { useFileActions } = await import("./use-file-actions");

const rollback = vi.fn();
const patchFile = vi.fn<(fileId: string, patch: unknown) => () => void>(() => rollback);
const refresh = vi.fn();

function setup() {
  return renderHook(() =>
    useFileActions({
      refresh,
      selectedFile: null,
      onSelectedFileDeleted: vi.fn(),
      rootFolderId: "root",
      currentUser: { id: "u1", fullName: "Carol" },
      patchFile,
      removeFile: vi.fn(() => vi.fn()),
      patchFolder: vi.fn(() => vi.fn()),
      removeFolder: vi.fn(() => vi.fn()),
    })
  );
}

const submit = { id: "t-submit", name: "Submit for Review", toState: { name: "In Review" } };
const release = {
  id: "t-release",
  name: "Approve & Release",
  toState: { name: "Released" },
  approval: { workflowName: "Release sign-off", groups: ["Approvers"] },
};
const revise = { id: "t-revise", name: "Revise", toState: { name: "WIP" } };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useFileActions — requestTransition", () => {
  it("moves the file at once, showing the new state before the answer", async () => {
    fetchJson.mockResolvedValue({ success: true, newState: "In Review" });
    const { result } = setup();

    await act(() => result.current.requestTransition("f1", "bracket.pdf", "WIP", submit));

    expect(patchFile).toHaveBeenCalledWith("f1", { lifecycleState: "In Review" });
    expect(fetchJson).toHaveBeenCalledWith("/api/files/f1/transition", {
      method: "POST",
      body: { transitionId: "t-submit" },
    });
    expect(toast.success).toHaveBeenCalledWith("State changed to In Review");
    expect(refresh).toHaveBeenCalled();
  });

  it("does not show a move that needs approval as already made, and says who it went to", async () => {
    fetchJson.mockResolvedValue({
      success: true,
      pendingApproval: true,
      message: "Sent for approval to Approvers",
    });
    const { result } = setup();

    await act(() => result.current.requestTransition("f1", "bracket.pdf", "In Review", release));

    expect(patchFile).not.toHaveBeenCalledWith("f1", { lifecycleState: "Released" });
    expect(patchFile).toHaveBeenCalledWith("f1", { approvalStatus: "PENDING" });
    expect(toast.success).toHaveBeenCalledWith("Sent for approval to Approvers");
  });

  it("asks why before a released file is reopened, and sends nothing yet", async () => {
    const { result } = setup();

    await act(() => result.current.requestTransition("f1", "bracket.pdf", "Released", revise));

    expect(fetchJson).not.toHaveBeenCalled();
    expect(result.current.reasonTarget).toEqual({
      fileId: "f1",
      fileName: "bracket.pdf",
      toState: "WIP",
      transitionId: "t-revise",
    });
  });

  it("puts the row back and shows the server's reason when the move is refused", async () => {
    fetchJson.mockRejectedValue(new Error("Cannot transition a checked-out file"));
    const { result } = setup();

    await act(() => result.current.requestTransition("f1", "bracket.pdf", "WIP", submit));

    expect(rollback).toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Cannot transition a checked-out file");
  });
});

describe("useFileActions — openTransitionDialog", () => {
  it("reads the file's moves in one request, with the state it is in now", async () => {
    fetchJson.mockResolvedValue({ fromState: "In Review", transitions: [release], pending: null });
    const { result } = setup();

    await act(() => result.current.openTransitionDialog("f1", "bracket.pdf", "lc-1"));

    expect(fetchJson).toHaveBeenCalledTimes(1);
    expect(fetchJson).toHaveBeenCalledWith("/api/files/f1/transitions");
    expect(result.current.transitions).toEqual([release]);
    expect(result.current.transitionTarget).toEqual({
      fileId: "f1",
      fileName: "bracket.pdf",
      fromState: "In Review",
    });
  });
});
