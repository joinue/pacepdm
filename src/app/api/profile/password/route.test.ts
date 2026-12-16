import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * Changing your own password. What matters: the old password is asked for and
 * a wrong one changes nothing, the other devices are signed out, there is an
 * audit row, and neither password is ever written anywhere.
 */

const state = vi.hoisted(() => ({
  user: null as null | Record<string, unknown>,
  session: { email: "pat@example.com" } as { email?: string } | null,
  check: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => ({}) }));
vi.mock("@/lib/auth", () => ({
  getApiTenantUser: () => Promise.resolve(state.user),
  getSession: () => Promise.resolve(state.session),
}));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/log", () => ({ log: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/supabase/verify-password", () => ({ checkPassword: state.check }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: { updateUser: state.updateUser, signOut: state.signOut },
  }),
}));

import { POST } from "./route";
import { logAudit } from "@/lib/audit";
import { log } from "@/lib/log";

const pat = {
  id: "u-pat",
  tenantId: "tenant-1",
  fullName: "Pat",
  roleId: "role-viewer",
  role: { permissions: [] },
  ssoProvisioned: false,
};

const change = (body: unknown) =>
  POST(
    new NextRequest("http://localhost/api/profile/password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );

const valid = { currentPassword: "old-password", newPassword: "new-password" };

beforeEach(() => {
  state.user = pat;
  state.session = { email: "pat@example.com" };
  state.check.mockReset().mockResolvedValue("correct");
  state.updateUser.mockReset().mockResolvedValue({ data: {}, error: null });
  state.signOut.mockReset().mockResolvedValue({ error: null });
  vi.mocked(logAudit).mockClear();
  vi.mocked(log.warn).mockClear();
});

describe("POST /api/profile/password", () => {
  it("changes the password, signs the other devices out and records it", async () => {
    const res = await change(valid);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, otherSessionsSignedOut: true });

    expect(state.check).toHaveBeenCalledWith("pat@example.com", "old-password");
    expect(state.updateUser).toHaveBeenCalledWith({
      password: "new-password",
      current_password: "old-password",
    });
    expect(state.signOut).toHaveBeenCalledWith({ scope: "others" });
    expect(logAudit).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      userId: "u-pat",
      action: "user.password_change",
      entityType: "user",
      entityId: "u-pat",
      details: { otherSessionsSignedOut: true },
    });
  });

  it("never writes either password to the audit trail", async () => {
    await change(valid);

    const written = JSON.stringify(vi.mocked(logAudit).mock.calls);
    expect(written).not.toContain("old-password");
    expect(written).not.toContain("new-password");
  });

  it("refuses a wrong current password and changes nothing", async () => {
    state.check.mockResolvedValue("wrong");

    const res = await change(valid);

    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/current password is not right/i);
    expect(state.updateUser).not.toHaveBeenCalled();
    expect(state.signOut).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("says to wait when the check is being throttled, rather than calling it wrong", async () => {
    state.check.mockResolvedValue("throttled");

    const res = await change(valid);

    expect(res.status).toBe(429);
    expect(state.updateUser).not.toHaveBeenCalled();
  });

  it("refuses a new password that is too short, before checking anything", async () => {
    const res = await change({ currentPassword: "old-password", newPassword: "short" });

    expect(res.status).toBe(400);
    expect(state.check).not.toHaveBeenCalled();
    expect(state.updateUser).not.toHaveBeenCalled();
  });

  it("refuses a new password that is the same as the old one", async () => {
    const res = await change({ currentPassword: "same-password", newPassword: "same-password" });

    expect(res.status).toBe(400);
    expect(state.check).not.toHaveBeenCalled();
  });

  it("refuses someone who signs in through their company", async () => {
    state.user = { ...pat, ssoProvisioned: true };

    const res = await change(valid);

    expect(res.status).toBe(403);
    expect(state.check).not.toHaveBeenCalled();
    expect(state.updateUser).not.toHaveBeenCalled();
  });

  it("passes on Supabase's own refusal and records nothing", async () => {
    state.updateUser.mockResolvedValue({
      data: {},
      error: { message: "Password is known to be weak and easy to guess" },
    });

    const res = await change(valid);

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Password is known to be weak and easy to guess");
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("still succeeds, and says so, when the other devices could not be signed out", async () => {
    state.signOut.mockResolvedValue({ error: { message: "network" } });

    const res = await change(valid);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, otherSessionsSignedOut: false });
    expect(log.warn).toHaveBeenCalled();
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ details: { otherSessionsSignedOut: false } })
    );
  });

  it("is refused without a session", async () => {
    state.user = null;

    const res = await change(valid);

    expect(res.status).toBe(401);
    expect(state.check).not.toHaveBeenCalled();
  });
});
