// Shape building blocks for the makers that must cut out in ONE piece (snowflake, snowman, holiday shapes).
// Geometry is joined with clipper-lib in whole micrometres (U per mm or per design unit). No DOM, so Node
// tests can load it.

import ClipperLib from 'clipper-lib';
import type { Path, Paths, PolyNode } from 'clipper-lib';

export type { Path, Paths };
export type Pt = [number, number];

export const U = 1000; // micrometres per mm
export const ARC = 0.06 * U; // curve accuracy: finer than the laser beam, coarse enough to stay quick on a Chromebook

export { safeMinMm } from './safe-min.ts';

/** A small fast seeded random number source (mulberry32). */
export function rng(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ip = ([x, y]: Pt): { X: number; Y: number } => ({ X: Math.round(x * U), Y: Math.round(y * U) });
export const rot = ([x, y]: Pt, a: number): Pt => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
export const add = (a: Pt, b: Pt, k = 1): Pt => [a[0] + b[0] * k, a[1] + b[1] * k];

export function polygon(n: number, r: number, turn: number, at: Pt = [0, 0]): Pt[] {
  return Array.from({ length: n }, (_, i) => add(at, rot([0, r], turn + (i * 2 * Math.PI) / n)));
}

export function circle(r: number, at: Pt): Pt[] {
  return polygon(Math.max(24, Math.ceil((2 * Math.PI * r) / 0.4)), r, 0, at);
}

/** An ellipse, turned by `turn` radians. */
export function ellipse(rx: number, ry: number, at: Pt, turn = 0): Pt[] {
  const n = Math.max(32, Math.ceil((2 * Math.PI * Math.max(rx, ry)) / 0.4));
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI;
    return add(at, rot([rx * Math.cos(a), ry * Math.sin(a)], turn));
  });
}

/** A rectangle from its corners. */
export const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/** Micrometre paths of the outlines, every one wound the same way. */
export const paths = (polys: Pt[][]): Paths => positive(polys.map((p) => p.map(ip)));

function run(type: number, subject: Paths, clip: Paths): Paths {
  const c = new ClipperLib.Clipper();
  c.AddPaths(subject, ClipperLib.PolyType.ptSubject, true);
  if (clip.length) c.AddPaths(clip, ClipperLib.PolyType.ptClip, true);
  const out: Paths = [];
  c.Execute(type, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out;
}

export const union = (subject: Paths, clip: Paths = []): Paths => run(ClipperLib.ClipType.ctUnion, subject, clip);
export const difference = (subject: Paths, clip: Paths): Paths => run(ClipperLib.ClipType.ctDifference, subject, clip);
export const intersection = (subject: Paths, clip: Paths): Paths => run(ClipperLib.ClipType.ctIntersection, subject, clip);

/** Grow (delta > 0) or shrink a filled shape by delta micrometres, with round corners. */
export function grow(p: Paths, delta: number): Paths {
  const co = new ClipperLib.ClipperOffset(2, ARC);
  co.AddPaths(p, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const out: Paths = [];
  co.Execute(out, delta);
  return out;
}

/** A line `w` wide along the points, with round ends and corners. */
export function band(pts: Pt[], w: number): Paths {
  const out: Paths = [];
  const c = new ClipperLib.ClipperOffset(2, ARC);
  c.AddPath(pts.map(ip), ClipperLib.JoinType.jtRound, ClipperLib.EndType.etOpenRound);
  c.Execute(out, (w / 2) * U);
  return positive(out);
}

export function tree(p: Paths): PolyNode {
  const c = new ClipperLib.Clipper();
  c.AddPaths(p, ClipperLib.PolyType.ptSubject, true);
  const t = new ClipperLib.PolyTree();
  c.Execute(ClipperLib.ClipType.ctUnion, t, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return t;
}

/** Every input outline wound the same way, so overlaps add up instead of cancelling out. */
export const positive = (p: Paths): Paths => p.map((q) => (ClipperLib.Clipper.Area(q) < 0 ? q.slice().reverse() : q));

export const area = (p: Paths): number => p.reduce((s, q) => s + ClipperLib.Clipper.Area(q), 0);

/** Fill gaps narrower than 2 × `gap` (closing), then round every point sharper than `round` (opening). */
export function smooth(shape: Paths, gap: number, round: number): Paths {
  let s = gap > 0 ? grow(grow(shape, gap), -gap) : shape;
  if (round > 0) s = grow(grow(s, -round), round);
  return s;
}

/** Clipper's round corners can leave a tiny hook (the outline doubles back a hair and carries on) or a
 *  needle (out and straight back, no width). The designs never have a real point that sharp: outer corners
 *  are rounded and slits that narrow are filled in. So drop any point where the line turns right round
 *  (a needle), or nearly round where the spike or slit is under 1.2 mm wide at its widest (a hook, or the
 *  narrow notch clipper sometimes leaves at an arrow tip: gaps that narrow are meant to be filled, Dalton
 *  2026-12-22), and points closer than 5 micrometres. The laser would only trace them as pointless nicks. */
export function dropHooks(path: Path): Path {
  // on the 0.01 mm grid the SVG is written in, so rounding cannot make a new hook afterwards
  const p = path.map((q) => ({ X: Math.round(q.X / 10) * 10, Y: Math.round(q.Y / 10) * 10 }));
  for (let changed = true; changed && p.length > 3;) {
    changed = false;
    for (let i = 0; i < p.length && p.length > 3; i++) {
      const a = p[(i - 1 + p.length) % p.length], b = p[i], c = p[(i + 1) % p.length];
      const ux = b.X - a.X, uy = b.Y - a.Y, vx = c.X - b.X, vy = c.Y - b.Y;
      const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      const cos = (ux * vx + uy * vy) / (lu * lv);
      if (lu < 5 || cos < -0.98 || (cos < -0.9 && Math.min(lu, lv) * Math.sqrt(1 - cos * cos) < 1.2 * U)) {
        p.splice(i, 1);
        changed = true;
        i--;
      }
    }
  }
  return p;
}

/** Fewer points on a closed outline: drop every point within `tol` micrometres of the line that skips it
 *  (Ramer-Douglas-Peucker, split at the two points farthest apart). */
export function simplify(path: Path, tol: number): Path {
  if (path.length < 8) return path;
  const keep = new Uint8Array(path.length);
  const far = (i: number) => path.reduce((b, q, j) => (Math.hypot(q.X - path[i].X, q.Y - path[i].Y) > Math.hypot(path[b].X - path[i].X, path[b].Y - path[i].Y) ? j : b), i);
  const a = far(0), b = far(a);
  const [lo, hi] = a < b ? [a, b] : [b, a];
  const run = (i: number, j: number) => { // points strictly between i and j (indices wrap)
    const n = path.length;
    const stack: [number, number][] = [[i, j]];
    while (stack.length) {
      const [s0, e0] = stack.pop()!;
      const P = path[s0 % n], Q = path[e0 % n];
      const L = Math.hypot(Q.X - P.X, Q.Y - P.Y) || 1;
      let best = -1, bd = tol;
      for (let k = s0 + 1; k < e0; k++) {
        const R = path[k % n];
        const dd = Math.abs((Q.X - P.X) * (P.Y - R.Y) - (P.X - R.X) * (Q.Y - P.Y)) / L;
        if (dd > bd) { bd = dd; best = k; }
      }
      if (best >= 0) { keep[best % n] = 1; stack.push([s0, best], [best, e0]); }
    }
  };
  keep[lo] = keep[hi] = 1;
  run(lo, hi);
  run(hi, lo + path.length);
  return path.filter((_, i) => keep[i]);
}

export interface Tidy { loops: Paths; pieces: number; holes: number }

/** Drop specks of holes (they would only char), clean every outline, and count the pieces. */
export function tidy(shape: Paths, minHole = Math.PI * U ** 2): Tidy {
  const loops: Paths = [];
  let pieces = 0;
  let holes = 0;
  const walk = (n: PolyNode) => {
    for (const outer of n.Childs()) {
      pieces++;
      loops.push(dropHooks(outer.Contour()));
      for (const h of outer.Childs()) {
        if (Math.abs(ClipperLib.Clipper.Area(h.Contour())) >= minHole) { loops.push(dropHooks(h.Contour())); holes++; }
        walk(h); // islands inside a hole are pieces of their own
      }
    }
  };
  walk(tree(shape));
  return { loops, pieces, holes };
}

export interface Box { x0: number; y0: number; x1: number; y1: number }

export function boxOf(loops: Paths): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of loops) for (const q of p) { x0 = Math.min(x0, q.X); x1 = Math.max(x1, q.X); y0 = Math.min(y0, q.Y); y1 = Math.max(y1, q.Y); }
  return { x0, y0, x1, y1 };
}

/** The bits of open lines that lie inside `region`. A closed loop given here is cut like a line: repeat its first
 *  point at the end. */
export function clipLines(lines: Paths, region: Paths): Paths {
  if (!lines.length || !region.length) return [];
  const c = new ClipperLib.Clipper();
  c.AddPaths(lines, ClipperLib.PolyType.ptSubject, false);
  c.AddPaths(region, ClipperLib.PolyType.ptClip, true);
  const t = new ClipperLib.PolyTree();
  c.Execute(ClipperLib.ClipType.ctIntersection, t, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return ClipperLib.Clipper.OpenPathsFromPolyTree(t).filter((p) => p.length > 1);
}

/** Open lines as an SVG path, turned like `loopsD` with a box. */
export function linesD(lines: Paths, box: Box): string {
  const f = (v: number) => String(Math.round(v / 10) / 100);
  return lines.map((p) => 'M' + p.map((q) => `${f(q.X - box.x0)} ${f(box.y1 - q.Y)}`).join('L')).join('');
}

/** SVG path (straight closed loops, 0.01 mm). With a `box`, y is turned to point down from the box top and x
 *  starts at the box left; without one the coordinates stay as they are. */
export function loopsD(loops: Paths, box?: Box): string {
  const f = (v: number) => String(Math.round(v / 10) / 100);
  return loops.map((p) => 'M' + p.map((q) => (box ? `${f(q.X - box.x0)} ${f(box.y1 - q.Y)}` : `${f(q.X)} ${f(q.Y)}`)).join('L') + 'Z').join('');
}
