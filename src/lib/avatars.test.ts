import { describe, it, expect } from "vitest";
import { avatarKeyFor, avatarKeyInTenant, avatarUrlFor, initials, isAvatarName } from "./avatars";

/**
 * Two things here are load-bearing. The name check is the whole of what
 * keeps a name from the URL inside the caller's own folder, and the address
 * and the key have to be two views of the same object or every picture is a
 * 404.
 */

describe("a profile picture's key and address", () => {
  it("stores under the tenant, named for the person and the moment", () => {
    expect(avatarKeyFor("tenant-1", "user-1", 1765843200000)).toBe(
      "tenant-1/avatars/user-1-1765843200000.webp"
    );
  });

  it("gives an address that leads back to the same key", () => {
    const key = avatarKeyFor("tenant-1", "user-1", 1765843200000);
    const url = avatarUrlFor(key)!;

    expect(url).toBe("/api/avatars/user-1-1765843200000");
    expect(avatarKeyInTenant("tenant-1", url.split("/").pop()!)).toBe(key);
  });

  it("gives an address the proxy will not mistake for a static asset", () => {
    // src/proxy.ts skips the session refresh for a path ending in an image
    // extension. This is an authenticated route; it must not look like one.
    const url = avatarUrlFor(avatarKeyFor("tenant-1", "user-1"))!;
    expect(url).not.toMatch(/\.(?:svg|png|jpg|jpeg|gif|webp|webmanifest|ico|wasm)$/);
  });

  it("gives a new address for every upload, so an old one can be cached for good", () => {
    expect(avatarUrlFor(avatarKeyFor("t", "u", 1))).not.toBe(
      avatarUrlFor(avatarKeyFor("t", "u", 2))
    );
  });

  it("has no address for nobody, or for a key it did not build", () => {
    expect(avatarUrlFor(null)).toBeNull();
    expect(avatarUrlFor(undefined)).toBeNull();
    expect(avatarUrlFor("")).toBeNull();
    expect(avatarUrlFor("tenant-1/thumbnails/parts/p-1.png")).toBeNull();
  });
});

describe("isAvatarName", () => {
  it("accepts the names uploads are given", () => {
    expect(isAvatarName("user-1-1765843200000")).toBe(true);
    expect(isAvatarName("3f2a1b4c-0d9e-4f6a-8b7c-1a2b3c4d5e6f-1765843200000")).toBe(true);
  });

  it("refuses anything that could leave the folder or name another kind of file", () => {
    for (const name of [
      "../other-tenant/avatars/user-1-1",
      "..%2Fuser-1-1",
      "a/b-1",
      "a\\b-1",
      "user-1-1/..",
      "user-1-1.webp",
      "user-1-1.png",
      "user",
      "..",
      "",
    ]) {
      expect(isAvatarName(name), name).toBe(false);
    }
  });
});

describe("initials", () => {
  it("takes the first and last name", () => {
    expect(initials("Raul Gomez")).toBe("RG");
    expect(initials("Ana María de la Cruz")).toBe("AC");
  });

  it("takes two letters of a single name", () => {
    expect(initials("Cristian")).toBe("CR");
  });

  it("has an answer for nobody", () => {
    expect(initials(null)).toBe("?");
    expect(initials(undefined)).toBe("?");
    expect(initials("   ")).toBe("?");
  });
});
