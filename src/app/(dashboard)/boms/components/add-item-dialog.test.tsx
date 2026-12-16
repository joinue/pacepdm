import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AddItemDialog, unlinkableBoms, itemNumberAfter } from "./add-item-dialog";
import type { BOM } from "../types";

/**
 * Three ways in, and each has to produce a line the release check accepts:
 * a library part carries `partId`, a sub-assembly carries `linkedBomId`, and
 * "New part" creates the part first and then carries its id. The tests
 * assert on what actually reaches the API.
 *
 * Also pinned: the item number is read when the dialog opens (it used to be
 * read once, at first mount, before the BOM's lines had loaded), a zero
 * quantity is a quantity, cost and vendor are overrides that stay empty by
 * default, and one opening sends one idempotency key however often Add is
 * pressed.
 */

const fetchJson = vi.hoisted(() => vi.fn());
const toastCalls = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/lib/api-client", () => ({
  fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
}));

vi.mock("sonner", () => ({ toast: toastCalls }));

const boms: BOM[] = [
  { id: "bom-1", name: "Top level", status: "DRAFT", revision: "A", usedIn: [] },
  {
    id: "bom-2",
    name: "Rotor sub-assembly",
    status: "RELEASED",
    revision: "B",
    usedIn: [],
    part: { id: "part-rotor", partNumber: "ROT-100", isEndItem: false },
  },
  { id: "bom-3", name: "Stator sub-assembly", status: "DRAFT", revision: "A", usedIn: [] },
] as unknown as BOM[];

const PART = {
  id: "part-1",
  partNumber: "SCR-M6",
  name: "M6 screw",
  category: "PURCHASED",
  unitCost: 0.12,
  thumbnailUrl: null,
};

const onAdded = vi.fn();
const onOpenChange = vi.fn();

function renderDialog(props: Partial<React.ComponentProps<typeof AddItemDialog>> = {}) {
  return render(
    <AddItemDialog
      open
      onOpenChange={onOpenChange}
      selectedBomId="bom-1"
      initialItemNumber="005"
      boms={boms}
      onAdded={onAdded}
      {...props}
    />
  );
}

/** Every call to the items endpoint. */
const itemPosts = () => fetchJson.mock.calls.filter(([url]) => String(url).endsWith("/items"));
const lastItemBody = () => (itemPosts().at(-1)?.[1] as { body: Record<string, unknown> }).body;

function field(label: string) {
  return screen.getByLabelText(label, { exact: true });
}

async function pickLibraryPart(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByRole("combobox"), "SCR");
  await user.click(await screen.findByRole("option", { name: /SCR-M6/ }));
}

beforeEach(() => {
  vi.clearAllMocks();
  fetchJson.mockImplementation(async (url: string) => {
    if (url.startsWith("/api/parts?q=")) return { parts: [PART], total: 1 };
    if (url === "/api/parts") return { id: "part-new", partNumber: "P-0042" };
    return { id: "item-new", itemNumber: "005", linkedBomId: null };
  });
});

describe("AddItemDialog — from library", () => {
  it("is disabled until a part is picked", () => {
    renderDialog();
    expect(screen.getByRole("button", { name: /add item/i })).toBeDisabled();
  });

  it("posts the part's id, the item number it opened with, and no overrides", async () => {
    const user = userEvent.setup();
    renderDialog({ initialItemNumber: "007" });
    await pickLibraryPart(user);
    await user.click(screen.getByRole("button", { name: /add item/i }));

    await waitFor(() => expect(itemPosts()).toHaveLength(1));
    expect(itemPosts()[0][0]).toBe("/api/boms/bom-1/items");
    expect(lastItemBody()).toMatchObject({
      partId: "part-1",
      linkedBomId: null,
      itemNumber: "007",
      quantity: 1,
      // Not the part's price: a copied price read as an override and froze
      // the line's cost forever.
      unitCost: null,
      vendor: null,
    });
  });

  it("sends a typed cost as an override", async () => {
    const user = userEvent.setup();
    renderDialog();
    await pickLibraryPart(user);
    await user.type(field("Cost override"), "0.5");
    await user.click(screen.getByRole("button", { name: /add item/i }));
    await waitFor(() => expect(lastItemBody().unitCost).toBe(0.5));
  });

  it("does not offer the part the BOM itself builds", async () => {
    const user = userEvent.setup();
    renderDialog({ bomPartId: "part-1" });
    await user.type(screen.getByRole("combobox"), "SCR");
    await waitFor(() => expect(fetchJson).toHaveBeenCalled());
    expect(await screen.findByText(/no parts match/i)).toBeInTheDocument();
  });
});

/**
 * Building a BOM by hand meant one trip through this dialog per line, and the
 * picker did not say which revision of a part it was offering, or whether it
 * was released.
 */
describe("AddItemDialog — building a BOM by hand", () => {
  it("shows each part's revision and state in the picker", async () => {
    fetchJson.mockImplementation(async (url: string) =>
      url.startsWith("/api/parts?q=")
        ? { parts: [{ ...PART, revision: "R2", lifecycleState: "Released" }], total: 1 }
        : { id: "item-new", itemNumber: "005", linkedBomId: null }
    );
    const user = userEvent.setup();
    renderDialog();
    await user.type(screen.getByRole("combobox"), "SCR");

    const option = await screen.findByRole("option", { name: /SCR-M6/ });
    expect(option).toHaveTextContent("Rev R2");
    expect(option).toHaveTextContent("Released");
  });

  it("adds a line and stays open for the next one, on the next item number", async () => {
    const user = userEvent.setup();
    renderDialog({ initialItemNumber: "005" });
    await pickLibraryPart(user);
    await user.click(screen.getByRole("button", { name: "Add and add another" }));

    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(field("Item #")).toHaveValue("006");
    // The part is cleared, so the next line starts from the picker again.
    expect(screen.getByRole("button", { name: /add item/i })).toBeDisabled();
  });

  it("does not take the second line for a retry of the first", async () => {
    const user = userEvent.setup();
    renderDialog({ initialItemNumber: "005" });
    await pickLibraryPart(user);
    await user.click(screen.getByRole("button", { name: "Add and add another" }));
    await waitFor(() => expect(itemPosts()).toHaveLength(1));
    await pickLibraryPart(user);
    await user.click(screen.getByRole("button", { name: /add item/i }));
    await waitFor(() => expect(itemPosts()).toHaveLength(2));

    const key = (n: number) =>
      (itemPosts()[n][1] as { headers: Record<string, string> }).headers["idempotency-key"];
    expect(key(0)).not.toBe(key(1));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("itemNumberAfter", () => {
  it("counts on, keeping the padding, and leaves anything else to the server", () => {
    expect(itemNumberAfter("005")).toBe("006");
    expect(itemNumberAfter("099")).toBe("100");
    expect(itemNumberAfter("7")).toBe("8");
    expect(itemNumberAfter("A-3")).toBe("");
    expect(itemNumberAfter(null)).toBe("");
  });
});

describe("AddItemDialog — quantity", () => {
  it("accepts a quantity of zero", async () => {
    const user = userEvent.setup();
    renderDialog();
    await pickLibraryPart(user);
    await user.clear(field("Qty"));
    await user.type(field("Qty"), "0");
    await user.click(screen.getByRole("button", { name: /add item/i }));
    await waitFor(() => expect(lastItemBody().quantity).toBe(0));
  });

  it("refuses a blank or non-numeric quantity instead of guessing 1", async () => {
    const user = userEvent.setup();
    renderDialog();
    await pickLibraryPart(user);
    await user.clear(field("Qty"));
    expect(screen.getByRole("button", { name: /add item/i })).toBeDisabled();
    await user.type(field("Qty"), "two");
    expect(screen.getByRole("button", { name: /add item/i })).toBeDisabled();
    expect(screen.getByText(/quantity must be zero or more/i)).toBeInTheDocument();
  });
});

describe("AddItemDialog — new part", () => {
  it("creates the part, then adds a line linked to it", async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole("tab", { name: /new part/i }));
    await user.type(field("Name"), "Motor housing");
    await user.type(field("Est. cost"), "42");
    await user.click(screen.getByRole("button", { name: /create and add/i }));

    await waitFor(() => expect(itemPosts()).toHaveLength(1));
    const partCall = fetchJson.mock.calls.find(([url]) => url === "/api/parts")!;
    expect((partCall[1] as { body: Record<string, unknown> }).body).toMatchObject({
      name: "Motor housing",
      // An estimate, never the ERP-owned unit cost.
      estimatedCost: 42,
    });
    expect(lastItemBody()).toMatchObject({ partId: "part-new", linkedBomId: null });
  });

  it("does not create the part twice when the line fails and Add is pressed again", async () => {
    const user = userEvent.setup();
    let itemCalls = 0;
    fetchJson.mockImplementation(async (url: string) => {
      if (url === "/api/parts") return { id: "part-new", partNumber: "P-0042" };
      itemCalls++;
      if (itemCalls === 1) throw new Error("Item 005 is already used on this BOM.");
      return { id: "item-new", itemNumber: "006", linkedBomId: null };
    });
    renderDialog();
    await user.click(screen.getByRole("tab", { name: /new part/i }));
    await user.type(field("Name"), "Motor housing");
    await user.click(screen.getByRole("button", { name: /create and add/i }));
    await waitFor(() => expect(toastCalls.error).toHaveBeenCalled());
    expect(toastCalls.error.mock.calls[0][0]).toMatch(
      /P-0042 was created, but the line was not added/
    );

    await user.click(screen.getByRole("button", { name: /create and add/i }));
    await waitFor(() => expect(itemCalls).toBe(2));
    expect(fetchJson.mock.calls.filter(([url]) => url === "/api/parts")).toHaveLength(1);
  });
});

describe("AddItemDialog — sub-assembly", () => {
  it("links the chosen BOM", async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole("tab", { name: /sub-assembly/i }));
    await user.click(screen.getByRole("button", { name: /rotor sub-assembly/i }));
    await user.click(screen.getByRole("button", { name: /add item/i }));
    await waitFor(() =>
      expect(lastItemBody()).toMatchObject({ linkedBomId: "bom-2", partId: null })
    );
  });

  it("searches by name or part number", async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.click(screen.getByRole("tab", { name: /sub-assembly/i }));
    await user.type(screen.getByLabelText("Search BOMs"), "ROT-100");
    expect(screen.getByRole("button", { name: /rotor sub-assembly/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /stator/i })).not.toBeInTheDocument();
  });
});

describe("AddItemDialog — retries", () => {
  it("sends the same idempotency key when Add is pressed twice in one opening", async () => {
    const user = userEvent.setup();
    let fail = true;
    fetchJson.mockImplementation(async (url: string) => {
      if (url.startsWith("/api/parts?q=")) return { parts: [PART], total: 1 };
      if (fail) {
        fail = false;
        throw new Error("network");
      }
      return { id: "item-new", itemNumber: "005", linkedBomId: null };
    });
    renderDialog();
    await pickLibraryPart(user);
    await user.click(screen.getByRole("button", { name: /add item/i }));
    await waitFor(() => expect(toastCalls.error).toHaveBeenCalled());
    await user.click(screen.getByRole("button", { name: /add item/i }));
    await waitFor(() => expect(itemPosts()).toHaveLength(2));

    const keys = itemPosts().map(
      ([, opts]) => (opts as { headers: Record<string, string> }).headers["idempotency-key"]
    );
    expect(keys[0]).toBeTruthy();
    expect(keys[0]).toBe(keys[1]);
  });
});

describe("unlinkableBoms", () => {
  it("blocks the BOM itself and every BOM above it, which would make a loop", () => {
    const tree = [
      { id: "machine", usedIn: [] },
      { id: "frame", usedIn: [{ id: "machine", name: "" }] },
      { id: "bracket", usedIn: [{ id: "frame", name: "" }] },
      { id: "other", usedIn: [] },
    ] as unknown as BOM[];
    expect([...unlinkableBoms("bracket", tree)].sort()).toEqual(["bracket", "frame", "machine"]);
  });

  it("blocks a pending revision, whose predecessor is the one in effect", () => {
    const list = [
      { id: "a", usedIn: [] },
      { id: "b", usedIn: [], pendingOf: "a" },
    ] as unknown as BOM[];
    expect(unlinkableBoms("x", list).has("b")).toBe(true);
    expect(unlinkableBoms("x", list).has("a")).toBe(false);
  });
});
