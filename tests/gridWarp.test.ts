import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { gridWarp, warpArc, warpTurn, type Warp } from '../src/main/core/gridWarp.ts';
import { rotateArea } from '../src/main/core/rotateArea.ts';
import { arcEnd } from '../src/shared/arcs.ts';
import type { VibeGridData } from '../src/shared/vibeGrid.ts';

const grid = (x: number) => ({ points: [{ id: 'a', x: 0, y: 0, name: '' }, { id: 'b', x, y: 0, name: '' }], lines: [{ id: 'l', name: '', points: ['a', 'b'] }] });

test('siatka: linia idzie za punktem, daleko nic się nie zmienia', () => {
  const w = gridWarp(grid(1), grid(1.1), 60);
  assert.ok(Math.abs(w(300, 150)[0] - 315) < 0.01);
  assert.deepEqual(w(300, 500), [300, 500]);
  const a = warpArc({ x: 150, y: 150, heading: 90, length: 300, radius: 0 }, w);
  assert.ok(a);
  assert.ok(Math.abs(a.length - 330) < 0.01 && Math.abs(a.heading - 90) < 0.01 && a.radius === 0);
});

/** Punkt siatki z metrów świata. */
const pt = (id: string, x: number, y: number) => ({ id, x: x / 300 - 0.5, y: y / 300 - 0.5, name: '' });
const near = (a: number, b: number, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const lines = [{ id: 'l', name: '', points: ['a', 'b', 'c'] }];
const before: VibeGridData = { points: [pt('a', 0, 100), pt('b', 100, 100), pt('c', 200, 100)], lines };
const after: VibeGridData = { points: [pt('a', 0, 100), pt('b', 100, 120), pt('c', 200, 100)], lines };

test('geometria idzie za punktem, a reszta mapy stoi', () => {
  const w = gridWarp(before, after, 40);
  near(w(100, 100)[1], 120);
  near(w(50, 100)[1], 110); // wzdłuż ulicy
  assert.ok(w(100, 110)[1] > 126); // obok ulicy
  near(w(0, 100)[1], 100); // nieruszony koniec
  assert.deepEqual(w(100, 400), [100, 400]); // daleko
  assert.deepEqual(gridWarp(before, before, 60)(73, 91), [73, 91]);
});

test('warpArc: translacja i obrót', () => {
  const arc = { x: 10, y: 20, heading: 30, length: 80, radius: -120 };
  const moved = warpArc(arc, (x, y) => [x + 5, y - 3])!;
  near(moved.x, 15);
  near(moved.heading, 30);
  near(moved.length, 80);
  near(moved.radius, -120);
  const quarter: Warp = (x, y) => [y, -x]; // 90° zgodnie z zegarem
  near(warpTurn(quarter, 7, 8), 90);
  near(warpArc(arc, quarter)!.heading, 120);
});

test('siatka: sąsiednie spliny zostają połączone, daleki obiekt stoi', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'warp-'));
  const spline = (id: number, x: number) => ['[spline]', '0', 'Splines\\a.sli', String(id), '0', '0', String(x), '0', '100', '90', '50', '0', ''];
  fs.writeFileSync(path.join(dir, 'global.cfg'), ['[map]', '0', '0', 'tile_0_0.map', ''].join('\r\n'));
  fs.writeFileSync(path.join(dir, 'tile_0_0.map'), [...spline(1, 50), ...spline(2, 100), '[object]', '0', 'x.sco', '3', '250', '280', '0', '0', ''].join('\r\n'));
  const r = await rotateArea(dir, { poly: [], angle: 0, dx: 0, dy: 0, dryRun: false }, undefined, gridWarp(before, after, 40));
  assert.ok(r.ok, String(r.error));
  assert.equal(r.splines, 2);
  assert.equal(r.objects, 0);
  const out = fs.readFileSync(path.join(dir, 'tile_0_0.map'), 'utf8').split('\r\n');
  const arcs = out.flatMap((l, i) => (l === '[spline]' ? [{ x: +out[i + 6], y: +out[i + 8], heading: +out[i + 9], length: +out[i + 10], radius: +out[i + 11] }] : []));
  // spliny mogą być podzielone: każdy kawałek zaczyna się tam, gdzie kończy poprzedni, bez załamania
  for (let i = 1; i < arcs.length; i++) {
    const end = arcEnd(arcs[i - 1]);
    near(end.x, arcs[i].x);
    near(end.y, arcs[i].y);
    near(((end.heading - arcs[i].heading + 540) % 360) - 180, 0, 0.3);
  }
  assert.ok(arcs.some((a) => Math.hypot(a.x - 100, a.y - 120) < 0.05));
  fs.rmSync(dir, { recursive: true });
});

test('poza zasięgiem nic się nie rusza, a za duże przesunięcie jest odrzucane', () => {
  const w = gridWarp(before, after, 40);
  for (const p of [[100, 161], [100, 59], [-50, 100], [250, 100]] as const) assert.deepEqual(w(p[0], p[1]), [...p]);
  const far: VibeGridData = { points: [pt('a', 0, 100), pt('b', 100, 700), pt('c', 200, 100)], lines };
  assert.throws(() => gridWarp(before, far, 60), /600 m.*900 m/);
});

test('przekrój ulicy: jezdnia i chodniki zachowują odstępy i zostają proste i połączone', () => {
  const ab = [{ id: 'l', name: '', points: ['a', 'b'] }];
  const was: VibeGridData = { points: [pt('a', 0, 100), pt('b', 200, 100)], lines: ab };
  const now: VibeGridData = { points: [pt('a', 0, 100), pt('b', 200, 130)], lines: ab };
  const arcs = [-7, 0, 7].flatMap((u) => [0, 100].map((x) => ({ x, y: 100 + u, heading: 90, length: 100, radius: 0 })));
  const w = gridWarp(was, now, 60, [...arcs, { x: 50, y: 160, heading: 90, length: 50, radius: 0 }]);
  const len = Math.hypot(200, 30);
  const offset = (x: number, y: number) => ((y - 100) * 200 - x * 30) / len;
  for (const u of [-7, 0, 7]) {
    const [first, second] = arcs.filter((a) => a.y === 100 + u).map((a) => warpArc(a, w)!);
    assert.equal(first.radius, 0);
    const end = arcEnd(first);
    near(end.x, second.x);
    near(end.y, second.y);
    near(offset(first.x, first.y), u);
    near(offset(end.x, end.y), u);
  }
  assert.deepEqual(w(100, 200), [100, 200]);
});
