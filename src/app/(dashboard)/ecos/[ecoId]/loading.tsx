import { EcoDetailSkeleton, EcoListColumnSkeleton } from "../components/eco-skeletons";

/** The list narrowed to its column (hidden below lg), and the selected ECO beside it. */
export default function EcoDetailLoading() {
  return (
    <div className="flex h-full gap-0">
      <EcoListColumnSkeleton selected />
      <EcoDetailSkeleton />
    </div>
  );
}
