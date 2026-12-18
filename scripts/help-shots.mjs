#!/usr/bin/env node
/**
 * `npm run help:shots`: photograph the app for the help center's pictures.
 *
 * Signs in to the E2E test workspace (E2E_EMAIL and E2E_PASSWORD, from the
 * environment or `.env.e2e.local`), opens each named screen, and saves it to
 * `public/images/help/<name>.png`. Each picture's pixel size goes into
 * `src/lib/help/shots.json`, so the article can reserve its space. Commit
 * both. `src/lib/help/shots.test.ts` fails on an article picture with no file.
 *
 * It reads and never writes: it opens menus and tabs but clicks nothing that
 * changes a record. The records it photographs are the review set in the
 * test workspace (folder "UX review 1216", BOM "RVW-2000 bracket assembly",
 * ECO-0011). If one of them is renamed or removed, the shot that needs it
 * fails by name.
 *
 * The deployed app by default, so the pictures show what is shipped. Set
 * HELP_SHOTS_BASE_URL to photograph a local server instead.
 *
 *   npm run help:shots                 # every shot
 *   npm run help:shots -- bom-editor   # only the shots named
 */

import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import { parse } from "dotenv";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "public", "images", "help");
const SIZES_FILE = path.join(ROOT, "src", "lib", "help", "shots.json");
const BASE = (process.env.HELP_SHOTS_BASE_URL || "https://app.pacepdm.com").replace(/\/$/, "");

/** Space kept around the part of the screen a shot is about, in CSS pixels. */
const PAD = 24;

/** The union of the elements' boxes, padded and kept on the screen. `top`
 * and `bottom` override the padding on that side. */
async function around(page, locators, { top = PAD, bottom: below = PAD } = {}) {
  const boxes = [];
  for (const locator of locators) {
    const box = await locator.boundingBox();
    if (!box) throw new Error(`Nothing on screen for ${locator}`);
    boxes.push(box);
  }
  const viewport = page.viewportSize();
  const x = Math.max(0, Math.min(...boxes.map((b) => b.x)) - PAD);
  const y = Math.max(0, Math.min(...boxes.map((b) => b.y)) - top);
  const right = Math.min(viewport.width, Math.max(...boxes.map((b) => b.x + b.width)) + PAD);
  const bottom = Math.min(viewport.height, Math.max(...boxes.map((b) => b.y + b.height)) + below);
  return { x, y, width: right - x, height: bottom - y };
}

/** The first visible element with exactly this text. The vault draws its list
 * twice (cards and a table) and hides one, so a plain locator can find the
 * hidden copy. */
function visibleText(page, text) {
  return page.getByText(text, { exact: true }).filter({ visible: true }).first();
}

/** A dialog opens with a field focused; the ring is not part of the picture. */
async function blur(page) {
  await page.evaluate(
    () => document.activeElement instanceof HTMLElement && document.activeElement.blur()
  );
}

/** The open dialog, unfocused, cropped to its edge. */
async function aroundDialog(page) {
  const dialog = page.getByRole("dialog").filter({ visible: true }).first();
  await dialog.waitFor();
  await blur(page);
  // Measured after its opening animation, or the box is the scaled-down one.
  await page.waitForTimeout(600);
  // The dialog's own edge, no padding: around it is the blurred page, and a
  // padded crop catches stray words from the list behind.
  const box = await dialog.boundingBox();
  return { x: box.x, y: box.y, width: box.width, height: box.height };
}

/** Each shot opens its screen and returns the part of it to keep. */
const SHOTS = {
  /** A WIP file's row menu, open on "Check Out". vault/check-out-and-check-in. */
  "vault-file-menu": async (page) => {
    await page.goto(`${BASE}/vault`, { waitUntil: "networkidle" });
    await visibleText(page, "UX review 1216").dblclick();
    const row = page
      .locator("tr", { hasText: "RVW-1001-bracket-drawing.pdf" })
      .filter({ visible: true })
      .first();
    await row.waitFor();
    await row.getByRole("button").last().click();
    const menu = page.getByRole("menu");
    await menu.getByRole("menuitem", { name: "Check Out" }).waitFor();
    return around(
      page,
      [
        page.getByRole("heading", { name: "UX review 1216" }),
        page.getByRole("table").filter({ visible: true }).first(),
        menu,
      ],
      { top: 48 }
    );
  },

  /** A released BOM's header and lines. parts-and-boms/build-a-bom. */
  "bom-editor": async (page) => {
    await page.goto(`${BASE}/boms`, { waitUntil: "networkidle" });
    await visibleText(page, "RVW-2000 bracket assembly").click();
    const table = page.getByRole("table").filter({ hasText: "Mounting bracket" }).first();
    await table.waitFor();
    await page.waitForLoadState("networkidle");
    return around(page, [page.getByRole("heading", { name: "RVW-2000 bracket assembly" }), table], {
      bottom: 12,
    });
  },

  /** An ECO's Approval tab after a self-approval.
   * changes-and-approvals/self-approval. */
  "eco-approval": async (page) => {
    await page.goto(`${BASE}/ecos`, { waitUntil: "networkidle" });
    await visibleText(page, "ECO-0011").click();
    await page.getByRole("tab", { name: "Approval" }).click();
    const panel = page.getByRole("tabpanel").filter({ visible: true }).first();
    await panel.getByText(/Approved by/).waitFor();
    // The header fills in after the tab: the release link and the BOM impact.
    await visibleText(page, "View release").waitFor();
    await page.getByText("Checking BOM impact").waitFor({ state: "detached" });
    await page.waitForLoadState("networkidle");
    // The panel fills the pane's height, so the shot ends at the last card:
    // the note under the approval that says which workflow applies.
    const note = panel
      .getByText(/approval workflow/)
      .first()
      .locator("..");
    return around(page, [page.getByRole("heading", { name: /RVW bracket hole/ }), note], {
      top: 48,
    });
  },

  /** The Check In dialog on a file the test account has checked out.
   * vault/check-out-and-check-in. */
  "vault-checkin-dialog": async (page) => {
    await page.goto(`${BASE}/vault`, { waitUntil: "networkidle" });
    const row = page
      .locator("tr", { hasText: "Checked out by you" })
      .filter({ visible: true })
      .first();
    await row.getByRole("button").last().click();
    await page.getByRole("menuitem", { name: "Check In" }).click();
    return aroundDialog(page);
  },

  /** A folder's Manage access dialog, with no rules on it. vault/folder-access. */
  "folder-access-dialog": async (page) => {
    await page.goto(`${BASE}/vault`, { waitUntil: "networkidle" });
    const row = page.locator("tr", { hasText: "UX review 1216" }).filter({ visible: true }).first();
    await row.getByRole("button").last().click();
    await page.getByRole("menuitem", { name: "Manage access" }).click();
    await page.getByText("No direct rules").waitFor();
    return aroundDialog(page);
  },

  /** The Add item dialog on a draft BOM, on its From library tab.
   * parts-and-boms/build-a-bom. */
  "bom-add-item": async (page) => {
    await page.goto(`${BASE}/boms`, { waitUntil: "networkidle" });
    await page
      .getByText(/^E2E Assembly/)
      .first()
      .click();
    await page.getByRole("button", { name: "Add item" }).first().click();
    return aroundDialog(page);
  },

  /** Admin, Workflows: a workflow's steps and what it is assigned to.
   * changes-and-approvals/approval-workflows. */
  "admin-workflows": async (page) => {
    await page.goto(`${BASE}/admin/workflows`, { waitUntil: "networkidle" });
    // The innermost block holding both the workflow's name and its
    // assignments is its card.
    const card = page
      .locator("div", { has: page.getByText("Trigger assignments") })
      .filter({ has: page.getByText("Standard Release Approval") })
      .last();
    await card.waitFor();
    return around(page, [page.getByRole("heading", { name: "Approval Workflows" }), card]);
  },
};

function credentials() {
  const file = path.join(ROOT, ".env.e2e.local");
  const local = fs.existsSync(file) ? parse(fs.readFileSync(file)) : {};
  const email = process.env.E2E_EMAIL || local.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD || local.E2E_PASSWORD;
  if (!email || !password) {
    throw new Error("Set E2E_EMAIL and E2E_PASSWORD, or put them in .env.e2e.local.");
  }
  return { email, password };
}

/** A PNG's pixel size, from its header. */
function pngSize(file) {
  const header = Buffer.alloc(24);
  const fd = fs.openSync(file, "r");
  try {
    fs.readSync(fd, header, 0, 24, 0);
  } finally {
    fs.closeSync(fd);
  }
  return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
}

async function main() {
  const wanted = process.argv.slice(2);
  const unknown = wanted.filter((name) => !(name in SHOTS));
  if (unknown.length) throw new Error(`No shot named ${unknown.join(", ")}`);
  const names = wanted.length ? wanted : Object.keys(SHOTS);

  const { email, password } = credentials();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const sizes = fs.existsSync(SIZES_FILE) ? JSON.parse(fs.readFileSync(SIZES_FILE, "utf8")) : {};

  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2,
      colorScheme: "dark",
    });
    // The help center is dark, so its pictures are too.
    await context.addInitScript(() => localStorage.setItem("pace-pdm-theme", "dark"));
    const page = await context.newPage();

    // Wait for hydration: a click before it submits the form natively.
    await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
    await page.getByLabel("Email").fill(email);
    // A role, not the label: "Show password" beside the field is labelled
    // "Password" too, and the button reads "Sign in" since the sign-in page
    // was reworked (570ba51).
    await page.getByRole("textbox", { name: "Password" }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${BASE}/`, { timeout: 30000 });

    for (const name of names) {
      const clip = await SHOTS[name](page);
      // Let menus and tabs finish their entrance.
      await page.waitForTimeout(400);
      const file = path.join(OUT_DIR, `${name}.png`);
      await page.screenshot({ path: file, clip });
      sizes[name] = pngSize(file);
      console.log(`${name}: ${sizes[name].width}x${sizes[name].height}`);
    }
  } finally {
    await browser.close();
  }

  const sorted = Object.fromEntries(Object.entries(sizes).sort(([a], [b]) => a.localeCompare(b)));
  fs.writeFileSync(SIZES_FILE, `${JSON.stringify(sorted, null, 2)}\n`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
