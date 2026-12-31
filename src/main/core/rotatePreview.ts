import fs from 'node:fs';
import path from 'node:path';
import { decodeCfg, splitLines } from './globalCfg.ts';
import { readTiles } from './tripRoute.ts';

type P = [number, number];
export interface RotatePreview { lines: P[][]; points: P[] }

/** Osie splinów i pozycje obiektów z obszaru (jednostki kafli), do podglądu obrotu. */
export function rotatePreview(mapDir: string, poly: P[]): RotatePreview {
  const out: RotatePreview = { lines: [], points: [] };
  const inside = ([x, y]: P) => poly.reduce((odd, a, i) => {
    const b = poly[(i + 1) % poly.length];
    return (a[1] > y) !== (b[1] > y) && x < a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]) ? !odd : odd;
  }, false);
  for (const t of readTiles(mapDir) ?? []) {
    const full = path.join(mapDir, t.file);
    if (!fs.existsSync(full)) continue;
    const lines = splitLines(decodeCfg(fs.readFileSync(full)).text);
    lines.forEach((l, i) => {
      const key = l.trim().toLowerCase();
      const spline = key === '[spline]' || key === '[spline_h]';
      if (!spline && key !== '[object]') return;
      const n = (k: number) => Number(lines[i + k]);
      const at = (east: number, north: number): P => [t.x - 0.5 + (n(spline ? 6 : 4) + east) / 300, t.y - 0.5 + (n(spline ? 8 : 5) + north) / 300];
      if (!inside(at(0, 0))) return;
      if (!spline) return void out.points.push(at(0, 0));
      const h = (n(9) * Math.PI) / 180, len = n(10), r = n(11);
      const steps = r ? Math.min(32, Math.ceil(Math.abs(len / r) * 10) + 1) : 1;
      out.lines.push(Array.from({ length: steps + 1 }, (_, k) => {
        const s = (len * k) / steps;
        const fwd = r ? r * Math.sin(s / r) : s, right = r ? r * (1 - Math.cos(s / r)) : 0;
        return at(fwd * Math.sin(h) + right * Math.cos(h), fwd * Math.cos(h) - right * Math.sin(h));
      }));
    });
  }
  return out;
}
