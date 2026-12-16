import { describe, it, expect } from "vitest";
import { peekUnsubscribeType, unsubscribeToken, verifyUnsubscribeToken } from "./unsubscribe";

const claim = { tenantUserId: "8d0c6a8e-5b39-4c43-9e1f-2a6f1f6f0c11", type: "approval" as const };

describe("unsubscribe tokens", () => {
  it("round-trips the person and the type of email", () => {
    expect(verifyUnsubscribeToken(unsubscribeToken(claim))).toEqual(claim);
  });

  it("refuses a token whose payload was swapped for someone else's", () => {
    const mine = unsubscribeToken(claim);
    const theirs = unsubscribeToken({ ...claim, tenantUserId: "someone-else" });
    const forged = `${theirs.split(".")[0]}.${mine.split(".")[1]}`;
    expect(verifyUnsubscribeToken(forged)).toBeNull();
  });

  it("refuses a token that widens the type it was signed for", () => {
    const token = unsubscribeToken(claim);
    const payload = Buffer.from(`${claim.tenantUserId}:mention`).toString("base64url");
    expect(verifyUnsubscribeToken(`${payload}.${token.split(".")[1]}`)).toBeNull();
  });

  it("refuses junk", () => {
    expect(verifyUnsubscribeToken("")).toBeNull();
    expect(verifyUnsubscribeToken("not-a-token")).toBeNull();
    expect(verifyUnsubscribeToken("a.b.c")).toBeNull();
  });

  it("names the type for the page before anything is verified", () => {
    expect(peekUnsubscribeType(unsubscribeToken({ ...claim, type: "leadtime" }))).toBe("leadtime");
    expect(peekUnsubscribeType("garbage")).toBeNull();
  });
});
