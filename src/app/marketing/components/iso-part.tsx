/**
 * An L-bracket drawn in isometric projection, standing in for the in-browser
 * CAD viewer. Computed rather than traced so it stays crisp at any size and
 * picks up the theme's tokens.
 */

type P3 = [number, number, number];

const COS30 = Math.cos(Math.PI / 6);

function iso([x, y, z]: P3): string {
  return `${((x - y) * COS30).toFixed(2)},${((x + y) * 0.5 - z).toFixed(2)}`;
}

function poly(points: P3[]): string {
  return points.map(iso).join(" ");
}

/** A circle of radius r on a plane, as a polygon. */
function hole(center: P3, r: number, plane: "xy" | "xz"): string {
  const pts: P3[] = [];
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const [cx, cy, cz] = center;
    pts.push(
      plane === "xy"
        ? [cx + r * Math.cos(a), cy + r * Math.sin(a), cz]
        : [cx + r * Math.cos(a), cy, cz + r * Math.sin(a)]
    );
  }
  return poly(pts);
}

// Base plate 100 × 60 × 10, upright plate 100 × 10 × 70 along the back edge.
const FACES = [
  {
    pts: poly([
      [100, 0, 0],
      [100, 60, 0],
      [100, 60, 10],
      [100, 0, 10],
    ]),
    tone: "fill-foreground/10",
  },
  {
    pts: poly([
      [0, 60, 0],
      [100, 60, 0],
      [100, 60, 10],
      [0, 60, 10],
    ]),
    tone: "fill-foreground/5",
  },
  {
    pts: poly([
      [0, 10, 10],
      [100, 10, 10],
      [100, 60, 10],
      [0, 60, 10],
    ]),
    tone: "fill-foreground/20",
  },
  {
    pts: poly([
      [0, 10, 10],
      [100, 10, 10],
      [100, 10, 70],
      [0, 10, 70],
    ]),
    tone: "fill-foreground/5",
  },
  {
    pts: poly([
      [100, 0, 10],
      [100, 10, 10],
      [100, 10, 70],
      [100, 0, 70],
    ]),
    tone: "fill-foreground/10",
  },
  {
    pts: poly([
      [0, 0, 70],
      [100, 0, 70],
      [100, 10, 70],
      [0, 10, 70],
    ]),
    tone: "fill-foreground/20",
  },
];

const HOLES = [
  hole([25, 38, 10], 7, "xy"),
  hole([75, 38, 10], 7, "xy"),
  hole([30, 10, 45], 7, "xz"),
  hole([70, 10, 45], 7, "xz"),
];

export function IsoPart({ className }: { className?: string }) {
  return (
    <svg viewBox="-62 -80 158 170" className={className} aria-hidden="true">
      <g strokeLinejoin="round" className="stroke-foreground/45" strokeWidth={0.6}>
        {FACES.map((f, i) => (
          <polygon key={i} points={f.pts} className={f.tone} />
        ))}
        {HOLES.map((h, i) => (
          <polygon key={i} points={h} className="fill-frame" />
        ))}
      </g>
    </svg>
  );
}
