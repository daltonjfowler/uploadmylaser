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

import { add, area, band, boxOf, circle, clipLines, difference, ellipse, grow, intersection, linesD, loopsD, paths, rect, rng, rot, smooth, tidy, U, union } from './clip.ts';
import type { Paths, Pt } from './clip.ts';

export type HatKind = 'top' | 'beanie' | 'santa' | 'none';
export type FaceKind = 'holes' | 'engrave' | 'none';
export type ArmPose = 'out' | 'wave' | 'up' | 'down';
export type MouthKind = 'smile' | 'grin' | 'oh' | 'none';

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
  /** how the stick arms are held (default out to the sides) */
  pose?: ArmPose;
  /** default a smile */
  mouth?: MouthKind;
  /** buttons down the middle, 0-5 (default 3) */
  buttons?: number;
  /** a longer carrot */
  longNose?: boolean;
  /** the carrot drawn on the snow as Mark lines or filled Engraving (default: Engraved on an Engraved face, else Marked) */
  noseLook?: NoseLook;
}

export type NoseLook = 'mark' | 'engrave';

export interface Snowman {
  /** SVG path, mm, y down, top-left of its box at 0,0 */
  d: string;
  w: number;
  h: number;
  /** filled face, buttons and carrot to Engrave, in the same mm as `d` ('' when none) */
  engraveD: string;
  engraveBox: { x: number; y: number; w: number; h: number } | null;
  /** lines to Mark (red) where the carrot, scarf and hat sit on the snow, same mm as `d` ('' when none) */
  markD: string;
  markBox: { x: number; y: number; w: number; h: number } | null;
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
/** One part of the face: its shapes (all or none are used), and the smallest size it may be cut at. `fewer` is the
 *  same with one less (buttons), tried when it does not fit. */
interface Feature { what: string; parts: Paths[]; tooSmall: boolean; fewer?: Feature }

interface Layout {
  solid: Paths;
  balls: Ball[];
  /** the carrot to Engrave (null when it is Marked or left off) */
  carrot: Paths | null;
  /** the carrot is the cut one sticking out (else drawn on the face) */
  noseCut: boolean;
  /** thin bands left out of an engraved cut carrot, so its rings show */
  noseGaps: Paths;
  /** the scarf, to engrave on an Engraved face so it shows */
  scarf: Paths | null;
  features: Feature[];
  widths: number[];
  /** closed outlines whose bits on the snow are Marked, so the carrot, scarf and hat show */
  marks: Paths;
  /** open lines Marked the same way (the carrot's rings) */
  strokes: Paths;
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
  const marks: Paths = [];
  const strokes: Paths = []; // open Mark lines
  const nose = R[12] < 0.5 ? 1 : -1; // the side the carrot points to
  if (spec.hat === 'top') {
    const brimY = 0.62 * rh;
    const bt = Math.max(m, 0.16 * rh);
    polys.push(onHead(rect(-0.95 * rh, brimY, 0.95 * rh, brimY + bt)));
    polys.push(onHead(rect(-0.58 * rh, brimY, 0.58 * rh, brimY + Math.max(1.0 * rh, bt + m))));
    widths.push(bt);
    // the brim's edge on the head, and a hat band
    marks.push(...paths([onHead(rect(-0.95 * rh, brimY, 0.95 * rh, brimY + bt)), onHead(rect(-0.58 * rh, brimY + bt, 0.58 * rh, brimY + bt + 0.22 * rh))]));
  } else if (spec.hat === 'beanie') {
    const y0 = 0.42 * rh;
    const cuff = Math.max(m, 0.26 * rh);
    const domeY = y0 + cuff / 2;
    const pr = Math.max(m * 0.75, 0.26 * rh);
    polys.push(onHead(rect(-1.0 * rh, y0, 1.0 * rh, y0 + cuff)));
    solid.push(...intersection(paths([onHead(ellipse(0.92 * rh, 0.62 * rh, [0, domeY]))]), paths([onHead(rect(-rh, domeY, rh, domeY + rh))])));
    polys.push(onHead(circle(pr, [0, domeY + 0.62 * rh + 0.4 * pr])));
    widths.push(cuff, 2 * pr);
    marks.push(...paths([onHead(rect(-1.0 * rh, y0, 1.0 * rh, y0 + cuff)), onHead(circle(pr, [0, domeY + 0.62 * rh + 0.4 * pr]))]));
  } else if (spec.hat === 'santa') {
    // a furry cuff, and a soft cone that flops over to one side with a pompom on the end
    const y0 = 0.42 * rh;
    const cuff = Math.max(m, 0.26 * rh);
    const yb = y0 + cuff / 2;
    const fs = R[13] < 0.5 ? 1 : -1;
    const tw = Math.max(m, 0.2 * rh);
    const pr = Math.max(m * 0.75, 0.24 * rh);
    const P: Pt[] = [[0, yb], [0.2 * fs * rh, yb + 1.7 * rh], [fs * 1.05 * rh, yb + 0.7 * rh]];
    const at = (t: number): Pt => [0, 1].map((j) => (1 - t) ** 2 * P[0][j] + 2 * t * (1 - t) * P[1][j] + t * t * P[2][j]) as Pt;
    // the cone as a row of discs, close enough together that the edge stays smooth
    const n = Math.min(400, Math.max(40, Math.ceil((2.6 * rh) / (0.5 * (tw / 2)))));
    const discs: Pt[][] = [];
    for (let i = 0; i <= n; i++) discs.push(onHead(circle(0.88 * rh * (1 - i / n) + (tw / 2) * (i / n), at(i / n))));
    solid.push(...intersection(union(paths(discs)), paths([onHead(rect(-2 * rh, yb, 2 * rh, yb + 3 * rh))])));
    polys.push(onHead(rect(-1.0 * rh, y0, 1.0 * rh, y0 + cuff)));
    polys.push(onHead(circle(pr, P[2])));
    widths.push(cuff, tw, 2 * pr);
    marks.push(...paths([onHead(rect(-1.0 * rh, y0, 1.0 * rh, y0 + cuff)), onHead(circle(pr, P[2]))]));
  }

  // stick arms, each with a pair of fingers and sometimes a twig
  if (spec.arms) {
    const wa = Math.max(m, spec.sizeMm * (0.02 + 0.016 * ch));
    const wf = Math.max(m, 0.8 * wa);
    const pose = spec.pose ?? 'out';
    for (const side of [-1, 1]) {
      const k = side < 0 ? 0 : 1;
      let up = 0.15 + 0.55 * R[6 + k];
      if (pose === 'up' && side === nose && spec.nose) up = 0.45 + 0.15 * R[6 + k]; // not so high on the carrot's side
      else if (pose === 'up' || (pose === 'wave' && side === -nose)) up = 0.8 + 0.3 * R[6 + k]; // waves with the hand away from the carrot
      else if (pose === 'down') up = -(0.2 + 0.35 * R[6 + k]);
      const dir: Pt = [side * Math.cos(up), Math.sin(up)];
      const from = add(body.c, [side * 0.5 * body.r, 0.2 * body.r]);
      let L = (1.05 + 0.35 * R[8 + k]) * body.r;
      // hands stay below the eyes; on the carrot's side a hand held up, or near a long carrot, stays under it
      const lf = Math.max(2.5 * wf, 0.26 * body.r);
      const top = head.c[1] - ((pose === 'up' || spec.longNose) && side === nose && spec.nose && spec.face !== 'engrave' ? 0.3 * rh + lf + wf : 0);
      if (from[1] + dir[1] * L > top) L = (top - from[1]) / dir[1];
      const floor = 0.25 * balls[0].r; // and well off the ground
      if (from[1] + dir[1] * L < floor) L = (floor - from[1]) / dir[1];
      const tip = add(from, dir, L);
      solid.push(...band([from, tip], wa));
      for (const turn of [0.6, -0.6]) solid.push(...band([tip, add(tip, rot(dir, side * turn), lf)], wf));
      if (R[10 + k] > 0.45) {
        const at = add(from, dir, L * 0.72);
        solid.push(...band([at, add(at, rot(dir, side * 0.75), Math.max(2.5 * wf, 0.2 * body.r))], wf));
      }
      widths.push(wa, wf);
    }
  }

  // carrot nose. Engraved face: drawn on the face, pointing to one side. Otherwise cut: from inside the head out
  // past one side, never thinner than minMm at the tip. Either kind is Engraved (filled) or Marked (its outline and
  // two rings), as asked (Dalton 2026-12-23).
  let carrot: Paths | null = null;
  let noseGaps: Paths = [];
  const look: NoseLook = spec.noseLook ?? (spec.face === 'engrave' ? 'engrave' : 'mark');
  /** two rings across a carrot, each from one edge (`over` its half width out) most of the way across, past `t0` */
  const rings = (base: Pt, tip: Pt, wb: number, wt: number, t0: number, over: number): Pt[][] => {
    const L = Math.hypot(tip[0] - base[0], tip[1] - base[1]);
    const d: Pt = [(tip[0] - base[0]) / L, (tip[1] - base[1]) / L];
    const u: Pt = [-d[1], d[0]];
    return [[1, t0 + 0.3 * (1 - t0)], [-1, t0 + 0.6 * (1 - t0)]].map(([k, t]) => {
      const c = add(base, d, L * t);
      const hw = (wb / 2) * (1 - t) + (wt / 2) * t;
      return [add(c, u, over * k * hw), add(c, u, -0.3 * k * hw)];
    });
  };
  if (spec.nose && spec.face === 'engrave') {
    const base = add(head.c, [-nose * 0.06 * rh, -0.03 * rh]);
    const tip = add(head.c, [nose * 0.8 * rh, -0.13 * rh]);
    const w = 0.13 * rh;
    const L = Math.hypot(tip[0] - base[0], tip[1] - base[1]);
    const u: Pt = [-(tip[1] - base[1]) / L, (tip[0] - base[0]) / L];
    const face = paths([[add(base, u, w), tip, add(base, u, -w)], circle(w, base)]);
    if (look === 'engrave') carrot = face;
    else {
      marks.push(...union(face));
      strokes.push(...paths(rings(base, tip, 2 * w, 0, 0.3, 1)));
    }
  } else if (spec.nose) {
    // a short, fat cone with rings, so it reads as a carrot: an even rod with a round end did not (Dalton
    // 2026-12-22). The tip cannot be thinner than minMm, so the base is much wider. It starts beside the eyes.
    const base = add(head.c, [nose * 0.55 * rh, -0.06 * rh]);
    const tipX = spec.longNose ? 2.2 : 1.6;
    const tip = add(head.c, [nose * tipX * rh, -(spec.longNose ? 0.22 : 0.16) * rh]);
    const wb = Math.max(2.4 * m, 0.36 * rh);
    const L = Math.hypot(tip[0] - base[0], tip[1] - base[1]);
    const d: Pt = [(tip[0] - base[0]) / L, (tip[1] - base[1]) / L];
    const u: Pt = [-d[1], d[0]];
    const cut: Pt[][] = [[add(base, u, wb / 2), add(tip, u, m / 2), add(tip, u, -m / 2), add(base, u, -wb / 2)], circle(m / 2, tip)];
    polys.push(...cut);
    widths.push(m);
    // two rings on the part that sticks out
    const ring = rings(base, tip, wb, m, (0.95 - 0.55) / (tipX - 0.55), 1.5);
    if (look === 'engrave') {
      carrot = paths(cut); // the whole carrot filled, the rings left as thin snow lines across it
      noseGaps = ring.flatMap((r) => band(r, Math.max(0.8, 0.04 * rh)));
    } else {
      marks.push(...union(paths(cut))); // its outline on the face
      strokes.push(...paths(ring));
    }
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
    if (spec.face !== 'engrave') marks.push(...union(scarf)); // an Engraved face engraves the scarf instead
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
    const mouth = spec.mouth ?? 'smile';
    if (mouth === 'smile' && holes) {
      // one curved slot: five coal dots small enough to look right would be too small to cut
      const w = Math.max(1.2, 0.11 * rh);
      features.push({ what: 'smile', parts: [band(Array.from({ length: 9 }, (_, i) => smileAt(-2.2 + (i * (2.2 - 0.94)) / 8)), w)], tooSmall: 0.11 * rh < 1.2 });
    } else if (mouth === 'smile') {
      features.push({ what: 'smile', parts: Array.from({ length: 5 }, (_, i) => dot(smileAt(-2.3 + (i * (2.3 - 0.84)) / 4), 0.07 * rh)), tooSmall: 0.07 * rh < smallest });
    } else if (mouth === 'grin') {
      // a big open smile: flat on top, round below, its corners rounded; kept under the carrot
      const top = -0.27 * rh, hw = 0.38 * rh, dep = 0.25 * rh;
      const d = paths([Array.from({ length: 25 }, (_, i): Pt => add(head.c, [-hw * Math.cos((i * Math.PI) / 24), top - dep * Math.sin((i * Math.PI) / 24)]))]);
      const r = Math.max(0.3, 0.05 * rh) * U;
      features.push({ what: 'mouth', parts: [grow(grow(d, -r), r)], tooSmall: dep < (holes ? 2 : 1) });
    } else if (mouth === 'oh') {
      features.push({ what: 'mouth', parts: [dot(add(head.c, [0, -0.38 * rh]), 0.12 * rh)], tooSmall: 0.12 * rh < smallest });
    }
    // buttons: when they do not all fit, one fewer is tried, and so on
    const buttonsAt = (k: number): Feature => {
      const [y0, y1] = spec.balls === 3 ? [0.4, k > 3 ? -0.62 : -0.36] : [0.42, k > 3 ? -0.62 : -0.26];
      const ys = k === 1 ? [0.04] : Array.from({ length: k }, (_, i) => y0 + ((y1 - y0) * i) / (k - 1));
      const r = (k > 3 ? 0.085 : 0.1) * body.r;
      return { what: 'buttons', parts: ys.map((y) => dot(add(body.c, [0, y * body.r]), r)), tooSmall: r < smallest, fewer: k > 1 ? buttonsAt(k - 1) : undefined };
    };
    const nb = Math.max(0, Math.min(5, Math.round(spec.buttons ?? 3)));
    if (nb) features.push(buttonsAt(nb));
  }
  solid.push(...paths(polys));
  return { solid, balls, carrot, noseCut: spec.nose && spec.face !== 'engrave', noseGaps, scarf, features, widths, marks, strokes };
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
    for (const all of lay.features) {
      // each dot inside the snow with room round it, and clear of every other hole, its own kind too
      let f: Feature | undefined = all;
      let mine: Paths = taken;
      for (; f; f = f.fewer) {
        mine = taken;
        const ok = !f.tooSmall && f.parts.every((p) => {
          const fits = Math.abs(area(difference(p, inside))) < 0.001 * U * U && clear(p, mine);
          mine = union(mine, p);
          return fits;
        });
        if (ok) break;
      }
      if (!f) { left.push(all.what); continue; }
      const gone = all.parts.length - (f?.parts.length ?? 0);
      if (f !== all) left.push(`${gone === 1 ? 'one' : gone} of the ${all.what}`); // "2 of the buttons"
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
  if (lay.carrot && lay.noseCut) {
    // the cut carrot filled, a little inside the cut line and clear of the face
    const keepOff = union([...(engrave.length ? grow(engrave, 0.5 * U) : []), ...lay.noseGaps]);
    engrave = union(engrave, difference(intersection(lay.carrot, grow(shape, -0.6 * U)), keepOff));
  } else if (lay.carrot && !left.includes('eyes')) {
    // the carrot on the face, kept inside the head and clear of the eyes and smile
    const head = lay.balls[lay.balls.length - 1];
    const onFace = difference(intersection(lay.carrot, grow(paths([circle(head.r, head.c)]), -0.8 * U)), engrave.length ? grow(engrave, 0.5 * U) : []);
    engrave = union(engrave, onFace);
  } else if (lay.carrot) left.push('nose');
  const eLoops = tidy(engrave, 0.05 * U * U).loops;
  const engraveD = eLoops.length ? loopsD(eLoops, box) : '';
  const k = (v: number) => Math.round(v / 10) / 100;
  const boxIn = (p: Paths) => { const e = boxOf(p); return { x: k(e.x0 - box.x0), y: k(box.y1 - e.y1), w: k(e.x1 - e.x0), h: k(e.y1 - e.y0) }; };
  const engraveBox: Snowman['engraveBox'] = eLoops.length ? boxIn(eLoops) : null;
  // Mark lines: the bits of the carrot, scarf and hat outlines that lie on the snow, a little inside the cut line
  // and off the holes and the engraving
  const onSnow = difference(grow(shape, -0.6 * U), engrave.length ? grow(engrave, 0.5 * U) : []);
  const long = (l: Paths[number]) => l.slice(1).reduce((t, q, i) => t + Math.hypot(q.X - l[i].X, q.Y - l[i].Y), 0) >= 1.5 * U;
  const lines = clipLines([...lay.marks.map((p) => [...p, p[0]]), ...lay.strokes], onSnow).filter(long);
  return {
    d: loopsD(loops, box),
    w: Math.round((box.x1 - box.x0) / 10) / 100,
    h: Math.round((box.y1 - box.y0) / 10) / 100,
    engraveD,
    engraveBox,
    markD: lines.length ? linesD(lines, box) : '',
    markBox: lines.length ? boxIn(lines) : null,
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
    hat: pick(['top', 'beanie', 'santa', 'santa', 'none'] as const),
    arms: random() < 0.85,
    nose: random() < 0.9,
    scarf: random() < 0.6,
    chubby: Math.round(random() * 10) / 10,
    pose: pick(['out', 'out', 'wave', 'up', 'down'] as const),
    mouth: pick(['smile', 'smile', 'grin', 'oh'] as const),
    buttons: 2 + Math.floor(random() * 3),
    longNose: random() < 0.3,
    noseLook: random() < 0.5 ? 'mark' : 'engrave',
  };
}
