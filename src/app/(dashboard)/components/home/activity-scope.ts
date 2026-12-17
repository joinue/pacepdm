/** Which activity Home shows. Shared by the server section and the client tabs. */
export type ActivityScope = "mine" | "everyone";

/**
 * The query parameter the choice is kept in, so a reload or a shared link
 * keeps it. In a plain module, not the tabs: a constant a server component
 * imports from a "use client" module arrives as a client reference, not as
 * its value, and the page would never see the parameter.
 */
export const ACTIVITY_PARAM = "activity";
