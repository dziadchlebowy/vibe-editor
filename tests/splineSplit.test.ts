import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitSpline, pieceRecords, splitStations, splitTrack } from '../src/main/core/splineSplit.ts';
import { angDiff, arcEnd } from '../src/shared/arcs.ts';

const near = (a: number, b: number, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('fitSpline: gładkie wygięcie daje kilka łuków bez załamań', () => {
  const bend = (x: number, y: number): [number, number] => [x, y + (x > 0 && x < 100 ? 10 * (1 - Math.cos((2 * Math.PI * x) / 100)) : 0)];
  const pieces = fitSpline({ x: 0, y: 0, heading: 90, length: 100, radius: 0 }, bend, [0, -7, 7]);
  assert.ok(pieces.length > 2);
  for (let i = 1; i < pieces.length; i++) {
    const end = arcEnd(pieces[i - 1]);
    near(end.x, pieces[i].x, 0.05);
    near(end.y, pieces[i].y, 0.05);
    assert.ok(angDiff(end.heading, pieces[i].heading) < 0.3);
    near(pieces[i - 1].s1, pieces[i].s0);
  }
  near(pieces[0].heading, 90, 0.5);
  near(arcEnd(pieces.at(-1)!).heading, 90, 0.5);
});

test('pieceRecords: wysokość i pochylenia [spline] zostają te same', () => {
  const rec = ['[spline]', '0', 'a.sli', '5', '4', '6', '0', '10', '0', '90', '100', '0', '2', '6', '0', '0', '0', '0', '7', ''];
  const half = { x: 0, y: 0, heading: 90, length: 50, radius: 0 };
  const [a, b] = pieceRecords(rec, [{ ...half, s0: 0, s1: 50 }, { ...half, x: 50, s0: 50, s1: 100 }], ['5', '9'], { x: 0, y: 0 }, String);
  assert.deepEqual([a[3], a[4], a[5], b[3], b[4], b[5]], ['5', '4', '9', '9', '5', '6']);
  near(Number(b[7]), 10 + 1.5); // 50 m przy pochyleniu od 2% do 4%
  near(Number(a[13]), 4);
  near(Number(b[12]), 4);
  near(Number(b[18]), 57);
});

test('trasy: wpis dzielonego splinu rozpada się na kawałki, przystanek trafia na właściwy', () => {
  const entry = (n: number, id: string, len: number) => [`   ${n}:`, '[track_entry]', id, '0', '0', String(n), String(len), '0', ''];
  const ttr = ['naglowek', ...entry(0, '1', 30), ...entry(1, '5', 100), ...entry(2, '6', 30)];
  const arc = { x: 0, y: 0, heading: 90, radius: 0 };
  const split = new Map([['5', { ids: ['5', '9'], pieces: [{ ...arc, length: 40, s0: 0, s1: 40 }, { ...arc, length: 60, s0: 40, s1: 100 }], prev: '1', next: '6', mirror: false, sli: null }]]);
  const res = splitTrack(ttr, split, () => null);
  assert.deepEqual(res.lines.filter((_l, i) => res.lines[i - 1] === '[track_entry]'), ['1', '5', '9', '6']);
  assert.deepEqual(res.map.map((m) => m.first), [0, 1, 3]);
  const ttp = ['[station]', '100', '2', 'X', '0', '1', '80', '50', '10'];
  assert.ok(splitStations(ttp, res.map, res.oldLengths));
  assert.deepEqual([ttp[2], ttp[6], ttp[7]], ['3', '80.000', '10.000']);
});
