import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ReminderPauseCard } from "./reminder-pause-card";

/**
 * The settings page's reminder pause: offered only to people on the board,
 * saved through the route, and on a refusal the server's reason is shown.
 */

const fetchJson = vi.hoisted(() => vi.fn());
const toastCalls = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const session = vi.hoisted(() => ({ permissions: ["project.view", "project.edit"] }));

vi.mock("@/lib/api-client", () => ({
  fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
}));
vi.mock("sonner", () => ({ toast: toastCalls }));
vi.mock("@/components/providers/tenant-provider", () => ({
  useTenantUser: () => ({ id: "u-anas", fullName: "Anas", permissions: session.permissions }),
}));

const settings = {
  pausedUntil: null,
  coverId: null,
  covers: [{ id: "u-raul", fullName: "Raul" }],
  today: "2027-01-04",
  latest: "2027-03-05",
};

beforeEach(() => {
  fetchJson.mockReset();
  toastCalls.success.mockReset();
  toastCalls.error.mockReset();
  session.permissions = ["project.view", "project.edit"];
});

/** GET answers with `get`; PUT with `put`. */
function serve(get: unknown, put?: () => Promise<unknown>) {
  fetchJson.mockImplementation((_url: string, init?: { method?: string }) =>
    init?.method === "PUT" ? put!() : Promise.resolve(get)
  );
}

describe("ReminderPauseCard", () => {
  it("is not offered to someone who cannot see the board, and asks for nothing", () => {
    session.permissions = ["file.view"];
    const { container } = render(<ReminderPauseCard />);
    expect(container).toBeEmptyDOMElement();
    expect(fetchJson).not.toHaveBeenCalled();
  });

  it("keeps the date between today and the latest allowed", async () => {
    serve(settings);
    render(<ReminderPauseCard />);
    const date = await screen.findByLabelText("Pause until");
    expect(date).toHaveAttribute("min", "2027-01-04");
    expect(date).toHaveAttribute("max", "2027-03-05");
  });

  it("pauses until the chosen date, and says so", async () => {
    serve(settings, () => Promise.resolve({ pausedUntil: "2027-01-15", coverId: null }));
    render(<ReminderPauseCard />);

    await userEvent.type(await screen.findByLabelText("Pause until"), "2027-01-15");
    await userEvent.click(screen.getByRole("button", { name: "Pause reminders" }));

    expect(fetchJson).toHaveBeenCalledWith("/api/profile/reminders", {
      method: "PUT",
      body: { pausedUntil: "2027-01-15", coverId: null },
    });
    expect(toastCalls.success).toHaveBeenCalledWith(expect.stringMatching(/^Reminders paused/));
    expect(await screen.findByText(/Paused until/)).toBeInTheDocument();
  });

  it("resumes a pause", async () => {
    serve({ ...settings, pausedUntil: "2027-01-15", coverId: "u-raul" }, () =>
      Promise.resolve({ pausedUntil: null, coverId: null })
    );
    render(<ReminderPauseCard />);

    expect(await screen.findByText(/with Raul covering/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Resume now" }));

    expect(fetchJson).toHaveBeenCalledWith("/api/profile/reminders", {
      method: "PUT",
      body: { pausedUntil: null, coverId: null },
    });
    expect(toastCalls.success).toHaveBeenCalledWith("Reminders are back on");
  });

  it("shows the server's reason when the pause is refused", async () => {
    serve(settings, () => Promise.reject(new Error("A pause can be at most 60 days.")));
    render(<ReminderPauseCard />);

    await userEvent.type(await screen.findByLabelText("Pause until"), "2027-01-15");
    await userEvent.click(screen.getByRole("button", { name: "Pause reminders" }));

    expect(toastCalls.error).toHaveBeenCalledWith("A pause can be at most 60 days.");
  });
});
