import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BoardSetup } from "./board-setup";
import { CUSTOM_COLOUR_START, type ReportingFormState } from "@/lib/projects";
import type { BoardListItem } from "@/lib/project-store";

/**
 * The board's lists. What is worth a test: that reordering writes a
 * position only for the rows that moved, that a refused archive says why and
 * keeps the row, that a stage's extra fields are sent only for stages, and
 * that a stage is added to the project type it was added under.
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
const types = [item("product", "Product development", 0, { stageApproval: true })];
const stages = [
  item("design", "Design", 0, {
    projectTypeId: "product",
    exitCriteria: "Drawings checked by the VP.",
    isDone: false,
  }),
  item("launched", "Launched", 1, { projectTypeId: "product", exitCriteria: null, isDone: true }),
];
// A second kind of work, with one stage of its own.
const docs = item("docs", "Documentation", 1, { stageApproval: false });
const draft = item("draft", "Draft", 0, { projectTypeId: "docs" });

const people = [
  { id: "u-raul", fullName: "Raul Gomez" },
  { id: "u-owner", fullName: "Mo Salah" },
];
const reporting: ReportingFormState = {
  reportingEnabled: false,
  reportingSince: null,
  timezone: "America/Phoenix",
  updateDueDow: 5,
  updateDueTime: "12:00",
  workdayStart: "08:00",
  workdayEnd: "17:00",
  leadReminderDow: 1,
  leadReminderTime: "09:00",
  chaseDow: 2,
  chaseTime: "09:00",
  digestDow: 1,
  digestTime: "09:00",
  newCardGraceDays: 2,
  missedWeeksToEscalate: 2,
  chaseUserIds: [],
  escalateUserIds: [],
  alertUserIds: [],
  digestUserIds: [],
};

const show = (
  over: Partial<ReportingFormState> = {},
  boardLines = lines,
  boardTypes = types,
  boardStages = stages
) =>
  render(
    <BoardSetup
      lines={boardLines}
      types={boardTypes}
      stages={boardStages}
      reporting={{ ...reporting, ...over }}
      people={people}
    />
  );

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
/** One project type's block: its own row, then its stages. */
const typeCard = (name: string) => screen.getByRole("group", { name });
const stagesOf = (name: string) =>
  within(typeCard(name))
    .getAllByRole("button", { name: /^Edit / })
    .map((button) => button.getAttribute("aria-label")!.replace("Edit ", ""))
    .filter((stage) => stage !== name);

beforeEach(() => {
  vi.clearAllMocks();
  fetchJson.mockResolvedValue({});
});

describe("BoardSetup", () => {
  it("lists product lines and stages, with a stage's exit criteria and finished mark", () => {
    show();

    expect(order("Product lines")).toEqual(["Cutting", "Mounting", "Grinding"]);
    expect(screen.getByText("Drawings checked by the VP.")).toBeInTheDocument();
    expect(screen.getByText("Finished: no weekly update")).toBeInTheDocument();
  });

  it("moves a row and writes a position only for the rows that changed place", async () => {
    const user = userEvent.setup();
    show();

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
    show();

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
    show();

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
    show();

    await user.click(screen.getByRole("button", { name: "Add stage" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Name"), "Pilot");
    await user.type(within(dialog).getByLabelText("Exit criteria"), "Ten units built.");
    expect(within(dialog).getByLabelText("Colour")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Add stage" }));

    await waitFor(() =>
      expect(stagesOf("Product development")).toEqual(["Design", "Launched", "Pilot"])
    );
    expect(sent()).toEqual([
      {
        url: "/api/project-stages",
        method: "POST",
        body: {
          name: "Pilot",
          tone: "muted",
          exitCriteria: "Ten units built.",
          isDone: false,
          projectTypeId: "product",
        },
      },
    ]);
  });
});

describe("project types", () => {
  const showTwo = () => show({}, lines, [...types, docs], [...stages, draft]);

  it("shows each type with its own stages, and what it asks of a stage move", () => {
    showTwo();

    expect(order("Project types")).toEqual([
      "Product development",
      "Design",
      "Launched",
      "Documentation",
      "Draft",
    ]);
    expect(stagesOf("Product development")).toEqual(["Design", "Launched"]);
    expect(stagesOf("Documentation")).toEqual(["Draft"]);
    expect(
      within(typeCard("Product development")).getByText("A stage move names who approved it.")
    ).toBeInTheDocument();
    expect(
      within(typeCard("Documentation")).getByText("Stage moves need no approver.")
    ).toBeInTheDocument();
  });

  it("adds a type, which starts with no stages and names no approver", async () => {
    const user = userEvent.setup();
    fetchJson.mockResolvedValue(
      item("quality", "Quality improvement", 1, { stageApproval: false })
    );
    show();

    await user.click(screen.getByRole("button", { name: "Add project type" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Name"), "Quality improvement");
    expect(
      within(dialog).getByRole("checkbox", { name: /A stage move must name who approved it/ })
    ).not.toBeChecked();
    await user.click(within(dialog).getByRole("button", { name: "Add project type" }));

    await waitFor(() => expect(typeCard("Quality improvement")).toBeInTheDocument());
    expect(sent()).toEqual([
      {
        url: "/api/project-types",
        method: "POST",
        body: { name: "Quality improvement", tone: "muted", stageApproval: false },
      },
    ]);
    expect(within(typeCard("Quality improvement")).getByText(/No stages yet/)).toBeInTheDocument();
  });

  it("adds a stage to the type it was added under, not to another", async () => {
    const user = userEvent.setup();
    fetchJson.mockResolvedValue(item("review", "Review", 1, { projectTypeId: "docs" }));
    showTwo();

    await user.click(within(typeCard("Documentation")).getByRole("button", { name: "Add stage" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Name"), "Review");
    await user.click(within(dialog).getByRole("button", { name: "Add stage" }));

    await waitFor(() => expect(stagesOf("Documentation")).toEqual(["Draft", "Review"]));
    expect(stagesOf("Product development")).toEqual(["Design", "Launched"]);
    expect(sent()[0].body).toMatchObject({ name: "Review", projectTypeId: "docs" });
  });

  it("changes whether a type's stage moves name an approver", async () => {
    const user = userEvent.setup();
    fetchJson.mockResolvedValue({ ...docs, stageApproval: true });
    showTwo();

    await user.click(screen.getByRole("button", { name: "Edit Documentation" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("checkbox", { name: /A stage move must name who approved it/ })
    );
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(
        within(typeCard("Documentation")).getByText("A stage move names who approved it.")
      ).toBeInTheDocument()
    );
    expect(sent()).toEqual([
      {
        url: "/api/project-types/docs",
        method: "PATCH",
        body: { name: "Documentation", tone: "muted", stageApproval: true },
      },
    ]);
  });

  it("reorders a type among types, and a stage among its own type's stages", async () => {
    const user = userEvent.setup();
    showTwo();

    await user.click(screen.getByRole("button", { name: "Move Documentation up" }));
    await user.click(screen.getByRole("button", { name: "Move Launched up" }));

    await waitFor(() => expect(sent()).toHaveLength(4));
    expect(sent()).toEqual([
      { url: "/api/project-types/docs", method: "PATCH", body: { sortOrder: 0 } },
      { url: "/api/project-types/product", method: "PATCH", body: { sortOrder: 1 } },
      { url: "/api/project-stages/launched", method: "PATCH", body: { sortOrder: 0 } },
      { url: "/api/project-stages/design", method: "PATCH", body: { sortOrder: 1 } },
    ]);
    expect(stagesOf("Product development")).toEqual(["Launched", "Design"]);
    expect(stagesOf("Documentation")).toEqual(["Draft"]);
  });

  it("keeps a type that cannot be archived, and says why", async () => {
    const user = userEvent.setup();
    fetchJson.mockRejectedValue(
      new Error("2 projects are still in Documentation. Move them first.")
    );
    showTwo();

    await user.click(screen.getByRole("button", { name: "Archive Documentation" }));
    await user.click(await screen.findByRole("button", { name: "Archive" }));

    await waitFor(() =>
      expect(toastCalls.error).toHaveBeenCalledWith(
        "2 projects are still in Documentation. Move them first."
      )
    );
    expect(typeCard("Documentation")).toBeInTheDocument();
    expect(sent()).toEqual([{ url: "/api/project-types/docs", method: "DELETE", body: undefined }]);
  });

  it("says what to do on a board with no types at all", () => {
    show({}, lines, [], []);

    expect(screen.getByText("No project types")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add project type" })).toBeInTheDocument();
  });
});

describe("a colour of the workspace's own", () => {
  // The colour's six digits as someone pastes them: no "#", upper case.
  const pasted = CUSTOM_COLOUR_START.slice(1).toUpperCase();

  it("is offered beside the named colours, and sent as # and six digits", async () => {
    const user = userEvent.setup();
    fetchJson.mockResolvedValue(item("inst", "Instruments", 3, { tone: CUSTOM_COLOUR_START }));
    show();

    await user.click(screen.getByRole("button", { name: "Add product line" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByLabelText("Name"));
    await user.paste("Instruments");
    expect(within(dialog).queryByLabelText("Custom colour")).not.toBeInTheDocument();

    await user.click(within(dialog).getByLabelText("Colour"));
    await user.click(await screen.findByRole("option", { name: "Custom colour…" }));
    const field = within(dialog).getByLabelText("Custom colour");
    const add = within(dialog).getByRole("button", { name: "Add product line" });

    // Nothing typed is not a colour: say what one looks like, and do not save.
    await user.clear(field);
    expect(add).toBeDisabled();
    expect(within(dialog).getByText(/six hex digits, like/)).toBeInTheDocument();
    await user.type(field, "12345g");
    expect(add).toBeDisabled();

    await user.clear(field);
    await user.paste(pasted);
    expect(add).toBeEnabled();
    await user.click(add);

    await waitFor(() => expect(order("Product lines")).toContain("Instruments"));
    expect(sent()).toEqual([
      {
        url: "/api/product-lines",
        method: "POST",
        body: { name: "Instruments", tone: CUSTOM_COLOUR_START },
      },
    ]);
  });

  it("opens a line on the colour it has, and can go back to a named one", async () => {
    const user = userEvent.setup();
    fetchJson.mockResolvedValue(item("cutting", "Cutting", 0, { tone: "success" }));
    show({}, [item("cutting", "Cutting", 0, { tone: CUSTOM_COLOUR_START }), lines[1]]);

    await user.click(screen.getByRole("button", { name: "Edit Cutting" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("Custom colour")).toHaveValue(CUSTOM_COLOUR_START);
    expect(within(dialog).getByLabelText("Colour picker")).toHaveValue(CUSTOM_COLOUR_START);

    await user.click(within(dialog).getByLabelText("Colour"));
    await user.click(await screen.findByRole("option", { name: "Green" }));
    expect(within(dialog).queryByLabelText("Custom colour")).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toEqual({
      url: "/api/product-lines/cutting",
      method: "PATCH",
      body: { name: "Cutting", tone: "success" },
    });
  });
});

describe("weekly reporting", () => {
  const section = () =>
    screen.getByRole("heading", { name: "Weekly reporting" }).closest("section")!;
  const button = (name: string) => within(section()).getByRole("button", { name });
  /** The people one message goes to. */
  const sentTo = (list: string) =>
    within(section()).getByRole("group", { name: `${list}: sent to` });
  /** Tick or untick one person in a message's "Add" menu, then close it. */
  const pick = async (user: ReturnType<typeof userEvent.setup>, list: string, person: string) => {
    await user.click(button(`Add people to ${list}`));
    await user.click(await screen.findByRole("menuitemcheckbox", { name: person }));
    await user.keyboard("{Escape}");
  };

  it("is off until someone switches it on, and says when the clock will start", async () => {
    const user = userEvent.setup();
    show();

    expect(within(section()).getByText("Off")).toBeInTheDocument();
    // Nothing has changed yet, so there is nothing to save.
    expect(within(section()).queryByRole("region", { name: "Unsaved changes" })).toBeNull();

    await user.click(within(section()).getByRole("switch", { name: /Send reminders and digests/ }));

    expect(within(section()).getByText(/The clock starts when you save/)).toBeInTheDocument();
    expect(button("Save and switch on")).toBeEnabled();
    expect(within(section()).getByText(/Unsaved changes/)).toBeInTheDocument();
  });

  it("saves the whole form, with the people chosen for each message", async () => {
    const user = userEvent.setup();
    const on = {
      ...reporting,
      reportingEnabled: true,
      reportingSince: "2027-01-04T16:00:00.000Z",
      chaseUserIds: ["u-raul"],
    };
    fetchJson.mockResolvedValue(on);
    show();

    await user.click(within(section()).getByRole("switch", { name: /Send reminders and digests/ }));
    await pick(user, "Chase list", "Raul Gomez");
    await user.click(button("Save and switch on"));

    await waitFor(() => expect(toastCalls.success).toHaveBeenCalledWith("Reporting is on"));
    const values: Partial<ReportingFormState> = { ...reporting };
    delete values.reportingSince;
    expect(sent()).toEqual([
      {
        url: "/api/project-settings",
        method: "PUT",
        body: { ...values, reportingEnabled: true, chaseUserIds: ["u-raul"] },
      },
    ]);
    expect(within(section()).getByText(/^On\s+since/)).toBeInTheDocument();
    expect(within(section()).queryByRole("region", { name: "Unsaved changes" })).toBeNull();
  });

  it("stays off and gives the server's reason when switching on is refused", async () => {
    const user = userEvent.setup();
    fetchJson.mockRejectedValue(new Error("Choose a timezone before switching reporting on."));
    show({ timezone: "" });

    await user.click(within(section()).getByRole("switch", { name: /Send reminders and digests/ }));
    // Said beside the field before the server has to.
    expect(within(section()).getByLabelText("Timezone")).toBeInvalid();
    await user.click(button("Save and switch on"));

    await waitFor(() =>
      expect(toastCalls.error).toHaveBeenCalledWith(
        "Choose a timezone before switching reporting on."
      )
    );
    expect(within(section()).getByText("Off")).toBeInTheDocument();
  });

  it("lets an admin pick the workspace's timezone, saved before the rest", async () => {
    const user = userEvent.setup();
    fetchJson.mockImplementation((url: string) =>
      Promise.resolve(
        url === "/api/settings/timezone"
          ? { timezone: "Europe/Berlin" }
          : { ...reporting, timezone: "Europe/Berlin" }
      )
    );
    render(
      <BoardSetup
        lines={lines}
        types={types}
        stages={stages}
        reporting={reporting}
        people={people}
        canSetTimezone
      />
    );

    await user.click(within(section()).getByRole("combobox", { name: "Timezone" }));
    await user.keyboard("Berlin");
    await user.click(await screen.findByRole("option", { name: /Berlin/ }));
    await user.click(button("Save changes"));

    await waitFor(() => expect(toastCalls.success).toHaveBeenCalled());
    expect(sent().map(({ url }) => url)).toEqual([
      "/api/settings/timezone",
      "/api/project-settings",
    ]);
    expect(sent()[0].body).toEqual({ timezone: "Europe/Berlin" });
  });

  it("Discard puts the form back as it was saved", async () => {
    const user = userEvent.setup();
    show();

    await user.click(within(section()).getByRole("switch", { name: /Send reminders and digests/ }));
    await user.click(button("Discard"));

    expect(
      within(section()).getByRole("switch", { name: /Send reminders and digests/ })
    ).not.toBeChecked();
    expect(within(section()).queryByRole("region", { name: "Unsaved changes" })).toBeNull();
    expect(sent()).toEqual([]);
  });

  it("shows the timezone read-only to someone who cannot change workspace settings", () => {
    show();
    expect(within(section()).getByLabelText("Timezone")).toHaveAttribute("readonly");
  });

  it("names every field, so each can be reached by its label", () => {
    show();

    for (const label of [
      "Timezone",
      "Working hours",
      "Working hours end",
      "Update due",
      "Update due: time",
      "Grace for a new card",
      "Reminder to the lead",
      "Reminder to the lead: time",
      "Chase list",
      "Chase list: time",
      "Escalate after",
      "Weekly digest",
      "Weekly digest: time",
    ]) {
      expect(within(section()).getByLabelText(label)).toBeInTheDocument();
    }
    // Each message that goes to chosen people says who, and can be given more.
    for (const list of ["Chase list", "Escalation", "Weekly digest", "Same-day alerts"]) {
      expect(within(sentTo(list)).getByText("Nobody yet")).toBeInTheDocument();
      expect(button(`Add people to ${list}`)).toBeInTheDocument();
    }
  });

  it("shows who gets each message without opening anything", () => {
    show({ escalateUserIds: ["u-owner"], digestUserIds: ["u-owner", "u-raul"] });

    const names = (list: string) =>
      within(sentTo(list))
        .queryAllByRole("button", { name: /^Remove / })
        .map((chip) => chip.textContent);
    expect(names("Escalation")).toEqual(["Mo Salah"]);
    expect(names("Weekly digest")).toEqual(["Raul Gomez", "Mo Salah"]);
    expect(names("Chase list")).toEqual([]);
  });

  it("takes a person off a message as well as putting one on", async () => {
    const user = userEvent.setup();
    fetchJson.mockResolvedValue({ ...reporting, digestUserIds: ["u-raul"] });
    show({ digestUserIds: ["u-owner"] });

    await user.click(button("Remove Mo Salah from Weekly digest"));
    await pick(user, "Weekly digest", "Raul Gomez");
    await user.click(button("Save changes"));

    await waitFor(() => expect(sent()).toHaveLength(1));
    expect((sent()[0].body as ReportingFormState).digestUserIds).toEqual(["u-raul"]);
  });

  it("shows someone who can no longer see the board, so they can be taken off", async () => {
    const user = userEvent.setup();
    fetchJson.mockResolvedValue({ ...reporting });
    // The server refuses to save a list with them on it.
    show({ chaseUserIds: ["u-left"] });

    await user.click(button("Remove someone who can no longer see the board from Chase list"));
    await user.click(button("Save changes"));

    await waitFor(() => expect(sent()).toHaveLength(1));
    expect((sent()[0].body as ReportingFormState).chaseUserIds).toEqual([]);
  });
});
