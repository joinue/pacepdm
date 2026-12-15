import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BoardSetup } from "./board-setup";
import type { ReportingFormState } from "@/lib/projects";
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

const show = (over: Partial<ReportingFormState> = {}) =>
  render(
    <BoardSetup
      lines={lines}
      stages={stages}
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

describe("weekly reporting", () => {
  const section = () =>
    screen.getByRole("heading", { name: "Weekly reporting" }).closest("section")!;

  it("is off until someone switches it on, and says when the clock will start", async () => {
    const user = userEvent.setup();
    show();

    expect(within(section()).getByText("Off")).toBeInTheDocument();
    expect(within(section()).getByRole("button", { name: "Save" })).toBeInTheDocument();

    await user.click(
      within(section()).getByRole("checkbox", { name: /Send reminders and digests/ })
    );

    expect(within(section()).getByText(/The clock starts when you save/)).toBeInTheDocument();
    expect(
      within(section()).getByRole("button", { name: "Save and switch on" })
    ).toBeInTheDocument();
  });

  it("saves the whole form, with the people ticked on each list", async () => {
    const user = userEvent.setup();
    const on = {
      ...reporting,
      reportingEnabled: true,
      reportingSince: "2027-01-04T16:00:00.000Z",
      chaseUserIds: ["u-raul"],
    };
    fetchJson.mockResolvedValue(on);
    show();

    await user.click(
      within(section()).getByRole("checkbox", { name: /Send reminders and digests/ })
    );
    await user.click(
      within(within(section()).getByRole("group", { name: "Chase list" })).getByRole("checkbox", {
        name: "Raul Gomez",
      })
    );
    await user.click(within(section()).getByRole("button", { name: "Save and switch on" }));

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
  });

  it("stays off and gives the server's reason when switching on is refused", async () => {
    const user = userEvent.setup();
    fetchJson.mockRejectedValue(new Error("Choose a timezone before switching reporting on."));
    show({ timezone: "" });

    await user.click(
      within(section()).getByRole("checkbox", { name: /Send reminders and digests/ })
    );
    await user.click(within(section()).getByRole("button", { name: "Save and switch on" }));

    await waitFor(() =>
      expect(toastCalls.error).toHaveBeenCalledWith(
        "Choose a timezone before switching reporting on."
      )
    );
    expect(within(section()).getByText("Off")).toBeInTheDocument();
  });

  it("names every field, so each can be reached by its label", () => {
    show();

    for (const label of [
      "Timezone",
      "Working hours",
      "Update due",
      "Remind the lead",
      "Send the chase list",
      "Send the weekly digest",
      "Grace for a new card (days)",
      "Escalate after (missed weeks in a row)",
    ]) {
      expect(within(section()).getByLabelText(label)).toBeInTheDocument();
    }
    for (const group of ["Chase list", "Escalation", "Same-day alerts", "Weekly digest"]) {
      expect(within(section()).getByRole("group", { name: group })).toBeInTheDocument();
    }
  });
});
