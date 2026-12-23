import assert from 'node:assert/strict';
import { test } from 'node:test';
import { measure, sharpTurns } from './thin-check.mjs';

const { makeSnowman, surpriseSnowman, SNOWMAN_LIMITS } = await import('../src/snowman.ts');

// SNOW_FULL=1 runs every mix (1152 + 200 dice, several minutes); the default is a spread of them.
const FULL = !!process.env.SNOW_FULL;
const base = { sizeMm: 120, seed: 1, balls: 3, hat: 'top', arms: true, nose: true, scarf: true, face: 'holes', chubby: 0.4, hole: false, minMm: 3.2 };

/** Cuts out whole: one piece (its own count and the grid's agree), nothing thinner than minMm, no nicks. */
function assertWhole(spec) {
  const m = makeSnowman(spec);
  const what = JSON.stringify(spec);
  const g = measure(m.d, spec.minMm, { cells: Math.min(2400, Math.ceil(Math.max(m.w, m.h) / 0.12)) });
  assert.equal(m.pieces, 1, what);
  assert.equal(g.pieces, 1, what);
  assert.ok(g.thinOk, `${what} thin part ${g.worstMm.toFixed(2)} mm deep`);
  assert.equal(sharpTurns(m.d), 0, `${what} needle or hook in the outline`);
  assert.ok(m.thinMm >= spec.minMm - 0.05, `${what} thinMm ${m.thinMm}`);
  if (m.engraveD) {
    assert.ok(spec.face === 'engrave' || (spec.nose && spec.noseLook === 'engrave'), what);
    const e = m.engraveBox;
    assert.ok(e && e.x >= 0 && e.y >= 0 && e.x + e.w <= m.w + 0.01 && e.y + e.h <= m.h + 0.01, `${what} engraving outside the snowman`);
  }
  if (m.markD) {
    const b = m.markBox;
    assert.ok(b && b.x >= 0 && b.y >= 0 && b.x + b.w <= m.w + 0.01 && b.y + b.h <= m.h + 0.01, `${what} Mark lines outside the snowman`);
    assert.match(m.markD, /^(M[\d. L]+)+$/, what); // open lines
  }
  return m;
}

test('every mix of settings cuts out as one piece with no part too thin', () => {
  let n = 0;
  const poses = ['out', 'wave', 'up', 'down'], mouths = ['smile', 'grin', 'oh', 'none'];
  for (const hat of ['top', 'beanie', 'santa', 'none']) {
    for (const balls of [3, 2]) {
      for (const face of ['holes', 'engrave', 'none']) {
        for (const extras of FULL ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, n % 7]) {
          for (const [sizeMm, minMm] of FULL ? [[40, 2], [120, 3.2], [220, 6]] : [[40, 3.2], [150, 6]]) {
            for (const chubby of FULL ? [0, 1] : [(n % 3) / 2]) {
              const spec = { ...base, hat, balls, face, sizeMm, minMm, chubby, arms: !!(extras & 1), nose: !!(extras & 2), scarf: !!(extras & 4), hole: n % 2 === 0,
                pose: poses[n % 4], mouth: mouths[(n >> 2) % 4], buttons: n % 6, longNose: n % 5 < 2, noseLook: [undefined, 'mark', 'engrave'][n % 3], seed: ++n };
              const m = assertWhole(spec);
              assert.ok(m.h > sizeMm * 0.98 && m.h < sizeMm + 0.5, `${JSON.stringify(spec)} h=${m.h}`);
            }
          }
        }
      }
    }
  }
  assert.equal(n, FULL ? 4 * 2 * 3 * 8 * 3 * 2 : 4 * 2 * 3 * 2 * 2);
});

test('dice rolls all cut out whole', () => {
  let s = 11;
  const random = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < (FULL ? 200 : 12); i++) {
    assertWhole(surpriseSnowman({ ...base, sizeMm: 40 + Math.floor(random() * 300), minMm: [2, 3.2, 4.5][i % 3], face: ['holes', 'engrave', 'none'][i % 3], hole: i % 2 === 0 }, random));
  }
});

test('a normal snowman has its whole face; a tiny one leaves off what will not fit, and says so', () => {
  const big = makeSnowman(base);
  assert.deepEqual(big.left, []);
  assert.ok(big.holes >= 2 + 1 + 3, String(big.holes)); // eyes, the smile slot, three buttons
  const engraved = makeSnowman({ ...base, face: 'engrave' });
  assert.deepEqual(engraved.left, []);
  assert.equal(engraved.holes, 0);
  assert.ok(engraved.engraveD.length > 0);
  const tiny = makeSnowman({ ...base, sizeMm: 40 });
  assert.ok(tiny.left.includes('eyes'), tiny.left.join());
  assert.equal(makeSnowman({ ...base, face: 'none' }).holes, 0);
});

test('the string hole is a real hole', () => {
  const m = makeSnowman({ ...base, face: 'none', hole: true });
  assert.equal(m.holes, 1);
});

test('the same seed gives the same snowman, another seed another one', () => {
  assert.equal(makeSnowman(base).d, makeSnowman({ ...base }).d);
  assert.notEqual(makeSnowman(base).d, makeSnowman({ ...base, seed: 2 }).d);
});

test('sizes are kept inside the limits, and the path is a sane size', () => {
  assert.ok(Math.abs(makeSnowman({ ...base, sizeMm: 5 }).h - SNOWMAN_LIMITS.minSize) < 0.5);
  assert.ok(Math.abs(makeSnowman({ ...base, sizeMm: 9000 }).h - SNOWMAN_LIMITS.maxSize) < 0.5);
  const big = makeSnowman({ ...base, sizeMm: 400, hat: 'beanie', hole: true });
  assert.ok(big.points < 40000, String(big.points));
  assert.match(big.d, /^M[\d. L]+Z(M[\d. L]+Z)*$/);
});

test('the cut carrot, the scarf and the hat get Mark lines on the snow; a bare snowman has none', () => {
  const nose = makeSnowman({ ...base, hat: 'none', scarf: false, arms: false });
  assert.ok(nose.markD.length > 0, 'carrot lines');
  assert.equal(makeSnowman({ ...base, hat: 'none', scarf: false, nose: false }).markD, '');
  assert.ok(makeSnowman({ ...base, hat: 'santa', scarf: false, nose: false }).markD.length > 0, 'hat lines');
  // an Engraved face engraves the carrot and scarf instead of marking them
  assert.equal(makeSnowman({ ...base, face: 'engrave', hat: 'none' }).markD, '');
});

test('the carrot can be Marked or Engraved, on a cut nose and on an Engraved face', () => {
  const bare = { ...base, hat: 'none', scarf: false, arms: false };
  for (const face of ['holes', 'none', 'engrave']) {
    for (const longNose of [false, true]) {
      const marked = makeSnowman({ ...bare, face, longNose, noseLook: 'mark' });
      const filled = makeSnowman({ ...bare, face, longNose, noseLook: 'engrave' });
      const what = `${face} ${longNose}`;
      assert.ok(marked.markD.length > 0, `${what} marked carrot has lines`);
      assert.equal(filled.markD, '', `${what} engraved carrot has no lines`);
      assert.equal(marked.d, filled.d, `${what} same outline either way`);
      if (face !== 'engrave') {
        assert.equal(marked.engraveD, '', what);
        assert.ok(filled.engraveD.length > 0, `${what} carrot engraved`);
        // the engraved carrot reaches out past the head, toward its cut tip
        assert.ok(filled.engraveBox.w > 0.1 * filled.w, `${what} ${filled.engraveBox.w}`);
      } else {
        assert.ok(filled.engraveD.length > marked.engraveD.length, `${what} engraved face carrot`);
      }
    }
  }
  // the default follows the face
  assert.equal(makeSnowman({ ...bare }).engraveD, '');
  assert.equal(makeSnowman({ ...bare, face: 'engrave' }).markD, '');
});

test('buttons: as many as asked when they fit, one fewer at a time when they do not', () => {
  for (const buttons of [0, 1, 2, 3, 4, 5]) {
    const m = makeSnowman({ ...base, sizeMm: 300, buttons, mouth: 'oh' });
    assert.deepEqual(m.left, [], `${buttons}: ${m.left}`);
    assert.equal(m.holes, 2 + 1 + buttons, `${buttons} buttons`);
  }
  const small = makeSnowman({ ...base, buttons: 5 });
  assert.ok(small.left.some((w) => / of the buttons$/.test(w)), small.left.join());
  assert.ok(small.holes > 2 + 1 + 1, String(small.holes));
});

test('every mouth and arm pose is drawn', () => {
  const holes = (o) => makeSnowman({ ...base, buttons: 0, ...o }).holes;
  assert.equal(holes({ mouth: 'none' }), 2);
  for (const mouth of ['smile', 'grin', 'oh']) assert.equal(holes({ mouth }), 3, mouth);
  const d = new Set(['out', 'wave', 'up', 'down'].map((pose) => makeSnowman({ ...base, pose }).d));
  assert.equal(d.size, 4);
  assert.notEqual(makeSnowman({ ...base, longNose: true }).d, makeSnowman(base).d);
});
