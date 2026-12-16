import { redirect } from "next/navigation";

/**
 * /boms — the BOM list. The view itself is in `layout.tsx`, which shows the
 * list with no selection on this path; this page renders nothing of its own.
 *
 * `?bomId=<id>` is an older link shape. Global search and the search page
 * linked with it while this page ignored it, so those links opened the list
 * instead of the BOM. Every link now goes to `/boms/<id>`; one already stored
 * or bookmarked is sent there.
 */
export default async function BomsListPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { bomId } = await searchParams;
  if (typeof bomId === "string" && bomId) {
    redirect(`/boms/${encodeURIComponent(bomId)}`);
  }
  return null;
}
