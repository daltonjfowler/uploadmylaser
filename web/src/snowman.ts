// Snowman maker (Dalton 2026-12-21): a snowman to cut out, made so it cuts out in ONE piece. No DOM, so
// Node tests can load it.
//
// How it stays whole (the same rules as the snowflake maker):
//   - the balls overlap a lot, and the hat, arms, fingers, nose and scarf all start inside what they join;
//   - every stick, brim, cuff, pompom and carrot tip is at least `minMm` wide (from the material);
//   - gaps thinner than a laser line are filled in, and every sharp point is rounded off;
//   - a face hole is only cut where it keeps `minMm` of snow all round it, else it is left out (and said);
//   - `pieces` is counted every time, and web/test/snowman.test.mjs measures every mix on a fine grid.
// Works in mm with y up, then the path is written y down like the snowflake's.

import { add, area, band, boxOf, circle, difference, ellipse, grow, intersection, loopsD, paths, rect, rng, rot, smooth, tidy, U, union } from './clip.ts';
import type { Paths, Pt } from './clip.ts';

export type HatKind = 'top' | 'beanie' | 'none';
export type FaceKind = 'holes' | 'engrave' | 'none';

export interface SnowmanSpec {
  /** bottom to the top of the hat, mm */
  sizeMm: number;
  /** picks the little wobbles: arm angles, hat tilt, nose side, ball sizes */
  seed: number;
  balls: 2 | 3;
  hat: HatKind;
  arms: boolean;
  nose: boolean;
  scarf: boolean;
  /** eyes, smile and buttons: cut as holes, engraved, or left off */
  face: FaceKind;
  /** 0 tall and thin .. 1 short and round, with thicker arms */
  chubby: number;
  /** a hole for a string at the top */
  hole: boolean;
  /** the thinnest line allowed, mm (safeMinMm of the material) */
  minMm: number;
}

export interface Snowman {
  /** SVG path, mm, y down, top-left of its box at 0,0 */
  d: string;
  w: number;
  h: number;
  /** filled face, buttons and carrot to Engrave, in the same mm as `d` ('' when none) */
  engraveD: string;
  engraveBox: { x: number; y: number; w: number; h: number } | null;
  /** separate pieces after cutting (should always be 1) */
  pieces: number;
  /** holes inside it (scrap that falls out) */
  holes: number;
  /** the thinnest line in it, mm (never under minMm) */
  thinMm: number;
  /** what was left off because it would not fit (empty when everything is there) */
  left: string[];
  points: number;
}

export const SNOWMAN_LIMITS = { minSize: 40, maxSize: 400 } as const;

interface Ball { c: Pt; r: number }
/** One part of the face: its shapes (all or none are used), and the smallest size it may be cut at. */
interface Feature { what: string; parts: Paths[]; tooSmall: boolean }

interface Layout {
  solid: Paths;
  balls: Ball[];
  /** the engraved carrot (Engraved face only) */
  carrot: Paths | null;
  /** the scarf, to engrave on an Engraved face so it shows */
  scarf: Paths | null;
  features: Feature[];
  widths: number[];
}

/** Where two overlapping balls meet: the middle of the join and half its width. */
function neck(a: Ball, b: Ball): { at: Pt; half: number } {
  const dx = b.c[0] - a.c[0], dy = b.c[1] - a.c[1];
  const dd = Math.hypot(dx, dy);
  const along = (dd * dd + a.r * a.r - b.r * b.r) / (2 * dd);
  return { at: [a.c[0] + (dx / dd) * along, a.c[1] + (dy / dd) * along], half: Math.sqrt(Math.max(0, a.r * a.r - along * along)) };
}

/** Every shape for one size (`s` mm per bottom-ball radius). Not yet joined or smoothed. */
function layout(spec: SnowmanSpec, s: number): Layout {
  const R = Array.from({ length: 16 }, rng(spec.seed)); // drawn up front, so a tick box never reshuffles the rest
  const m = spec.minMm;
  const ch = spec.chubby;
  const ov = 0.84 - 0.08 * ch; // how far apart the balls sit (less = more overlap)
  const radii = spec.balls === 3
    ? [1, 0.7 + 0.08 * ch + 0.06 * (R[0] - 0.5), 0.5 + 0.05 * (R[1] - 0.5)]
    : [1, 0.62 + 0.06 * (R[1] - 0.5)];
  const balls: Ball[] = [];
  for (let i = 0; i < radii.length; i++) {
    const r = radii[i] * s;
    if (!i) { balls.push({ c: [0, r], r }); continue; }
    const p = balls[i - 1];
    balls.push({ c: [p.c[0] + 0.05 * s * (R[2 + i] - 0.5), p.c[1] + (p.r + r) * ov], r });
  }
  const head = balls[balls.length - 1];
  const body = balls[balls.length - 2];
  const rh = head.r;
  const polys: Pt[][] = balls.map((b) => circle(b.r, b.c));
  const solid: Paths = [];
  const widths: number[] = balls.slice(1).map((b, i) => 2 * neck(balls[i], b).half);

  // hat, built on the head's middle, tilted a little
  const tilt = (R[5] - 0.5) * 0.3;
  const onHead = (p: Pt[]): Pt[] => p.map((q) => add(head.c, rot(q, tilt)));
  if (spec.hat === 'top') {
    const brimY = 0.62 * rh;
    const bt = Math.max(m, 0.16 * rh);
    polys.push(onHead(rect(-0.95 * rh, brimY, 0.95 * rh, brimY + bt)));
    polys.push(onHead(rect(-0.58 * rh, brimY, 0.58 * rh, brimY + Math.max(1.0 * rh, bt + m))));
    widths.push(bt);
  } else if (spec.hat === 'beanie') {
    const y0 = 0.42 * rh;
    const cuff = Math.max(m, 0.26 * rh);
    const domeY = y0 + cuff / 2;
    const pr = Math.max(m * 0.75, 0.26 * rh);
    polys.push(onHead(rect(-1.0 * rh, y0, 1.0 * rh, y0 + cuff)));
    solid.push(...intersection(paths([onHead(ellipse(0.92 * rh, 0.62 * rh, [0, domeY]))]), paths([onHead(rect(-rh, domeY, rh, domeY + rh))])));
    polys.push(onHead(circle(pr, [0, domeY + 0.62 * rh + 0.4 * pr])));
    widths.push(cuff, 2 * pr);
  }

  // stick arms, each with a pair of fingers and sometimes a twig
  if (spec.arms) {
    const wa = Math.max(m, spec.sizeMm * (0.02 + 0.016 * ch));
    const wf = Math.max(m, 0.8 * wa);
    for (const side of [-1, 1]) {
      const k = side < 0 ? 0 : 1;
      const up = 0.15 + 0.55 * R[6 + k];
      const dir: Pt = [side * Math.cos(up), Math.sin(up)];
      const from = add(body.c, [side * 0.5 * body.r, 0.2 * body.r]);
      let L = (1.05 + 0.35 * R[8 + k]) * body.r;
      const top = head.c[1]; // hands stay below the eyes
      if (from[1] + dir[1] * L > top) L = (top - from[1]) / dir[1];
      const tip = add(from, dir, L);
      solid.push(...band([from, tip], wa));
      const lf = Math.max(2.5 * wf, 0.26 * body.r);
      for (const turn of [0.6, -0.6]) solid.push(...band([tip, add(tip, rot(dir, side * turn), lf)], wf));
      if (R[10 + k] > 0.45) {
        const at = add(from, dir, L * 0.72);
        solid.push(...band([at, add(at, rot(dir, side * 0.75), Math.max(2.5 * wf, 0.2 * body.r))], wf));
      }
      widths.push(wa, wf);
    }
  }

  // carrot nose. Engraved face: drawn on the face, pointing to one side. Otherwise cut: from inside the head out
  // past one side, never thinner than minMm at the tip.
  const nose = R[12] < 0.5 ? 1 : -1;
  let carrot: Paths | null = null;
  if (spec.nose && spec.face === 'engrave') {
    const base = add(head.c, [-nose * 0.06 * rh, -0.03 * rh]);
    const tip = add(head.c, [nose * 0.8 * rh, -0.13 * rh]);
    const w = 0.13 * rh;
    const L = Math.hypot(tip[0] - base[0], tip[1] - base[1]);
    const u: Pt = [-(tip[1] - base[1]) / L, (tip[0] - base[0]) / L];
    carrot = paths([[add(base, u, w), tip, add(base, u, -w)], circle(w, base)]);
  } else if (spec.nose) {
    const base = add(head.c, [nose * 0.2 * rh, -0.02 * rh]);
    const tip = add(head.c, [nose * 1.7 * rh, -0.14 * rh]);
    const wb = Math.max(1.4 * m, 0.3 * rh);
    const n = [-(tip[1] - base[1]), tip[0] - base[0]];
    const len = Math.hypot(n[0], n[1]);
    const u: Pt = [n[0] / len, n[1] / len];
    polys.push([add(base, u, wb / 2), add(tip, u, m / 2), add(tip, u, -m / 2), add(base, u, -wb / 2)], circle(m / 2, tip));
    widths.push(m);
  }

  let scarf: Paths | null = null;
  // scarf: a band round the neck and a tail hanging down the other side from the nose
  if (spec.scarf) {
    const nk = neck(body, head);
    const sh = Math.max(1.2 * m, 0.4 * rh);
    const half = nk.half + 0.3 * rh;
    const side = -nose;
    const tw = Math.max(1.2 * m, 0.34 * rh);
    const from = add(nk.at, [side * 0.75 * half, 0]);
    scarf = [...paths([rect(nk.at[0] - half, nk.at[1] - sh / 2, nk.at[0] + half, nk.at[1] + sh / 2)]), ...band([from, add(from, [side * 0.45 * rh, -(1.05 * rh + sh / 2)])], tw)];
    solid.push(...scarf);
    widths.push(Math.min(sh, tw));
  }

  // face and buttons (cut as holes or engraved later, if they fit)
  const features: Feature[] = [];
  if (spec.face !== 'none') {
    const holes = spec.face === 'holes';
    const dot = (c: Pt, r: number) => paths([circle(r, c)]);
    const smallest = holes ? 1.05 : 0.5; // a hole under about 2 mm across only chars
    const er = 0.12 * rh;
    features.push({ what: 'eyes', parts: [-1, 1].map((sx) => dot(add(head.c, [sx * 0.34 * rh, 0.24 * rh]), er)), tooSmall: er < smallest });
    const smileAt = (a: number): Pt => add(head.c, [0.5 * rh * Math.cos(a), 0.12 * rh + 0.5 * rh * Math.sin(a)]);
    if (holes) {
      // one curved slot: five coal dots small enough to look right would be too small to cut
      const w = Math.max(1.2, 0.11 * rh);
      features.push({ what: 'smile', parts: [band(Array.from({ length: 9 }, (_, i) => smileAt(-2.2 + (i * (2.2 - 0.94)) / 8)), w)], tooSmall: 0.11 * rh < 1.2 });
    } else {
      features.push({ what: 'smile', parts: Array.from({ length: 5 }, (_, i) => dot(smileAt(-2.3 + (i * (2.3 - 0.84)) / 4), 0.07 * rh)), tooSmall: 0.07 * rh < smallest });
    }
    const ys = spec.balls === 3 ? [0.4, 0.02, -0.36] : [0.42, 0.08, -0.26];
    features.push({ what: 'buttons', parts: ys.map((y) => dot(add(body.c, [0, y * body.r]), 0.1 * body.r)), tooSmall: 0.1 * body.r < smallest });
  }
  solid.push(...paths(polys));
  return { solid, balls, carrot, scarf, features, widths };
}

export function makeSnowman(input: SnowmanSpec): Snowman {
  const spec: SnowmanSpec = {
    ...input,
    sizeMm: Math.min(SNOWMAN_LIMITS.maxSize, Math.max(SNOWMAN_LIMITS.minSize, input.sizeMm || 120)),
    minMm: Math.max(1, input.minMm || 2),
    chubby: Math.min(1, Math.max(0, input.chubby)),
    balls: input.balls === 2 ? 2 : 3,
  };
  const m = spec.minMm;

  // the size: lay it out, measure, and scale again (lines set by minMm do not scale, so twice is close enough)
  let s = spec.sizeMm / (spec.balls === 3 ? 5.4 : 4.6);
  let lay = layout(spec, s);
  for (let i = 0; i < 3; i++) {
    const b = boxOf(union(lay.solid));
    const h = (b.y1 - b.y0) / U;
    if (Math.abs(h - spec.sizeMm) < 0.2) break;
    s *= spec.sizeMm / h;
    lay = layout(spec, s);
  }

  let shape = union(lay.solid);
  // a ring at the very top for the string hole
  const hr = 2; // a 4 mm hole
  const ringR = hr + Math.max(m, 2.5);
  let holeAt: Pt | null = null;
  if (spec.hole) {
    const b = boxOf(shape);
    const near = shape.flat().filter((q) => q.Y > b.y1 - 0.5 * U);
    const x = near.reduce((t, q) => t + q.X, 0) / near.length / U;
    holeAt = [x, b.y1 / U - ringR];
    shape = union(shape, paths([circle(ringR, holeAt)]));
  }
  shape = smooth(shape, 0.6 * U, 0.45 * m * U);

  // face holes or engraving: only where they fit
  const left: string[] = [];
  const cutDots: Paths = [];
  const engraveDots: Paths = [];
  if (spec.face !== 'none') {
    const holes = spec.face === 'holes';
    const inside = grow(shape, -(holes ? m : 0.5) * U); // where a dot's edge may go
    let taken: Paths = holeAt ? paths([circle(hr, holeAt)]) : [];
    const gap = (holes ? m : 0.3) * U; // snow left between two holes, or between two engraved spots
    const clear = (p: Paths, others: Paths) => !others.length || Math.abs(area(intersection(grow(p, gap), others))) < 0.001 * U * U;
    for (const f of lay.features) {
      // each dot inside the snow with room round it, and clear of every other hole, its own kind too
      let mine: Paths = taken;
      const ok = !f.tooSmall && f.parts.every((p) => {
        const fits = Math.abs(area(difference(p, inside))) < 0.001 * U * U && clear(p, mine);
        mine = union(mine, p);
        return fits;
      });
      if (!ok) { left.push(f.what); continue; }
      taken = mine;
      for (const p of f.parts) (holes ? cutDots : engraveDots).push(...p);
    }
  }
  if (cutDots.length) shape = difference(shape, cutDots);
  if (holeAt) shape = difference(shape, paths([circle(hr, holeAt)]));

  const { loops, pieces, holes } = tidy(shape);
  const box = boxOf(loops);
  let engrave: Paths = engraveDots.length ? union(engraveDots) : [];
  if (spec.face === 'engrave' && lay.scarf) {
    // the scarf engraved, a little inside its edges and clear of the buttons, so it shows on the snow
    const on = difference(intersection(union(lay.scarf), grow(shape, -0.8 * U)), engrave.length ? grow(engrave, 0.8 * U) : []);
    engrave = union(engrave, grow(on, -0.4 * U));
  }
  if (lay.carrot && !left.includes('eyes')) {
    // the carrot on the face, kept inside the head and clear of the eyes and smile
    const head = lay.balls[lay.balls.length - 1];
    const onFace = difference(intersection(lay.carrot, grow(paths([circle(head.r, head.c)]), -0.8 * U)), engrave.length ? grow(engrave, 0.5 * U) : []);
    engrave = union(engrave, onFace);
  } else if (lay.carrot) left.push('nose');
  const eLoops = tidy(engrave, 0.05 * U * U).loops;
  const engraveD = eLoops.length ? loopsD(eLoops, box) : '';
  let engraveBox: Snowman['engraveBox'] = null;
  if (eLoops.length) {
    const e = boxOf(eLoops);
    const k = (v: number) => Math.round(v / 10) / 100;
    engraveBox = { x: k(e.x0 - box.x0), y: k(box.y1 - e.y1), w: k(e.x1 - e.x0), h: k(e.y1 - e.y0) };
  }
  return {
    d: loopsD(loops, box),
    w: Math.round((box.x1 - box.x0) / 10) / 100,
    h: Math.round((box.y1 - box.y0) / 10) / 100,
    engraveD,
    engraveBox,
    pieces,
    holes,
    thinMm: Math.round(Math.min(...lay.widths) * 10) / 10,
    left,
    points: loops.reduce((t, p) => t + p.length, 0),
  };
}

/** A random but sensible snowman for the dice button (keeps the size, face, string hole and material). */
export function surpriseSnowman(base: SnowmanSpec, random = Math.random): SnowmanSpec {
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(random() * xs.length)];
  return {
    ...base,
    seed: Math.floor(random() * 1e6) + 1,
    balls: random() < 0.7 ? 3 : 2,
    hat: pick(['top', 'beanie', 'beanie', 'none'] as const),
    arms: random() < 0.85,
    nose: random() < 0.9,
    scarf: random() < 0.6,
    chubby: Math.round(random() * 10) / 10,
  };
}
