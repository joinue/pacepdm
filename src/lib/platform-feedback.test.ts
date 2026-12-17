import { describe, it, expect } from "vitest";
import { platformAdminHref } from "./platform-feedback";

describe("platformAdminHref", () => {
  it("points the app subdomain at its admin sibling", () => {
    expect(platformAdminHref("app.pacepdm.com")).toBe("https://admin.pacepdm.com");
  });

  it("stays on the same origin anywhere else", () => {
    expect(platformAdminHref("localhost:3000")).toBe("/platform");
    expect(platformAdminHref("pace-pdm-git-x.vercel.app")).toBe("/platform");
  });
});
