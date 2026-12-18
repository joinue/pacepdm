import { redirect } from "next/navigation";

/**
 * /admin/share-links moved to the Shared page, switched to everyone's links
 * (docs/plans/share-packages.md, Step 2). Kept so a bookmark still lands.
 */
export default function ShareLinksMoved() {
  redirect("/shared?who=everyone");
}
