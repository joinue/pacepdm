import { describe, expect, it } from "vitest";
import { helpSheetPageHref, helpSheetTarget } from "./target";

describe("helpSheetTarget", () => {
  it("reads an article link, with and without a section", () => {
    expect(helpSheetTarget("/help/vault/check-out-and-check-in")).toEqual({
      article: "vault/check-out-and-check-in",
    });
    expect(helpSheetTarget("/help/vault/check-out-and-check-in#when-it-is-refused")).toEqual({
      article: "vault/check-out-and-check-in",
      section: "when-it-is-refused",
    });
  });

  it("leaves the hub, a topic, app routes and other sites alone", () => {
    for (const href of [
      "/help",
      "/help/vault",
      "/vault",
      "/helpers/x/y",
      "https://pacepdm.com/help/vault/check-out-and-check-in",
      null,
      undefined,
    ]) {
      expect(helpSheetTarget(href), String(href)).toBeNull();
    }
  });

  it("builds the page address back", () => {
    expect(helpSheetPageHref({ article: "vault/folder-access", section: "x" })).toBe(
      "/help/vault/folder-access#x"
    );
  });
});
