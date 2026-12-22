import assert from 'node:assert/strict';
import { test } from 'node:test';
import { measure, sharpTurns } from './thin-check.mjs';

const { makeSnowflake, safeMinMm, surpriseSpec, SNOW_LIMITS } = await import('../src/snowflake.ts');

// SNOW_FULL=1 runs every mix (720 + 200 dice, a few minutes); the default is a spread of them.
const FULL = !!process.env.SNOW_FULL;
const base = { sizeMm: 100, seed: 1, branches: 2, length: 0.5, chunky: 0.3, tips: 'round', center: 'hex', hole: false, minMm: 3 };

/** Cuts out whole: one piece (its own count and the grid's agree) and nothing thinner than minMm. */
function assertWhole(spec) {
  const f = makeSnowflake(spec);
  const what = JSON.stringify(spec);
  const m = measure(f.d, spec.minMm, { cells: Math.min(2400, Math.ceil(f.h / 0.12)) }); // squares 0.12 mm or finer
  assert.equal(f.pieces, 1, what);
  assert.equal(m.pieces, 1, what);
  assert.ok(m.thinOk, `${what} thin part ${m.worstMm.toFixed(2)} mm deep`);
  assert.equal(sharpTurns(f.d), 0, `${what} needle or hook in the outline`);
  return f;
}

test('the thinnest line comes from the material: 2 mm or its thickness', () => {
  assert.equal(safeMinMm(3), 3);
  assert.equal(safeMinMm(0.5), 2);
  assert.equal(safeMinMm(6), 6);
  assert.equal(safeMinMm(undefined), 3);
});

test('the grid check finds thin parts and separate pieces', () => {
  const rect = (x, y, w, h) => `M${x} ${y}L${x + w} ${y}L${x + w} ${y + h}L${x} ${y + h}Z`;
  assert.equal(measure(rect(0, 0, 50, 1), 2).thinOk, false);
  assert.equal(measure(rect(0, 0, 50, 3), 2).thinOk, true);
  assert.equal(measure(rect(0, 0, 20, 20) + rect(20, 9.5, 20, 1), 3).thinOk, false); // a thin spike
  assert.equal(measure(rect(0, 0, 10, 10) + rect(20, 0, 10, 10), 2).pieces, 2);
});

test('every mix of settings cuts out as one piece with no part too thin', () => {
  let n = 0;
  for (const tips of ['round', 'plate', 'arrow', 'fork']) {
    for (const center of ['hex', 'star', 'ring']) {
      for (const branches of FULL ? [0, 1, 2, 3, 4] : [0, 2, 4]) {
        for (const [sizeMm, minMm] of FULL ? [[40, 2], [120, 3], [150, 6]] : [[40, 2], [150, 6]]) {
          for (const length of [0, 1]) {
            for (const chunky of FULL ? [0, 1] : [1 - length]) {
              const hole = n % 2 === 0;
              const spec = { ...base, tips, center, branches, sizeMm, minMm, length, chunky, hole, arms: [6, 8, 12][n % 3], angle: [60, 35, 80, 45][n % 4], twigs: (n % 5) / 4, seed: ++n };
              const f = assertWhole(spec);
              const what = JSON.stringify(spec);
              assert.ok(f.lineMm >= minMm, what);
              assert.ok(f.h > sizeMm * 0.98 && f.h < sizeMm + 0.5, `${what} h=${f.h}`); // rounded points lose a hair
              assert.ok(f.w <= f.h + 0.5 && f.w > sizeMm * 0.8, `${what} w=${f.w}`);
            }
          }
        }
      }
    }
  }
  assert.equal(n, FULL ? 4 * 3 * 5 * 3 * 2 * 2 : 4 * 3 * 3 * 2 * 2);
});

test('dice rolls all cut out whole', () => {
  let s = 7;
  const random = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < (FULL ? 200 : 40); i++) {
    assertWhole(surpriseSpec({ ...base, sizeMm: 50 + Math.floor(random() * 200), minMm: [2, 3, 4.5][i % 3], hole: i % 2 === 0 }, random));
  }
});

test('the same seed gives the same snowflake, another seed another one', () => {
  assert.equal(makeSnowflake(base).d, makeSnowflake({ ...base }).d);
  assert.notEqual(makeSnowflake(base).d, makeSnowflake({ ...base, seed: 2 }).d);
});

test('the string hole is a real hole, and the ring centre has its hole', () => {
  assert.equal(makeSnowflake({ ...base, hole: false }).holes, 0);
  assert.equal(makeSnowflake({ ...base, hole: true }).holes, 1);
  assert.ok(makeSnowflake({ ...base, center: 'ring', branches: 0 }).holes >= 1);
});

test('sizes are kept inside the limits, and the path is a sane size', () => {
  assert.ok(Math.abs(makeSnowflake({ ...base, sizeMm: 5 }).h - SNOW_LIMITS.minSize) < 0.5);
  assert.ok(Math.abs(makeSnowflake({ ...base, sizeMm: 9000 }).h - SNOW_LIMITS.maxSize) < 0.5);
  const big = makeSnowflake({ ...base, sizeMm: 400, branches: 4, length: 1, center: 'star', tips: 'plate', hole: true });
  assert.ok(big.points < 40000, String(big.points));
  assert.match(big.d, /^M[\d. L]+Z(M[\d. L]+Z)*$/);
});

test('8 and 12 arms, branch angle and twigs change the snowflake; odd values fall back to sensible ones', () => {
  const six = makeSnowflake(base).d;
  assert.notEqual(makeSnowflake({ ...base, arms: 8 }).d, six);
  assert.notEqual(makeSnowflake({ ...base, arms: 12 }).d, six);
  assert.equal(makeSnowflake({ ...base, arms: 7 }).d, six); // not a choice: 6
  assert.equal(makeSnowflake({ ...base, angle: 60, twigs: 0.65 }).d, six); // the defaults
  assert.notEqual(makeSnowflake({ ...base, angle: 45 }).d, six);
  assert.equal(makeSnowflake({ ...base, angle: 10 }).d, makeSnowflake({ ...base, angle: 35 }).d);
  assert.notEqual(makeSnowflake({ ...base, branches: 3, length: 1, twigs: 0 }).d, makeSnowflake({ ...base, branches: 3, length: 1, twigs: 1 }).d);
});
