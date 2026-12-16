import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * An approval can complete while its effect does not land: the file was
 * checked out or had changed state, or the ECO had already moved on. The
 * engine leaves the request approved and returns a `warning` naming why.
 * This page used to drop that warning, so an approved request whose file
 * never moved looked, from here, exactly like one that did.
 */

const fetchJson = vi.hoisted(() => vi.fn());
const toastCalls = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));

vi.mock("@/lib/api-client", () => ({
  fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
}));
vi.mock("sonner", () => ({ toast: toastCalls }));
/** The page's realtime subscriptions, so a test can deliver a change. */
const realtime = vi.hoisted(() => ({ handlers: new Map<string, () => void>() }));
vi.mock("@/hooks/use-realtime-table", () => ({
  useRealtimeTable: ({ table, onChange }: { table: string; onChange: () => void }) => {
    realtime.handlers.set(table, onChange);
  },
}));
vi.mock("@/hooks/use-realtime-echo-guard", () => ({
  useRealtimeEchoGuard: () => ({ markLocalWrite: () => undefined, isEcho: () => false }),
}));

import { ApprovalsView } from "./approvals-view";
import { initialApprovalsRequests } from "./initial-requests";

const pendingDecision = {
  id: "dec-1",
  groupId: "group-1",
  status: "PENDING",
  signatureLabel: "Release sign-off",
  approvalMode: "ANY",
  deadlineAt: null,
  group: { name: "Engineering" },
  request: {
    id: "req-1",
    type: "FILE_TRANSITION",
    entityType: "file",
    entityId: "file-1",
    title: "Release: bracket.sldprt",
    description: null,
    status: "PENDING",
    createdAt: "2026-09-10T12:00:00.000Z",
    currentStepOrder: 1,
    requestedBy: { fullName: "Carol", email: "carol@example.com" },
  },
};

const warning =
  "The request was approved, but the file was not moved to Released: bracket.sldprt is " +
  "checked out by Bob. Once it is checked in, request the transition again.";

beforeEach(() => {
  vi.clearAllMocks();
  fetchJson.mockImplementation((url: string, init?: { method?: string }) => {
    if (init?.method === "PUT") {
      return Promise.resolve({
        success: true,
        requestComplete: true,
        requestStatus: "APPROVED",
        warning,
      });
    }
    if (url === "/api/approvals") return Promise.resolve([pendingDecision]);
    return Promise.resolve([]);
  });
});

describe("ApprovalsView — deciding", () => {
  it("shows the engine's warning when an approval's effect did not land", async () => {
    const user = userEvent.setup();
    render(<ApprovalsView />);

    await user.click(await screen.findByRole("button", { name: /Approve/ }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Approve" }));

    await waitFor(() => expect(toastCalls.warning).toHaveBeenCalledWith(warning));
    expect(toastCalls.success).toHaveBeenCalledWith("Approved — all steps complete");
  });
});

/**
 * The queue is refreshed whenever a decision or a request changes anywhere, so
 * refreshes overlap. A stale queue here is not cosmetic: it offers a reviewer
 * a request someone else has already decided.
 */
describe("ApprovalsView — refreshing", () => {
  /** Answer `/api/approvals` by hand, in whatever order the test chooses. */
  function controlQueue() {
    const waiting: Array<(rows: unknown[]) => void> = [];
    fetchJson.mockImplementation((url: string) => {
      if (url !== "/api/approvals") return Promise.resolve([]);
      return new Promise((resolve) => waiting.push(resolve));
    });
    return {
      /** Resolve the nth request for the queue (0 is the one made on mount). */
      answer: (n: number, rows: unknown[]) => act(async () => waiting[n](rows)),
      requests: () => waiting.length,
    };
  }

  const aChangeArrives = () => act(async () => realtime.handlers.get("approval_decisions")!());

  it("does not let a slow earlier refresh put a decided request back", async () => {
    const queue = controlQueue();
    render(<ApprovalsView />);
    await queue.answer(0, [pendingDecision]);
    expect(await screen.findByText("Release: bracket.sldprt")).toBeInTheDocument();

    await aChangeArrives(); // refresh 1, slow
    await aChangeArrives(); // refresh 2, after the request was decided
    expect(queue.requests()).toBe(3);

    await queue.answer(2, []); // the newer answer lands first
    await queue.answer(1, [pendingDecision]); // the older one lands last

    expect(screen.queryByText("Release: bracket.sldprt")).not.toBeInTheDocument();
  });

  it("keeps the queue on screen while a refresh is in flight", async () => {
    const queue = controlQueue();
    render(<ApprovalsView />);
    await queue.answer(0, [pendingDecision]);
    await screen.findByText("Release: bracket.sldprt");

    await aChangeArrives();

    expect(queue.requests()).toBe(2);
    expect(screen.getByText("Release: bracket.sldprt")).toBeInTheDocument();
  });

  it("says so when the queue cannot be loaded", async () => {
    fetchJson.mockImplementation((url: string) =>
      url === "/api/approvals"
        ? Promise.reject(new Error("permission denied"))
        : Promise.resolve([])
    );
    render(<ApprovalsView />);
    await waitFor(() => expect(toastCalls.error).toHaveBeenCalledWith("permission denied"));
  });
});

describe("ApprovalsView — first load", () => {
  /**
   * The server page preloads exactly these. If the view asked for anything
   * spelled differently, the browser would fetch it twice and nothing would
   * fail.
   */
  it("fetches on mount exactly what the page preloads", async () => {
    render(<ApprovalsView />);
    await screen.findByText("Release: bracket.sldprt");

    const fetched = fetchJson.mock.calls.map(([url]) => String(url)).sort();
    expect(fetched).toEqual(initialApprovalsRequests().sort());
  });
});

/**
 * An ECO in a workspace with no ECO workflow has no approval request, so this
 * page said "All caught up" while it sat in Submitted. It is listed, and the
 * row opens the ECO, where Approve and Reject are.
 */
describe("ApprovalsView — ECOs decided on the ECO itself", () => {
  const eco = {
    id: "eco-1",
    ecoNumber: "ECO-0011",
    title: "Bracket hole 6.5 -> 7.0 mm",
    status: "SUBMITTED",
    priority: "MEDIUM",
    updatedAt: "2026-12-16T16:33:12.000Z",
    createdBy: { fullName: "Carol" },
  };

  it("lists one under Needs My Review, linked to the ECO, and counts it", async () => {
    fetchJson.mockImplementation((url: string) =>
      Promise.resolve(url === "/api/ecos/awaiting-decision" ? [eco] : [])
    );
    render(<ApprovalsView />);

    const link = await screen.findByRole("link", { name: "ECO-0011: Bracket hole 6.5 -> 7.0 mm" });
    expect(link).toHaveAttribute("href", "/ecos/eco-1");
    expect(screen.getByRole("link", { name: "Open to decide" })).toHaveAttribute(
      "href",
      "/ecos/eco-1"
    );
    expect(screen.getByText(/Raised by Carol/)).toBeInTheDocument();
    expect(screen.queryByText("All caught up")).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("button", { name: /Needs My Review/ })).getByText("1")
    ).toBeInTheDocument();
  });

  it("still says all caught up when nothing of either kind is waiting", async () => {
    fetchJson.mockResolvedValue([]);
    render(<ApprovalsView />);
    expect(await screen.findByText("All caught up")).toBeInTheDocument();
  });
});
