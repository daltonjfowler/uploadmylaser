import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loopsOf, measure, sharpTurns } from './thin-check.mjs';
import { LIBRARY } from '../src/library.ts';

const { holidayShapes, HOLIDAY_MIN_MM } = await import('../src/holidays.ts');
const shapes = holidayShapes();

/** The outline at the size it is added at (long side insertMm), as a path in mm. */
function atInsertSize(sh) {
  const loops = loopsOf(sh.d);
  const xs = loops.flat().map((p) => p[0]), ys = loops.flat().map((p) => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const k = sh.insertMm / Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0);
  return loops.map((l) => 'M' + l.map(([x, y]) => `${((x - x0) * k).toFixed(3)} ${((y - y0) * k).toFixed(3)}`).join('L') + 'Z').join('');
}

test('the winter holidays and faith symbols Dalton asked for are all there', () => {
  const ids = shapes.map((s) => s.id);
  for (const id of ['xmas-tree', 'wreath', 'menorah', 'dreidel', 'kinara', 'diya', 'cross', 'star-of-david', 'crescent', 'dharma-wheel', 'khanda']) assert.ok(ids.includes(id), id);
  const all = [...LIBRARY, ...shapes].map((s) => s.id);
  assert.equal(new Set(all).size, all.length, 'shape ids are unique');
  for (const s of shapes) {
    assert.ok(['Winter holidays', 'Faith symbols'].includes(s.group), s.id);
    assert.ok(s.about && s.label && s.insertMm >= 40 && s.thinU > 0, s.id);
  }
});

for (const sh of shapes) {
  test(`${sh.label} cuts out in one piece, nothing under ${HOLIDAY_MIN_MM} mm at ${sh.insertMm} mm`, () => {
    assert.equal(sh.pieces, 1);
    const d = atInsertSize(sh);
    const m = measure(d, HOLIDAY_MIN_MM, { cells: Math.ceil(sh.insertMm / 0.1) });
    assert.equal(m.pieces, 1);
    assert.ok(m.thinOk, `thin part ${m.worstMm.toFixed(2)} mm deep`);
    assert.equal(sharpTurns(sh.d), 0, 'needle or hook in the outline');
    assert.match(sh.d, /^M[\d. L]+Z(M[\d. L]+Z)*$/);
  });
}

test('the shapes the page loads (holiday-shapes.gen.ts) are these: run npm run shapes after changing holidays.ts', async () => {
  const { HOLIDAY_SHAPES } = await import('../src/holiday-shapes.gen.ts');
  assert.deepEqual(HOLIDAY_SHAPES, shapes);
});
