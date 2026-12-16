import { PROJECT_FILTER_PARAM } from "@/lib/change-log";

/**
 * The URL `ChangeLogView` fetches on mount: the whole feed, or what was said
 * about one project. The page preloads it from the document, and the preload
 * only pairs with the hook's request when the two strings are identical — so
 * both build it here.
 */
export const CHANGE_LOG_URL = "/api/change-log";

export const changeLogUrl = (projectId: string | null) =>
  projectId ? `${CHANGE_LOG_URL}?${PROJECT_FILTER_PARAM}=${projectId}` : CHANGE_LOG_URL;
