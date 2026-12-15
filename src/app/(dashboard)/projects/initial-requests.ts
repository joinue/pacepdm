/**
 * The API requests the project board makes, built in one place.
 *
 * The server page preloads `initialBoardRequests()` and the client view
 * fetches through the same functions, so the two cannot drift. A preload whose
 * URL differs from the fetched one by a single character is not reused: the
 * request is simply made twice.
 */

/** Every live card, with who is on it and whether its update is overdue. */
export const PROJECTS_URL = "/api/projects";

/** Who can be a lead, a contributor or a named approver. */
export const PROJECT_PEOPLE_URL = "/api/projects/people";

/** One card with its updates and history: what the drawer shows. */
export const projectUrl = (projectId: string) => `/api/projects/${projectId}`;

/** What the board fetches the moment it mounts, plus the open card on a deep link. */
export function initialBoardRequests(openProjectId: string | null): string[] {
  return [PROJECTS_URL, PROJECT_PEOPLE_URL, ...(openProjectId ? [projectUrl(openProjectId)] : [])];
}

/** `?project=<id>`, the link a notification about a card carries. */
export const PROJECT_PARAM = "project";
