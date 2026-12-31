import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gridWarp, warpArc } from '../src/main/core/gridWarp.ts';

const grid = (x: number) => ({ points: [{ id: 'a', x: 0, y: 0, name: '' }, { id: 'b', x, y: 0, name: '' }], lines: [{ id: 'l', name: '', points: ['a', 'b'] }] });

test('siatka: linia idzie za punktem, daleko nic się nie zmienia', () => {
  const w = gridWarp(grid(1), grid(1.1), 60);
  assert.ok(Math.abs(w(300, 150)[0] - 315) < 0.01);
  assert.deepEqual(w(300, 500), [300, 500]);
  const a = warpArc({ x: 150, y: 150, heading: 90, length: 300, radius: 0 }, w);
  assert.ok(Math.abs(a.length - 330) < 0.01 && Math.abs(a.heading - 90) < 0.01 && a.radius === 0);
});
