import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IssuesView } from "./issues-view";
import type { IssueSummary } from "./types";

/**
 * The list's own decisions: which tab it asks the server for and that the
 * choice is kept in the address, that more is fetched from where the list has
 * got to, and that reporting sends one request that can be retried safely and
 * then opens the new issue.
 */

const fetchJson = vi.hoisted(() => vi.fn());
const uploadFile = vi.hoisted(() => vi.fn());
const toastCalls = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const push = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api-client", () => ({
  fetchJson,
  uploadFile,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
}));
vi.mock("sonner", () => ({ toast: toastCalls }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

function issue(overrides: Partial<IssueSummary> = {}): IssueSummary {
  return {
    id: "issue-1",
    number: 42,
    title: "Bracket cracks at the weld",
    body: "Third unit this month.",
    status: "OPEN",
    display: "OPEN",
    resolution: null,
    severity: null,
    customer: "Acme",
    reporterId: "sam",
    reporter: { fullName: "Sam" },
    ownerId: null,
    owner: null,
    createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
    updatedAt: new Date().toISOString(),
    editedAt: null,
    closedAt: null,
    ...overrides,
  };
}

/** What the server holds for each tab; the fake answers from it. */
const server = {
  tabs: {} as Record<string, { issues: IssueSummary[]; hasMore: boolean }>,
  /** What a search finds, whatever it was for. */
  search: { issues: [], hasMore: false } as { issues: IssueSummary[]; hasMore: boolean },
};

const requests = () => fetchJson.mock.calls.map(([url, init]) => `${init?.method ?? "GET"} ${url}`);

beforeEach(() => {
  server.search = { issues: [], hasMore: false };
  server.tabs = {
    new: { issues: [issue()], hasMore: false },
    closed: {
      issues: [
        issue({
          id: "issue-2",
          number: 7,
          title: "Manual shows the old torque",
          status: "RESOLVED",
          display: "RESOLVED",
          closedAt: new Date().toISOString(),
        }),
      ],
      hasMore: false,
    },
  };
  toastCalls.error.mockReset();
  toastCalls.success.mockReset();
  push.mockReset();
  uploadFile.mockReset();
  window.history.replaceState(null, "", "/issues");

  fetchJson.mockReset();
  fetchJson.mockImplementation(async (url: string, init?: { method?: string }) => {
    const method = init?.method ?? "GET";
    if (method === "GET" && url === "/api/issues/count") {
      return { new: 1, handled: 0, closed: 1, reported: 0, assigned: 0 };
    }
    if (method === "GET" && url.startsWith("/api/issues?")) {
      const params = new URL(url, "http://localhost").searchParams;
      if (params.get("q")) return server.search;
      const tab = server.tabs[params.get("tab") ?? "new"] ?? { issues: [], hasMore: false };
      const offset = Number(params.get("offset") ?? 0);
      return offset > 0
        ? {
            issues: [issue({ id: "issue-older", number: 1, title: "An older one" })],
            hasMore: false,
          }
        : tab;
    }
    if (method === "POST" && url === "/api/issues") return issue({ id: "issue-new", number: 43 });
    return {};
  });
});

describe("IssuesView", () => {
  it("shows the tab it was opened on: what the issue is, who it is from, how long it has waited", async () => {
    render(<IssuesView initialTab="new" severities={[]} askCustomer customFields={[]} />);

    const row = (await screen.findByText("Bracket cracks at the weld")).closest("a")!;
    expect(row).toHaveAttribute("href", "/issues/issue-1");
    expect(within(row).getByText("ISS-0042")).toBeInTheDocument();
    expect(within(row).getByText(/Acme · Reported by Sam · Waiting 3 days/)).toBeInTheDocument();
    expect(within(row).getByText("New")).toBeInTheDocument();
    expect(requests()).toContain("GET /api/issues?tab=new");
  });

  it("asks for another tab when it is chosen, and keeps the choice in the address", async () => {
    const user = userEvent.setup();
    render(<IssuesView initialTab="new" severities={[]} askCustomer customFields={[]} />);
    await screen.findByText("Bracket cracks at the weld");

    await user.click(screen.getByRole("tab", { name: /Closed/ }));

    expect(await screen.findByText("Manual shows the old torque")).toBeInTheDocument();
    expect(screen.queryByText("Bracket cracks at the weld")).not.toBeInTheDocument();
    expect(requests()).toContain("GET /api/issues?tab=closed");
    expect(window.location.search).toBe("?tab=closed");
  });

  it("searches every issue, hides the tabs, and says which field a row matched on", async () => {
    const user = userEvent.setup();
    server.search = {
      issues: [issue({ id: "issue-9", number: 9, title: "Fan rattles", customField1: "SN-0042" })],
      hasMore: false,
    };
    render(
      <IssuesView
        initialTab="new"
        severities={[]}
        askCustomer
        customFields={[{ key: "customField1", label: "Serial number" }]}
      />
    );
    await screen.findByText("Bracket cracks at the weld");

    await user.type(screen.getByRole("searchbox", { name: "Search every issue" }), "SN-0042");

    const row = (await screen.findByText("Fan rattles")).closest("a")!;
    expect(within(row).getByText(/Serial number: SN-0042 ·/)).toBeInTheDocument();
    expect(requests()).toContain("GET /api/issues?q=SN-0042");
    expect(screen.queryByRole("tab", { name: /Closed/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Every issue, open or closed/)).toBeInTheDocument();

    await user.clear(screen.getByRole("searchbox", { name: "Search every issue" }));
    expect(await screen.findByText("Bracket cracks at the weld")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Closed/ })).toBeInTheDocument();
  });

  it("says so when a tab has nothing on it", async () => {
    render(<IssuesView initialTab="assigned" severities={[]} askCustomer customFields={[]} />);
    expect(await screen.findByText("No open issue is assigned to you.")).toBeInTheDocument();
  });

  it("fetches more from where the list has got to, and adds it underneath", async () => {
    const user = userEvent.setup();
    server.tabs.new.hasMore = true;
    render(<IssuesView initialTab="new" severities={[]} askCustomer customFields={[]} />);

    await user.click(await screen.findByRole("button", { name: "Show more" }));

    expect(await screen.findByText("An older one")).toBeInTheDocument();
    expect(screen.getByText("Bracket cracks at the weld")).toBeInTheDocument();
    expect(requests()).toContain("GET /api/issues?tab=new&offset=1");
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
  });

  it("reports an issue with a key that makes a retry safe, then opens it", async () => {
    const user = userEvent.setup();
    render(<IssuesView initialTab="new" severities={[]} askCustomer customFields={[]} />);
    await screen.findByText("Bracket cracks at the weld");

    await user.click(screen.getByRole("button", { name: /Report an issue/ }));
    const dialog = await screen.findByRole("dialog");
    // No severity in a workspace that does not rank its issues.
    expect(within(dialog).queryByText("Severity")).not.toBeInTheDocument();

    await user.type(within(dialog).getByLabelText("What is wrong, in a line"), "Door seal leaks");
    await user.type(within(dialog).getByLabelText("What happened"), "Water under the unit.");
    await user.click(within(dialog).getByRole("button", { name: "Report" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/issues/issue-new"));
    const [, init] = fetchJson.mock.calls.find(
      ([url, options]) => url === "/api/issues" && options?.method === "POST"
    )!;
    expect(init.body).toMatchObject({ title: "Door seal leaks", body: "Water under the unit." });
    expect(init.headers["idempotency-key"]).toMatch(/[0-9a-f-]{36}/);
    expect(toastCalls.success).toHaveBeenCalledWith(expect.stringContaining("ISS-0043 reported"));
  });

  it("asks for the workspace's own fields and sends what was typed in them", async () => {
    const user = userEvent.setup();
    render(
      <IssuesView
        initialTab="new"
        severities={[]}
        askCustomer
        customFields={[{ key: "customField2", label: "Serial number" }]}
      />
    );
    await screen.findByText("Bracket cracks at the weld");

    await user.click(screen.getByRole("button", { name: /Report an issue/ }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("What is wrong, in a line"), "Door seal leaks");
    await user.type(within(dialog).getByLabelText("What happened"), "Water under the unit.");
    await user.type(within(dialog).getByLabelText("Serial number"), " SN-0042 ");
    await user.click(within(dialog).getByRole("button", { name: "Report" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/issues/issue-new"));
    const [, init] = fetchJson.mock.calls.find(
      ([url, options]) => url === "/api/issues" && options?.method === "POST"
    )!;
    expect(init.body).toMatchObject({ customField2: "SN-0042" });
    expect(init.body).not.toHaveProperty("customField1");
  });

  it("offers a severity only where the workspace has a list of them", async () => {
    const user = userEvent.setup();
    render(
      <IssuesView initialTab="new" severities={["High", "Low"]} askCustomer customFields={[]} />
    );
    await screen.findByText("Bracket cracks at the weld");

    await user.click(screen.getByRole("button", { name: /Report an issue/ }));
    expect(within(await screen.findByRole("dialog")).getByText("Severity")).toBeInTheDocument();
  });

  it("asks for a customer unless the workspace has switched the field off", async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <IssuesView initialTab="new" severities={[]} askCustomer customFields={[]} />
    );
    await screen.findByText("Bracket cracks at the weld");
    await user.click(screen.getByRole("button", { name: /Report an issue/ }));
    expect(
      within(await screen.findByRole("dialog")).getByLabelText(/Customer, if it came from one/)
    ).toBeInTheDocument();
    unmount();

    render(<IssuesView initialTab="new" severities={[]} askCustomer={false} customFields={[]} />);
    await screen.findByText("Bracket cracks at the weld");
    await user.click(screen.getByRole("button", { name: /Report an issue/ }));
    expect(
      within(await screen.findByRole("dialog")).queryByLabelText(/Customer, if it came from one/)
    ).not.toBeInTheDocument();
  });
});
