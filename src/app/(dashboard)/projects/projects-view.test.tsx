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
  useWorkspaceSections: () => ({ projects: true, changeLog: true, leadTimes: true, issues: true }),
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
// One project type, whose stage moves name an approver: the board as every
// workspace starts.
const types = [entry("product", "Product development", 0, { stageApproval: true })];
const stages = [
  entry("design", "Design", 0, { projectTypeId: "product" }),
  entry("testing", "Testing", 1, { projectTypeId: "product" }),
  entry("launched", "Launched", 2, { projectTypeId: "product", isDone: true }),
];
// A second kind of work, with stages of its own and no approver to name.
const twoTypes = [...types, entry("docs", "Documentation", 1, { stageApproval: false })];
const twoTypesStages = [
  ...stages,
  entry("draft", "Draft", 0, { projectTypeId: "docs" }),
  entry("review", "Review", 1, { projectTypeId: "docs" }),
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
  issueCounts = {};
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
    // How many issues each card answers, and which, from the Issues section.
    if (url === "/api/issues/link-counts") return { projects: issueCounts };
    if (url === `/api/issues/${ISSUE.id}`) return ISSUE;
    if (url.startsWith("/api/issues?project=")) return { issues: [] };
    return {
      project: board.projects.find((p) => url.endsWith(p.id)),
      updates: [],
      changes: [],
      people,
    };
  });
});

/** Issues answered per card, as the Issues section reports them. */
let issueCounts: Record<string, number> = {};
/** An issue a project can be started from. */
const ISSUE = {
  id: "11111111-1111-4111-8111-111111111111",
  number: 7,
  title: "Arm sags under load",
  body: "Reported by two customers.",
  customer: "Acme",
};

const show = (over: Partial<Parameters<typeof ProjectsView>[0]> = {}) =>
  render(
    <ProjectsView lines={lines} types={types} stages={stages} initialProjectId={null} {...over} />
  );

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

  it("marks a card whose lead has paused their reminders, naming the cover", async () => {
    board.projects[1] = card("table", "X-table", {
      leadRemindersPaused: { leadId: "u-ana", until: "2027-01-15", coverId: "u-raul" },
    });
    show();
    await screen.findByText("X-table");

    const notes = screen.getAllByText(/Lead's reminders paused until/);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toHaveTextContent("Raul Gomez covering");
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

  describe("with more than one project type", () => {
    const showTwo = () => show({ types: twoTypes, stages: twoTypesStages });
    const menuItems = async () =>
      (await screen.findAllByRole("menuitem")).map((item) => item.textContent);

    beforeEach(() => {
      board.projects.push(
        card("manual", "Saw manual", { stageId: "draft", targetDate: "2027-01-10" })
      );
    });

    it("says what kind of work each card is, and keeps one kind together", async () => {
      showTwo();
      await screen.findByText("Saw manual");

      // Product development first (Design, then Testing), then Documentation.
      expect(cardNames("Cutting")).toEqual(["X-table", "MEGA cutting arm", "Saw manual"]);
      expect(within(column("Cutting")).getByText("Documentation")).toBeInTheDocument();
      expect(within(column("Cutting")).getAllByText("Product development")).toHaveLength(2);
    });

    it("does not name the type on a board that has only one", async () => {
      show();
      await screen.findByText("X-table");

      expect(screen.queryByText("Product development")).not.toBeInTheDocument();
    });

    it("offers a card the stages of its own type, and the other type under Change type", async () => {
      const user = userEvent.setup();
      showTwo();

      await user.click(await screen.findByRole("button", { name: "Move Saw manual to…" }));

      const items = await menuItems();
      expect(items).toEqual(expect.arrayContaining(["Draft", "Review", "Product development…"]));
      expect(items).not.toEqual(expect.arrayContaining(["Design"]));
      expect(items).not.toEqual(expect.arrayContaining(["Documentation…"]));
    });

    it("moves at once, with nothing to ask, where the type names no approver", async () => {
      const user = userEvent.setup();
      const sent: Array<{ url: string; body: unknown }> = [];
      mutate = async (url, options) => {
        sent.push({ url, body: options.body });
        return { stageId: "review" };
      };
      showTwo();

      await user.click(await screen.findByRole("button", { name: "Move Saw manual to…" }));
      await user.click(await screen.findByRole("menuitem", { name: "Review" }));

      await waitFor(() =>
        expect(sent).toEqual([{ url: "/api/projects/manual/stage", body: { stageId: "review" } }])
      );
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("changes a card's type by asking which of the new type's stages it starts in", async () => {
      const user = userEvent.setup();
      const sent: Array<{ url: string; body: unknown }> = [];
      mutate = async (url, options) => {
        sent.push({ url, body: options.body });
        return { stageId: "draft" };
      };
      showTwo();

      await user.click(await screen.findByRole("button", { name: "Move X-table to…" }));
      await user.click(await screen.findByRole("menuitem", { name: "Documentation…" }));

      const dialog = await screen.findByRole("dialog");
      expect(
        within(dialog).getByRole("heading", { name: "Change type to Documentation" })
      ).toBeInTheDocument();
      // Documentation names no approver, so there is nobody to ask for.
      expect(within(dialog).queryByLabelText("Approved by")).not.toBeInTheDocument();

      await user.click(within(dialog).getByLabelText("Stage"));
      await user.click(await screen.findByRole("option", { name: "Review" }));
      await user.click(within(dialog).getByRole("button", { name: "Move to Review" }));

      await waitFor(() =>
        expect(sent).toEqual([{ url: "/api/projects/table/stage", body: { stageId: "review" } }])
      );
    });

    it("asks who approved a change into a type that names an approver", async () => {
      const user = userEvent.setup();
      const sent: Array<{ url: string; body: unknown }> = [];
      mutate = async (url, options) => {
        sent.push({ url, body: options.body });
        return { stageId: "design" };
      };
      showTwo();

      await user.click(await screen.findByRole("button", { name: "Move Saw manual to…" }));
      await user.click(await screen.findByRole("menuitem", { name: "Product development…" }));

      const dialog = await screen.findByRole("dialog");
      // Starts on the type's first stage; cannot be sent with nobody named.
      expect(within(dialog).getByRole("button", { name: "Move to Design" })).toBeDisabled();
      await user.click(within(dialog).getByLabelText("Approved by"));
      await user.click(await screen.findByRole("option", { name: "Raul Gomez" }));
      await user.click(within(dialog).getByRole("button", { name: "Move to Design" }));

      await waitFor(() =>
        expect(sent).toEqual([
          {
            url: "/api/projects/manual/stage",
            body: { stageId: "design", approvedById: "u-raul" },
          },
        ])
      );
    });

    it("asks a new project for its type, and offers that type's stages", async () => {
      const user = userEvent.setup();
      showTwo();
      await screen.findByText("X-table");

      await user.click(screen.getByRole("button", { name: "New project" }));
      const dialog = await screen.findByRole("dialog");

      await user.click(within(dialog).getByLabelText("Stage"));
      expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual([
        "Design",
        "Testing",
        "Launched",
      ]);
      await user.keyboard("{Escape}");

      await user.click(within(dialog).getByLabelText("Type"));
      await user.click(await screen.findByRole("option", { name: "Documentation" }));
      await user.click(within(dialog).getByLabelText("Stage"));
      expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual([
        "Draft",
        "Review",
      ]);
    });

    it("does not ask a new project for a type when there is only one", async () => {
      const user = userEvent.setup();
      show();
      await screen.findByText("X-table");

      await user.click(screen.getByRole("button", { name: "New project" }));
      const dialog = await screen.findByRole("dialog");

      expect(within(dialog).queryByLabelText("Type")).not.toBeInTheDocument();
      expect(within(dialog).getByLabelText("Stage")).toBeInTheDocument();
    });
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

describe("ProjectsView and the issues a project answers", () => {
  it("says on a card how many reported issues it answers, and only where there are any", async () => {
    issueCounts = { arm: 2 };
    show();

    expect(await screen.findByText("From 2 issues")).toBeInTheDocument();
    expect(screen.getAllByText(/^From \d+ issues?$/)).toHaveLength(1);
  });

  it("opens New project filled in from the issue it was started from", async () => {
    window.history.replaceState(null, "", `/projects?new=1&issue=${ISSUE.id}`);
    show();

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Started from ISS-0007/)).toBeInTheDocument();
    expect(within(dialog).getByDisplayValue("Arm sags under load")).toBeInTheDocument();
    expect(within(dialog).getByDisplayValue("Reported by two customers.")).toBeInTheDocument();
    expect(within(dialog).getByDisplayValue("Acme")).toBeInTheDocument();
    // Taken out of the address, so a reload does not start it again.
    expect(window.location.search).toBe("");
  });
});

describe("ProjectsView, sent from an issue to a board that is not set up", () => {
  it("says why no project can be started, where the form would have opened", async () => {
    window.history.replaceState(null, "", `/projects?new=1&issue=${ISSUE.id}`);
    show({ lines: [] });

    await waitFor(() =>
      expect(toastCalls.error).toHaveBeenCalledWith(
        expect.stringContaining("A project cannot be started yet")
      )
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
