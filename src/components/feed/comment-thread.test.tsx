import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CommentThread, type ThreadComment } from "./comment-thread";

/** A reply as Updates returns it: the thread's own fields, and the post it is under. */
type Comment = ThreadComment & { postId: string };

/**
 * The thread's two decisions: whose replies show edit/withdraw controls, and
 * that a reply is posted to the post's thread and handed back to the caller
 * appended — the caller owns the post, the thread only reports.
 */

const fetchJson = vi.hoisted(() => vi.fn());
const toastCalls = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/lib/api-client", () => ({
  fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));
vi.mock("sonner", () => ({ toast: toastCalls }));

const POST_ID = "post-1";

const fromSam: Comment = {
  id: "c-1",
  postId: POST_ID,
  body: "Does this affect Acme's order?",
  createdAt: "2026-09-20T11:00:00Z",
  editedAt: null,
  authorId: "user-2",
  author: { fullName: "Sam" },
};
const fromAlice: Comment = {
  id: "c-2",
  postId: POST_ID,
  body: "No — it shipped last week.",
  createdAt: "2026-09-20T11:30:00Z",
  editedAt: "2026-09-20T11:35:00Z",
  authorId: "user-1",
  author: { fullName: "Alice" },
};

function renderThread(overrides: Partial<Parameters<typeof CommentThread>[0]> = {}) {
  const props = {
    threadId: POST_ID,
    commentsUrl: `/api/change-log/${POST_ID}/comments`,
    comments: [fromSam, fromAlice],
    currentUserId: "user-2",
    currentUserName: "Sam",
    isAdmin: false,
    onChange: vi.fn(),
    onLocalWrite: vi.fn(),
    ...overrides,
  };
  render(<CommentThread {...props} />);
  return props;
}

/** The same, for a test that draws the thread a second time. */
function renderThreadWith(overrides: Partial<Parameters<typeof CommentThread>[0]> = {}) {
  const props = {
    threadId: POST_ID,
    commentsUrl: `/api/change-log/${POST_ID}/comments`,
    comments: [fromSam, fromAlice],
    currentUserId: "user-2",
    currentUserName: "Sam",
    isAdmin: false,
    onChange: vi.fn(),
    onLocalWrite: vi.fn(),
    ...overrides,
  };
  return { ...render(<CommentThread {...props} />), props };
}

const replyBy = (name: string) => screen.getByText(name).closest("li")!;

beforeEach(() => {
  fetchJson.mockReset();
  toastCalls.error.mockReset();
});

describe("CommentThread", () => {
  it("shows the replies, and marks an edited one", () => {
    renderThread();

    expect(screen.getByText("Does this affect Acme's order?")).toBeInTheDocument();
    expect(within(replyBy("Alice")).getByText(/edited/)).toBeInTheDocument();
    expect(within(replyBy("Sam")).queryByText(/edited/)).not.toBeInTheDocument();
  });

  /**
   * A busy post must not push the rest of the feed off the screen: the newest
   * replies show, and the older part of the conversation is one click away.
   */
  it("shows the latest replies of a long thread and the earlier ones on request", async () => {
    const user = userEvent.setup();
    const thread = [1, 2, 3, 4, 5].map((n) => ({
      ...fromSam,
      id: `c-${n}`,
      body: `Reply number ${n}`,
    }));
    renderThread({ comments: thread });

    expect(screen.queryByText("Reply number 1")).not.toBeInTheDocument();
    expect(screen.queryByText("Reply number 3")).not.toBeInTheDocument();
    expect(screen.getByText("Reply number 4")).toBeInTheDocument();
    expect(screen.getByText("Reply number 5")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show 3 earlier replies" }));
    expect(screen.getByText("Reply number 1")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show only the latest replies" }));
    expect(screen.queryByText("Reply number 1")).not.toBeInTheDocument();
  });

  it("does not hide a single reply behind a button that would take as much room", () => {
    const thread = [1, 2, 3].map((n) => ({ ...fromSam, id: `c-${n}`, body: `Reply number ${n}` }));
    renderThread({ comments: thread });

    expect(screen.getByText("Reply number 1")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /earlier/ })).not.toBeInTheDocument();
  });

  it("opens the whole thread for the post a notification linked to", () => {
    const thread = [1, 2, 3, 4, 5].map((n) => ({
      ...fromSam,
      id: `c-${n}`,
      body: `Reply number ${n}`,
    }));
    renderThread({ comments: thread, defaultExpanded: true });

    expect(screen.getByText("Reply number 1")).toBeInTheDocument();
  });

  it("draws nothing under a post with no replies until Reply is pressed", () => {
    const { rerender, props } = renderThreadWith({ comments: [] });
    expect(screen.queryByPlaceholderText(/reply/i)).not.toBeInTheDocument();

    rerender(<CommentThread {...props} replyOpen />);
    expect(screen.getByPlaceholderText(/reply/i)).toBeInTheDocument();
  });

  it("offers edit and withdraw only on the reader's own reply", () => {
    renderThread();

    const own = replyBy("Sam");
    expect(within(own).getByRole("button", { name: "Edit this reply" })).toBeInTheDocument();
    expect(within(own).getByRole("button", { name: "Withdraw this reply" })).toBeInTheDocument();

    const theirs = replyBy("Alice");
    expect(within(theirs).queryByRole("button", { name: /edit/i })).not.toBeInTheDocument();
    expect(within(theirs).queryByRole("button", { name: /withdraw/i })).not.toBeInTheDocument();
  });

  it("lets an admin withdraw, but not edit, someone else's reply", () => {
    renderThread({ currentUserId: "user-5", currentUserName: "Ada", isAdmin: true });

    const theirs = replyBy("Alice");
    expect(within(theirs).getByRole("button", { name: "Withdraw this reply" })).toBeInTheDocument();
    expect(
      within(theirs).queryByRole("button", { name: "Edit this reply" })
    ).not.toBeInTheDocument();
  });

  it("posts a reply to the post's thread and hands the thread back with it appended", async () => {
    const user = userEvent.setup();
    const saved: Comment = {
      id: "c-3",
      postId: POST_ID,
      body: "Thanks — I'll tell them.",
      createdAt: "2026-09-20T12:00:00Z",
      editedAt: null,
      authorId: "user-2",
      author: { fullName: "Sam" },
    };
    fetchJson.mockResolvedValue(saved);
    const props = renderThread();

    // The button is there from the start, and waits for something to send.
    expect(screen.getByRole("button", { name: "Reply" })).toBeDisabled();
    await user.type(screen.getByPlaceholderText(/reply/i), "Thanks — I'll tell them.");
    await user.click(screen.getByRole("button", { name: "Reply" }));

    expect(props.onLocalWrite).toHaveBeenCalled();
    expect(fetchJson).toHaveBeenCalledWith(`/api/change-log/${POST_ID}/comments`, {
      method: "POST",
      body: { body: "Thanks — I'll tell them." },
    });
    expect(props.onChange).toHaveBeenCalledWith([fromSam, fromAlice, saved]);
    expect(screen.getByPlaceholderText(/reply/i)).toHaveValue("");
  });

  it("keeps the draft and says why when the reply is refused", async () => {
    const user = userEvent.setup();
    fetchJson.mockRejectedValue(new Error("That post is not in Updates"));
    const props = renderThread({ comments: [], replyOpen: true });

    await user.type(screen.getByPlaceholderText(/reply/i), "Still there?");
    await user.click(screen.getByRole("button", { name: "Reply" }));

    expect(toastCalls.error).toHaveBeenCalledWith("That post is not in Updates");
    expect(props.onChange).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText(/reply/i)).toHaveValue("Still there?");
  });

  it("withdraws a reply and hands the thread back without it", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fetchJson.mockResolvedValue({ success: true });
    const props = renderThread();

    await user.click(within(replyBy("Sam")).getByRole("button", { name: "Withdraw this reply" }));

    expect(fetchJson).toHaveBeenCalledWith(`/api/change-log/${POST_ID}/comments/c-1`, {
      method: "DELETE",
    });
    expect(props.onChange).toHaveBeenCalledWith([fromAlice]);
  });
});
