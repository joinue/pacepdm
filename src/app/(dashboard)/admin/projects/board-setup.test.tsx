import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BoardSetup } from "./board-setup";
import type { BoardListItem } from "@/lib/project-store";

/**
 * The board's two lists. What is worth a test: that reordering writes a
 * position only for the rows that moved, that a refused archive says why and
 * keeps the row, and that a stage's extra fields are sent only for stages.
 */

const fetchJson = vi.hoisted(() => vi.fn());
const toastCalls = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/lib/api-client", () => ({
  fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));
vi.mock("sonner", () => ({ toast: toastCalls }));

const item = (id: string, name: string, sortOrder: number, over = {}): BoardListItem => ({
  id,
  name,
  tone: "muted",
  sortOrder,
  archivedAt: null,
  ...over,
});

const lines = [
  item("cutting", "Cutting", 0),
  item("mounting", "Mounting", 1),
  item("grind", "Grinding", 2),
];
const stages = [
  item("design", "Design", 0, { exitCriteria: "Drawings checked by the VP.", isDone: false }),
  item("launched", "Launched", 1, { exitCriteria: null, isDone: true }),
];

const sent = () =>
  fetchJson.mock.calls.map(([url, options]) => ({
    url,
    method: options?.method ?? "GET",
    body: options?.body,
  }));

const section = (title: string) => screen.getByRole("heading", { name: title }).closest("section")!;
const order = (title: string) =>
  within(section(title))
    .getAllByRole("button", { name: /^Edit / })
    .map((button) => button.getAttribute("aria-label")!.replace("Edit ", ""));

beforeEach(() => {
  vi.clearAllMocks();
  fetchJson.mockResolvedValue({});
});

describe("BoardSetup", () => {
  it("lists product lines and stages, with a stage's exit criteria and finished mark", () => {
    render(<BoardSetup lines={lines} stages={stages} />);

    expect(order("Product lines")).toEqual(["Cutting", "Mounting", "Grinding"]);
    expect(screen.getByText("Drawings checked by the VP.")).toBeInTheDocument();
    expect(screen.getByText("Finished: no weekly update")).toBeInTheDocument();
  });

  it("moves a row and writes a position only for the rows that changed place", async () => {
    const user = userEvent.setup();
    render(<BoardSetup lines={lines} stages={stages} />);

    await user.click(screen.getByRole("button", { name: "Move Grinding up" }));

    expect(order("Product lines")).toEqual(["Cutting", "Grinding", "Mounting"]);
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()).toEqual([
      { url: "/api/product-lines/grind", method: "PATCH", body: { sortOrder: 1 } },
      { url: "/api/product-lines/mounting", method: "PATCH", body: { sortOrder: 2 } },
    ]);
  });

  it("reads the list back when a reorder is refused", async () => {
    const user = userEvent.setup();
    fetchJson.mockImplementation(async (_url: string, options?: { method?: string }) => {
      if (options?.method === "PATCH") throw new Error("You cannot change the board's setup.");
      return { lines };
    });
    render(<BoardSetup lines={lines} stages={stages} />);

    await user.click(screen.getByRole("button", { name: "Move Grinding up" }));

    await waitFor(() =>
      expect(toastCalls.error).toHaveBeenCalledWith("You cannot change the board's setup.")
    );
    await waitFor(() =>
      expect(order("Product lines")).toEqual(["Cutting", "Mounting", "Grinding"])
    );
  });

  it("keeps a line that cannot be archived, and says why", async () => {
    const user = userEvent.setup();
    fetchJson.mockRejectedValue(new Error("3 projects are still in Cutting. Move them first."));
    render(<BoardSetup lines={lines} stages={stages} />);

    await user.click(screen.getByRole("button", { name: "Archive Cutting" }));
    await user.click(await screen.findByRole("button", { name: "Archive" }));

    await waitFor(() =>
      expect(toastCalls.error).toHaveBeenCalledWith(
        "3 projects are still in Cutting. Move them first."
      )
    );
    expect(order("Product lines")).toContain("Cutting");
  });

  it("adds a stage with its exit criteria and finished flag", async () => {
    const user = userEvent.setup();
    fetchJson.mockResolvedValue(item("pilot", "Pilot", 2, { exitCriteria: "Ten units built." }));
    render(<BoardSetup lines={lines} stages={stages} />);

    await user.click(screen.getByRole("button", { name: "Add stage" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Name"), "Pilot");
    await user.type(within(dialog).getByLabelText("Exit criteria"), "Ten units built.");
    expect(within(dialog).getByLabelText("Colour")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Add stage" }));

    await waitFor(() => expect(order("Stages")).toEqual(["Design", "Launched", "Pilot"]));
    expect(sent()).toEqual([
      {
        url: "/api/project-stages",
        method: "POST",
        body: { name: "Pilot", tone: "muted", exitCriteria: "Ten units built.", isDone: false },
      },
    ]);
  });
});
