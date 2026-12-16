import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const fetchJson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-client")>("@/lib/api-client");
  return { ...actual, fetchJson };
});

// The help index is its own fetch; each test says what it holds.
const helpIndex = vi.hoisted(() => ({ data: null as unknown }));
vi.mock("@/hooks/use-help-index", () => ({ useHelpIndex: () => helpIndex }));
const openHelp = vi.hoisted(() => vi.fn());
vi.mock("@/components/help/sheet/help-sheet-provider", () => ({
  useOpenHelpArticle: () => openHelp,
}));

import { TenantProvider } from "@/components/providers/tenant-provider";
import { clearPaletteSearchCache } from "@/hooks/use-palette-search";
import { SearchPalette } from "./search-palette";

const user = {
  id: "tu-1",
  fullName: "Pat",
  email: "p@example.com",
  tenantId: "t-1",
  tenantName: "Acme",
  tenantSlug: "acme",
  role: "Admin",
  permissions: ["*"],
};

const file = (i: number, name: string) => ({
  id: `f${i}`,
  name,
  partNumber: null,
  category: "CAD",
  lifecycleState: "WIP",
  folderId: "d1",
  folder: { path: "/Mech" },
});
const files = (n: number) => Array.from({ length: n }, (_, i) => file(i, `bracket ${i}.SLDPRT`));

function renderPalette() {
  return render(
    <TenantProvider tenantUser={user}>
      <SearchPalette open onOpenChange={() => {}} box={null} identity="tu-1" />
    </TenantProvider>
  );
}

const field = () => screen.getByRole("combobox");
const results = () => screen.getByRole("listbox");

beforeEach(() => {
  push.mockReset();
  fetchJson.mockReset();
  clearPaletteSearchCache();
  localStorage.clear();
  helpIndex.data = null;
  openHelp.mockReset();
});

describe("SearchPalette", () => {
  it("switches kind on Enter at a segment, without opening a result", async () => {
    fetchJson.mockResolvedValue({ files: files(2) });
    const u = userEvent.setup();
    renderPalette();
    await u.type(field(), "bracket");
    await screen.findByRole("option", { name: /bracket 0/ });

    // From the field, Tab reaches the kinds (the phone's Cancel button sits
    // between them, and jsdom applies no CSS to hide it).
    act(() => screen.getByRole("tab", { name: "All" }).focus());
    expect(screen.getByRole("tab", { name: "All" })).toHaveFocus();
    await u.keyboard("{ArrowRight}{ArrowRight}{Enter}");

    expect(push).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: "Parts" })).toHaveAttribute("aria-selected", "true")
    );
    expect(field()).toHaveFocus();
  });

  it("does not show an unrelated term's rows while the new term loads", async () => {
    fetchJson.mockResolvedValueOnce({ files: files(2) }).mockReturnValueOnce(new Promise(() => {}));
    const u = userEvent.setup();
    renderPalette();
    await u.type(field(), "bracket");
    await screen.findByRole("option", { name: /bracket 0/ });

    await u.clear(field());
    await u.type(field(), "mo");
    await waitFor(() => expect(fetchJson).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("option", { name: /bracket 0/ })).not.toBeInTheDocument();
  });

  it("offers Try again after a failure, and it asks again", async () => {
    fetchJson
      .mockRejectedValueOnce(new Error("Search is unavailable"))
      .mockResolvedValueOnce({ files: files(1) });
    const u = userEvent.setup();
    renderPalette();
    await u.type(field(), "brk");
    expect(await screen.findByRole("alert")).toHaveTextContent("Search is unavailable");

    // The retry row is selected first, so Enter runs it.
    await u.keyboard("{Enter}");
    await screen.findByRole("option", { name: /bracket 0/ });
    expect(fetchJson).toHaveBeenCalledTimes(2);
    expect(push).not.toHaveBeenCalled();
  });

  it("offers More only when the group arrived with more than it shows", async () => {
    fetchJson.mockResolvedValueOnce({ files: files(5) });
    const u = userEvent.setup();
    renderPalette();
    await u.type(field(), "bracket");
    await screen.findByRole("option", { name: /bracket 4/ });
    expect(screen.queryByText("More files")).not.toBeInTheDocument();

    fetchJson.mockResolvedValueOnce({ files: files(6) });
    await u.type(field(), "s");
    await screen.findByText("More files");
    // Five shown, the sixth held back.
    expect(screen.queryByRole("option", { name: /bracket 5/ })).not.toBeInTheDocument();
  });

  it("asks for one more row than it shows", async () => {
    fetchJson.mockResolvedValue({ files: [] });
    const u = userEvent.setup();
    renderPalette();
    await u.type(field(), "bracket");
    await waitFor(() => expect(fetchJson).toHaveBeenCalled());
    expect(fetchJson.mock.calls[0][0]).toContain("limit=6");
  });

  it("narrowed with no matches, offers to search everything", async () => {
    fetchJson.mockResolvedValue({ parts: [] });
    const u = userEvent.setup();
    renderPalette();
    await u.click(screen.getByRole("tab", { name: "Parts" }));
    await u.type(field(), "zzzz");
    await screen.findByText(/No parts match/);

    const way = screen.getByText(/Search everything for/);
    expect(results()).toContainElement(way);
    // First selectable row, so Enter takes it.
    await u.keyboard("{Enter}");
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: "All" })).toHaveAttribute("aria-selected", "true")
    );
    expect(push).not.toHaveBeenCalled();
  });

  it("says to keep typing under two letters, for any kind", async () => {
    const u = userEvent.setup();
    renderPalette();
    await u.type(field(), "q");
    expect(screen.getByText("Keep typing to search.")).toBeInTheDocument();
    await act(async () => {});
    expect(fetchJson).not.toHaveBeenCalled();
  });

  it("highlights every typed word, in the name and in the second line", async () => {
    fetchJson.mockResolvedValue({
      parts: [
        {
          id: "p1",
          name: "Mounting bracket, steel, 3mm",
          partNumber: "BRK-100",
          category: "Mechanical",
          lifecycleState: "Released",
          searchScore: 55,
        },
      ],
    });
    const u = userEvent.setup();
    renderPalette();
    await u.type(field(), "brk-100 3mm");
    const row = await screen.findByRole("option", { name: /Mounting bracket/ });
    const marks = [...row.querySelectorAll("mark")].map((m) => m.textContent);
    expect(marks).toEqual(["3mm", "BRK-100"]);
  });

  it("opens a result in a new tab on Ctrl+Enter, Ctrl+click or a middle click, and stays open", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const onOpenChange = vi.fn();
    fetchJson.mockResolvedValue({ files: files(2) });
    const u = userEvent.setup();
    render(
      <TenantProvider tenantUser={user}>
        <SearchPalette open onOpenChange={onOpenChange} box={null} identity="tu-1" />
      </TenantProvider>
    );
    await u.type(field(), "bracket");
    const first = await screen.findByRole("option", { name: /bracket 0/ });

    await u.keyboard("{Control>}{Enter}{/Control}");
    expect(open).toHaveBeenLastCalledWith("/vault?folderId=d1&fileId=f0", "_blank", "noopener");

    await u.keyboard("{Control>}");
    await u.click(screen.getByRole("option", { name: /bracket 1/ }));
    await u.keyboard("{/Control}");
    expect(open).toHaveBeenLastCalledWith("/vault?folderId=d1&fileId=f1", "_blank", "noopener");

    await u.pointer({ keys: "[MouseMiddle]", target: first });
    expect(open).toHaveBeenCalledTimes(3);

    expect(push).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    // Opened is opened: it is a recent.
    expect(localStorage.getItem("pacepdm:search-recents:tu-1")).toContain("bracket 1");
    open.mockRestore();
  });

  it("lists matching help articles after the records, and opens one in the help panel", async () => {
    helpIndex.data = [
      {
        title: "Check out and check in",
        summary: "Lock a file while you edit it.",
        href: "/help/vault/check-out-and-check-in",
        category: "Vault",
        keywords: "",
        sections: [],
      },
    ];
    fetchJson.mockResolvedValue({ files: [file(1, "checkout jig.SLDPRT")] });
    renderPalette();
    await userEvent.type(field(), "check");
    const article = await screen.findByRole("option", { name: /Check out and check in/ });
    expect(await screen.findByRole("option", { name: /checkout jig/ })).toBeInTheDocument();
    // Records first, help after.
    const options = screen.getAllByRole("option").map((o) => o.textContent ?? "");
    expect(options.findIndex((t) => t.includes("checkout jig"))).toBeLessThan(
      options.findIndex((t) => t.includes("Check out and check in"))
    );
    await userEvent.click(article);
    expect(openHelp).toHaveBeenCalledWith({ article: "vault/check-out-and-check-in" });
    expect(push).not.toHaveBeenCalled();
  });
});
