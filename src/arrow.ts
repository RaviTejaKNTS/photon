// src/arrow.ts

/** A 2D point or vector. */
export type V = { x: number; y: number };

/** Options for arrow rendering. */
export type ArrowOptions = {
  thickness: number;
  doubleHeaded?: boolean;
  snapAngle?: boolean; // If true, snaps to 0/45/90 degrees
};

/** The geometric output for rendering an arrow. */
export type ArrowGeometry = {
  /** The path for the arrow's shaft, from start to the base of the head. */
  shaft: [V, V];
  /** The three points of the triangular arrowhead. */
  head: [V, V, V];
  /** The three points for the second head, if double-headed. */
  head2?: [V, V, V];
  /** If true, the arrow is too short and should be rendered as a single triangle. */
  triangleOnly: boolean;
};

// --- Vector Math Helpers ---
const V = {
  add: (a: V, b: V): V => ({ x: a.x + b.x, y: a.y + b.y }),
  sub: (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y }),
  scale: (a: V, s: number): V => ({ x: a.x * s, y: a.y * s }),
  len: (a: V): number => Math.hypot(a.x, a.y),
  normalize: (a: V): V => {
    const l = V.len(a);
    return l > 1e-6 ? V.scale(a, 1 / l) : { x: 0, y: 0 };
  },
  perp: (a: V): V => ({ x: -a.y, y: a.x }),
  snap: (p: V): V => ({ x: Math.round(p.x), y: Math.round(p.y) }),
};

/**
 * Computes the geometry for a sleek arrow based on precise rules.
 * @param start - The starting point of the arrow.
 * @param end - The ending point of the arrow (tip of the head).
 * @param options - Configuration for thickness and heads.
 * @returns An object with the geometric data for rendering.
 */
export function arrowGeometry(start: V, end: V, options: ArrowOptions): ArrowGeometry {
  const { thickness, doubleHeaded = false } = options;
  const D = V.sub(end, start);
  const L = V.len(D);
  const u = V.normalize(D);

  // Define head proportions based on thickness
  const headLength = thickness * 2.2;
  const headWidth = thickness * 2.0;

  // Handle short arrows: if length is less than head length, draw a single triangle
  if (L < headLength) {
    const n = V.perp(u);
    const p1 = end;
    const p2 = V.add(start, V.scale(n, headWidth / 2));
    const p3 = V.add(start, V.scale(n, -headWidth / 2));
    return { shaft: [start, end], head: [p1, p2, p3], triangleOnly: true };
  }

  const n = V.perp(u);

  // Calculate points for the primary arrowhead
  const headCenter = V.sub(end, V.scale(u, headLength));
  const head1: [V, V, V] = [
    end, // Tip
    V.add(headCenter, V.scale(n, headWidth / 2)), // Left base
    V.add(headCenter, V.scale(n, -headWidth / 2)), // Right base
  ];

  let shaftStart = start;
  let head2: [V, V, V] | undefined = undefined;

  // Handle the second head for double-headed arrows
  if (doubleHeaded) {
    const head2Center = V.add(start, V.scale(u, headLength));
    head2 = [
      start, // Tip 2
      V.add(head2Center, V.scale(n, headWidth / 2)), // Left base 2
      V.add(head2Center, V.scale(n, -headWidth / 2)), // Right base 2
    ];
    shaftStart = head2Center;
  }

  return {
    shaft: [shaftStart, headCenter],
    head: head1,
    head2,
    triangleOnly: false,
  };
}

/**
 * Converts arrow geometry into SVG path data.
 * @param geo - The geometry from arrowGeometry().
 * @param options - Styling options.
 * @returns An object with `shaft` and `head` SVG path strings.
 */
export function arrowToSvg(geo: ArrowGeometry, options: { snap?: boolean } = {}) {
  const snap = options.snap ? V.snap : (p: V) => p;

  if (geo.triangleOnly) {
    const [p1, p2, p3] = geo.head.map(snap);
    return {
      head: `M${p1.x},${p1.y} L${p2.x},${p2.y} L${p3.x},${p3.y} Z`,
      shaft: "",
    };
  }

  // Head path (filled polygon)
  const [h1p1, h1p2, h1p3] = geo.head.map(snap);
  let headPath = `M${h1p1.x},${h1p1.y} L${h1p2.x},${h1p2.y} L${h1p3.x},${h1p3.y} Z`;

  if (geo.head2) {
    const [h2p1, h2p2, h2p3] = geo.head2.map(snap);
    headPath += ` M${h2p1.x},${h2p1.y} L${h2p2.x},${h2p2.y} L${h2p3.x},${h2p3.y} Z`;
  }

  // Shaft path (line)
  const [sp1, sp2] = geo.shaft.map(snap);
  const shaftPath = `M${sp1.x},${sp1.y} L${sp2.x},${sp2.y}`;

  return { head: headPath, shaft: shaftPath };
}

/**
 * Notes on Retina Pixel Snapping:
 * For perfectly crisp lines on high-DPI (Retina) displays, it's often best to align coordinates
 * to physical pixels rather than logical pixels. This means coordinates should ideally land on
 * .5 boundaries of the logical grid (e.g., 10.5, 20.5).
 *
 * A simple way to achieve this is to adjust the final SVG coordinates before rendering:
 * const snapToPixel = (v: number) => Math.floor(v) + 0.5;
 * const p_snapped = { x: snapToPixel(p.x), y: snapToPixel(p.y) };
 *
 * This function can be integrated into `arrowToSvg` by modifying the `snap` function:
 * const snap = options.snap ? (p: V) => ({ x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5 }) : (p: V) => p;
 *
 * This ensures that a 1px logical stroke maps directly to a single row of physical pixels,
 * making it appear sharper.
 */
