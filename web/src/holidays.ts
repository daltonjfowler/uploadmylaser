// Winter holiday and faith shapes for the Shapes library (Dalton 2026-12-21: "all inclusive"). Each one is
// joined from simple pieces with clipper so it cuts out in ONE piece, then smoothed so no line is thinner
// than 3.2 mm (Masonite) at the size it is added at (`insertMm`, long side). Loaded with the Shapes dialog,
// since it brings clipper-lib. web/test/holidays.test.mjs checks every shape. Designs are on a ~100 unit
// grid, y down, like library.ts.

import { add, band, boxOf, circle, difference, dropHooks, ellipse, grow, intersection, loopsD, paths, polygon, rect, rot, simplify, smooth, tidy, U, union } from './clip.ts';
import type { Paths, Pt } from './clip.ts';
import type { PathShape } from './library.ts';

/** The thinnest line the shapes keep at their insert size, mm (Masonite, the thickest seeded material). */
export const HOLIDAY_MIN_MM = 3.2;

const f = (v: number) => Math.round(v * 100) / 100;
const ln = (...pts: Pt[]) => `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join(' L')}`;
const ring = (c: Pt, r: number) => `M${f(c[0] - r)} ${f(c[1])} A${r} ${r} 0 1 0 ${f(c[0] + r)} ${f(c[1])} A${r} ${r} 0 1 0 ${f(c[0] - r)} ${f(c[1])} Z`;
const closedLoops = (p: Paths) => loopsD(p);

function star(n: number, ro: number, ri: number, at: Pt, turn = Math.PI): Pt[] {
  return Array.from({ length: n * 2 }, (_, i) => add(at, rot([0, i % 2 ? ri : ro], turn + (i * Math.PI) / n)));
}

/** Points along a circle arc (angles in radians, y down: positive angles turn clockwise on screen). */
function arc(c: Pt, rx: number, ry: number, a0: number, a1: number, n = 24): Pt[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [c[0] + rx * Math.cos(a), c[1] + ry * Math.sin(a)] as Pt;
  });
}

/** A smooth curve through the points (Catmull-Rom), as many short straight steps. */
function curve(pts: Pt[], steps = 8): Pt[] {
  const at = (i: number) => pts[Math.min(Math.max(i, 0), pts.length - 1)];
  const out: Pt[] = [pts[0]];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 1; k <= steps; k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t;
      const c = (a: number, b: number, cc: number, d: number) => 0.5 * (2 * b + (-a + cc) * t + (2 * a - 5 * b + 4 * cc - d) * t2 + (-a + 3 * b - 3 * cc + d) * t3);
      out.push([c(p0[0], p1[0], p2[0], p3[0]), c(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  return out;
}

/** A smooth line through the points getting thinner from w0 to w1, round everywhere. */
function taper(pts: Pt[], w0: number, w1: number): Paths {
  const c = curve(pts);
  const out: Paths = [];
  for (let i = 0; i + 1 < c.length; i++) out.push(...band([c[i], c[i + 1]], w0 + ((w1 - w0) * i) / Math.max(1, c.length - 2)));
  return union(out);
}

/** A pointed petal or leaf from a to b, `w` wide in the middle (where two circles overlap). */
function lens(a: Pt, b: Pt, w: number): Paths {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const h = w / 2;
  const R = (L * L / 4 + h * h) / (2 * h);
  const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const nrm: Pt = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
  return intersection(paths([circle(R, add(mid, nrm, R - h))]), paths([circle(R, add(mid, nrm, -(R - h)))]));
}

interface Made { solid: Paths; detail?: string; engrave?: Paths; cut?: Paths }

/** Join, round off to the thinnest safe line at the insert size, and write the outline. */
function finish(id: string, label: string, group: string, about: string, insertMm: number, make: () => Made): PathShape {
  const m = make();
  let shape = union(m.solid);
  const b = boxOf(shape);
  const minU = (HOLIDAY_MIN_MM * Math.max(b.x1 - b.x0, b.y1 - b.y0)) / U / insertMm;
  shape = smooth(shape, 0.3 * U, 0.45 * minU * U);
  if (m.cut) shape = difference(shape, m.cut);
  const t = tidy(shape, ((Math.PI * insertMm ** 2) / 1e4) * U * U); // holes under about 2 mm across at the insert size are filled
  const e = m.engrave ? tidy(intersection(m.engrave, grow(shape, -0.8 * U)), 0.05 * U * U).loops : [];
  const thin = (loops: Paths) => loops.map((l) => dropHooks(simplify(l, 0.03 * U))); // about 0.02 mm: no laser can tell
  return {
    id, label, group, about, closed: true, insertMm, thinU: minU, pieces: t.pieces,
    d: loopsD(thin(t.loops)),
    ...(m.detail ? { detail: m.detail } : {}),
    ...(e.length ? { engrave: loopsD(thin(e)) } : {}),
  };
}

const W = 'Winter holidays';
const F = 'Faith symbols';

/** Flame on a candle: a round bottom sitting into the candle top, and a point. */
function flame(x: number, top: number, r: number, tall: number): Pt[][] {
  const cy = top - r + 1.2;
  return [circle(r, [x, cy]), [[x - r * 0.86, cy - r * 0.5], [x + r * 0.86, cy - r * 0.5], [x, cy - tall]]];
}

function tree(): Made {
  return {
    solid: paths([
      [[50, 12], [31, 40], [69, 40]], [[50, 28], [21, 62], [79, 62]], [[50, 44], [11, 86], [89, 86]],
      rect(43, 84, 57, 98), star(5, 12, 5.5, [50, 11]),
    ]),
    detail: ['M38 32 Q50 37 62 31 M33 50 Q50 58 67 49 M28 70 Q50 80 72 68',
      ring([42, 46], 2.2), ring([60, 60], 2.2), ring([38, 78], 2.2), ring([62, 80], 2.2), ring([50, 66], 2.2)].join(' '),
  };
}

function wreath(): Made {
  const c: Pt = [50, 44];
  const outer = Array.from({ length: 14 }, (_, i) => circle(7, add(c, rot([0, 35], (i * 2 * Math.PI) / 14))));
  const inner = Array.from({ length: 10 }, (_, i) => circle(4.5, add(c, rot([0, 22], ((i + 0.5) * 2 * Math.PI) / 10))));
  const leaves = difference(union(paths([circle(36, c), ...outer])), paths([circle(21, c)]));
  const bow = paths([ellipse(11, 7, [39, 81], -0.35), ellipse(11, 7, [61, 81], 0.35), circle(5, [50, 81])]);
  const tails = [...taper([[47, 83], [41, 97]], 7, 6), ...taper([[53, 83], [59, 97]], 7, 6)];
  const berries = (p: Pt) => [ring(add(p, [-2.4, 0]), 2), ring(add(p, [2.4, 0]), 2), ring(add(p, [0, -3.6]), 2)].join(' ');
  return {
    solid: [...leaves, ...paths(inner), ...bow, ...tails],
    detail: [closedLoops(paths([ellipse(6.5, 3.4, [38.5, 81], -0.35), ellipse(6.5, 3.4, [61.5, 81], 0.35)])), ring([50, 81], 5),
      berries([28, 27]), berries([72, 27]), berries([21.5, 48]), berries([78.5, 48])].join(' '),
  };
}

function ornament(): Made {
  return {
    solid: paths([circle(32, [50, 62]), rect(41, 24, 59, 33), circle(9.5, [50, 17])]),
    cut: paths([circle(3.5, [50, 16])]),
    detail: 'M24 48 Q50 42 76 48 M24 72 Q50 78 76 72 M25 60 L31 54 L37 60 L43 54 L50 60 L57 54 L63 60 L69 54 L75 60 M45 25 V32 M50 25 V32 M55 25 V32',
  };
}

function candyCane(): Made {
  const line: Pt[] = [[60, 96], [60, 34], ...arc([45, 34], 15, 15, 0, -Math.PI, 20).slice(1), [30, 42]];
  const stripes: string[] = [];
  for (let y = 46; y <= 90; y += 10) stripes.push(ln([54.6, y + 2.7], [65.4, y - 2.7]));
  for (const a of [-0.35, -1.05, -1.75, -2.45]) {
    stripes.push(ln(add([45, 34], [9.6 * Math.cos(a), 9.6 * Math.sin(a)]), add([45, 34], [20.4 * Math.cos(a - 0.3), 20.4 * Math.sin(a - 0.3)])));
  }
  return { solid: band(line, 12), detail: stripes.join(' ') };
}

function gift(): Made {
  const bow = union(paths([ellipse(12, 8, [38, 24], 0.5), ellipse(12, 8, [62, 24], -0.5), circle(5.5, [50, 30])]));
  // the bow is part of the cut outline, so it hides the lid's top edge: draw that edge as Mark where the bow
  // covers it (stopping at the knot, which sits in front), and the knot round, so the bow reads as a bow
  const under = boxOf(intersection(bow, paths([rect(0, 31.9, 100, 32.1)])));
  const x0 = under.x0 / U, x1 = under.x1 / U;
  return {
    solid: [...paths([rect(16, 42, 84, 94), rect(12, 32, 88, 44)]), ...bow],
    detail: [`M${f(x0)} 32 H44.5 M55.5 32 H${f(x1)} M16 44 H84 M45 32.3 V94 M55 32.3 V94`, ring([50, 30], 5.5),
      closedLoops(paths([ellipse(7, 3.5, [37, 23.5], 0.5), ellipse(7, 3.5, [63, 23.5], -0.5)]))].join(' '),
  };
}

function mitten(): Made {
  return {
    solid: paths([circle(22, [54, 34]), rect(32, 34, 76, 78), ellipse(8.5, 15, [27, 54], -0.5), rect(28, 76, 80, 96)]),
    detail: 'M32 78 H76 M36 82 V92 M44 82 V92 M52 82 V92 M60 82 V92 M68 82 V92',
  };
}

function gingerbread(): Made {
  // head, a real neck, then shoulders: the body starts below the chin so the neck pinches in
  return {
    solid: [...paths([circle(14, [50, 16]), rect(43, 26, 57, 38)]), ...band([[50, 47], [50, 62]], 32),
      ...band([[44, 42], [18, 52]], 13), ...band([[56, 42], [82, 52]], 13),
      ...band([[43, 66], [33, 92]], 14), ...band([[57, 66], [67, 92]], 14)],
    detail: [ring([45, 13], 2), ring([55, 13], 2), 'M44 20 Q50 25 56 20', ring([50, 44], 2.2), ring([50, 53], 2.2), ring([50, 62], 2.2),
      'M25 45 Q21 51 27 57 M75 45 Q79 51 73 57 M29 84 Q35 81 41 86 M71 84 Q65 81 59 86'].join(' '),
  };
}

function menorah(): Made {
  const polys: Pt[][] = [];
  const solid: Paths = [];
  for (let i = 0; i < 9; i++) {
    const x = 10 + 10 * i;
    const sham = i === 4; // the helper candle stands higher
    const cup = sham ? 38 : 50;
    polys.push(rect(x - 4, cup, x + 4, cup + 5), rect(x - 2.7, cup - 14, x + 2.7, cup), ...flame(x, cup - 14, 3.2, 12));
    if (!sham) {
      const k = Math.abs(i - 4);
      solid.push(...band(arc([50, 55], 10 * k, 6 * k, 0, Math.PI, 24 + 6 * k), 3.8));
    }
  }
  polys.push(rect(47, 42, 53, 90), [[36, 88], [64, 88], [72, 98], [28, 98]]);
  return { solid: [...solid, ...paths(polys)], detail: 'M38 93 H62' };
}

function dreidel(): Made {
  return {
    solid: paths([rect(45, 3, 55, 22), rect(22, 20, 78, 66), [[22, 64], [78, 64], [50, 97]]]),
    // shin, ש, one of the four Hebrew letters on a dreidel
    detail: 'M24 65 H76 M36 30 Q36 52 44 56 Q57 60 62 50 L64 30 M49.5 31 Q50.5 44 48 55 M33 30 H39 M46.5 31 H52.5 M61 30 H67',
  };
}

function kinara(): Made {
  const polys: Pt[][] = [];
  const tops = [40, 36, 32, 26, 32, 36, 40];
  tops.forEach((top, i) => {
    const x = 14 + 12 * i;
    polys.push(rect(x - 3.5, top, x + 3.5, 62), ...flame(x, top, 3.6, 13));
  });
  polys.push(rect(6, 60, 94, 70), [[20, 70], [80, 70], [86, 84], [14, 84]]);
  return { solid: paths(polys), detail: 'M10 65 H90 M22 77 H78' };
}

function diya(): Made {
  const bowl = intersection(paths([ellipse(34, 24, [46, 56])]), paths([rect(0, 56, 100, 100)]));
  return {
    solid: [...bowl, ...paths([ellipse(36, 6, [46, 56]), [[70, 50], [95, 46], [78, 63]], rect(34, 76, 58, 86), circle(6.5, [90, 42]), [[84.4, 39], [95.6, 39], [90, 16]]])],
    detail: 'M18 66 Q23 72 28 66 Q33 72 38 66 Q43 72 48 66 Q53 72 58 66 Q63 72 68 66 M90 44 Q86 37 90 28 Q94 37 90 44',
  };
}

function lantern(): Made {
  return {
    solid: [...paths([ellipse(32, 25, [50, 52]), rect(34, 23, 66, 31), rect(34, 73, 66, 81), circle(7.5, [50, 10]), [[45, 88], [55, 88], [58, 99], [42, 99]]]),
      ...band([[50, 14], [50, 24]], 5), ...band([[50, 80], [50, 89]], 5)],
    cut: paths([circle(2.8, [50, 9.5])]),
    detail: 'M50 31 V73 M40 31.5 Q30 52 40 72.5 M60 31.5 Q70 52 60 72.5 M30 34 Q16 52 30 70 M70 34 Q84 52 70 70 M47 91 V97 M50 91 V97 M53 91 V97',
  };
}

function sun(): Made {
  const rays = Array.from({ length: 12 }, (_, i) => {
    const a = (i * Math.PI) / 6;
    const tip = i % 2 ? 40 : 48;
    return [rot([-6, 18], a), rot([6, 18], a), rot([0, tip], a)].map((p) => add([50, 50], p));
  });
  return {
    solid: paths([circle(22, [50, 50]), ...rays]),
    detail: [ring([43, 45], 2), ring([57, 45], 2), 'M42 55 Q50 62 58 55'].join(' '),
  };
}

function cross(): Made {
  const solid = union(paths([rect(41, 0, 59, 100), rect(17, 24, 83, 42)]));
  return { solid, detail: closedLoops(grow(solid, -5 * U)) };
}

function starOfDavid(): Made {
  return {
    solid: paths([polygon(3, 50, 0, [50, 50]), polygon(3, 50, Math.PI, [50, 50])]),
    detail: closedLoops(paths([polygon(3, 34, 0, [50, 50])])) + ' ' + closedLoops(paths([polygon(3, 34, Math.PI, [50, 50])])),
  };
}

function crescent(): Made {
  // the star sits in the crescent's curve and one point reaches into its thick back
  const moon = difference(paths([circle(42, [44, 50])]), paths([circle(36, [58, 44])]));
  const back: Pt = [-0.919, 0.394];
  const toward = rot(back, 0.55); // between the thick back and the top horn
  const at = add([58, 44], toward, 25);
  return { solid: [...moon, ...paths([star(5, 15, 6.4, at, Math.atan2(-toward[0], toward[1]))])] };
}

function dharmaWheel(): Made {
  // eight spokes, wider at the hub, and short points past the rim (☸); no knobs on rods, or it reads as a ship's wheel
  const c: Pt = [50, 50];
  const solid: Paths = [...difference(paths([circle(37, c)]), paths([circle(29, c)])), ...paths([circle(11, c)])];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    solid.push(...paths([[rot([-4.2, 8], a), rot([4.2, 8], a), rot([2.6, 31], a), rot([-2.6, 31], a)].map((p) => add(c, p))]));
    solid.push(...paths([[rot([-6, 35], a), rot([6, 35], a), rot([0, 47], a)].map((p) => add(c, p))]));
  }
  return { solid, cut: paths([circle(4, c)]), detail: `${ring(c, 7.5)} ${ring(c, 33)}` };
}

function lotus(): Made {
  const base: Pt = [50, 84];
  const petals: [number, number, number][] = [[1.25, 36, 14], [0.85, 48, 18], [0.42, 58, 20], [0, 64, 22]];
  const solid: Paths = [...paths([ellipse(30, 6, [50, 86])])];
  const veins: string[] = [];
  for (const [a, L, w] of petals) {
    for (const s of a ? [-1, 1] : [1]) {
      const dir = rot([0, -1], s * a);
      const petal = lens(base, add(base, dir, L), w);
      solid.push(...petal);
      if (a < 1) veins.push(closedLoops(grow(petal, -2.2 * U)));
    }
  }
  return { solid, detail: veins.join(' ') };
}

function khanda(): Made {
  const c: Pt = [50, 47];
  const solid: Paths = [...difference(paths([circle(24, c)]), paths([circle(18, c)]))];
  // the double-edged khanda in the middle, its pommel where the kirpans' handles cross
  solid.push(...paths([[[50, 2], [56, 16], [56, 60], [44, 60], [44, 16]], rect(37, 60, 63, 65), rect(46.5, 64, 53.5, 77), circle(4.2, [50, 79])]));
  // two curved kirpans: blades up round the sides, flaring out at the top; handles crossing below
  for (const s of [1, -1]) {
    const mx = (p: Pt): Pt => [50 + s * (p[0] - 50), p[1]];
    solid.push(...taper(([[37, 77], [27, 70], [20, 59], [18, 46], [19, 34], [16, 22], [10, 13]] as Pt[]).map(mx), 9, 5.5));
    solid.push(...band([mx([33, 82]), mx([41, 72])], 4.6)); // guard
    solid.push(...band([mx([37, 77]), mx([53, 85])], 5.5), ...paths([circle(3.4, mx([54, 85.5]))])); // short handle, just past the crossing
  }
  return { solid, detail: 'M50 10 V58' };
}

function nineStar(): Made {
  const solid = paths([star(9, 50, 34, [50, 50])]);
  return { solid, detail: closedLoops(grow(union(solid), -6 * U)) };
}

function yinYang(): Made {
  const c: Pt = [50, 50];
  const half = intersection(paths([circle(48, c)]), paths([rect(50, 0, 100, 100)]));
  const dark = difference(union([...half, ...paths([circle(24, [50, 74])])]), paths([circle(24, [50, 26]), circle(7, [50, 74])]));
  return { solid: paths([circle(48, c)]), engrave: union([...dark, ...paths([circle(7, [50, 26])])]) };
}

let made: PathShape[] | null = null;

/** Every holiday and faith shape (built once). */
export function holidayShapes(): PathShape[] {
  return (made ??= [
    finish('xmas-tree', 'Christmas tree', W, 'Christmas', 80, tree),
    finish('wreath', 'Wreath', W, 'Christmas and winter', 80, wreath),
    finish('ornament', 'Ornament', W, 'Christmas: hang it with a string', 60, ornament),
    finish('candy-cane', 'Candy cane', W, 'Christmas', 80, candyCane),
    finish('gift', 'Gift', W, 'Any celebration', 60, gift),
    finish('mitten', 'Mitten', W, 'Winter', 60, mitten),
    finish('gingerbread', 'Gingerbread', W, 'Winter baking', 70, gingerbread),
    finish('menorah', 'Menorah', W, 'Hanukkah, the Jewish Festival of Lights: eight candles and the helper candle in the middle', 100, menorah),
    finish('dreidel', 'Dreidel', W, 'Hanukkah spinning top, with the Hebrew letter shin', 70, dreidel),
    finish('kinara', 'Kinara', W, 'Kwanzaa: seven candles for the seven principles', 100, kinara),
    finish('diya', 'Diya lamp', W, 'Diwali, the Festival of Lights (Hindu, Sikh and Jain)', 70, diya),
    finish('lantern', 'Lantern', W, 'Lunar New Year', 70, lantern),
    finish('sun', 'Sun', W, 'Winter solstice, the shortest day of the year', 60, sun),
    finish('cross', 'Cross', F, 'Christianity', 60, cross),
    finish('star-of-david', 'Star of David', F, 'Judaism', 60, starOfDavid),
    finish('crescent', 'Crescent and star', F, 'Islam: Ramadan and Eid', 60, crescent),
    finish('dharma-wheel', 'Dharma wheel', F, 'Buddhism', 70, dharmaWheel),
    finish('lotus', 'Lotus', F, 'Buddhism and Hinduism', 70, lotus),
    finish('khanda', 'Khanda', F, 'Sikhism', 80, khanda),
    finish('nine-star', 'Nine-pointed star', F, 'Bahá’í Faith', 60, nineStar),
    finish('yin-yang', 'Yin and yang', F, 'Taoism', 60, yinYang),
  ]);
}
