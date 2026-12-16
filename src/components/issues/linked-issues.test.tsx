import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { LinkedIssues } from "./linked-issues";

/**
 * The issues an ECO or a project answers, on that record's page. What is
 * pinned: it asks the address it is handed, draws nothing for a record that
 * answers none, and in a workspace with Issues switched off it does not ask
 * at all.
 */

const fetchJson = vi.hoisted(() => vi.fn());
const sections = vi.hoisted(() => ({ issues: true }));

vi.mock("@/lib/api-client", () => ({
  fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
}));
vi.mock("@/components/providers/tenant-provider", () => ({
  useWorkspaceSections: () => ({ projects: true, changeLog: true, leadTimes: true, ...sections }),
}));

beforeEach(() => {
  sections.issues = true;
  fetchJson.mockReset();
  fetchJson.mockResolvedValue({
    issues: [
      { id: "issue-1", number: 42, title: "Bracket cracks at the weld", display: "IN_PROGRESS" },
    ],
  });
});

describe("LinkedIssues", () => {
  it("lists the issues, each a link to the issue with where it stands", async () => {
    render(<LinkedIssues url="/api/issues?eco=eco-1" />);

    const link = await screen.findByRole("link", { name: /ISS-0042.*Bracket cracks at the weld/ });
    expect(link).toHaveAttribute("href", "/issues/issue-1");
    expect(screen.getByText("In progress")).toBeInTheDocument();
    expect(fetchJson).toHaveBeenCalledWith("/api/issues?eco=eco-1", expect.anything());
  });

  it("draws nothing for a record that answers no issue", async () => {
    fetchJson.mockResolvedValue({ issues: [] });
    const { container } = render(<LinkedIssues url="/api/issues?eco=eco-1" />);
    await waitFor(() => expect(fetchJson).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("asks nothing where the workspace has switched Issues off", () => {
    sections.issues = false;
    const { container } = render(<LinkedIssues url="/api/issues?eco=eco-1" />);
    expect(fetchJson).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });
});
