import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { guardedGet, isPublicAddress, logoCandidates, toLogoPng } from "./vendor-logo";

describe("isPublicAddress", () => {
  it("refuses every address that reaches inside a network", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.10",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "::1",
      "::",
      "fd00::1",
      "fe80::1",
      "::ffff:10.0.0.1",
    ]) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
  });

  it("allows ordinary public addresses", () => {
    for (const ip of ["8.8.8.8", "172.32.0.1", "104.16.0.1", "2606:4700::1111", "::ffff:8.8.8.8"]) {
      expect(isPublicAddress(ip), ip).toBe(true);
    }
  });
});

describe("guardedGet", () => {
  it("will not fetch from this machine, by name or by number", async () => {
    await expect(guardedGet("http://localhost/", 1000)).rejects.toThrow(/not a public address/);
    await expect(guardedGet("http://127.0.0.1/", 1000)).rejects.toThrow(/not a public address/);
    await expect(guardedGet("http://169.254.169.254/latest/meta-data", 1000)).rejects.toThrow(
      /not a public address/
    );
  });

  it("only speaks http and https on the standard ports", async () => {
    await expect(guardedGet("ftp://example.com/", 1000)).rejects.toThrow(/Only http and https/);
    await expect(guardedGet("http://example.com:6379/", 1000)).rejects.toThrow(
      /standard web ports/
    );
    await expect(guardedGet("http://user:pw@example.com/", 1000)).rejects.toThrow(/credentials/);
  });
});

describe("logoCandidates", () => {
  const page = `<html><head>
    <link rel="icon" href="/favicon-32.png" sizes="32x32">
    <link rel="shortcut icon" href="/big.png" sizes="192x192">
    <link rel="apple-touch-icon" href="https://cdn.example.com/apple.png">
    <link rel="icon" type="image/svg+xml" href="/mark.svg">
    <meta property="og:image" content="/hero-photo.jpg">
    <meta property="og:image" content="/brand/logo-share.png">
    </head><body><img class="site-logo" src="img/header-logo.png" alt="Acme"></body></html>`;

  it("ranks the app icon first, then large, scalable and named-logo images, small icons last", () => {
    expect(logoCandidates(page, "https://www.acme.com/en/").map((c) => c.url)).toEqual([
      "https://cdn.example.com/apple.png",
      "https://www.acme.com/big.png",
      "https://www.acme.com/mark.svg",
      "https://www.acme.com/brand/logo-share.png",
      "https://www.acme.com/en/img/header-logo.png",
      "https://www.acme.com/favicon-32.png",
      "https://www.acme.com/apple-touch-icon.png",
      "https://www.acme.com/favicon.ico",
    ]);
  });

  it("skips a share photo that is not a logo, and inline data images", () => {
    const urls = logoCandidates(
      `<meta property="og:image" content="/team.jpg"><link rel="icon" href="data:image/png;base64,xx">`,
      "https://acme.com/"
    ).map((c) => c.url);
    expect(urls).toEqual(["https://acme.com/apple-touch-icon.png", "https://acme.com/favicon.ico"]);
  });
});

describe("toLogoPng", () => {
  const png = (size: number) =>
    sharp({ create: { width: size, height: size, channels: 4, background: "#336699" } })
      .png()
      .toBuffer();

  it("returns a square 256px PNG for a large enough image", async () => {
    const out = await toLogoPng(await png(180));
    const meta = await sharp(out!).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["png", 256, 256]);
  });

  it("refuses an icon too small to look sharp, and anything that is not an image", async () => {
    expect(await toLogoPng(await png(16))).toBeNull();
    expect(await toLogoPng(Buffer.from("<html>not found</html>"))).toBeNull();
  });

  it("refuses a white logo that would vanish on a white page", async () => {
    const white = await sharp({
      create: {
        width: 120,
        height: 60,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    expect(await toLogoPng(white)).toBeNull();
  });

  it("refuses a pale logo with only a few dark edge pixels", async () => {
    // A white mark on transparent with a thin grey outline: visible pixels
    // well under the share a real logo has.
    const svg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect x="10" y="10" width="180" height="80" fill="#fafafa" stroke="#999" stroke-width="0.5"/></svg>`
    );
    expect(await toLogoPng(svg)).toBeNull();
  });

  it("keeps a logo of thin dark text", async () => {
    const svg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="80"><text x="10" y="55" font-size="48" font-family="Arial" fill="#123">ACME</text></svg>`
    );
    expect(await toLogoPng(svg)).not.toBeNull();
  });

  it("draws a scalable logo at size", async () => {
    const svg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="red"/></svg>`
    );
    const meta = await sharp((await toLogoPng(svg))!).metadata();
    expect(meta.width).toBe(256);
  });
});
