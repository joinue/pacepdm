import { EcoListColumnSkeleton } from "./components/eco-skeletons";

/** No selection: the list column fills the page, with the header inside it. */
export default function EcosLoading() {
  return (
    <div className="flex h-full gap-0">
      <EcoListColumnSkeleton selected={false} />
    </div>
  );
}
