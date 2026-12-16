/**
 * Deliberately empty. The BOM view lives in `layout.tsx`, above this
 * boundary, and draws its own skeletons in place (list rows, the detail
 * header, the items table), so there is nothing for this to stand in for.
 *
 * It still has to exist: every dashboard route is dynamic, and a `<Link>`
 * prefetches only down to the nearest loading boundary. With this one the
 * prefetch carries the BOM layout, and a click shows the BOM view's own
 * skeleton at once rather than the generic dashboard one.
 */
export default function BomsLoading() {
  return null;
}
