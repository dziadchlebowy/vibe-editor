import fs from 'node:fs';
import path from 'node:path';
import { decodeCfg, splitLines } from './globalCfg.ts';

/** x, y: lewy dolny róg w jednostkach kafli (jak na mapie); w, h: rozmiar w kaflach. */
export interface Underlay { file: string; x: number; y: number; w: number; h: number; kind: 'aerial' | 'bg' }

const TILE = /^tile_(-?\d+)_(-?\d+)(?!.*\.(?:LM|roadmap)\.)(?:\..*)?\.(?:jpe?g|png|bmp)$/i;

export function listUnderlays(omsiDir: string, mapDir: string, extraDir = ''): Underlay[] {
  const out: Underlay[] = [];
  // ogólne tło edytora: włączone, plik, szerokość, wysokość (m), przesunięcie x, y
  const cfg = fs.existsSync(mapDir) ? fs.readdirSync(mapDir).find((f) => f.toLowerCase() === 'global.cfg') : undefined;
  if (cfg) {
    const l = splitLines(decodeCfg(fs.readFileSync(path.join(mapDir, cfg))).text);
    const i = l.findIndex((s) => s.trim().toLowerCase() === '[backgroundimage]');
    const name = (l[i + 2] ?? '').trim();
    const [w, h, x, y] = [3, 4, 5, 6].map((k) => Number(l[i + k]) / 300);
    if (i >= 0 && name && l[i + 1].trim() !== '0') {
      const file = path.resolve(mapDir, name);
      if (fs.existsSync(file) && w > 0 && h > 0) out.push({ file, x: x - 0.5, y: y - 0.5, w, h, kind: 'bg' });
    }
  }
  // zdjęcia kafli; późniejszy folder na liście wygrywa
  const base = path.basename(mapDir);
  const dirs = [path.join(mapDir, 'texture', 'map'), mapDir, path.join(mapDir, 'aerials'),
    path.join(path.dirname(mapDir), 'aerials', base), ...(omsiDir ? [path.join(omsiDir, 'maps', 'aerials', base)] : []), ...(extraDir ? [extraDir] : [])];
  const tiles = new Map<string, Underlay>();
  for (const d of dirs) {
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) {
      const m = TILE.exec(f);
      if (m) tiles.set(`${m[1]},${m[2]}`, { file: path.join(d, f), x: Number(m[1]) - 0.5, y: Number(m[2]) - 0.5, w: 1, h: 1, kind: 'aerial' });
    }
  }
  return [...out, ...tiles.values()];
}
