/**
 * The Shared page's address and the API requests it makes, built in one
 * place: the server page preloads `initialSharedRequests()` and the client
 * view fetches through `sharedLinksUrl`, so the two cannot drift.
 */

/** Whose links: the caller's own, or the whole workspace's ("Manage settings"). */
export type SharedWho = "mine" | "everyone";
/** Which links: the ones needing a look, every working one, or those that have ended. */
export type SharedView = "attention" | "active" | "ended";

export interface SharedLocation {
  who: SharedWho;
  view: SharedView;
  /** Only the links sent to this supplier, or every link. */
  vendor?: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Read from the page's address. Anything unrecognised is the default. */
export function readSharedLocation(params: { get(name: string): string | null }): SharedLocation {
  const who = params.get("who") === "everyone" ? "everyone" : "mine";
  const view = params.get("view");
  const vendor = params.get("vendor");
  return {
    who,
    view: view === "attention" || view === "ended" ? view : "active",
    vendor: vendor && UUID.test(vendor) ? vendor : null,
  };
}

/** The page's own address for a location, defaults left out. */
export function sharedHref({ who, view, vendor }: SharedLocation): string {
  const params = new URLSearchParams();
  if (who !== "mine") params.set("who", who);
  if (view !== "active") params.set("view", view);
  if (vendor) params.set("vendor", vendor);
  const qs = params.toString();
  return `/shared${qs ? `?${qs}` : ""}`;
}

/**
 * A page of links. "Needs attention" is the working links filtered in the
 * view, so it asks for the same thing as "Active".
 */
export function sharedLinksUrl(location: SharedLocation, before?: string | null): string {
  const params = new URLSearchParams();
  if (location.view === "ended") params.set("state", "ended");
  if (location.vendor) params.set("vendorId", location.vendor);
  if (before) params.set("before", before);
  const qs = params.toString();
  const base = location.who === "everyone" ? "/api/share-tokens/all" : "/api/share-tokens/mine";
  return `${base}${qs ? `?${qs}` : ""}`;
}

/** What the view fetches the moment it mounts. */
export function initialSharedRequests(location: SharedLocation): string[] {
  return [sharedLinksUrl(location)];
}
