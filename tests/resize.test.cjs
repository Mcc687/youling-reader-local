const { test } = require('node:test');
const assert = require('node:assert/strict');
const { resizeBounds, fitBounds } = require('../src/resize.cjs');
const start = { x: -600, y: 200, width: 239, height: 169 };
const area = { x: -1000, y: 0, width: 1000, height: 800 };
const limits = { minWidth: 160, minHeight: 120 };
const resize = (edge, x, y) => resizeBounds(start, edge, x, y, area, limits);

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
