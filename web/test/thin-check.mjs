// Test-only measuring of a cut shape, on a fine grid and without clipper, so it is a second opinion on
// web/src/snowflake.ts: how many separate pieces, and whether any part is thinner than a width.
//
// Thin parts: a disc of radius r fits everywhere in a part at least 2r wide. Cells whose distance to the
// edge is >= r are disc centres; growing those back by r covers every cell of a thick enough shape. A
// cell left uncovered, deeper than `shave` inside the uncovered patch, is in a part thinner than 2r
// (the shave ignores the slivers a grid leaves along edges and in corners).

/** SVG path of straight closed loops (M x y L ... Z), mm -> list of loops of [x, y]. */
export function loopsOf(d) {
  return d.split('Z').filter((s) => s.trim()).map((s) => s.replace(/^M/, '').split('L').map((xy) => xy.trim().split(/\s+/).map(Number)));
}

/** Points where the outline turns nearly right round (a needle or hook the laser would trace as a nick).
 *  Rounded corners turn a little at a time, so a real design has none. */
export function sharpTurns(d) {
  let n = 0;
  for (const l of loopsOf(d)) {
    for (let i = 0; i < l.length; i++) {
      const a = l[(i - 1 + l.length) % l.length], b = l[i], c = l[(i + 1) % l.length];
      const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]];
      const lu = Math.hypot(...u), lv = Math.hypot(...v);
      if (lu && lv && (u[0] * v[0] + u[1] * v[1]) / (lu * lv) < -0.9) n++;
    }
  }
  return n;
}

/** Even-odd fill of the loops on a grid of `res` mm cells, centre sampling. */
function raster(loops, res, pad) {
  const xs = loops.flat().map((p) => p[0]), ys = loops.flat().map((p) => p[1]);
  const x0 = Math.min(...xs) - pad * res, y0 = Math.min(...ys) - pad * res;
  const W = Math.ceil((Math.max(...xs) - x0) / res) + pad + 1;
  const H = Math.ceil((Math.max(...ys) - y0) / res) + pad + 1;
  const m = new Uint8Array(W * H);
  const edges = [];
  for (const l of loops) for (let i = 0; i < l.length; i++) edges.push([l[i], l[(i + 1) % l.length]]);
  for (let j = 0; j < H; j++) {
    const y = y0 + (j + 0.5) * res;
    const cross = [];
    for (const [a, b] of edges) {
      if ((a[1] <= y) !== (b[1] <= y)) cross.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    cross.sort((p, q) => p - q);
    for (let k = 0; k + 1 < cross.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((cross[k] - x0) / res - 0.5));
      const i1 = Math.min(W - 1, Math.floor((cross[k + 1] - x0) / res - 0.5));
      for (let i = i0; i <= i1; i++) m[j * W + i] = 1;
    }
  }
  return { m, W, H };
}

/** Squared distance (in cells) from every cell to the nearest cell where `seed` is 1 (Felzenszwalb). */
function edt(seed, W, H) {
  const INF = 1e20;
  const f = new Float64Array(Math.max(W, H));
  const d = new Float64Array(Math.max(W, H));
  const v = new Int32Array(Math.max(W, H));
  const z = new Float64Array(Math.max(W, H) + 1);
  const out = new Float64Array(W * H);
  const line = (n) => {
    let k = 0;
    v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) ** 2 + f[v[k]]; }
  };
  for (let i = 0; i < W; i++) {
    for (let j = 0; j < H; j++) f[j] = seed[j * W + i] ? 0 : INF;
    line(H);
    for (let j = 0; j < H; j++) out[j * W + i] = d[j];
  }
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) f[i] = out[j * W + i];
    line(W);
    for (let i = 0; i < W; i++) out[j * W + i] = d[i];
  }
  return out;
}

/** Separate pieces of the filled shape (4-connected cells). */
function pieces(m, W, H) {
  const seen = new Uint8Array(W * H);
  const stack = [];
  let n = 0;
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    n++;
    seen[s] = 1; stack.push(s);
    while (stack.length) {
      const c = stack.pop();
      const i = c % W, j = (c - i) / W;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= W || b >= H) continue;
        const q = b * W + a;
        if (m[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
  }
  return n;
}

/**
 * Measure a path. Returns { pieces, thinOk, worstMm } where thinOk means no part is thinner than `minMm`
 * (less `slackMm` for the grid and for curves drawn as short straight lines).
 */
export function measure(d, minMm, { cells = 1400, slackMm = 0.42, shaveMm = 0.25 } = {}) {
  const loops = loopsOf(d);
  const xs = loops.flat().map((p) => p[0]), ys = loops.flat().map((p) => p[1]);
  const res = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / cells;
  const { m, W, H } = raster(loops, res, 4);
  const outside = new Uint8Array(W * H);
  for (let s = 0; s < m.length; s++) outside[s] = m[s] ? 0 : 1;
  const r = (0.5 * (minMm - slackMm)) / res;
  const toEdge = edt(outside, W, H);
  const centres = new Uint8Array(W * H);
  for (let s = 0; s < m.length; s++) centres[s] = m[s] && toEdge[s] >= r * r ? 1 : 0;
  const toCentre = edt(centres, W, H);
  const covered = new Uint8Array(W * H);
  for (let s = 0; s < m.length; s++) covered[s] = !m[s] || toCentre[s] <= (r + 0.75) ** 2 ? 1 : 0;
  const deep = edt(covered, W, H);
  let worst = 0;
  for (let s = 0; s < m.length; s++) if (!covered[s]) worst = Math.max(worst, deep[s]);
  const worstMm = Math.sqrt(worst) * res;
  return { pieces: pieces(m, W, H), thinOk: worstMm <= shaveMm, worstMm, res };
}
