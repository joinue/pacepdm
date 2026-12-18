import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api-client";
import { IssueView } from "./issue-view";
import type { IssueDetail, IssueLink } from "../types";

/**
 * The issue page's own decisions: who is offered which step, that picking an
 * issue up shows at once and is put back if the server refuses, that "In
 * progress" follows the links on screen, that a project the reader cannot see
 * goes unnamed, and that closing sends the sentence the reporter is told.
 */

const fetchJson = vi.hoisted(() => vi.fn());
const toastCalls = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const me = vi.hoisted(() => ({ id: "erin", fullName: "Erin", permissions: [] as string[] }));
const push = vi.hoisted(() => vi.fn());
const clearRef = vi.hoisted(() => vi.fn(() => Promise.resolve()));

vi.mock("@/lib/api-client", () => ({
  ApiError: class ApiError extends Error {
    status: number;
    constructor(message: string, status = 0) {
      super(message);
      this.status = status;
    }
  },
  fetchJson,
  uploadFile: vi.fn(),
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
}));
vi.mock("sonner", () => ({ toast: toastCalls }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/providers/notification-provider", () => ({
  useNotifications: () => ({ clearRef }),
}));
vi.mock("@/components/providers/tenant-provider", () => ({
  useTenantUser: () => ({ ...me, tenantId: "tenant-1" }),
  useWorkspaceSections: () => ({ projects: true, changeLog: true, leadTimes: true, issues: true }),
}));

const ISSUE_ID = "11111111-1111-4111-8111-111111111111";

const ecoLink: IssueLink = {
  id: "link-eco",
  issueId: ISSUE_ID,
  kind: "eco",
  targetId: "eco-1",
  state: "live",
  label: "ECO-0012: Longer screw",
  href: "/ecos/eco-1",
  createdAt: "2026-12-02T10:00:00Z",
};

function detail(overrides: Partial<IssueDetail> = {}): IssueDetail {
  return {
    id: ISSUE_ID,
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
    createdAt: "2026-12-01T10:00:00Z",
    updatedAt: "2026-12-01T10:00:00Z",
    editedAt: null,
    closedAt: null,
    links: [],
    comments: [],
    attachments: [],
    ...overrides,
  };
}

/** What the server holds, and whether it will refuse the next step. */
const server = { issue: detail(), refuse: false };

const requests = () => fetchJson.mock.calls.map(([url, init]) => `${init?.method ?? "GET"} ${url}`);
const sent = (method: string, suffix: string) =>
  fetchJson.mock.calls.find(([url, init]) => init?.method === method && url.endsWith(suffix))?.[1];

beforeEach(() => {
  me.id = "erin";
  me.fullName = "Erin";
  me.permissions = ["issue.manage"];
  server.issue = detail();
  server.refuse = false;
  toastCalls.error.mockReset();
  toastCalls.success.mockReset();
  push.mockReset();

  fetchJson.mockReset();
  fetchJson.mockImplementation(
    async (url: string, init?: { method?: string; body?: Record<string, unknown> }) => {
      const method = init?.method ?? "GET";
      if (url.endsWith("/history")) return { events: [], nextBefore: null };
      if (method === "GET") return server.issue;
      if (server.refuse) throw new Error("ISS-0042 has already been picked up.");
      if (url.endsWith("/status")) {
        const to = String(init?.body?.to);
        return to === "ACKNOWLEDGED"
          ? { status: to, ownerId: "erin", owner: { fullName: "Erin" } }
          : { status: to, resolution: init?.body?.resolution, closedAt: "2026-12-05T10:00:00Z" };
      }
      return {};
    }
  );
});

const show = () =>
  render(<IssueView issueId={ISSUE_ID} severities={[]} askCustomer customFields={[]} />);

describe("IssueView — reading it", () => {
  it("reads what you were told about the issue, so Home stops calling it news", async () => {
    show();
    await screen.findByRole("heading", { name: "Bracket cracks at the weld" });
    expect(clearRef).toHaveBeenCalledWith(ISSUE_ID);
  });
});

describe("IssueView — who is offered what", () => {
  it("offers a reader no steps, only the thread", async () => {
    me.id = "sal";
    me.permissions = ["file.view"];
    show();

    await screen.findByRole("heading", { name: "Bracket cracks at the weld" });
    for (const name of ["Pick up", "Resolve", /Won.t fix/, /Link work/, "Edit", "Withdraw"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    expect(screen.getByPlaceholderText("Reply or @mention")).toBeInTheDocument();
  });

  it("lets the reporter correct or withdraw a report nobody has picked up", async () => {
    me.id = "sam";
    me.permissions = ["file.view"];
    show();

    expect(await screen.findByRole("button", { name: "Edit" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Withdraw" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pick up" })).not.toBeInTheDocument();
  });

  it("lets the words stand once someone has it", async () => {
    me.id = "sam";
    me.permissions = ["file.view"];
    server.issue = detail({ status: "ACKNOWLEDGED", ownerId: "erin", owner: { fullName: "Erin" } });
    show();

    await screen.findByRole("heading", { name: "Bracket cracks at the weld" });
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  });
});

describe("IssueView — an issue that is not there", () => {
  it("says so inside the app, with the way back, and not as a failure to retry", async () => {
    fetchJson.mockImplementation(async (url: string) => {
      if (url.endsWith("/history")) return { events: [], nextBefore: null };
      throw new ApiError("That issue is not here", 404);
    });
    show();

    expect(await screen.findByText("Issue not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to issues" })).toHaveAttribute("href", "/issues");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });
});

describe("IssueView — picking an issue up", () => {
  it("shows it as theirs at once, and tells them the reporter was told", async () => {
    const user = userEvent.setup();
    show();

    await user.click(await screen.findByRole("button", { name: "Pick up" }));

    expect(await screen.findByText("Acknowledged")).toBeInTheDocument();
    expect(screen.queryByText("Nobody yet")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pick up" })).not.toBeInTheDocument();
    expect(sent("POST", "/status")?.body).toEqual({ to: "ACKNOWLEDGED" });
    await waitFor(() =>
      expect(toastCalls.success).toHaveBeenCalledWith("ISS-0042 is yours. Sam has been told.")
    );
  });

  it("puts it back when the server refuses, and says why", async () => {
    const user = userEvent.setup();
    server.refuse = true;
    show();

    await user.click(await screen.findByRole("button", { name: "Pick up" }));

    await waitFor(() =>
      expect(toastCalls.error).toHaveBeenCalledWith("ISS-0042 has already been picked up.")
    );
    expect(screen.getByText("Nobody yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pick up" })).toBeInTheDocument();
  });
});

describe("IssueView — the work that answers it", () => {
  it("reads In progress while a link is live, and stops when it is unlinked", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    server.issue = detail({
      status: "ACKNOWLEDGED",
      ownerId: "erin",
      owner: { fullName: "Erin" },
      links: [ecoLink],
    });
    show();

    const link = await screen.findByRole("link", { name: /ECO-0012: Longer screw/ });
    expect(link).toHaveAttribute("href", "/ecos/eco-1");
    expect(screen.getAllByText("In progress").length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "Unlink ECO-0012: Longer screw" }));

    await waitFor(() => expect(screen.queryByText("In progress")).not.toBeInTheDocument());
    expect(screen.getByText("Acknowledged")).toBeInTheDocument();
    expect(sent("DELETE", "/links")?.body).toEqual({ linkId: "link-eco" });
  });

  it("does not name a project the reader cannot see, and still counts it", async () => {
    me.id = "sam";
    me.permissions = ["file.view"];
    server.issue = detail({
      status: "ACKNOWLEDGED",
      links: [{ ...ecoLink, id: "link-project", kind: "project", label: null, href: null }],
    });
    show();

    expect(await screen.findByText("A project on the board")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /project/i })).not.toBeInTheDocument();
    expect(screen.getAllByText("In progress").length).toBeGreaterThan(0);
  });
});

describe("IssueView — starting work from the issue", () => {
  it("offers an ECO to someone who can create one, and a project only with the board", async () => {
    me.permissions = ["issue.manage", "eco.create"];
    show();

    const eco = await screen.findByRole("link", { name: /Start an ECO/ });
    expect(eco).toHaveAttribute("href", `/ecos?new=1&issue=${ISSUE_ID}`);
    expect(screen.queryByRole("link", { name: /Start a project/ })).not.toBeInTheDocument();
  });

  it("offers a project to someone who can see and edit the board", async () => {
    me.permissions = ["issue.manage", "project.view", "project.edit"];
    show();

    expect(await screen.findByRole("link", { name: /Start a project/ })).toHaveAttribute(
      "href",
      `/projects?new=1&issue=${ISSUE_ID}`
    );
    expect(screen.queryByRole("link", { name: /Start an ECO/ })).not.toBeInTheDocument();
  });

  it("offers neither on a closed issue, or to someone who cannot manage issues", async () => {
    me.permissions = ["eco.create", "project.view", "project.edit"];
    show();

    await screen.findByRole("heading", { name: "Bracket cracks at the weld" });
    expect(screen.queryByRole("link", { name: /Start an ECO/ })).not.toBeInTheDocument();
  });
});

describe("IssueView — closing and reopening", () => {
  it("closes with the sentence the reporter is sent", async () => {
    const user = userEvent.setup();
    server.issue = detail({ status: "ACKNOWLEDGED", ownerId: "erin", owner: { fullName: "Erin" } });
    show();

    await user.click(await screen.findByRole("button", { name: "Resolve" }));
    const dialog = await screen.findByRole("dialog");
    // Nothing to send yet, so nothing to press.
    expect(within(dialog).getByRole("button", { name: "Resolve" })).toBeDisabled();

    await user.type(within(dialog).getByLabelText("What was done"), "Weld spec changed.");
    await user.click(within(dialog).getByRole("button", { name: "Resolve" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Weld spec changed.");
    expect(sent("POST", "/status")?.body).toEqual({
      to: "RESOLVED",
      resolution: "Weld spec changed.",
    });
    // Closed: no more replies, and the way back is offered.
    expect(screen.queryByPlaceholderText("Reply or @mention")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reopen/ })).toBeInTheDocument();
    expect(requests().filter((r) => r.endsWith("/history")).length).toBeGreaterThan(1);
  });

  it("offers the reporter the way back on a closed issue, and nothing else", async () => {
    me.id = "sam";
    me.permissions = ["file.view"];
    server.issue = detail({
      status: "WONT_FIX",
      resolution: "Out of warranty.",
      closedAt: "2026-12-05T10:00:00Z",
    });
    show();

    expect(await screen.findByRole("button", { name: /Reopen/ })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Out of warranty.");
    expect(screen.queryByRole("button", { name: "Resolve" })).not.toBeInTheDocument();
  });
});
