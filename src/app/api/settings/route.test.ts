import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The two settings the email sender reads. `emailReplyTo` was read by the
 * sender but not allow-listed here, and a save replaces the whole settings
 * object — so it was wiped by any visit to the settings page.
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: {
    id: "user-1",
    tenantId: "tenant-1",
    fullName: "Ada",
    role: { permissions: ["admin.settings"] },
  },
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

import { PUT } from "./route";

const ctx = { params: Promise.resolve({}) };
const put = (settings: Record<string, unknown>) =>
  PUT(
    new NextRequest("http://localhost/api/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Acme", settings }),
    }),
    ctx
  );
const saved = () => state.fake.tables.tenants[0].settings as Record<string, unknown>;

beforeEach(() => {
  state.fake = createFakeSupabase({
    tenants: [{ id: "tenant-1", name: "Acme", settings: { emailNotifications: true } }],
  });
});

describe("PUT /api/settings", () => {
  it("keeps the reply-to address across a save", async () => {
    const res = await put({ emailNotifications: true, emailReplyTo: "eng@acme.test" });

    expect(res.status).toBe(200);
    expect(saved()).toMatchObject({ emailNotifications: true, emailReplyTo: "eng@acme.test" });
  });

  it("treats an empty reply-to as none", async () => {
    await put({ emailReplyTo: " " });
    expect(saved()).not.toHaveProperty("emailReplyTo");
  });

  it("refuses a reply-to that is not an address", async () => {
    const res = await put({ emailReplyTo: "engineering" });

    expect(res.status).toBe(400);
    expect((await res.json()).details).toHaveProperty("emailReplyTo");
    expect(saved()).toEqual({ emailNotifications: true });
  });

  it("refuses the tenant opt-out as anything but a boolean", async () => {
    // The sender checks `=== false`, so the string "false" would opt nobody out.
    expect((await put({ emailNotifications: "false" })).status).toBe(400);
  });

  it("drops keys it does not know, including the digest setting nothing reads", async () => {
    await put({ emailNotifications: false, digestFrequency: "DAILY", isAdmin: true });
    expect(saved()).toEqual({ emailNotifications: false });
  });
});

describe("upload limits", () => {
  it("stores a size and a cleaned-up list of extensions", async () => {
    const res = await put({ maxUploadSizeMb: 250, allowedExtensions: "STEP, .pdf;  .step" });
    expect(res.status).toBe(200);
    expect(saved()).toMatchObject({ maxUploadSizeMb: 250, allowedExtensions: ".step, .pdf" });
  });

  it("stores nothing for an empty size box or an empty list", async () => {
    await put({ maxUploadSizeMb: null, allowedExtensions: " " });
    expect(saved()).not.toHaveProperty("maxUploadSizeMb");
    expect(saved()).not.toHaveProperty("allowedExtensions");
  });

  it("refuses a size of zero, a fraction, or one past the platform's 5 GB", async () => {
    for (const bad of [0, 1.5, 5121, "100"]) {
      const res = await put({ maxUploadSizeMb: bad });
      expect(res.status, String(bad)).toBe(400);
    }
  });

  it("drops the two settings nothing read", async () => {
    await put({ requireCheckoutComment: true, autoReleasePrefix: "REL-" });
    expect(saved()).toEqual({});
  });
});

describe("settings another page owns", () => {
  it("keeps the workspace's lead-time options across a save from this page", async () => {
    state.fake.tables.tenants[0].settings = {
      emailNotifications: true,
      leadTimeOptions: ["5 days", "10 days"],
    };
    const res = await put({ emailNotifications: false });

    expect(res.status).toBe(200);
    expect(saved()).toEqual({ emailNotifications: false, leadTimeOptions: ["5 days", "10 days"] });
  });

  it("will not let this page write them", async () => {
    await put({ leadTimeOptions: ["anything"] });
    expect(saved()).not.toHaveProperty("leadTimeOptions");
  });
});

describe("issue settings", () => {
  it("stores the severities in the order typed, without blanks or repeats", async () => {
    const res = await put({
      issueSeverities: [" Critical ", "Major", "", "Minor", "Major"],
      issueCustomerField: false,
    });

    expect(res.status).toBe(200);
    expect(saved()).toMatchObject({
      issueSeverities: ["Critical", "Major", "Minor"],
      issueCustomerField: false,
    });
  });

  it("stores nothing for an empty list, which hides the field", async () => {
    await put({ issueSeverities: [" ", ""] });
    expect(saved()).not.toHaveProperty("issueSeverities");
  });

  it("stores the names of a workspace's own fields, and nothing for an empty one", async () => {
    await put({ issueField1: "  ", issueField2: " Serial number " });
    expect(saved()).toMatchObject({ issueField2: "Serial number" });
    expect(saved()).not.toHaveProperty("issueField1");

    expect((await put({ issueField1: "x".repeat(41) })).status).toBe(400);
  });

  it("refuses a list that is too long, a severity that is too long, or a switch that is not a boolean", async () => {
    const many = Array.from({ length: 11 }, (_, i) => `Level ${i}`);
    for (const bad of [
      { issueSeverities: many },
      { issueSeverities: ["x".repeat(41)] },
      { issueSeverities: "Critical, Minor" },
      { issueCustomerField: "false" },
    ]) {
      const res = await put(bad);
      expect(res.status, JSON.stringify(bad)).toBe(400);
    }
    expect(saved()).toEqual({ emailNotifications: true });
  });
});

describe("the audit row", () => {
  it("records what changed, old and new", async () => {
    const { logAudit } = await import("@/lib/audit");
    vi.mocked(logAudit).mockClear();
    await put({ emailNotifications: false, maxUploadSizeMb: 200 });

    expect(vi.mocked(logAudit).mock.calls[0][0].details?.changes).toEqual({
      emailNotifications: { from: true, to: false },
      maxUploadSizeMb: { from: null, to: 200 },
    });
  });
});

describe("PUT /api/settings — the workspace's timezone", () => {
  it("stores a zone Intl knows, including one its own list leaves out", async () => {
    expect((await put({ timezone: " Asia/Kolkata " })).status).toBe(200);
    expect(saved().timezone).toBe("Asia/Kolkata");
  });

  it("refuses a name that is not a zone, and stores nothing", async () => {
    const res = await put({ timezone: "Arizona time" });
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain("America/Phoenix");
    expect(saved()).not.toHaveProperty("timezone");
  });

  it("clears it when left empty", async () => {
    await put({ timezone: "America/Phoenix" });
    await put({ timezone: "" });
    expect(saved()).not.toHaveProperty("timezone");
  });
});
