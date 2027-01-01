import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { sceneryDefs, scoMeshes } from '../src/main/core/scenery.ts';
import { buildO3d } from '../src/shared/vibeObject.ts';

test('scenery: z modelu zostaje tylko dach', async () => {
  const omsi = fs.mkdtempSync(path.join(os.tmpdir(), 'sco-'));
  const dir = path.join(omsi, 'Sceneryobjects', 'x');
  fs.mkdirSync(path.join(dir, 'model'), { recursive: true });
  const face = { tex: 'a.png', su: 1, sv: 1, ou: 0, ov: 0, rot: 0 };
  const req = { name: 'a', points: [[0, 0], [10, 0], [10, 10], [0, 10]], height: 5, walls: [face, face, face, face], roof: face };
  fs.writeFileSync(path.join(dir, 'model', 'a.o3d'), buildO3d(req as unknown as Parameters<typeof buildO3d>[0]));
  fs.writeFileSync(path.join(dir, 'a.sco'), '[mesh]\r\na.o3d\r\n');
  const [[, def]] = await sceneryDefs(omsi, ['Sceneryobjects\\x\\a.sco']);
  assert.equal(def!.top, 5);
  assert.equal(def!.runs.reduce((n, r) => n + r.tris.length / 6, 0), 2);
  assert.deepEqual(scoMeshes('[LOD]\n1\n[mesh]\nhi.o3d\n[LOD]\n0\n[mesh]\nlo.o3d\n'), ['hi.o3d']);
  fs.rmSync(omsi, { recursive: true });
});
