// The panel of the machine cut out of the picture (no browser): node --test tests/frontend. Cases of the JulOS 0.37 test (desktop-taskbar.test.mjs) and the fit with a strip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTb, vmSize, stripRect, workRect, displayOffset } from '../../../src/Remote/Pages/Sessions/taskbar-geom.js';
import { fitPicture } from '../../../src/Remote/Pages/Sessions/fit.js';

const VM = { w: 1500, h: 940 };
const SIDES = [{ side: 'bottom', p: 40 }, { side: 'top', p: 40 }, { side: 'left', p: 48 }, { side: 'right', p: 48 }];

test('strip and work area cover the picture without a gap or an overlap; the machine is asked for the window plus the strip', () => {
  for (const tb of SIDES) {
    const s = stripRect(VM, tb), w = workRect(VM, tb);
    const horiz = tb.side === 'bottom' || tb.side === 'top';
    assert.equal(s.w * s.h + w.w * w.h, VM.w * VM.h, tb.side);
    assert.equal(horiz ? s.h : s.w, tb.p);
    assert.deepEqual(vmSize({ w: w.w, h: w.h }, tb), VM);
  }
  assert.deepEqual(vmSize({ w: 800, h: 600 }, null), { w: 800, h: 600 });
  assert.deepEqual(displayOffset(VM, { side: 'top', p: 40 }), { x: 0, y: -40 });
  assert.deepEqual(displayOffset(VM, { side: 'left', p: 48 }), { x: -48, y: 0 });
  assert.deepEqual(displayOffset(VM, { side: 'bottom', p: 40 }), { x: 0, y: 0 });
});
test('a stored or delivered strip is checked', () => {
  assert.deepEqual(normalizeTb({ side: 'left', p: 47.6 }), { side: 'left', p: 48 });
  assert.equal(normalizeTb({ side: 'middle', p: 40 }), null); assert.equal(normalizeTb({ side: 'top', p: 7 }), null);
  assert.equal(normalizeTb({ side: 'top', p: 401 }), null); assert.equal(normalizeTb(null), null); assert.equal(normalizeTb({ side: 'top', p: 'x' }), null);
});
test('fit with a cut panel: the scale fits the work area, the picture moves so the strip is outside the stage', () => {
  // a 1500 x 940 machine with a 40 px panel at the bottom on a stage of 1500 x 900: 1:1, nothing moved, the panel falls below the stage
  assert.deepEqual(fitPicture({ stage: { w: 1500, h: 900 }, pic: VM, dpr: 1, tb: { side: 'bottom', p: 40 } }), { scale: 1, x: 0, y: 0 });
  // at the top: the picture moves up by the strip
  assert.deepEqual(fitPicture({ stage: { w: 1500, h: 900 }, pic: VM, dpr: 1, tb: { side: 'top', p: 40 } }), { scale: 1, x: 0, y: -40 });
  // at the left, scaled: the work area is 1452 wide on a stage of 726
  const f = fitPicture({ stage: { w: 726, h: 470 }, pic: VM, dpr: 1, tb: { side: 'left', p: 48 } });
  assert.equal(f.scale, 0.5); assert.equal(f.x, -24); assert.equal(f.y, 0);
  // a fixed resolution never cuts
  assert.equal(fitPicture({ stage: { w: 1500, h: 940 }, pic: VM, fixed: true, tb: { side: 'top', p: 40 } }).y, 0);
});
