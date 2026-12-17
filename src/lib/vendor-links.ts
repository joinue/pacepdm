/** `/vendors?vendor=<id>` opens that vendor's panel: how a search result links to one. */
export const VENDOR_PARAM = "vendor";
export const vendorHref = (vendorId: string) => `/vendors?${VENDOR_PARAM}=${vendorId}`;
