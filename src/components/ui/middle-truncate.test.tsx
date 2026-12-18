import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MiddleTruncate, defaultTail, splitForMiddleTruncate } from "./middle-truncate";

describe("defaultTail", () => {
  it("keeps a file's extension and the eight characters before it", () => {
    expect(defaultTail("GBX-HOUSING-MACHINED-LH.SLDPRT")).toBe(15);
  });

  it("keeps the last eight characters of anything without an extension", () => {
    expect(defaultTail("PRT-100245-ALT-03")).toBe(8);
  });

  it("does not mistake a dot far from the end for an extension", () => {
    expect(defaultTail("Rev 2.0 bracket for the left-hand housing")).toBe(8);
  });
});

describe("splitForMiddleTruncate", () => {
  it("leaves short text whole", () => {
    expect(splitForMiddleTruncate("PRT-0012")).toBeNull();
  });

  it("keeps the end that tells two similar names apart", () => {
    const lh = splitForMiddleTruncate("GBX-HOUSING-MACHINED-LH.SLDPRT");
    const rh = splitForMiddleTruncate("GBX-HOUSING-MACHINED-RH.SLDPRT");
    expect(lh?.tail).toBe("HINED-LH.SLDPRT");
    expect(lh?.tail).not.toBe(rh?.tail);
    expect(lh && lh.head + lh.tail).toBe("GBX-HOUSING-MACHINED-LH.SLDPRT");
  });
});

describe("MiddleTruncate", () => {
  it("renders the whole text and offers it as the tooltip", () => {
    render(<MiddleTruncate text="PRT-100245-ALT-03" />);
    const el = screen.getByTitle("PRT-100245-ALT-03");
    expect(el.textContent).toBe("PRT-100245-ALT-03");
  });

  it("drops the tooltip when the row already carries one", () => {
    const { container } = render(<MiddleTruncate text="PRT-100245-ALT-03" title={false} />);
    expect(container.querySelector("[title]")).toBeNull();
  });
});
