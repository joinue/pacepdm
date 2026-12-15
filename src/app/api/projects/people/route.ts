import { withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { eligiblePeople } from "@/lib/project-store";

/**
 * Who can be put on a card: as its lead, as a contributor, or as the person
 * named as approving a stage move.
 *
 * Not /api/users/search, for two reasons. That route leaves the caller out,
 * so nobody could make themselves the lead of their own card. And it knows
 * nothing about the board's boundary: only people who hold `project.view`
 * may be named on a card, because naming someone emails them about it.
 */
export const GET = withTenant({ permission: PERMISSIONS.PROJECT_VIEW }, async ({ db }) => ({
  people: await eligiblePeople(db),
}));
