/**
 * The origin that links leaving the app are built on: share links, invitation
 * and notification emails, password resets.
 *
 * A share link was once handed to a supplier as `http://app.example.com/share/…`.
 * The base comes from `NEXT_PUBLIC_APP_URL`, or from the request when that is
 * unset, and either can carry `http`: a variable typed that way, or a request
 * that reached the server over plain HTTP behind the host's proxy. So nothing
 * here returns `http` for a host that is not this machine.
 *
 * No imports, so `env.ts` can use it without a cycle.
 */

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * `url` with `http:` upgraded to `https:`, unless its host is this machine
 * (`localhost`, `127.0.0.1`, `*.localhost`), where there is no certificate.
 * Anything that does not parse as a URL is returned as it came: the caller
 * falls back or fails on it exactly as before.
 */
export function httpsUnlessLocal(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (parsed.protocol !== "http:") return url;
  if (LOCAL_HOSTS.has(parsed.hostname) || parsed.hostname.endsWith(".localhost")) return url;
  return `https:${url.slice("http:".length)}`;
}

/** The origin a request arrived on, never `http` for a real host. */
export function requestOrigin(request: Request): string {
  return httpsUnlessLocal(new URL(request.url).origin);
}
