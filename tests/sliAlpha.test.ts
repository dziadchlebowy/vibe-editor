import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAlphaMode, parseSliProfile } from '../src/shared/sli.ts';

test('[matl_alpha] przypisuje się do poprzedniej tekstury i steruje kanałem alfa', () => {
  assert.deepEqual(parseSliProfile('[texture]\na.dds\n[texture]\nb.dds\n[matl_alpha]\n2\n').alpha, [0, 2]);
  for (const [mode, out] of [[0, [255, 255]], [1, [0, 255]], [2, [100, 200]]] as const) {
    const px = new Uint8ClampedArray([9, 9, 9, 100, 9, 9, 9, 200]);
    applyAlphaMode(px, mode);
    assert.deepEqual([px[3], px[7]], out);
  }
});

test('triangleTransform trafia dokładnie w narożniki', async () => {
  const { triangleTransform } = await import('../src/shared/sli.ts');
  const t: [[number, number], [number, number], [number, number]] = [[0, 5], [10, 5], [10, 25]];
  const q: typeof t = [[100, 100], [130, 90], [140, 160]];
  const m = triangleTransform(t, q)!;
  t.forEach(([x, y], i) => assert.ok(Math.hypot(m.a * x + m.c * y + m.e - q[i][0], m.b * x + m.d * y + m.f - q[i][1]) < 1e-9));
});

test('splineBounds obejmuje cały łuk, także poza kaflem', async () => {
  const { splineBounds } = await import('../src/shared/sli.ts');
  assert.deepEqual(splineBounds([0, 290, 10, 90, 100, 0], 0).map(Math.round), [290, 10, 390, 10]);
  const [x0, , x1, y1] = splineBounds([0, 0, 0, 0, Math.PI * 100, 100], 0); // półokrąg w prawo
  assert.ok(x0 <= 0 && x1 >= 200 && y1 >= 100);
});
