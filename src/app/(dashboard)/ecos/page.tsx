import { redirect } from "next/navigation";

/**
 * /ecos — the ECO list with nothing selected. The view itself is in
 * `layout.tsx`, which reads the selection from the pathname, so this page
 * renders nothing. Each ECO still has its own shareable URL, `/ecos/<id>`.
 *
 * `?ecoId=<id>` is an older link shape. Search, where-used, the file panel's
 * "Released by" link and the BOM revision history all linked with it while
 * this page ignored it, so each opened the list instead of the ECO. Every link
 * now goes to `/ecos/<id>`; one already stored or bookmarked is sent there.
 */
export default async function EcosListPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { ecoId } = await searchParams;
  if (typeof ecoId === "string" && ecoId) {
    redirect(`/ecos/${encodeURIComponent(ecoId)}`);
  }
  return null;
}
