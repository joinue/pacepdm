import { describe, expect, it } from "vitest";
import { explainSignInError } from "./sign-in-errors";

describe("explainSignInError", () => {
  it("turns a wrong password into plain words and offers a reset", () => {
    const p = explainSignInError({
      code: "invalid_credentials",
      message: "Invalid login credentials",
    });
    expect(p.message).toMatch(/don't match/);
    expect(p.offerReset).toBe(true);
  });

  it("recognises an unconfirmed email by code or by message", () => {
    expect(explainSignInError({ code: "email_not_confirmed", message: "" }).unconfirmed).toBe(true);
    expect(explainSignInError({ message: "Email not confirmed" }).unconfirmed).toBe(true);
  });

  it("asks someone who tried too often to wait", () => {
    expect(
      explainSignInError({ code: "over_request_rate_limit", message: "Request rate limit reached" })
        .message
    ).toMatch(/Wait a minute/);
  });

  it("passes anything else through", () => {
    expect(explainSignInError({ message: "Something new" })).toEqual({ message: "Something new" });
  });
});
