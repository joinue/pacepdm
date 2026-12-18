/**
 * The 3D viewer's arithmetic, kept apart from three.js so it can be tested:
 * the standard views, the parts list of a STEP or IGES assembly, the size
 * readout and the section plane's position (docs/plans/file-viewing.md,
 * Stage 5).
 */

export type StandardView = "front" | "top" | "right" | "iso";

export const STANDARD_VIEWS: ReadonlyArray<{ id: StandardView; label: string }> = [
  { id: "front", label: "Front" },
  { id: "top", label: "Top" },
  { id: "right", label: "Right" },
  { id: "iso", label: "Iso" },
];

type Vec = readonly [number, number, number];

/**
 * Where the camera sits for a view, as a unit vector from the model's
 * centre, and which way is up on screen. Y is up, as in SOLIDWORKS: its
 * Front plane is XY and its Top plane is XZ, and a STEP export keeps that.
 */
export function viewDirection(view: StandardView): { direction: Vec; up: Vec } {
  switch (view) {
    case "front":
      return { direction: [0, 0, 1], up: [0, 1, 0] };
    case "top":
      return { direction: [0, 1, 0], up: [0, 0, -1] };
    case "right":
      return { direction: [1, 0, 0], up: [0, 1, 0] };
    case "iso": {
      const k = 1 / Math.sqrt(3);
      return { direction: [k, k, k], up: [0, 1, 0] };
    }
  }
}

/**
 * How far back the camera sits to fit a model `maxDim` across, with room to
 * spare, for a vertical field of view of `fovDegrees` on a view `aspect`
 * (width over height) wide. A phone held upright is narrower than it is
 * tall, so there the horizontal angle is the one that decides.
 */
export function fitDistance(maxDim: number, fovDegrees: number, aspect = 1): number {
  const vertical = (fovDegrees * Math.PI) / 360;
  const horizontal = Math.atan(Math.tan(vertical) * aspect);
  const half = Math.min(vertical, horizontal);
  return ((maxDim || 1) / 2 / Math.tan(half)) * 1.6;
}

// ─── Parts list ──────────────────────────────────────────────────────────

/** A node of the hierarchy occt-import-js returns for a STEP or IGES file. */
export interface OcctNode {
  name?: string;
  meshes?: number[];
  children?: OcctNode[];
}

/** One row of the parts list: a node, how deep it sits, and every mesh under it. */
export interface PartRow {
  id: string;
  name: string;
  depth: number;
  meshes: number[];
}

/**
 * The parts list, top down, or an empty list when there is nothing to list:
 * a file with one body, or no hierarchy at all. The root is left out when it
 * only wraps the rest. A node with no name takes its only mesh's name, then
 * "Part N".
 */
export function partRows(root: OcctNode | undefined, meshNames: readonly string[]): PartRow[] {
  if (!root) return [];
  const rows: PartRow[] = [];
  let unnamed = 0;

  const walk = (node: OcctNode, depth: number, path: string): number[] => {
    const own = node.meshes ?? [];
    const row: PartRow = { id: path, name: "", depth, meshes: [] };
    rows.push(row);
    const all = [...own];
    (node.children ?? []).forEach((child, i) => {
      all.push(...walk(child, depth + 1, `${path}.${i}`));
    });
    row.meshes = all;
    const named = node.name?.trim();
    row.name = named || (own.length === 1 && meshNames[own[0]]?.trim()) || `Part ${++unnamed}`;
    return all;
  };
  walk(root, 0, "0");

  // A root that holds no mesh of its own only wraps the parts below it.
  let list = rows;
  if ((root.meshes ?? []).length === 0 && (root.children ?? []).length > 0) {
    list = rows.slice(1).map((r) => ({ ...r, depth: r.depth - 1 }));
  }
  // Nodes that hold nothing at all are noise.
  list = list.filter((r) => r.meshes.length > 0);
  return list.length > 1 ? list : [];
}

// ─── Sizes ───────────────────────────────────────────────────────────────

const MM_PER_INCH = 25.4;

/** A number to a few significant places, without trailing zeros. */
function trim(n: number): string {
  const abs = Math.abs(n);
  const places = abs >= 100 ? 1 : abs >= 10 ? 2 : 3;
  return String(Number(n.toFixed(places)));
}

/**
 * The bounding box, in millimetres and inches when the unit is known. STL and
 * OBJ carry no unit, so their numbers are said to be in an unknown one.
 */
export function formatSize(size: { x: number; y: number; z: number }, unitsKnown: boolean): string {
  const dims = [size.x, size.y, size.z];
  if (!unitsKnown) return `${dims.map(trim).join(" × ")} (units unknown)`;
  return `${dims.map(trim).join(" × ")} mm · ${dims.map((d) => trim(d / MM_PER_INCH)).join(" × ")} in`;
}

/**
 * A measured distance. Always "approximate": the model is a mesh of
 * triangles, so a point on a curved face is not quite on the true surface.
 */
export function formatLength(distance: number, unitsKnown: boolean): string {
  if (!unitsKnown) return `≈ ${trim(distance)} (units unknown)`;
  return `≈ ${trim(distance)} mm · ${trim(distance / MM_PER_INCH)} in`;
}

// ─── Section ─────────────────────────────────────────────────────────────

export type SectionAxis = "x" | "y" | "z";

/**
 * Where the cut sits along an axis, from the slider's 0 to 1 across the
 * model's extent. The viewer keeps what lies below it.
 */
export function sectionAt(min: number, max: number, t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return min + (max - min) * clamped;
}
