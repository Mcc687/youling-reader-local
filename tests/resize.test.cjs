const { test } = require('node:test');
const assert = require('node:assert/strict');
const { resizeBounds, fitBounds, savedBounds, restoreBounds } = require('../src/resize.cjs');
const start = { x: -600, y: 200, width: 239, height: 169 };
const area = { x: -1000, y: 0, width: 1000, height: 800 };
const limits = { minWidth: 160, minHeight: 120 };
const resize = (edge, x, y) => resizeBounds(start, edge, x, y, area, limits);

test('normal, half-visible, and manually clipped positions survive a JSON round trip', () => {
  for (const y of [200, 715, 729, 760]) {
    const b = { ...start, y };
    const stored = JSON.parse(JSON.stringify(savedBounds(b, area, 'text')));
    assert.deepEqual(restoreBounds(stored, area, limits, 'text'), b);
    assert.equal(stored.bottomVisible, y === 200 ? undefined : area.height - y);
  }
});

test('preserves the half visible above a moved taskbar and clamps to the remaining monitor', () => {
  const saved = savedBounds({ ...start, height:136, y:732 }, area, 'text');
  const work = { x:0, y:20, width:1920, height:980 };
  assert.deepEqual(restoreBounds(saved, work, limits, 'text'), { x:0, y:932, width:239, height:136 });
  assert.equal(restoreBounds(saved, work, limits, 'panel').y, 732);
  assert.equal(restoreBounds(saved, { ...work, height:120 }, limits, 'text').y, 80);
});

test('old bounds and invalid visibility fields use the original coordinates', () => {
  for (const bottomVisible of [undefined, null, -1, 0, 200, '85']) {
    assert.deepEqual(restoreBounds({ ...start, readerLayout:'text', bottomVisible }, area, limits, 'text'), start);
  }
});

for (const edge of ['n','s','e','w','ne','nw','se','sw']) {
  test('resize ' + edge + ' keeps opposite edges anchored', () => {
    for (const sign of [-1,1]) {
      const dx = sign * 35, dy = sign * 19;
      const b = resize(edge, dx, dy);
      assert.equal(b.x, start.x + (edge.includes('w') ? dx : 0));
      assert.equal(b.y, start.y + (edge.includes('n') ? dy : 0));
      assert.equal(b.x + b.width, start.x + start.width + (edge.includes('e') ? dx : 0));
      assert.equal(b.y + b.height, start.y + start.height + (edge.includes('s') ? dy : 0));
    }
  });
}
test('stops at minimum size and monitor work area without drifting', () => {
  assert.deepEqual(resize('nw', 900, 900), { x:-521, y:249, width:160, height:120 });
  assert.deepEqual(resize('se', -900, -900), { ...start, width:160, height:120 });
  assert.deepEqual(resize('se', 900, 900), { ...start, width:600, height:600 });
  assert.deepEqual(resize('nw', -900, -900), { x:-1000, y:0, width:639, height:369 });
  assert.deepEqual(resize('nw', 0, 0), start);
});

test('text overlay can stay halfway below the bottom and be dragged back', () => {
  const half = { ...start, y: 715 };
  assert.deepEqual(fitBounds(half, area, limits, true), half);
  assert.deepEqual(fitBounds(half, area, limits, false), { ...half, y: 631 });
  assert.deepEqual(fitBounds({ ...half, y: 940 }, area, limits, true), { ...half, y: 760 });
  assert.deepEqual(fitBounds(start, area, limits, true), start);
  assert.deepEqual(resizeBounds(half, 'n', 0, 600, area, limits), { ...half, y: 760, height: 124 });
});
test('a bottom taskbar and a 136px window leave exactly 68px of text visible', () => {
  const work = { x: 0, y: 0, width: 1920, height: 1040 };
  const half = { x: 913, y: 972, width: 239, height: 136 };
  assert.deepEqual(fitBounds(half, work, limits, true), half);
  assert.equal(fitBounds(half, work, limits, false).y, 904);
  assert.equal(fitBounds({ ...half, x: -100 }, work, limits, true).x, 0);
});
