// What a design keeps of the server's drawing (web/src/keep.ts): only clean data, all or nothing under the cap.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { cleanColours, cleanKept, cleanView, packKept } = await import('../src/keep.ts');

const square = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
// What the server sends for one part (container ProcessResponse): groups is null when there are none.
const view = { box: [0, 0, 10, 10], layers: [{ kind: 'cut', part: 0, paths: [square], groups: null }], unassigned: [] };

test('cleanView: keeps what drawing needs, accepts groups null, rounds to 0.01 mm', () => {
  const v = cleanView({ ...view, layers: [{ kind: 'engrave', paths: [[[0.123456, 1], [2, 3.456789]]], groups: [4] }] }, { left: 100 });
  assert.deepEqual(v, { box: [0, 0, 10, 10], layers: [{ kind: 'engrave', paths: [[[0.12, 1], [2, 3.46]]], groups: [4] }], unassigned: [] });
  assert.ok(cleanView(view, { left: 100 }), 'groups: null from the server');
});

test('cleanView: refuses damaged data instead of breaking the page', () => {
  const max = () => ({ left: 100 });
  assert.equal(cleanView(null, max()), null);
  assert.equal(cleanView({ ...view, box: [0, 0, 10] }, max()), null);
  assert.equal(cleanView({ ...view, box: [0, 0, 10, Infinity] }, max()), null);
  assert.equal(cleanView({ ...view, layers: [{ kind: 'burn', paths: [square] }] }, max()), null);
  assert.equal(cleanView({ ...view, layers: [{ kind: 'cut', paths: [[[0, 0], [1]]] }] }, max()), null);
  assert.equal(cleanView({ ...view, layers: [{ kind: 'cut', paths: [square], groups: [1, 2] }] }, max()), null, 'one group per path');
  assert.equal(cleanView({ ...view, unassigned: 'x' }, max()), null);
  assert.equal(cleanView(view, { left: 4 }), null, 'more points than allowed');
});

test('cleanColours: keys and kinds only', () => {
  assert.deepEqual(cleanColours([{ key: 'stroke:#ff0000', kind: 'score' }, { key: 'stroke:#00a000', kind: null }]),
    [{ key: 'stroke:#ff0000', kind: 'score' }, { key: 'stroke:#00a000', kind: null }]);
  assert.equal(cleanColours([{ key: 'x', kind: 'laser' }]), null);
  assert.equal(cleanColours('x'), null);
});

test('packKept: server drawings only, all or nothing under the cap', () => {
  const parts = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const views = { 1: view, 2: { ...view, sketch: {} }, 3: { box: null, layers: [] } };
  const k = packKept(parts, (id) => views[id], (id) => (id === 1 ? [{ key: 'stroke:#000000', kind: 'cut' }] : null), 100);
  assert.deepEqual(Object.keys(k.views), ['1'], 'a grey sketch or a part with no box is not kept');
  assert.deepEqual(k.colours, { 1: [{ key: 'stroke:#000000', kind: 'cut' }] });
  assert.equal(packKept(parts, (id) => views[id], () => null, 4), null, 'over the cap: nothing, never half coloured');
  assert.equal(packKept([{ id: 2 }], (id) => views[id], () => null, 100), null, 'nothing to keep');
});

test('cleanKept: a saved design round-trips; junk is dropped', () => {
  const k = packKept([{ id: 7 }], () => view, () => [{ key: 'stroke:#000000', kind: 'cut' }], 100);
  assert.deepEqual(cleanKept(JSON.parse(JSON.stringify(k)), 100), k);
  assert.deepEqual(cleanKept({ views: { 7: { box: 'no' } }, colours: { 7: 'no' } }, 100), { views: {}, colours: {} });
  assert.deepEqual(cleanKept(undefined, 100), { views: {}, colours: {} }, 'an old .uml has none');
});
