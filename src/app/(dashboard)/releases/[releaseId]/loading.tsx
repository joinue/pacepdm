import { RecordPageSkeleton } from "@/components/ui/page-skeleton";

/**
 * Releases open from a link, not a list: one column, the card saying why the
 * change was made, then Parts and Files. BOMs is a third section only when
 * the release has any, so it is left out here rather than drawn and taken
 * away; most releases are a handful of rows.
 */
export default function ReleaseDetailLoading() {
  return <RecordPageSkeleton summary sections={2} rows={2} />;
}
