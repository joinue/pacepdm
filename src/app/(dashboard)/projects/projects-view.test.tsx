import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ProjectsView } from "./projects-view";
import type { BoardListEntry, BoardProject } from "./board-model";

/**
 * The board's decisions, as a person meets them: which card is in which
 * column and in what order, that a late card says so, that a refused move
 * puts the card back with the server's reason, that opening a card is
 * linkable, and that someone who can only read the board is offered nothing
 * they cannot do.
 */

const fetchJson = vi.hoisted(() => vi.fn());
const toastCalls = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const session = vi.hoisted(() => ({ permissions: [] as string[] }));

vi.mock("@/lib/api-client", () => ({
  fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
  ApiError: class extends Error {},
}));
vi.mock("sonner", () => ({ toast: toastCalls }));
vi.mock("@/components/providers/tenant-provider", () => ({
  useTenantUser: () => ({ id: "u-ana", fullName: "Ana", permissions: session.permissions }),
}));

const entry = (id: string, name: string, sortOrder: number, over = {}): BoardListEntry => ({
  id,
  name,
  tone: "muted",
  sortOrder,
  archivedAt: null,
  ...over,
});
const lines = [entry("cutting", "Cutting", 0), entry("mounting", "Mounting", 1)];
const stages = [
  entry("design", "Design", 0),
  entry("testing", "Testing", 1),
  entry("launched", "Launched", 2, { isDone: true }),
];

const card = (id: string, name: string, over: Partial<BoardProject> = {}): BoardProject => ({
  id,
  name,
  description: null,
  productLineId: "cutting",
  stageId: "design",
  leadId: "u-ana",
  health: "ON_TRACK",
  sourcing: null,
  isAccessory: false,
  customerName: null,
  targetDate: "2027-03-15",
  baselineTargetDate: "2027-03-15",
  lastUpdateAt: null,
  createdAt: "2027-01-04T16:00:00Z",
  archivedAt: null,
  memberIds: [],
  updateOverdue: false,
  ...over,
});

const people = [
  { id: "u-ana", fullName: "Ana Ruiz" },
  { id: "u-raul", fullName: "Raul Gomez" },
];

let board: { projects: BoardProject[]; people: typeof people };
let mutate: (url: string, options: { method?: string; body?: unknown }) => Promise<unknown>;

beforeEach(() => {
  vi.clearAllMocks();
  session.permissions = ["project.view", "project.edit"];
  window.history.replaceState(null, "", "/projects");
  board = {
    projects: [
      card("arm", "MEGA cutting arm", { stageId: "testing", updateOverdue: true }),
      card("table", "X-table", { targetDate: "2027-02-01" }),
      card("press", "TP press dies", { productLineId: "mounting" }),
    ],
    people,
  };
  mutate = async () => ({});
  fetchJson.mockImplementation(async (url: string, options: { method?: string } = {}) => {
    if (options.method && options.method !== "GET") return mutate(url, options);
    if (url === "/api/projects") return structuredClone(board);
    if (url === "/api/projects/people") return { people };
    return {
      project: board.projects.find((p) => url.endsWith(p.id)),
      updates: [],
      changes: [],
      people,
    };
  });
});

const show = (over: Partial<Parameters<typeof ProjectsView>[0]> = {}) =>
  render(<ProjectsView lines={lines} stages={stages} initialProjectId={null} {...over} />);

const column = (name: string) => screen.getByRole("region", { name });
const cardNames = (name: string) =>
  within(column(name))
    .getAllByRole("button")
    .map((button) => button.textContent)
    .filter((text) => board.projects.some((p) => p.name === text));

describe("ProjectsView", () => {
  it("puts each card in its product line's column, by stage and then by date", async () => {
    show();
    await screen.findByText("MEGA cutting arm");

    // X-table is in Design, which comes before Testing.
    expect(cardNames("Cutting")).toEqual(["X-table", "MEGA cutting arm"]);
    expect(cardNames("Mounting")).toEqual(["TP press dies"]);
  });

  it("gives no column to a product line with nothing in it, but still offers it", async () => {
    const user = userEvent.setup();
    show({ lines: [...lines, entry("grinding", "Grinding", 2)] });
    await screen.findByText("MEGA cutting arm");

    expect(
      screen.getAllByRole("region").map((region) => region.getAttribute("aria-label"))
    ).toEqual(["Cutting", "Mounting"]);

    // The line is still somewhere a card can be put.
    await user.click(screen.getByRole("button", { name: "Move X-table to…" }));
    expect(await screen.findByRole("menuitem", { name: "Grinding" })).toBeInTheDocument();
  });

  it("drops a column when its last card leaves, and shows the one it went to", async () => {
    const user = userEvent.setup();
    show({ lines: [...lines, entry("grinding", "Grinding", 2)] });
    await screen.findByText("TP press dies");

    await user.click(screen.getByRole("button", { name: "Move TP press dies to…" }));
    await user.click(await screen.findByRole("menuitem", { name: "Grinding" }));

    await waitFor(() => expect(cardNames("Grinding")).toEqual(["TP press dies"]));
    expect(screen.queryByRole("region", { name: "Mounting" })).not.toBeInTheDocument();
  });

  it("says there are no projects yet, and offers the first, when the board is empty", async () => {
    board.projects = [];
    show();

    expect(await screen.findByText("No projects yet")).toBeInTheDocument();
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "New project" }).length).toBeGreaterThan(0);
  });

  it("says so on a card whose weekly update is overdue, and only there", async () => {
    show();
    await screen.findByText("MEGA cutting arm");

    expect(screen.getAllByText("Update overdue")).toHaveLength(1);
    expect(within(column("Cutting")).getByText("Update overdue")).toBeInTheDocument();
  });

  it("puts a card back, with the server's reason, when a move is refused", async () => {
    const user = userEvent.setup();
    mutate = async () => {
      throw new Error("That product line does not exist, or has been archived.");
    };
    show();
    await screen.findByText("X-table");

    await user.click(screen.getByRole("button", { name: "Move X-table to…" }));
    await user.click(await screen.findByRole("menuitem", { name: "Mounting" }));

    await waitFor(() =>
      expect(toastCalls.error).toHaveBeenCalledWith(
        "That product line does not exist, or has been archived."
      )
    );
    expect(cardNames("Cutting")).toEqual(["X-table", "MEGA cutting arm"]);
    expect(cardNames("Mounting")).toEqual(["TP press dies"]);
  });

  it("moves a card to another product line and tells the server", async () => {
    const user = userEvent.setup();
    const sent: Array<{ url: string; body: unknown }> = [];
    mutate = async (url, options) => {
      sent.push({ url, body: options.body });
      return { productLineId: "mounting" };
    };
    show();
    await screen.findByText("X-table");

    await user.click(screen.getByRole("button", { name: "Move X-table to…" }));
    await user.click(await screen.findByRole("menuitem", { name: "Mounting" }));

    await waitFor(() => expect(cardNames("Mounting")).toContain("X-table"));
    expect(sent).toEqual([{ url: "/api/projects/table", body: { productLineId: "mounting" } }]);
  });

  it("asks who approved a stage move before sending it", async () => {
    const user = userEvent.setup();
    const sent: Array<{ url: string; body: unknown }> = [];
    mutate = async (url, options) => {
      sent.push({ url, body: options.body });
      return { stageId: "testing" };
    };
    show();
    await screen.findByText("X-table");

    await user.click(screen.getByRole("button", { name: "Move X-table to…" }));
    await user.click(await screen.findByRole("menuitem", { name: "Testing" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Move to Testing" })).toBeDisabled();
    expect(sent).toEqual([]);

    // Named, so a screen reader says what the dropdown is for.
    await user.click(within(dialog).getByLabelText("Approved by"));
    await user.click(await screen.findByRole("option", { name: "Raul Gomez" }));
    await user.click(within(dialog).getByRole("button", { name: "Move to Testing" }));

    await waitFor(() =>
      expect(sent).toEqual([
        { url: "/api/projects/table/stage", body: { stageId: "testing", approvedById: "u-raul" } },
      ])
    );
  });

  it("names every field of the new-project form, dropdowns and the contributor list included", async () => {
    const user = userEvent.setup();
    show();
    await screen.findByText("X-table");

    await user.click(screen.getByRole("button", { name: "New project" }));
    const dialog = await screen.findByRole("dialog");

    for (const label of [
      "Name",
      "Product line",
      "Stage",
      "Lead",
      "Target date",
      "Customer (optional)",
      "Built or sourced (optional)",
      "Description (optional)",
    ]) {
      expect(within(dialog).getByLabelText(label)).toBeInTheDocument();
    }
    expect(within(dialog).getByRole("group", { name: "Contributors" })).toBeInTheDocument();
  });

  it("opens a card in the drawer and puts it in the address, so it can be linked to", async () => {
    const user = userEvent.setup();
    show();

    await user.click(await screen.findByRole("button", { name: "X-table" }));

    expect(window.location.search).toBe("?project=table");
    expect(await screen.findByRole("heading", { name: "X-table" })).toBeInTheDocument();
    expect(fetchJson).toHaveBeenCalledWith("/api/projects/table", expect.anything());
  });

  it("opens straight onto the card a link names", async () => {
    show({ initialProjectId: "press" });

    expect(await screen.findByRole("heading", { name: "TP press dies" })).toBeInTheDocument();
    expect(await screen.findByText("This week’s update")).toBeInTheDocument();
  });

  it("offers nothing to change to someone who can only read the board", async () => {
    session.permissions = ["project.view"];
    show();
    await screen.findByText("X-table");

    expect(screen.queryByRole("button", { name: "New project" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Move X-table to…" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Board setup" })).not.toBeInTheDocument();
  });

  it("says what to do when the board has no product lines", () => {
    session.permissions = ["project.view", "project.configure"];
    show({ lines: [] });

    expect(screen.getByText("The board has no columns yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add product lines" })).toHaveAttribute(
      "href",
      "/admin/projects"
    );
  });
});
