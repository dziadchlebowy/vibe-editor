import fs from 'node:fs';
import path from 'node:path';
import type { SceneryDef, SceneryItem } from '../../shared/scenery.ts';
import { decodeCfg, splitLines } from './globalCfg.ts';
import { safeJoin } from './mapIndex.ts';
import { readTiles } from './tripRoute.ts';

/** Obiekty z kafli mapy (same pozycje, bez czytania plików OMSI). */
export function listScenery(mapDir: string): SceneryItem[] {
  const out: SceneryItem[] = [];
  for (const t of readTiles(mapDir) ?? []) {
    const full = path.join(mapDir, t.file);
    if (!fs.existsSync(full)) continue;
    const lines = splitLines(decodeCfg(fs.readFileSync(full)).text);
    lines.forEach((l, i) => {
      if (l.trim().toLowerCase() !== '[object]') return;
      const rel = (lines[i + 2] ?? '').trim();
      const [x, y, rot] = [4, 5, 7].map((k) => Number(lines[i + k]));
      if (rel && [x, y, rot].every(Number.isFinite)) out.push({ path: rel, x: t.x - 0.5 + x / 300, y: t.y - 0.5 + y / 300, rot });
    });
  }
  return out;
}

/** Siatki z .sco: tylko pierwszy (najdokładniejszy) poziom [LOD]. */
export function scoMeshes(text: string): string[] {
  const lines = splitLines(text);
  const out: string[] = [];
  let lods = 0;
  for (let i = 0; i < lines.length; i++) {
    const tag = lines[i].trim().toLowerCase();
    if (tag === '[lod]') lods++;
    else if (tag === '[mesh]' && lods < 2 && lines[i + 1]?.trim()) out.push(lines[i + 1].trim());
  }
  return out;
}

/** Trójkąt widoczny z góry: [x1, y1, x2, y2, x3, y3, wysokość, odcień 0–3]. */
type Tri = number[];

/** Górne powierzchnie z pliku .o3d. null = plik zaszyfrowany albo nieczytelny. */
export function o3dTop(b: Buffer): Tri[] | null {
  if (b.length < 4 || b[0] !== 0x84 || b[1] !== 0x19) return null;
  const ver = b[2];
  let o = 3, long = false;
  if (ver > 3) {
    long = (b[o] & 1) === 1;
    if (b.readUInt32LE(o + 1) !== 0xffffffff) return null; // zaszyfrowane wierzchołki
    o += 5;
  }
  const u16 = () => { const v = b.readUInt16LE(o); o += 2; return v; };
  const u32 = () => { const v = b.readUInt32LE(o); o += 4; return v; };
  const count = ver >= 3 ? u32 : u16, index = long ? u32 : u16;
  let verts = 0, nv = 0;
  const out: Tri[] = [];
  try {
    while (o < b.length) {
      const tag = b[o++];
      if (tag === 0x17) {
        nv = count();
        verts = o;
        o += nv * 32;
      } else if (tag === 0x49) {
        for (let n = count(); n > 0; n--) {
          const ids = [index(), index(), index()];
          u16(); // materiał
          if (ids.some((i) => i >= nv)) continue;
          // wierzchołek: pozycja (x, góra, z), normalna (x, góra, z), u, v
          const f = (i: number, k: number) => b.readFloatLE(verts + i * 32 + k * 4);
          const up = (f(ids[0], 4) + f(ids[1], 4) + f(ids[2], 4)) / 3;
          if (!(up > 0.3)) continue;
          const t = ids.flatMap((i) => [f(i, 0), f(i, 2)]);
          const area = (t[2] - t[0]) * (t[5] - t[1]) - (t[4] - t[0]) * (t[3] - t[1]);
          if (!(Math.abs(area) > 0.02)) continue;
          // jednakowa orientacja, żeby nakładające się trójkąty nie wycinały dziur
          if (area < 0) [t[2], t[3], t[4], t[5]] = [t[4], t[5], t[2], t[3]];
          out.push([...t, (f(ids[0], 1) + f(ids[1], 1) + f(ids[2], 1)) / 3, Math.min(3, Math.floor((up - 0.3) / 0.175))]);
        }
      } else break; // dalej materiały, kości, transformacja — niepotrzebne
    }
  } catch {
    return null;
  }
  return out;
}

async function readDef(omsiDir: string, rel: string): Promise<SceneryDef | null> {
  const sco = safeJoin(omsiDir, rel.replaceAll('\\', path.sep));
  if (!sco) return null;
  try {
    const meshes = scoMeshes(decodeCfg(await fs.promises.readFile(sco)).text);
    const tris: Tri[] = [];
    for (const m of meshes) {
      const file = safeJoin(omsiDir, path.relative(omsiDir, path.join(path.dirname(sco), 'model', ...m.split('\\'))));
      if (!file || !/\.o3d$/i.test(file)) continue;
      try {
        for (const t of o3dTop(await fs.promises.readFile(file)) ?? []) tris.push(t);
      } catch {
        // brak jednej siatki nie ukrywa reszty obiektu
      }
    }
    if (!tris.length) return null;
    tris.sort((a, b) => a[6] - b[6]);
    const runs: SceneryDef['runs'] = [];
    let radius = 0;
    for (let i = 0; i < tris.length;) {
      let j = i;
      while (j < tris.length && tris[j][7] === tris[i][7]) j++;
      const data = new Float32Array((j - i) * 6);
      for (let k = i; k < j; k++) {
        data.set(tris[k].slice(0, 6), (k - i) * 6);
        for (let v = 0; v < 6; v += 2) radius = Math.max(radius, Math.hypot(tris[k][v], tris[k][v + 1]));
      }
      runs.push({ shade: tris[i][7], tris: data });
      i = j;
    }
    return { runs, top: tris.at(-1)![6], radius };
  } catch {
    return null;
  }
}

const cache = new Map<string, Promise<SceneryDef | null>>();
/** Definicje dla podanych ścieżek; każdy plik czytany raz na sesję. */
export async function sceneryDefs(omsiDir: string, paths: string[]): Promise<[string, SceneryDef | null][]> {
  const out: [string, SceneryDef | null][] = [];
  for (const rel of paths) {
    const key = `${omsiDir}|${rel.toLowerCase()}`;
    let def = cache.get(key);
    if (!def) cache.set(key, (def = readDef(omsiDir, rel)));
    out.push([rel, await def]);
  }
  return out;
}
