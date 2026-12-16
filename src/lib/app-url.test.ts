import { describe, it, expect } from "vitest";
import { httpsUnlessLocal, requestOrigin } from "./app-url";

/**
 * A supplier was sent `http://app.example.com/share/…`. Whichever of the two
 * sources produced it (the variable, or the request's own origin), a link
 * that leaves the app is never `http` for a real host.
 */
describe("httpsUnlessLocal", () => {
  it("upgrades http for a real host", () => {
    expect(httpsUnlessLocal("http://app.example.com")).toBe("https://app.example.com");
  });

  it("keeps the path, port and trailing slash it was given", () => {
    expect(httpsUnlessLocal("http://app.example.com:8080/base/")).toBe(
      "https://app.example.com:8080/base/"
    );
  });

  it("leaves https alone", () => {
    expect(httpsUnlessLocal("https://app.example.com")).toBe("https://app.example.com");
  });

  it.each(["http://localhost:3000", "http://127.0.0.1:3000", "http://pdm.localhost:3000"])(
    "leaves %s on http, where there is no certificate",
    (url) => {
      expect(httpsUnlessLocal(url)).toBe(url);
    }
  );

  it("does not mistake a host that merely starts with localhost", () => {
    expect(httpsUnlessLocal("http://localhost.example.com")).toBe("https://localhost.example.com");
  });

  it("returns something that is not a URL as it came", () => {
    expect(httpsUnlessLocal("app.example.com")).toBe("app.example.com");
    expect(httpsUnlessLocal("")).toBe("");
  });
});

describe("requestOrigin", () => {
  it("is https for a request that reached the server over http", () => {
    const request = new Request("http://app.example.com/api/share-tokens");
    expect(requestOrigin(request)).toBe("https://app.example.com");
  });

  it("is the local origin in development", () => {
    const request = new Request("http://localhost:3000/api/share-tokens");
    expect(requestOrigin(request)).toBe("http://localhost:3000");
  });
});
