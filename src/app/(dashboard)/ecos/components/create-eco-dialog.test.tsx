/**
 * What is worth pinning about this dialog:
 *
 *   - the title and description fields are reachable by their labels. The
 *     labels used to sit beside the inputs without pointing at them, so a
 *     screen reader announced unnamed text boxes and the end-to-end suite
 *     could not find either field;
 *   - what is sent: an untouched reason or change type goes as null, not as
 *     an empty string, and priority defaults to MEDIUM;
 *   - when the server refuses, its own message reaches the user and the
 *     dialog stays open with what they typed.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const { fetchJsonMock, toastMock } = vi.hoisted(() => ({
  fetchJsonMock: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-client")>("@/lib/api-client");
  return { ...actual, fetchJson: fetchJsonMock };
});

vi.mock("sonner", () => ({ toast: toastMock }));

import { CreateEcoDialog } from "./create-eco-dialog";
import { ApiError } from "@/lib/api-client";

function renderDialog() {
  const onCreated = vi.fn();
  const onOpenChange = vi.fn();
  render(<CreateEcoDialog open onOpenChange={onOpenChange} onCreated={onCreated} />);
  return { onCreated, onOpenChange };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("CreateEcoDialog", () => {
  it("creates an ECO from the labelled title and description", async () => {
    const user = userEvent.setup();
    const created = { id: "eco-1", ecoNumber: "ECO-0007", title: "Tighten bore tolerance" };
    fetchJsonMock.mockResolvedValue(created);
    const { onCreated, onOpenChange } = renderDialog();

    await user.type(await screen.findByLabelText("Title"), "Tighten bore tolerance");
    await user.type(screen.getByLabelText("Description"), "Bearings walk at 40 C");
    await user.click(screen.getByRole("button", { name: "Create ECO" }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));
    expect(fetchJsonMock).toHaveBeenCalledWith("/api/ecos", {
      method: "POST",
      body: {
        title: "Tighten bore tolerance",
        description: "Bearings walk at 40 C",
        priority: "MEDIUM",
        reason: null,
        changeType: null,
      },
    });
    expect(toastMock.success).toHaveBeenCalledWith("ECO created");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("will not submit without a title", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.type(await screen.findByLabelText("Description"), "No title yet");

    expect(screen.getByRole("button", { name: "Create ECO" })).toBeDisabled();
    expect(fetchJsonMock).not.toHaveBeenCalled();
  });

  it("shows the server's reason when the create is refused, and stays open", async () => {
    const user = userEvent.setup();
    fetchJsonMock.mockRejectedValue(
      new ApiError("Could not allocate a unique ECO number. Please try again.", 409)
    );
    const { onCreated, onOpenChange } = renderDialog();

    const title = await screen.findByLabelText("Title");
    await user.type(title, "Tighten bore tolerance");
    await user.click(screen.getByRole("button", { name: "Create ECO" }));

    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(
        "Could not allocate a unique ECO number. Please try again."
      )
    );
    expect(onCreated).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(title).toHaveValue("Tighten bore tolerance");
  });
});

describe("CreateEcoDialog, started from an issue", () => {
  const issue = {
    id: "11111111-1111-4111-8111-111111111111",
    number: 42,
    title: "Bracket cracks at the weld",
    body: "Third unit this month.",
    customer: "Acme",
    about: [
      { kind: "part" as const, id: "part-1", label: "P-100 Bracket", href: "/parts?partId=part-1" },
    ],
  };

  it("opens filled in from the issue, links the ECO to it, and adds the issue's part", async () => {
    const user = userEvent.setup();
    const created = { id: "eco-1", ecoNumber: "ECO-0007", title: issue.title };
    fetchJsonMock.mockResolvedValue(created);
    const onCreated = vi.fn();
    const onFirstItemAdded = vi.fn();
    render(
      <CreateEcoDialog
        open
        onOpenChange={vi.fn()}
        fromIssue={issue}
        onFirstItemAdded={onFirstItemAdded}
        onCreated={onCreated}
      />
    );

    expect(await screen.findByLabelText("Title")).toHaveValue("Bracket cracks at the weld");
    expect(screen.getByLabelText("Description")).toHaveValue("Third unit this month.");
    expect(screen.getByText(/Started from ISS-0042/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Create ECO" }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));

    expect(fetchJsonMock).toHaveBeenCalledWith("/api/ecos", {
      method: "POST",
      body: expect.objectContaining({
        title: "Bracket cracks at the weld",
        // It came from a customer.
        reason: "CUSTOMER_REQUEST",
        issueId: issue.id,
      }),
    });
    expect(fetchJsonMock).toHaveBeenCalledWith("/api/ecos/eco-1/items", {
      method: "POST",
      body: { partId: "part-1", changeType: "MODIFY" },
    });
    expect(toastMock.success).toHaveBeenCalledWith("ECO created and linked to ISS-0042");
    // The page is told the first item is on, so it does not ask for one.
    expect(onFirstItemAdded).toHaveBeenCalledTimes(1);
  });

  it("keeps the ECO and says so when the part could not be added", async () => {
    const user = userEvent.setup();
    const created = { id: "eco-1", ecoNumber: "ECO-0007", title: issue.title };
    fetchJsonMock.mockImplementation(async (url: string) => {
      if (url.endsWith("/items"))
        throw new ApiError("That part is already on another open ECO.", 409);
      return created;
    });
    const onCreated = vi.fn();
    render(<CreateEcoDialog open onOpenChange={vi.fn()} fromIssue={issue} onCreated={onCreated} />);

    await user.click(await screen.findByRole("button", { name: "Create ECO" }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));
    expect(toastMock.error).toHaveBeenCalledWith(
      expect.stringContaining("ECO-0007 was created, but P-100 Bracket could not be added to it")
    );
  });

  it("carries the issue's own fields into the description, one per line", async () => {
    render(
      <CreateEcoDialog
        open
        onOpenChange={vi.fn()}
        fromIssue={{
          ...issue,
          fields: [
            { label: "Serial number", value: "SN-0042" },
            { label: "Order number", value: "PO-7" },
          ],
        }}
        onCreated={vi.fn()}
      />
    );
    expect(await screen.findByLabelText("Description")).toHaveValue(
      "Third unit this month.\n\nSerial number: SN-0042\nOrder number: PO-7"
    );
  });

  it("calls it a defect fix when no customer is named", async () => {
    const user = userEvent.setup();
    fetchJsonMock.mockResolvedValue({ id: "eco-2", ecoNumber: "ECO-0008" });
    render(
      <CreateEcoDialog
        open
        onOpenChange={vi.fn()}
        fromIssue={{ ...issue, customer: null, about: [] }}
        onCreated={vi.fn()}
      />
    );

    await user.click(await screen.findByRole("button", { name: "Create ECO" }));
    await waitFor(() =>
      expect(fetchJsonMock).toHaveBeenCalledWith(
        "/api/ecos",
        expect.objectContaining({ body: expect.objectContaining({ reason: "DEFECT_FIX" }) })
      )
    );
    // No part on the issue, so nothing is added to the ECO.
    expect(fetchJsonMock).toHaveBeenCalledTimes(1);
  });
});
