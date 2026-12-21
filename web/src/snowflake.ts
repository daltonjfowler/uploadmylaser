// Snowflake maker (Dalton 2026-12-21): a six-armed snowflake to cut out, made so it cuts out in ONE piece.
// No DOM, so Node tests can load it.
//
// How it stays whole:
//   - every arm, branch and twig is a band at least `minMm` wide (from the material: thin bits snap or burn);
//   - every branch starts inside the line it grows from, so everything joins up;
//   - gaps thinner than a laser line are filled in, and every sharp point is rounded off;
//   - the result is checked: `pieces` (counted every time) must be 1, and web/test/snowflake.test.mjs
//     measures every mix of settings on a fine grid (its own check, not clipper) for parts too thin.
// Geometry is joined with clipper-lib in whole micrometres.

import ClipperLib from 'clipper-lib';
import type { Path, Paths, PolyNode } from 'clipper-lib';

export type SnowTips = 'round' | 'plate' | 'arrow';
export type SnowCenter = 'hex' | 'star' | 'ring';

export interface SnowSpec {
  /** tip to tip, mm */
  sizeMm: number;
  /** picks the branch spacing, lengths and twigs */
  seed: number;
  /** branches on each side of an arm, 0-4 */
  branches: number;
  /** 0 short .. 1 long branches */
  length: number;
  /** 0 thin .. 1 chunky lines (never thinner than minMm) */
  chunky: number;
  tips: SnowTips;
  center: SnowCenter;
  /** a hole for a string near the top tip */
  hole: boolean;
  /** the thinnest line allowed, mm (safeMinMm of the material) */
  minMm: number;
}

export interface Flake {
  /** SVG path, mm, y down, top-left of its box at 0,0 */
  d: string;
  w: number;
  h: number;
  /** separate pieces after cutting (should always be 1) */
  pieces: number;
  /** holes inside the flake (scrap that falls out) */
  holes: number;
  /** the arm line width used, mm */
  lineMm: number;
  /** the thinnest line in it, mm (never under minMm) */
  thinMm: number;
  points: number;
}

const U = 1000; // micrometres per mm
const SQ3 = Math.sqrt(3);
const ARC = 0.06 * U; // curve accuracy: finer than the laser beam, coarse enough to stay quick on a Chromebook

/** The thinnest line that holds together for a material this thick, mm. */
export function safeMinMm(thicknessMm: number | undefined): number {
  const t = Number.isFinite(thicknessMm) ? (thicknessMm as number) : 3;
  return Math.round(Math.max(2, t) * 10) / 10;
}

export const SNOW_LIMITS = { minSize: 40, maxSize: 400, maxBranches: 4 } as const;

/** A small fast seeded random number source (mulberry32). */
function rng(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Pt = [number, number];
interface Stroke { pts: Pt[]; w: number }

const ip = ([x, y]: Pt): { X: number; Y: number } => ({ X: Math.round(x * U), Y: Math.round(y * U) });
const rot = ([x, y]: Pt, a: number): Pt => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
const add = (a: Pt, b: Pt, k = 1): Pt => [a[0] + b[0] * k, a[1] + b[1] * k];

/** How far from `from` along unit `dir` before the point is `r` from the middle. */
function reach(from: Pt, dir: Pt, r: number): number {
  const b = from[0] * dir[0] + from[1] * dir[1];
  const c = from[0] ** 2 + from[1] ** 2 - r * r;
  const disc = b * b - c;
  return disc <= 0 ? 0 : Math.max(0, -b + Math.sqrt(disc));
}

function polygon(n: number, r: number, turn: number, at: Pt = [0, 0]): Pt[] {
  return Array.from({ length: n }, (_, i) => add(at, rot([0, r], turn + (i * 2 * Math.PI) / n)));
}

function circle(r: number, at: Pt): Pt[] {
  return polygon(Math.max(24, Math.ceil((2 * Math.PI * r) / 0.4)), r, 0, at);
}

function union(subject: Paths, clip: Paths = []): Paths {
  const c = new ClipperLib.Clipper();
  c.AddPaths(subject, ClipperLib.PolyType.ptSubject, true);
  if (clip.length) c.AddPaths(clip, ClipperLib.PolyType.ptClip, true);
  const out: Paths = [];
  c.Execute(ClipperLib.ClipType.ctUnion, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out;
}

function difference(subject: Paths, clip: Paths): Paths {
  const c = new ClipperLib.Clipper();
  c.AddPaths(subject, ClipperLib.PolyType.ptSubject, true);
  c.AddPaths(clip, ClipperLib.PolyType.ptClip, true);
  const out: Paths = [];
  c.Execute(ClipperLib.ClipType.ctDifference, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out;
}

/** Grow (delta > 0) or shrink a filled shape by delta micrometres, with round corners. */
function grow(paths: Paths, delta: number): Paths {
  const co = new ClipperLib.ClipperOffset(2, ARC);
  co.AddPaths(paths, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const out: Paths = [];
  co.Execute(out, delta);
  return out;
}

function tree(paths: Paths): PolyNode {
  const c = new ClipperLib.Clipper();
  c.AddPaths(paths, ClipperLib.PolyType.ptSubject, true);
  const t = new ClipperLib.PolyTree();
  c.Execute(ClipperLib.ClipType.ctUnion, t, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return t;
}

/** Every input outline wound the same way, so overlaps add up instead of cancelling out. */
const positive = (p: Paths) => p.map((q) => (ClipperLib.Clipper.Area(q) < 0 ? q.slice().reverse() : q));

/** One arm pointing up (+y), right half only; the left half is its mirror. Also the arm's filled shapes. */
function arm(spec: SnowSpec, R: number, w: number, inner: number, random: () => number): { strokes: Stroke[]; fills: Pt[][] } {
  const wb = Math.max(spec.minMm, 0.75 * w);
  const ws = Math.max(spec.minMm, 0.6 * w);
  const strokes: Stroke[] = [];
  const fills: Pt[][] = [];
  let spineEnd = R - w / 2;
  if (spec.tips === 'plate') {
    const pr = Math.max(0.09 * R, 1.4 * w);
    fills.push(polygon(6, pr, 0, [0, R - pr]));
    spineEnd = R - pr;
  }
  strokes.push({ pts: [[0, inner], [0, spineEnd]], w });
  if (spec.tips === 'arrow') {
    const apex: Pt = [0, R - wb / 2];
    const la = Math.max(0.13 * R, 2 * wb);
    strokes.push({ pts: [apex, add(apex, [Math.sin(Math.PI / 6), -Math.cos(Math.PI / 6)], la)], w: wb });
  }
  const n = Math.max(0, Math.min(SNOW_LIMITS.maxBranches, Math.round(spec.branches)));
  const first = Math.max(0.3, (inner + 2 * wb) / R);
  const last = spec.tips === 'round' ? 0.86 : 0.78;
  const out: Pt = [Math.sin(Math.PI / 3), Math.cos(Math.PI / 3)]; // 60 degrees off the arm, like real ice
  for (let i = 0; i < n; i++) {
    const t = first + ((last - first) * (i + 0.5)) / n + ((random() - 0.5) * (last - first)) / (n * 2.5);
    const from: Pt = [0, t * R];
    // at least 2.5 line widths, so a branch the slider asks for is always seen
    const want = Math.max(2.5 * wb, R * (0.1 + 0.4 * spec.length) * (1.15 - t) * (0.8 + 0.4 * random()));
    const L = Math.min(want, reach(from, out, R - wb / 2));
    if (L < 1.5 * wb) continue; // no room left before the edge
    const tip = add(from, out, L);
    strokes.push({ pts: [from, tip], w: wb });
    // a twig pair on long branches: one along the arm, one turned back, like a fern
    if (L > 0.2 * R && random() < 0.65) {
      const at = add(from, out, L * (0.45 + 0.15 * random()));
      for (const dir of [[0, 1], [Math.sin((2 * Math.PI) / 3), Math.cos((2 * Math.PI) / 3)]] as Pt[]) {
        const ls = Math.min(L * (0.3 + 0.15 * random()), reach(at, dir, R - ws / 2));
        if (ls >= 1.5 * ws) strokes.push({ pts: [at, add(at, dir, ls)], w: ws });
      }
    }
  }
  return { strokes, fills };
}

/** Clipper's round corners can leave a tiny hook (the outline doubles back a hair and carries on) or a
 *  needle (out and straight back, no width). The design never has a real point that sharp: outer corners
 *  are rounded to at least 0.9 mm and slits that narrow are filled in. So drop any point where the line
 *  turns right round (a needle), or nearly round with a leg under 0.3 mm (a hook), and points closer
 *  than 5 micrometres. The laser would only trace them as pointless nicks. */
function dropHooks(path: Path): Path {
  // on the 0.01 mm grid the SVG is written in, so rounding cannot make a new hook afterwards
  const p = path.map((q) => ({ X: Math.round(q.X / 10) * 10, Y: Math.round(q.Y / 10) * 10 }));
  for (let changed = true; changed && p.length > 3;) {
    changed = false;
    for (let i = 0; i < p.length && p.length > 3; i++) {
      const a = p[(i - 1 + p.length) % p.length], b = p[i], c = p[(i + 1) % p.length];
      const ux = b.X - a.X, uy = b.Y - a.Y, vx = c.X - b.X, vy = c.Y - b.Y;
      const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      const cos = (ux * vx + uy * vy) / (lu * lv);
      if (lu < 5 || cos < -0.98 || (Math.min(lu, lv) < 0.3 * U && cos < -0.9)) {
        p.splice(i, 1);
        changed = true;
        i--;
      }
    }
  }
  return p;
}

export function makeSnowflake(input: SnowSpec): Flake {
  const spec: SnowSpec = {
    ...input,
    sizeMm: Math.min(SNOW_LIMITS.maxSize, Math.max(SNOW_LIMITS.minSize, input.sizeMm || 100)),
    minMm: Math.max(1, input.minMm || 2),
    length: Math.min(1, Math.max(0, input.length)),
    chunky: Math.min(1, Math.max(0, input.chunky)),
  };
  const R = spec.sizeMm / 2;
  const random = rng(spec.seed);
  const w = Math.max(spec.minMm, spec.sizeMm * (0.03 + 0.05 * spec.chunky));
  const rc = Math.max(0.14 * R, 1.6 * w);
  const fills: Pt[][] = [];
  const holesToCut: Pt[][] = [];
  let inner = 0;
  if (spec.center === 'hex') fills.push(polygon(6, rc, 0));
  else if (spec.center === 'star') {
    fills.push(polygon(3, rc * 1.45, Math.PI / 6), polygon(3, rc * 1.45, -Math.PI / 6), polygon(6, rc, 0));
  } else {
    const ro = rc * 1.3;
    const band = Math.max(w, spec.minMm * 1.2);
    const hole = ro * (SQ3 / 2) - band; // measured from the hexagon's flat sides, its thinnest part
    fills.push(polygon(6, ro, 0));
    if (hole >= spec.minMm) {
      holesToCut.push(circle(hole, [0, 0]));
      inner = hole + band / 2;
    }
  }
  // one arm (both halves) as bands of their width with round ends, joined once, then turned six ways
  const one = arm(spec, R, w, inner, random);
  const bands: Paths = [];
  for (const st of one.strokes) {
    for (const pts of [st.pts, st.pts.map(([x, y]): Pt => [-x, y])]) {
      const out: Paths = [];
      const c = new ClipperLib.ClipperOffset(2, ARC);
      c.AddPath(pts.map(ip), ClipperLib.JoinType.jtRound, ClipperLib.EndType.etOpenRound);
      c.Execute(out, (st.w / 2) * U);
      bands.push(...positive(out));
    }
  }
  const armShape = union(bands, positive(one.fills.map((f) => f.map(ip))));
  const turned: Paths = [];
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    const [c, sn] = [Math.cos(a), Math.sin(a)];
    for (const path of armShape) turned.push(path.map((q) => ({ X: Math.round(q.X * c - q.Y * sn), Y: Math.round(q.X * sn + q.Y * c) })));
  }
  // a ring around the string hole, at the top tip
  const hr = 2; // a 4 mm hole
  const ringR = hr + Math.max(spec.minMm, 2.5);
  const holeAt: Pt = [0, R - ringR];
  if (spec.hole) fills.push(circle(ringR, holeAt));
  let shape = union(turned, positive(fills.map((f) => f.map(ip))));
  if (holesToCut.length) shape = difference(shape, holesToCut.map((h) => h.map(ip)));
  // fill gaps thinner than about a laser line, then round every sharp point (opening: shrink then grow)
  const gap = 0.6 * U;
  shape = grow(grow(shape, gap), -gap);
  const round = 0.45 * spec.minMm * U;
  shape = grow(grow(shape, -round), round);
  if (spec.hole) shape = difference(shape, [circle(hr, holeAt).map(ip)]);

  // tidy: drop specks of holes (they would only char), then count pieces
  const minHole = Math.PI * U ** 2; // under about 2 mm across
  const keep: Paths = [];
  let pieces = 0;
  let holes = 0;
  for (const outer of tree(shape).Childs()) {
    pieces++;
    keep.push(dropHooks(outer.Contour()));
    for (const h of outer.Childs()) {
      if (Math.abs(ClipperLib.Clipper.Area(h.Contour())) >= minHole) { keep.push(dropHooks(h.Contour())); holes++; }
    }
  }

  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of keep) for (const q of p) { x0 = Math.min(x0, q.X); x1 = Math.max(x1, q.X); y0 = Math.min(y0, q.Y); y1 = Math.max(y1, q.Y); }
  const f = (v: number) => String(Math.round(v / 10) / 100);
  const d = keep.map((p) => 'M' + p.map((q) => `${f(q.X - x0)} ${f(y1 - q.Y)}`).join('L') + 'Z').join('');
  return {
    d,
    w: Math.round((x1 - x0) / 10) / 100,
    h: Math.round((y1 - y0) / 10) / 100,
    pieces,
    holes,
    lineMm: Math.round(w * 10) / 10,
    thinMm: Math.round(Math.min(w, ...one.strokes.map((st) => st.w)) * 10) / 10,
    points: keep.reduce((s, p) => s + p.length, 0),
  };
}

/** A random but sensible snowflake for the dice button. */
export function surpriseSpec(base: SnowSpec, random = Math.random): SnowSpec {
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(random() * xs.length)];
  return {
    ...base,
    seed: Math.floor(random() * 1e6) + 1,
    branches: 1 + Math.floor(random() * SNOW_LIMITS.maxBranches),
    length: Math.round(random() * 10) / 10,
    chunky: Math.round(random() * 6) / 10,
    tips: pick(['round', 'plate', 'arrow'] as const),
    center: pick(['hex', 'star', 'ring'] as const),
  };
}

