import { ListPageSkeleton } from "@/components/ui/page-skeleton";

/**
 * No description; Export, Import and New Part; search plus the category and
 * state selects; seven columns (thumbnail, Part #, Name, Category, State,
 * Cost, actions). The view's first-load state is the same table.
 */
export default function PartsLoading() {
  return <ListPageSkeleton description={false} actions={3} rows={10} columns={7} />;
}
