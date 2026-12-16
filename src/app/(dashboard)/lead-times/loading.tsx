import { ListPageSkeleton } from "@/components/ui/page-skeleton";

/**
 * Header with its description (the Add button is for editors only, so the
 * skeleton leaves it out), search with Export beside it, then seven columns
 * (Model, Description, Typical, Current, Notes, Last updated, actions). The
 * view's first-load state is the same table.
 */
export default function LeadTimesLoading() {
  return <ListPageSkeleton actions={false} filters={1} rows={10} columns={7} />;
}
