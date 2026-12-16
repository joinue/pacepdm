/**
 * Deliberately empty. The ECO view lives in `layout.tsx`, above this
 * boundary, and draws its own placeholders in place: the list, and the
 * detail pane beside it when an ECO is selected.
 *
 * It still has to exist: every dashboard route is dynamic, and a `<Link>`
 * prefetches only down to the nearest loading boundary. With this one the
 * prefetch carries the ECO layout, and a click shows the view's own
 * placeholders at once rather than the generic dashboard skeleton.
 */
export default function EcoDetailLoading() {
  return null;
}
