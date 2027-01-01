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
