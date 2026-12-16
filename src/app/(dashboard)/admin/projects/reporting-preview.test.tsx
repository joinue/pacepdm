import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ReportingPreview, nextDateOn } from "./reporting-preview";
import type { ReportingFormState } from "@/lib/projects";

/**
 * The preview turns the saved schedule into moments to ask about, and reads
 * the answer back as who would get what. Nothing in it sends anything; the
 * route is mocked.
 */

const fetchJson = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api-client", () => ({
  fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));

const saved = {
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
  chaseTime: "09:30",
  digestDow: 1,
  digestTime: "10:00",
  newCardGraceDays: 2,
  missedWeeksToEscalate: 2,
  chaseUserIds: [],
  escalateUserIds: [],
  alertUserIds: [],
  digestUserIds: [],
} as unknown as ReportingFormState;

beforeEach(() => {
  fetchJson.mockReset();
});

describe("nextDateOn", () => {
  // Wednesday 6 January 2027.
  const wednesday = new Date(2027, 0, 6, 15, 0);

  it("is today when today is that day", () => {
    expect(nextDateOn(3, wednesday)).toBe("2027-01-06");
  });

  it("is later this week, or next week, otherwise", () => {
    expect(nextDateOn(5, wednesday)).toBe("2027-01-08");
    expect(nextDateOn(1, wednesday)).toBe("2027-01-11");
  });
});

describe("ReportingPreview", () => {
  it("asks about the chase list's own day and time", async () => {
    fetchJson.mockResolvedValue({
      insideWorkHours: true,
      wouldSend: [],
      skipped: [],
      alreadySent: 0,
    });
    render(<ReportingPreview saved={saved} />);

    await userEvent.click(screen.getByRole("button", { name: "Chase list" }));

    const url = String(fetchJson.mock.calls[0][0]);
    expect(url).toMatch(/^\/api\/project-settings\/preview\?date=\d{4}-\d{2}-\d{2}&time=09%3A30$/);
    const date = new URL(url, "http://x").searchParams.get("date")!;
    expect(new Date(`${date}T12:00:00`).getDay()).toBe(2);
  });

  it("shows who would get what, and what would not go out and why", async () => {
    fetchJson.mockResolvedValue({
      insideWorkHours: true,
      alreadySent: 0,
      wouldSend: [
        {
          kind: "REMINDER",
          to: "Anas",
          toId: "u-anas",
          title: "Your weekly update is due",
          message: "MEGA cutting arm has no update since Fri 8 Jan",
        },
      ],
      skipped: [{ kind: "CHASE", to: null, reason: "Nobody is on the chase list." }],
    });
    render(<ReportingPreview saved={saved} />);

    await userEvent.click(screen.getByRole("button", { name: "Right now" }));

    expect(fetchJson).toHaveBeenCalledWith("/api/project-settings/preview");
    expect(await screen.findByText("To Anas")).toBeInTheDocument();
    expect(screen.getByText("Your weekly update is due")).toBeInTheDocument();
    expect(screen.getByText(/Chase list: Nobody is on the chase list\./)).toBeInTheDocument();
  });

  it("says so when the moment is outside working hours", async () => {
    fetchJson.mockResolvedValue({
      insideWorkHours: false,
      wouldSend: [],
      skipped: [],
      alreadySent: 0,
    });
    render(<ReportingPreview saved={saved} />);

    await userEvent.click(screen.getByRole("button", { name: "Right now" }));

    expect(await screen.findByText("Outside working hours")).toBeInTheDocument();
  });

  it("shows the server's reason when it cannot preview", async () => {
    fetchJson.mockRejectedValue(new Error("Save the reporting settings first, then preview them."));
    render(<ReportingPreview saved={saved} />);

    await userEvent.click(screen.getByRole("button", { name: "Right now" }));

    expect(
      await screen.findByText("Save the reporting settings first, then preview them.")
    ).toBeInTheDocument();
  });
});
