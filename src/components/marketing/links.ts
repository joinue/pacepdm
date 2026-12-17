import { publicEnv } from "@/lib/env";

// Sign-in and sign-up live on the app subdomain so the session cookie is
// scoped there; the marketing site is on the apex. On localhost there is no
// subdomain, so these fall back to relative paths.
const APP_ORIGIN = publicEnv.appUrl?.replace(/\/$/, "") || "";

export const LOGIN_URL = `${APP_ORIGIN}/login`;
export const REGISTER_URL = `${APP_ORIGIN}/register`;
export const CONTACT_URL = "mailto:marc@joinue.com";
export const APP_URL = `${APP_ORIGIN}/`;
