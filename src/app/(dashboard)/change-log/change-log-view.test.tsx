import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChangeLogView } from "./change-log-view";
import type { Post } from "./types";

/**
 * The feed's own decisions: who is offered a project to name, what narrowing
 * to a project asks the server for, and that marking a post read shows at
 * once and is put back if the server refuses.
 */

const fetchJson = vi.hoisted(() => vi.fn());
const toastCalls = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const me = vi.hoisted(() => ({ permissions: [] as string[] }));

vi.mock("@/lib/api-client", () => ({
  fetchJson,
  uploadFile: vi.fn(),
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
}));
vi.mock("sonner", () => ({ toast: toastCalls }));
vi.mock("@/hooks/use-realtime-table", () => ({ useRealtimeTable: () => {} }));
vi.mock("@/components/providers/tenant-provider", () => ({
  useTenantUser: () => ({
    id: "user-1",
    fullName: "Alice",
    tenantId: "tenant-1",
    permissions: me.permissions,
  }),
}));

const PROJECT = { id: "22222222-2222-4222-8222-222222222222", name: "TR-40 bracket redesign" };

function post(overrides: Partial<Post> = {}): Post {
  return {
    id: "post-1",
    body: "Bracket now needs the longer screw",
    category: "DESIGN",
    createdAt: new Date().toISOString(),
    editedAt: null,
    authorId: "user-2",
    author: { fullName: "Dana" },
    projectId: null,
    project: null,
    attachments: [],
    comments: [],
    readBy: [],
    readByMe: false,
    ...overrides,
  };
}

/** What the server holds; each test sets it and the fake answers from it. */
const server = {
  posts: [] as Post[],
  refuseRead: false,
};

/** Every request the view made, as "METHOD url". */
const requests = () => fetchJson.mock.calls.map(([url, init]) => `${init?.method ?? "GET"} ${url}`);

beforeEach(() => {
  me.permissions = ["changelog.post", "project.view"];
  server.posts = [post({ projectId: PROJECT.id, project: PROJECT })];
  server.refuseRead = false;
  toastCalls.error.mockReset();
  toastCalls.success.mockReset();
  window.history.replaceState(null, "", "/change-log");

  fetchJson.mockReset();
  fetchJson.mockImplementation(async (url: string, init?: { method?: string }) => {
    const method = init?.method ?? "GET";
    if (method === "GET" && url.startsWith("/api/change-log")) {
      const about = new URL(url, "http://localhost").searchParams.get("project");
      return {
        posts: about ? server.posts.filter((p) => p.projectId === about) : server.posts,
        project: about ? PROJECT : null,
      };
    }
    if (url === "/api/projects/options") return { projects: [PROJECT] };
    if (method === "POST" && url.endsWith("/read")) {
      if (server.refuseRead) throw new Error("That post is not in Updates");
      return { success: true };
    }
    if (method === "POST" && url === "/api/change-log") return { id: "post-new" };
    return {};
  });
});

describe("ChangeLogView — the project a post is about", () => {
  it("shows the project on the post, and narrows the feed to it when pressed", async () => {
    const user = userEvent.setup();
    server.posts.push(post({ id: "post-2", body: "Paint booth moved" }));
    render(<ChangeLogView />);

    await user.click(await screen.findByRole("button", { name: PROJECT.name }));

    await waitFor(() => expect(requests()).toContain(`GET /api/change-log?project=${PROJECT.id}`));
    expect(screen.getByText("Updates about")).toBeInTheDocument();
    expect(screen.queryByText("Paint booth moved")).not.toBeInTheDocument();
    // In the address, so the narrowed feed can be linked to.
    expect(window.location.search).toBe(`?project=${PROJECT.id}`);
    expect(screen.getByRole("link", { name: /Open project/ })).toHaveAttribute(
      "href",
      `/projects?project=${PROJECT.id}`
    );

    await user.click(screen.getByRole("button", { name: /All updates/ }));
    expect(await screen.findByText("Paint booth moved")).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("opens already narrowed when the page was linked to with a project", async () => {
    render(<ChangeLogView initialProjectId={PROJECT.id} />);

    expect(await screen.findByText("Updates about")).toBeInTheDocument();
    expect(requests()[0]).toBe(`GET /api/change-log?project=${PROJECT.id}`);
  });

  it("writes a post about the project the feed is narrowed to", async () => {
    const user = userEvent.setup();
    render(<ChangeLogView initialProjectId={PROJECT.id} />);
    await screen.findByText("Updates about");

    await user.type(screen.getByRole("textbox", { name: "What changed" }), "Hinge pin moved");
    await user.click(screen.getByRole("button", { name: "Post" }));

    await waitFor(() =>
      expect(fetchJson).toHaveBeenCalledWith("/api/change-log", {
        method: "POST",
        body: { body: "Hinge pin moved", category: "GENERAL", projectId: PROJECT.id },
      })
    );
  });

  it("offers a project to someone who can post and can see the board", async () => {
    render(<ChangeLogView />);
    await screen.findByText("Bracket now needs the longer screw");
    expect(screen.getByRole("combobox", { name: "Project" })).toBeInTheDocument();
    // The list is not fetched for someone who has only come to read.
    expect(requests()).not.toContain("GET /api/projects/options");
  });

  it("offers no project to someone who cannot see the board", async () => {
    me.permissions = ["changelog.post"];
    server.posts = [post()];
    render(<ChangeLogView />);
    await screen.findByText("Bracket now needs the longer screw");
    expect(screen.queryByRole("combobox", { name: "Project" })).not.toBeInTheDocument();
  });

  it("gives a reader the feed and no composer", async () => {
    me.permissions = ["file.view"];
    server.posts = [post()];
    render(<ChangeLogView />);
    await screen.findByText("Bracket now needs the longer screw");
    expect(screen.queryByRole("textbox", { name: "What changed" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark as read" })).toBeInTheDocument();
  });
});

describe("ChangeLogView — reading", () => {
  it("marks a post read at once, and tells the server", async () => {
    const user = userEvent.setup();
    render(<ChangeLogView />);

    await user.click(await screen.findByRole("button", { name: "Mark as read" }));

    expect(screen.queryByRole("button", { name: "Mark as read" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Read by 1/ })).toBeInTheDocument();
    expect(requests()).toContain("POST /api/change-log/post-1/read");
  });

  it("puts the post back to unread, with the reason, when the server refuses", async () => {
    const user = userEvent.setup();
    server.refuseRead = true;
    render(<ChangeLogView />);

    await user.click(await screen.findByRole("button", { name: "Mark as read" }));

    expect(await screen.findByRole("button", { name: "Mark as read" })).toBeInTheDocument();
    expect(toastCalls.error).toHaveBeenCalledWith("That post is not in Updates");
  });

  it("shows only what is unread when asked", async () => {
    const user = userEvent.setup();
    server.posts = [
      post({ id: "post-1", body: "Unread one" }),
      post({ id: "post-2", body: "Already seen", readByMe: true }),
    ];
    render(<ChangeLogView />);
    await screen.findByText("Already seen");

    await user.click(screen.getByRole("button", { name: /Unread/ }));

    expect(screen.getByText("Unread one")).toBeInTheDocument();
    expect(screen.queryByText("Already seen")).not.toBeInTheDocument();
  });

  it("opens the reply box under a post only when Reply is pressed", async () => {
    const user = userEvent.setup();
    render(<ChangeLogView />);
    const card = (await screen.findByText("Bracket now needs the longer screw")).closest(
      "[data-slot=card]"
    ) as HTMLElement;

    expect(within(card).queryByPlaceholderText(/reply/i)).not.toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Reply" }));
    expect(within(card).getByPlaceholderText(/reply/i)).toBeInTheDocument();
  });
});

describe("ChangeLogView — what a post carries", () => {
  const photo = { id: "file-1", fileName: "bracket on the bench.jpg", sizeBytes: 4_200_000 };
  const weld = { id: "file-2", fileName: "weld.PNG", sizeBytes: 900_000 };
  const sheet = { id: "file-3", fileName: "price sheet.pdf", sizeBytes: 80_000 };

  it("shows an attached picture in the post, at the size a feed needs", async () => {
    server.posts = [post({ attachments: [photo, sheet] })];
    render(<ChangeLogView />);

    const tile = await screen.findByRole("button", { name: "Open bracket on the bench.jpg" });
    expect(tile.querySelector("img:not([aria-hidden])")).toHaveAttribute(
      "src",
      "/api/change-log/attachments/file-1/preview?size=thumb"
    );
    // The picture is not also listed by name; the PDF still is.
    expect(screen.queryByRole("link", { name: /bracket on the bench/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /price sheet\.pdf/ })).toHaveAttribute(
      "href",
      "/api/change-log/attachments/file-3"
    );
  });

  it("opens a picture when it is pressed, with the post's others beside it", async () => {
    const user = userEvent.setup();
    server.posts = [post({ attachments: [photo, weld] })];
    render(<ChangeLogView />);

    await user.click(await screen.findByRole("button", { name: "Open weld.PNG" }));

    const viewer = screen.getByRole("dialog", { name: "weld.PNG" });
    expect(within(viewer).getByText("2 of 2")).toBeInTheDocument();
    expect(within(viewer).getByRole("img", { name: "weld.PNG" })).toHaveAttribute(
      "src",
      "/api/change-log/attachments/file-2/preview?size=full"
    );
    expect(within(viewer).getByRole("link", { name: "Download weld.PNG" })).toHaveAttribute(
      "href",
      "/api/change-log/attachments/file-2"
    );

    await user.click(within(viewer).getByRole("button", { name: "Previous picture" }));
    expect(screen.getByRole("dialog", { name: "bracket on the bench.jpg" })).toBeInTheDocument();
  });

  it("shows four tiles and says how many more there are", async () => {
    server.posts = [
      post({
        attachments: [1, 2, 3, 4, 5].map((n) => ({
          id: `file-${n}`,
          fileName: `step ${n}.jpg`,
          sizeBytes: 1000,
        })),
      }),
    ];
    render(<ChangeLogView />);

    expect(
      await screen.findByRole("button", { name: "Open step 4.jpg, and 1 more" })
    ).toHaveTextContent("+1");
    expect(screen.queryByRole("button", { name: /step 5/ })).not.toBeInTheDocument();
  });

  it("lists a picture by name when it will not load, so it can still be opened", async () => {
    server.posts = [post({ attachments: [photo] })];
    render(<ChangeLogView />);
    const tile = await screen.findByRole("button", { name: "Open bracket on the bench.jpg" });

    fireEvent.error(tile.querySelector("img:not([aria-hidden])")!);

    expect(
      screen.queryByRole("button", { name: "Open bracket on the bench.jpg" })
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /bracket on the bench\.jpg/ })).toHaveAttribute(
      "href",
      "/api/change-log/attachments/file-1"
    );
  });
});
