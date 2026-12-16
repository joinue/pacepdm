import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AvatarProvider } from "@/components/providers/avatar-provider";
import { UserAvatar } from "./user-avatar";

/**
 * What a row of people looks like depends on three things this pins: a
 * person with a picture shows it, a person without one (or whose picture
 * will not load) shows initials rather than a hole, and the signed-in
 * person's own picture is there before the list of everyone else's has
 * arrived.
 */

const fetchJson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", async (original) => ({
  ...(await original<typeof import("@/lib/api-client")>()),
  fetchJson,
}));

function renderIn(
  ui: React.ReactNode,
  { available = true, selfAvatarUrl = null as string | null } = {}
) {
  return render(
    <AvatarProvider selfId="me" selfAvatarUrl={selfAvatarUrl} available={available}>
      {ui}
    </AvatarProvider>
  );
}

const picture = (container: HTMLElement) => container.querySelector("img");

beforeEach(() => {
  fetchJson.mockReset();
  fetchJson.mockResolvedValue({ avatars: { ana: "/api/avatars/ana-1000" } });
});

describe("UserAvatar", () => {
  it("shows a person's picture once the workspace's list has arrived", async () => {
    const { container } = renderIn(<UserAvatar userId="ana" name="Ana Cruz" />);

    await waitFor(() => expect(picture(container)).toHaveAttribute("src", "/api/avatars/ana-1000"));
  });

  it("shows initials for someone with no picture", async () => {
    const { container } = renderIn(<UserAvatar userId="raul" name="Raul Gomez" />);

    await waitFor(() => expect(fetchJson).toHaveBeenCalled());
    expect(screen.getByText("RG")).toBeInTheDocument();
    expect(picture(container)).toBeNull();
  });

  it("goes back to initials when the picture will not load", async () => {
    const { container } = renderIn(<UserAvatar userId="ana" name="Ana Cruz" />);
    await waitFor(() => expect(picture(container)).not.toBeNull());

    fireEvent.error(picture(container)!);

    expect(picture(container)).toBeNull();
    expect(screen.getByText("AC")).toBeInTheDocument();
  });

  it("has the signed-in person's picture before the list does", () => {
    fetchJson.mockReturnValue(new Promise(() => {}));
    const { container } = renderIn(<UserAvatar userId="me" name="Marta Ruiz" />, {
      selfAvatarUrl: "/api/avatars/me-5",
    });

    expect(picture(container)).toHaveAttribute("src", "/api/avatars/me-5");
  });

  it("draws what it is given when there is nobody: the bell on a system event", async () => {
    renderIn(<UserAvatar userId={null} name={null} fallback={<span>bell</span>} />);

    expect(screen.getByText("bell")).toBeInTheDocument();
    expect(screen.queryByText("?")).toBeNull();
  });

  it("asks for nothing while pictures are not available", () => {
    const { container } = renderIn(<UserAvatar userId="ana" name="Ana Cruz" />, {
      available: false,
    });

    expect(fetchJson).not.toHaveBeenCalled();
    expect(picture(container)).toBeNull();
    expect(screen.getByText("AC")).toBeInTheDocument();
  });

  it("draws initials outside the provider instead of throwing", () => {
    render(<UserAvatar userId="ana" name="Ana Cruz" />);
    expect(screen.getByText("AC")).toBeInTheDocument();
  });
});
