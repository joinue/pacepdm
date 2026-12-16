import { describe, expect, it } from "vitest";
import { isSitePath } from "./site-paths";

describe("isSitePath", () => {
  it("covers the marketing, legal and help pages", () => {
    for (const path of [
      "/marketing",
      "/privacy",
      "/terms",
      "/help",
      "/help/vault",
      "/help/vault/check-out-and-check-in",
      "/sitemap.xml",
      "/robots.txt",
    ]) {
      expect(isSitePath(path), path).toBe(true);
    }
  });

  it("leaves the app's own pages and the API alone", () => {
    for (const path of [
      "/",
      "/vault",
      "/helpers",
      "/api/help/search-index",
      "/share/abc",
      "/login",
    ]) {
      expect(isSitePath(path), path).toBe(false);
    }
  });
});
