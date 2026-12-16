import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { RecordPicker } from "./record-picker";
import { RecordChips } from "./record-chips";
import type { PickedRecord } from "@/lib/record-refs";

/**
 * The picker's own decisions: which route each kind is searched through, that
 * nothing is asked until there is something to ask for, that one record of a
 * kind replaces the last, and that a record the reader was not given the name
 * of is shown as that and is not a link.
 */

const fetchJson = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api-client", () => ({
  fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
}));

const requests = () => fetchJson.mock.calls.map(([url]) => url as string);

function Harness({ initial = [] as PickedRecord[] }) {
  const [value, setValue] = useState<PickedRecord[]>(initial);
  return (
    <RecordPicker
      kinds={["part", "file", "release"]}
      value={value}
      onChange={setValue}
      label="Part, file or release"
    />
  );
}

beforeEach(() => {
  fetchJson.mockReset();
  fetchJson.mockImplementation(async (url: string) => {
    if (url.startsWith("/api/releases")) return [{ id: "r-1", name: "Bracket Rev B" }];
    if (url.includes("type=parts")) {
      return { parts: [{ id: "p-1", partNumber: "P-100", name: "Bracket" }] };
    }
    if (url.includes("type=files")) return { files: [{ id: "f-1", name: "bracket.pdf" }] };
    return {};
  });
});

describe("RecordPicker", () => {
  it("asks nothing until two letters are typed, then searches parts and picks one", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: /Part, file or release/ }));
    const box = await screen.findByPlaceholderText("Find a part by number or name");
    expect(screen.getByText(/Type at least 2 letters/)).toBeInTheDocument();
    expect(requests()).toEqual([]);

    await user.type(box, "brack");
    await user.click(await screen.findByRole("button", { name: "P-100 Bracket" }));

    expect(requests()).toContain("/api/search?q=brack&type=parts&limit=8");
    // Picked: shown as a chip, with its own way out, and the popup is gone.
    expect(screen.getByRole("button", { name: "Remove P-100 Bracket" })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByPlaceholderText("Find a part by number or name")).not.toBeInTheDocument()
    );
  });

  it("offers the latest releases before anything is typed", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: /Part, file or release/ }));
    await user.click(await screen.findByRole("tab", { name: "Release" }));

    expect(await screen.findByRole("button", { name: "Bracket Rev B" })).toBeInTheDocument();
    expect(requests()).toContain("/api/releases?limit=8");
  });

  it("keeps one record of a kind, and lets it be taken off", async () => {
    const user = userEvent.setup();
    render(<Harness initial={[{ kind: "part", id: "p-0", label: "P-001 Old bracket" }]} />);

    await user.click(screen.getByRole("button", { name: "Change" }));
    await user.type(await screen.findByPlaceholderText("Find a part by number or name"), "br");
    await user.click(await screen.findByRole("button", { name: "P-100 Bracket" }));

    expect(screen.queryByText("P-001 Old bracket")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove P-100 Bracket" }));
    expect(screen.getByRole("button", { name: /Part, file or release/ })).toBeInTheDocument();
  });
});

describe("RecordChips", () => {
  it("links a named record, and only says a file is there when its name was withheld", () => {
    render(
      <RecordChips
        refs={[
          { kind: "part", id: "p-1", label: "P-100 Bracket", href: "/parts?partId=p-1" },
          { kind: "file", id: "f-9", label: null, href: null },
        ]}
      />
    );

    expect(screen.getByRole("link", { name: "P-100 Bracket" })).toHaveAttribute(
      "href",
      "/parts?partId=p-1"
    );
    const hidden = screen.getByText("A file you do not have access to");
    expect(hidden.closest("a")).toBeNull();
    expect(within(hidden.closest("li")!).queryByRole("link")).not.toBeInTheDocument();
  });

  it("draws nothing when nothing is named", () => {
    const { container } = render(<RecordChips refs={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
