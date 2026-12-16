import { readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_SECTIONS, isAppPath } from "./app-routes";

const APP_DIR = join(__dirname, "..", "app");

/** Whether a folder holds a page anywhere beneath it, i.e. is a routable section. */
function hasPage(dir: string): boolean {
  if (existsSync(join(dir, "page.tsx"))) return true;
  return readdirSync(dir).some((name) => {
    const child = join(dir, name);
    return statSync(child).isDirectory() && hasPage(child);
  });
}

function sectionsOnDisk(): string[] {
  const dashboard = join(APP_DIR, "(dashboard)");
  const found = readdirSync(dashboard).filter((name) => {
    const dir = join(dashboard, name);
    return statSync(dir).isDirectory() && !name.startsWith("_") && hasPage(dir);
  });
  return [...found, "onboarding"].sort();
}

describe("APP_SECTIONS", () => {
  it("matches the signed-in sections on disk", () => {
    expect([...APP_SECTIONS].sort()).toEqual(sectionsOnDisk());
  });
});

describe("isAppPath", () => {
  it("knows the dashboard home and anything inside a section", () => {
    expect(isAppPath("/")).toBe(true);
    expect(isAppPath("/vault")).toBe(true);
    expect(isAppPath("/boms/123/edit")).toBe(true);
  });

  it("does not claim paths the app does not have", () => {
    expect(isAppPath("/nope")).toBe(false);
    expect(isAppPath("/vaults")).toBe(false);
    expect(isAppPath("/wp-admin")).toBe(false);
  });
});
