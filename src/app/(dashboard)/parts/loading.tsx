import { ListPageSkeleton } from "@/components/ui/page-skeleton";

/**
 * A description; Export, Import and New Part; search plus the category and
 * state selects; seven columns (thumbnail, Part #, Name, Category, State,
 * Cost, actions). The view's first-load state is the same table.
 */
export default function PartsLoading() {
  return (
    <ListPageSkeleton
      actions={3}
      rows={10}
      columns={7}
      // The category and state selects, at their real widths.
      filterWidths={["sm:w-44", "sm:w-36"]}
    />
  );
}
