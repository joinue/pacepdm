import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * The audit log page. It was handed the newest 200 rows and searched those in
 * the browser; a row named its record by type only and showed raw ids. Search
 * and filters now go to the server, and each row names and opens its record.
 */

const api = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock("@/lib/api-client", () => ({
  fetchJson: api.fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), warning: vi.fn() } }));

import { AuditLogClient } from "./audit-log-client";

const entry = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  createdAt: "2026-12-16T10:00:00.000Z",
  action: "eco.status_change",
  entityType: "eco",
  entityId: "eco-1",
  user: { fullName: "Carol", email: "carol@example.com" },
  record: { label: "ECO-0011", href: "/ecos/eco-1" },
  summary: "Approved.",
  detail: "Checked against the drawing",
  details: { from: "IN_REVIEW", to: "APPROVED", ecoId: "5ac6495b-460d-4687-851a-472afe17ced6" },
  ...extra,
});

const urls = () => api.fetchJson.mock.calls.map(([url]) => String(url));

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchJson.mockResolvedValue({
    rows: [entry("a1")],
    nextBefore: null,
    searchTruncated: false,
  });
});

describe("AuditLogClient", () => {
  it("names the record, links to it, and says what happened without a raw id", async () => {
    render(<AuditLogClient users={[]} />);

    const link = await screen.findByRole("link", { name: "ECO-0011" });
    expect(link).toHaveAttribute("href", "/ecos/eco-1");
    const row = link.closest("tr")!;
    expect(within(row).getByText("Approved.")).toBeInTheDocument();
    expect(within(row).getByText(/Checked against the drawing/)).toBeInTheDocument();
    expect(row).not.toHaveTextContent("5ac6495b");
  });

  it("keeps the stored entry one click away", async () => {
    const user = userEvent.setup();
    render(<AuditLogClient users={[]} />);
    await screen.findByRole("link", { name: "ECO-0011" });

    await user.click(screen.getByRole("button", { name: "Show the stored entry" }));
    expect(screen.getByText(/"ecoId": "5ac6495b/)).toBeInTheDocument();
  });

  it("names a record that has no page as text, not a dead link", async () => {
    api.fetchJson.mockResolvedValue({
      rows: [entry("a1", { entityType: "role", record: { label: "Checker", href: null } })],
      nextBefore: null,
      searchTruncated: false,
    });
    render(<AuditLogClient users={[]} />);

    expect(await screen.findByText("Checker")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Checker" })).toBeNull();
  });

  it("sends the search to the server instead of filtering what it holds", async () => {
    const user = userEvent.setup();
    render(<AuditLogClient users={[]} />);
    await screen.findByRole("link", { name: "ECO-0011" });

    await user.type(screen.getByLabelText("Search the audit log"), "RVW-1001");
    await waitFor(() => expect(urls()).toContain("/api/audit-log?q=RVW-1001"));
  });

  it("loads older entries under the ones on screen", async () => {
    const user = userEvent.setup();
    api.fetchJson.mockImplementation(async (url: string) =>
      url.includes("before=")
        ? {
            rows: [entry("a0", { summary: "Submitted." })],
            nextBefore: null,
            searchTruncated: false,
          }
        : { rows: [entry("a1")], nextBefore: "2026-12-16T10:00:00.000Z|a1", searchTruncated: false }
    );
    render(<AuditLogClient users={[]} />);

    await user.click(await screen.findByRole("button", { name: "Load older entries" }));

    expect(await screen.findByText("Submitted.")).toBeInTheDocument();
    expect(screen.getByText("Approved.")).toBeInTheDocument();
    expect(urls().some((u) => u.includes("before=2026-12-16T10%3A00%3A00.000Z%7Ca1"))).toBe(true);
    // Nothing older is left, so the button goes.
    expect(screen.queryByRole("button", { name: "Load older entries" })).toBeNull();
  });

  it("says so when a search is too broad to follow every match", async () => {
    api.fetchJson.mockResolvedValue({
      rows: [entry("a1")],
      nextBefore: null,
      searchTruncated: true,
    });
    render(<AuditLogClient users={[]} />);

    expect(await screen.findByText(/matches a lot of records/)).toBeInTheDocument();
  });
});
