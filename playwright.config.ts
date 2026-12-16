import { defineConfig, devices } from "@playwright/test";
import fs from "fs";
import path from "path";
import { parse } from "dotenv";

const authFile = path.join(__dirname, "e2e", ".auth", "user.json");

// A local run reads its settings from .env.e2e.local, which git ignores, so
// the test account's password is never typed into a shell or its history.
// Anything already in the environment wins, which is how CI passes them.
// Next.js does not load this file, so nothing here reaches the app.
const localSettings = path.join(__dirname, ".env.e2e.local");
if (fs.existsSync(localSettings)) {
  for (const [key, value] of Object.entries(parse(fs.readFileSync(localSettings)))) {
    if (key.startsWith("E2E_") && process.env[key] === undefined) process.env[key] = value;
  }
}

export default defineConfig({
  testDir: "./e2e",
  // Refuses to run unless E2E_SUPABASE_PROJECT names the project the suite
  // may write to. See e2e/global-setup.ts.
  globalSetup: require.resolve("./e2e/global-setup"),
  fullyParallel: false,
  retries: 0,
  workers: 1,
  // In CI, also annotate the run with each failure.
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL || "http://localhost:3000",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "setup",
      testMatch: /auth\.setup\.ts/,
    },
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        storageState: authFile,
      },
      dependencies: ["setup"],
    },
    {
      // The file viewer at a phone's size, with touch: page 1 as a picture
      // and a tap into the full window (docs/plans/file-viewing.md).
      name: "phone",
      testMatch: /file-viewer\.spec\.ts/,
      use: {
        ...devices["Pixel 7"],
        storageState: authFile,
      },
      dependencies: ["setup"],
    },
  ],
});
