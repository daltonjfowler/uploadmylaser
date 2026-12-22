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

import { add, band, boxOf, circle, difference, loopsD, paths, polygon, rng, safeMinMm, smooth, tidy, U, union } from './clip.ts';
import type { Paths, Pt } from './clip.ts';

export { safeMinMm };

export type SnowTips = 'round' | 'plate' | 'arrow' | 'fork';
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
  /** 6 like real snow (the default), or 8 or 12 */
  arms?: number;
  /** degrees between an arm and its branches, 35-80 (default 60, like real ice) */
  angle?: number;
  /** 0 no twigs .. 1 a twig pair on every long branch (default 0.65) */
  twigs?: number;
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

const SQ3 = Math.sqrt(3);

export const SNOW_LIMITS = { minSize: 40, maxSize: 400, maxBranches: 4, arms: [6, 8, 12], minAngle: 35, maxAngle: 80 } as const;

interface Stroke { pts: Pt[]; w: number }

/** How far from `from` along unit `dir` before the point is `r` from the middle. */
function reach(from: Pt, dir: Pt, r: number): number {
  const b = from[0] * dir[0] + from[1] * dir[1];
  const c = from[0] ** 2 + from[1] ** 2 - r * r;
  const disc = b * b - c;
  return disc <= 0 ? 0 : Math.max(0, -b + Math.sqrt(disc));
}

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
  if (spec.tips === 'fork') {
    // the arm splits in two near its end, each prong out to the edge
    spineEnd = R - Math.max(0.16 * R, 2.6 * wb);
    const fp: Pt = [0, spineEnd];
    const dir: Pt = [Math.sin(Math.PI / 6), Math.cos(Math.PI / 6)];
    strokes.push({ pts: [fp, add(fp, dir, Math.max(1.5 * wb, reach(fp, dir, R - wb / 2)))], w: wb });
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
  const a = ((spec.angle ?? 60) * Math.PI) / 180; // 60 degrees off the arm is real ice
  const out: Pt = [Math.sin(a), Math.cos(a)];
  const crowd = Math.min(1, 6 / (spec.arms ?? 6)); // shorter branches when more arms share the room
  const tw = spec.twigs ?? 0.65;
  const room = n ? (last - first) / n : last - first; // between branches, as a share of R
  // the edge of this arm's slice of the circle: a twig stops this far short of it, so it never runs into the next
  // arm's branches and twigs (they are its mirror image across the edge)
  const edge: Pt = [Math.sin(Math.PI / (spec.arms ?? 6)), Math.cos(Math.PI / (spec.arms ?? 6))];
  const margin = (wb + ws) / 2 + 1.5;
  const inSlice = (at: Pt, dir: Pt, ls: number) => {
    const c0 = edge[0] * at[1] - edge[1] * at[0], c1 = edge[0] * dir[1] - edge[1] * dir[0];
    if (c0 < margin) return 0; // it would start where the next arm's branches are
    return c1 < 0 ? Math.min(ls, (c0 - margin) / -c1) : ls;
  };
  // the longest a twig may be: it runs toward the next branch, and must stay 1.5 mm clear of it at their angle
  const gap = room * R - ((wb + ws) / 2 + 1.5) / Math.sin(a); // under 1.5 line widths: no room, no twig
  const bt: number[] = []; // where the branches really start, as a share of R
  for (let i = 0; i < n; i++) {
    const t = first + ((last - first) * (i + 0.5)) / n + ((random() - 0.5) * (last - first)) / (n * 2.5);
    const from: Pt = [0, t * R];
    // at least 2.5 line widths, so a branch the slider asks for is always seen
    const want = Math.max(2.5 * wb, crowd * R * (0.1 + 0.4 * spec.length) * (1.15 - t) * (0.8 + 0.4 * random()));
    const L = Math.min(want, reach(from, out, R - wb / 2));
    if (L < 1.5 * wb) continue; // no room left before the edge
    const tip = add(from, out, L);
    strokes.push({ pts: [from, tip], w: wb });
    bt.push(t);
    // twig pairs: one along the arm, one turned back, like a fern. Any branch with room for one may get them
    // (Dalton 2026-12-22: only branches over a fifth of the radius could, so the slider did little); the slider
    // sets how many branches get them, how long they are, and a second pair on long branches.
    if (L >= Math.max(4 * wb, 0.08 * crowd * R) && random() < tw) {
      const spots = tw > 0.6 && L >= 10 * wb ? [0.4, 0.72] : [0.45 + 0.15 * random()];
      for (const [k, f] of spots.entries()) {
        const at = add(from, out, L * f);
        for (const dir of [[0, 1], [Math.sin(2 * a), Math.cos(2 * a)]] as Pt[]) {
          // never longer than the gap to the next branch, so twigs do not run into it
          const ls = inSlice(at, dir, Math.min(L * (0.25 + 0.15 * random()) * (0.7 + 0.5 * tw) * (k ? 0.7 : 1), gap, reach(at, dir, R - ws / 2)));
          if (ls >= 1.5 * ws) strokes.push({ pts: [at, add(at, dir, ls)], w: ws });
        }
      }
    }
  }
  // short twig pairs on the arm itself, between the branches and past the last one: short branches have no
  // room for twigs of their own, so this is where the slider shows on most snowflakes
  // between the branches and before the first (not by the tip: the last branch and the tip crowd it there)
  // each at least 1.5 mm clear of the branches beside it (twig and branch run side by side)
  const need = ((wb + ws) / 2 + 1.5) / (R * Math.sin(a));
  const slots: number[] = [];
  for (let i = bt.length - 1; i > 0; i--) if (bt[i] - bt[i - 1] >= 2 * need) slots.push((bt[i] + bt[i - 1]) / 2);
  if (bt.length && bt[0] - need >= first) slots.push(bt[0] - need);
  if (!bt.length) slots.push(0.55, 0.75, 0.35);
  for (const t of slots.slice(0, Math.round(tw * 3))) {
    const from: Pt = [0, t * R];
    const ls = inSlice(from, out, Math.min(Math.max(2 * ws, 0.06 * crowd * R * (0.6 + 0.8 * tw)), reach(from, out, R - ws / 2)));
    if (ls >= 1.5 * ws) strokes.push({ pts: [from, add(from, out, ls)], w: ws });
  }
  return { strokes, fills };
}

export function makeSnowflake(input: SnowSpec): Flake {
  const spec: SnowSpec = {
    ...input,
    sizeMm: Math.min(SNOW_LIMITS.maxSize, Math.max(SNOW_LIMITS.minSize, input.sizeMm || 100)),
    minMm: Math.max(1, input.minMm || 2),
    length: Math.min(1, Math.max(0, input.length)),
    chunky: Math.min(1, Math.max(0, input.chunky)),
    arms: SNOW_LIMITS.arms.includes(input.arms as 6) ? input.arms : 6,
    angle: Math.min(SNOW_LIMITS.maxAngle, Math.max(SNOW_LIMITS.minAngle, input.angle ?? 60)),
    twigs: Math.min(1, Math.max(0, input.twigs ?? 0.65)),
  };
  const n = spec.arms ?? 6;
  const R = spec.sizeMm / 2;
  const random = rng(spec.seed);
  const w = Math.max(spec.minMm, spec.sizeMm * (0.03 + 0.05 * spec.chunky));
  const rc = Math.max(0.14 * R, 1.6 * w);
  const fills: Pt[][] = [];
  const holesToCut: Pt[][] = [];
  let inner = 0;
  if (spec.center === 'hex') fills.push(polygon(n, rc, 0));
  else if (spec.center === 'star') {
    fills.push(polygon(n / 2, rc * 1.45, Math.PI / n), polygon(n / 2, rc * 1.45, -Math.PI / n), polygon(n, rc, 0));
  } else {
    const ro = rc * 1.3;
    const band = Math.max(w, spec.minMm * 1.2);
    const hole = ro * (n === 6 ? SQ3 / 2 : Math.cos(Math.PI / n)) - band; // measured from the flat sides, the thinnest part
    fills.push(polygon(n, ro, 0));
    if (hole >= spec.minMm) {
      holesToCut.push(circle(hole, [0, 0]));
      inner = hole + band / 2;
    }
  }
  // one arm (both halves) as bands of their width with round ends, joined once, then turned six ways
  const one = arm(spec, R, w, inner, random);
  const bands: Paths = [];
  for (const st of one.strokes) {
    for (const pts of [st.pts, st.pts.map(([x, y]): Pt => [-x, y])]) bands.push(...band(pts, st.w));
  }
  const armShape = union(bands, paths(one.fills));
  const turned: Paths = [];
  for (let k = 0; k < n; k++) {
    const a = (k * 2 * Math.PI) / n;
    const [c, sn] = [Math.cos(a), Math.sin(a)];
    for (const path of armShape) turned.push(path.map((q) => ({ X: Math.round(q.X * c - q.Y * sn), Y: Math.round(q.X * sn + q.Y * c) })));
  }
  // a ring around the string hole, at the top tip
  const hr = 2; // a 4 mm hole
  const ringR = hr + Math.max(spec.minMm, 2.5);
  const holeAt: Pt = [0, R - ringR];
  if (spec.hole) fills.push(circle(ringR, holeAt));
  if (spec.hole && spec.tips === 'fork') turned.push(...band([[0, R / 2], holeAt], Math.min(w, ringR))); // the ring sits between the prongs
  let shape = union(turned, paths(fills));
  if (holesToCut.length) shape = difference(shape, paths(holesToCut));
  // fill gaps thinner than about a laser line, then round every sharp point (opening: shrink then grow)
  shape = smooth(shape, 0.6 * U, 0.45 * spec.minMm * U);
  if (spec.hole) shape = difference(shape, paths([circle(hr, holeAt)]));

  // tidy: drop specks of holes (they would only char), then count pieces
  const { loops: keep, pieces, holes } = tidy(shape);
  const box = boxOf(keep);
  const d = loopsD(keep, box);
  return {
    d,
    w: Math.round((box.x1 - box.x0) / 10) / 100,
    h: Math.round((box.y1 - box.y0) / 10) / 100,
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
    tips: pick(['round', 'plate', 'arrow', 'fork'] as const),
    center: pick(['hex', 'star', 'ring'] as const),
    arms: pick([6, 6, 6, 8, 12] as const),
    angle: pick([45, 50, 60, 60, 60, 70] as const),
    twigs: Math.round(random() * 10) / 10,
  };
}

