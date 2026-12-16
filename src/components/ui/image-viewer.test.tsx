import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  ImageViewer,
  clampTransform,
  drawnSize,
  zoomAbout,
  type ViewerImage,
} from "./image-viewer";

const PICTURES: ViewerImage[] = [
  {
    id: "a",
    name: "bracket.jpg",
    src: "/full/a",
    placeholderSrc: "/thumb/a",
    downloadHref: "/dl/a",
  },
  { id: "b", name: "weld.jpg", src: "/full/b" },
  { id: "c", name: "drawing.png", src: "/full/c" },
];

/** The viewer as a page holds it: the page owns which picture is open. */
function Harness({
  start = "a",
  onChange,
}: {
  start?: string | null;
  onChange?: (id: string | null) => void;
}) {
  const [active, setActive] = useState<string | null>(start);
  return (
    <ImageViewer
      images={PICTURES}
      activeId={active}
      onActiveChange={(id) => {
        onChange?.(id);
        setActive(id);
      }}
    />
  );
}

describe("ImageViewer", () => {
  it("is closed until a picture is opened", () => {
    render(<Harness start={null} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens on the picture asked for, named, with its place among the others", () => {
    render(<Harness start="b" />);
    expect(screen.getByRole("dialog", { name: "weld.jpg" })).toBeInTheDocument();
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "weld.jpg" })).toHaveAttribute("src", "/full/b");
  });

  it("moves with the arrows on screen and stops at either end", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.queryByRole("button", { name: "Previous picture" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next picture" }));
    await user.click(screen.getByRole("button", { name: "Next picture" }));

    expect(screen.getByRole("dialog", { name: "drawing.png" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next picture" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Previous picture" }));
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
  });

  it("moves with the arrow keys", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("dialog", { name: "weld.jpg" })).toBeInTheDocument();
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(screen.getByRole("dialog", { name: "bracket.jpg" })).toBeInTheDocument();
  });

  it("closes on Escape and on its button, and tells the page", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { unmount } = render(<Harness onChange={onChange} />);
    await user.keyboard("{Escape}");
    expect(onChange).toHaveBeenLastCalledWith(null);
    unmount();

    render(<Harness onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("offers the file itself where there is one", () => {
    render(<Harness />);
    expect(screen.getByRole("link", { name: "Download bracket.jpg" })).toHaveAttribute(
      "href",
      "/dl/a"
    );
  });

  it("shows the smaller copy the page already has until the picture arrives", () => {
    render(<Harness />);
    const stage = screen.getByRole("dialog").querySelector('[data-slot="image-viewer-stage"]')!;
    expect(stage.querySelector('img[src="/thumb/a"]')).toBeInTheDocument();
  });

  it("zooms from the buttons, and goes back to fit", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.getByRole("button", { name: "Zoom out" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByRole("button", { name: /Zoom 225%/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Back to fit/ }));
    expect(screen.getByRole("button", { name: /Zoom 100%/ })).toBeDisabled();
  });

  it("starts the next picture at fit", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    await user.click(screen.getByRole("button", { name: "Next picture" }));
    expect(screen.getByRole("button", { name: /Zoom 100%/ })).toBeInTheDocument();
  });
});

describe("drawnSize", () => {
  const box = { width: 1200, height: 800 };

  it("fits a large picture inside the box, either way round", () => {
    expect(drawnSize(box, { width: 2048, height: 1024 }, 960)).toEqual({
      width: 1200,
      height: 600,
    });
    expect(drawnSize(box, { width: 1000, height: 2000 }, 960)).toEqual({ width: 400, height: 800 });
  });

  it("lays the smaller copy out exactly as the picture it stands in for", () => {
    const copy = drawnSize(box, { width: 960, height: 480 }, 960);
    expect(copy).toEqual(drawnSize(box, { width: 2048, height: 1024 }, 960));
  });

  it("leaves a small screenshot at its own size", () => {
    expect(drawnSize(box, { width: 320, height: 200 }, 960)).toEqual({ width: 320, height: 200 });
  });

  it("still shrinks a small picture that does not fit a small window", () => {
    expect(drawnSize({ width: 300, height: 600 }, { width: 600, height: 400 }, 960)).toEqual({
      width: 300,
      height: 200,
    });
  });
});

describe("zooming and moving", () => {
  const box = { width: 1000, height: 800 };
  const drawn = { width: 1000, height: 500 };

  it("keeps the point under the pointer where it is", () => {
    const to = zoomAbout({ scale: 1, x: 0, y: 0 }, 2, { x: 200, y: -100 });
    // The picture's point under (200, -100) was at 200,-100 from the middle
    // at 1x; at 2x it would be at 400,-200, so the picture moves back by it.
    expect(to).toEqual({ scale: 2, x: -200, y: 100 });
  });

  it("does not zoom out past fit or in past the limit", () => {
    expect(zoomAbout({ scale: 1, x: 0, y: 0 }, 0.2, { x: 0, y: 0 }).scale).toBe(1);
    expect(zoomAbout({ scale: 4, x: 0, y: 0 }, 40, { x: 0, y: 0 }).scale).toBe(5);
  });

  it("holds a picture at fit in the middle", () => {
    expect(clampTransform({ scale: 1, x: 300, y: -40 }, box, drawn)).toEqual({
      scale: 1,
      x: 0,
      y: 0,
    });
  });

  it("lets a zoomed picture move only as far as it overflows the box", () => {
    // 2x: 2000 wide in a 1000 box (500 either way), 1000 tall in an 800 box (100).
    expect(clampTransform({ scale: 2, x: 900, y: -900 }, box, drawn)).toEqual({
      scale: 2,
      x: 500,
      y: -100,
    });
  });
});
