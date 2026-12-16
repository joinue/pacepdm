import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import net from "node:net";
import zlib from "node:zlib";
import sharp from "sharp";

/**
 * A vendor's logo, fetched from its own website.
 *
 * The server downloads the site's home page, takes the best icon it declares
 * (the app icon sites publish for phones, then a large icon, then the
 * site's header image if it is named as a logo, then the small browser-tab
 * icon) and returns it as a square PNG for the thumbnail pipeline.
 *
 * **The server fetches an address a user typed**, so it must not be usable to
 * reach Pace's own network. Every connection, including each redirect, is
 * made only after the host name resolves to public addresses, and the check
 * runs inside the connection's own DNS lookup, so a name that changes its
 * answer between a check and the connect (DNS rebinding) still cannot get
 * through. Only http and https on their default ports; a time limit and a
 * size limit on every response.
 */

/** Below this many pixels on the short side an icon looks blurred as a logo. */
export const MIN_LOGO_PX = 48;
/** Stored size: the longest side, padded to a square. */
const LOGO_PX = 256;
const PAGE_MAX_BYTES = 2 * 1024 * 1024;
const IMAGE_MAX_BYTES = 3 * 1024 * 1024;
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 4;
const USER_AGENT = "Mozilla/5.0 (compatible; PACE-PDM logo fetch)";

// ─── Addresses ──────────────────────────────────────────────────────────────

/** Whether `ip` is a public internet address: not loopback, private,
 * link-local (cloud metadata), carrier NAT, multicast or reserved. */
export function isPublicAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 100 && b >= 64 && b <= 127) return false; // carrier-grade NAT
    if (a === 169 && b === 254) return false; // link-local, cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 192 && b === 0) return false; // 192.0.0.0/24 and 192.0.2.0/24
    if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking
    if (a >= 224) return false; // multicast and reserved
    return true;
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === "::" || v === "::1") return false;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    if (mapped) return isPublicAddress(mapped[1]);
    if (/^f[cd]/.test(v)) return false; // unique local fc00::/7
    if (/^fe[89ab]/.test(v)) return false; // link-local fe80::/10
    if (v.startsWith("ff")) return false; // multicast
    return true;
  }
  return false;
}

/** dns.lookup that refuses any answer that is not public. */
const guardedLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 4);
    const list = addresses as dns.LookupAddress[];
    const bad = list.find((a) => !isPublicAddress(a.address));
    if (list.length === 0 || bad) {
      return callback(
        Object.assign(new Error(`${hostname} is not a public address`), { code: "EBLOCKED" }),
        "",
        4
      );
    }
    if ((options as dns.LookupOptions).all) return callback(null, list as never);
    callback(null, list[0].address, list[0].family);
  });
};

// ─── Fetching ───────────────────────────────────────────────────────────────

class FetchRefused extends Error {}

interface Fetched {
  url: string;
  contentType: string;
  body: Buffer;
}

function assertFetchable(url: URL) {
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new FetchRefused(`Only http and https addresses, not ${url.protocol}`);
  }
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new FetchRefused("Only the standard web ports");
  }
  if (url.username || url.password) throw new FetchRefused("No credentials in the address");
  // A literal IP skips the lookup, so it is checked here.
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && !isPublicAddress(host)) {
    throw new FetchRefused(`${host} is not a public address`);
  }
}

/** GET with the guards above, following redirects itself so each hop is checked. */
export async function guardedGet(rawUrl: string, maxBytes: number): Promise<Fetched> {
  let url = new URL(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    assertFetchable(url);
    const res = await requestOnce(url, maxBytes);
    if (res.status >= 300 && res.status < 400 && res.location) {
      url = new URL(res.location, url);
      continue;
    }
    if (res.status < 200 || res.status >= 300) {
      throw new FetchRefused(`${url.host} answered ${res.status}`);
    }
    return { url: url.toString(), contentType: res.contentType, body: res.body };
  }
  throw new FetchRefused("Too many redirects");
}

function requestOnce(
  url: URL,
  maxBytes: number
): Promise<{ status: number; location?: string; contentType: string; body: Buffer }> {
  const lib = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.get(
      url,
      {
        lookup: guardedLookup,
        timeout: TIMEOUT_MS,
        headers: {
          "user-agent": USER_AGENT,
          accept: "text/html,image/*;q=0.9,*/*;q=0.5",
          "accept-encoding": "gzip, deflate, br",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          return resolve({
            status,
            location: res.headers.location,
            contentType: "",
            body: Buffer.alloc(0),
          });
        }
        const encoding = String(res.headers["content-encoding"] || "");
        const stream =
          encoding === "gzip"
            ? res.pipe(zlib.createGunzip())
            : encoding === "deflate"
              ? res.pipe(zlib.createInflate())
              : encoding === "br"
                ? res.pipe(zlib.createBrotliDecompress())
                : res;
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on("data", (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) {
            req.destroy();
            reject(new FetchRefused(`${url.host} sent more than ${maxBytes} bytes`));
            return;
          }
          chunks.push(c);
        });
        stream.on("end", () =>
          resolve({
            status,
            contentType: String(res.headers["content-type"] || "").toLowerCase(),
            body: Buffer.concat(chunks),
          })
        );
        stream.on("error", reject);
      }
    );
    req.on("timeout", () => req.destroy(new FetchRefused(`${url.host} did not answer in time`)));
    req.on("error", reject);
  });
}

// ─── Choosing an icon ───────────────────────────────────────────────────────

export interface LogoCandidate {
  url: string;
  /** Lower is tried first. */
  rank: number;
  why: string;
}

const attr = (tag: string, name: string) => {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? (m[2] ?? m[3] ?? m[4] ?? "").trim() : null;
};

/** The largest side named in a `sizes` attribute ("32x32 192x192"), or 0. */
const largestSize = (sizes: string | null) =>
  Math.max(0, ...(sizes ?? "").split(/\s+/).map((s) => Number(s.split(/x/i)[0]) || 0));

/**
 * The icons a page declares, best first. Pure: the page's HTML and the
 * address it came from (for relative links). The usual fallbacks,
 * /apple-touch-icon.png and /favicon.ico, close the list.
 */
export function logoCandidates(html: string, pageUrl: string): LogoCandidate[] {
  const head = html.slice(0, 200_000);
  const out: LogoCandidate[] = [];
  const add = (href: string | null, rank: number, why: string) => {
    // An inline image or an unparseable href is no candidate.
    if (!href || href.startsWith("data:") || !URL.canParse(href, pageUrl)) return;
    out.push({ url: new URL(href, pageUrl).toString(), rank, why });
  };

  for (const tag of head.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = (attr(tag, "rel") ?? "").toLowerCase();
    const href = attr(tag, "href");
    if (/apple-touch-icon/.test(rel)) {
      add(href, 1, "app icon");
    } else if (/\bicon\b/.test(rel)) {
      const size = largestSize(attr(tag, "sizes"));
      const svg = /svg/i.test(attr(tag, "type") ?? "") || /\.svg(\?|$)/i.test(href ?? "");
      if (svg) add(href, 3, "scalable icon");
      else if (size >= 96) add(href, 2, `icon ${size}px`);
      else add(href, 6, size ? `icon ${size}px` : "icon");
    }
  }
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const prop = (attr(tag, "property") ?? attr(tag, "name") ?? "").toLowerCase();
    const content = attr(tag, "content");
    // A share image is usually a photo; only one named as a logo is one.
    if ((prop === "og:image" || prop === "og:logo") && /logo/i.test(content ?? "")) {
      add(content, 4, "logo image");
    }
  }
  for (const tag of head.match(/<img\b[^>]*>/gi) ?? []) {
    const src = attr(tag, "src");
    const label = `${attr(tag, "class") ?? ""} ${attr(tag, "alt") ?? ""} ${attr(tag, "id") ?? ""} ${src ?? ""}`;
    if (/logo/i.test(label) && !/\.svg(\?|$)/i.test(src ?? ""))
      add(src, 5, "logo image on the page");
  }
  add("/apple-touch-icon.png", 7, "default app icon");
  add("/favicon.ico", 8, "default icon");

  const seen = new Set<string>();
  return out
    .sort((a, b) => a.rank - b.rank)
    .filter((c) => (seen.has(c.url) ? false : (seen.add(c.url), true)));
}

/** Share of a logo, drawn on white, that must be clearly darker than white. */
export const MIN_VISIBLE_SHARE = 0.02;
const CLEARLY_VISIBLE = 190; // grey level, out of 255

/** The image on white, 64px square, as grey levels. */
async function onWhiteGrey(body: Buffer): Promise<Buffer> {
  return sharp(body, { density: 300, failOn: "none" })
    .flatten({ background: "#ffffff" })
    .resize(64, 64, { fit: "contain", background: "#ffffff" })
    .greyscale()
    .raw()
    .toBuffer();
}

/** Fraction of grey pixels darker than `CLEARLY_VISIBLE`. */
export function visibleShare(grey: Uint8Array): number {
  let dark = 0;
  for (const g of grey) if (g < CLEARLY_VISIBLE) dark++;
  return grey.length ? dark / grey.length : 0;
}

/** An image as a square PNG, or null when it is not an image sharp can read
 * or is too small to look sharp. */
export async function toLogoPng(body: Buffer): Promise<Buffer | null> {
  try {
    const img = sharp(body, { density: 300, failOn: "none" });
    const meta = await img.metadata();
    const short = Math.min(meta.width ?? 0, meta.height ?? 0);
    const scalable = meta.format === "svg";
    if (!scalable && short < MIN_LOGO_PX) return null;
    // A white logo meant for a dark header vanishes on PDM's white page.
    // Drawn on white, enough of it has to be clearly visible: checking for
    // any dark pixel at all let white logos through on their anti-aliased
    // edges (Adams Magnetic, Cap Plugs).
    if (visibleShare(await onWhiteGrey(body)) < MIN_VISIBLE_SHARE) return null;
    return await img
      .resize(LOGO_PX, LOGO_PX, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
  } catch {
    return null;
  }
}

export type LogoResult =
  { ok: true; png: Buffer; source: string; why: string } | { ok: false; reason: string };

/** Find and fetch the best logo the vendor's website offers. */
export async function fetchVendorLogo(website: string): Promise<LogoResult> {
  let start: URL;
  try {
    start = new URL(/^[a-z]+:\/\//i.test(website) ? website : `https://${website}`);
  } catch {
    return { ok: false, reason: "The website is not a valid address" };
  }

  let page: Fetched;
  try {
    page = await guardedGet(start.toString(), PAGE_MAX_BYTES);
  } catch (err) {
    // A certificate issued only for www. (langdental.com): try that name.
    const www = new URL(start);
    if (!/altnames/i.test((err as Error).message) || www.hostname.startsWith("www.")) {
      return { ok: false, reason: `Could not open the website: ${(err as Error).message}` };
    }
    www.hostname = `www.${www.hostname}`;
    try {
      page = await guardedGet(www.toString(), PAGE_MAX_BYTES);
    } catch (again) {
      return { ok: false, reason: `Could not open the website: ${(again as Error).message}` };
    }
  }

  const tried: string[] = [];
  for (const c of logoCandidates(page.body.toString("utf8"), page.url).slice(0, 8)) {
    try {
      const img = await guardedGet(c.url, IMAGE_MAX_BYTES);
      if (/text\/html/.test(img.contentType)) continue; // a 200 "not found" page
      const png = await toLogoPng(img.body);
      if (png) return { ok: true, png, source: img.url, why: c.why };
      tried.push(c.why);
    } catch {
      tried.push(c.why);
    }
  }
  return {
    ok: false,
    reason: tried.length
      ? `The website's icons are too small or unreadable (${tried.join(", ")})`
      : "The website declares no icon",
  };
}
