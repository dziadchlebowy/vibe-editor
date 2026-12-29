import fs from 'node:fs';
import path from 'node:path';
import { buildO3d, validOutline, type P, type VibeObjectReq } from '../../shared/vibeObject.ts';
import { decodeCfg, encodeCfg, splitLines } from './globalCfg.ts';
import { maxId } from './pathLink.ts';
import { readTiles } from './tripRoute.ts';
import { writeTiles } from './undo.ts';

const safe = (s: string) => /^[A-Za-z0-9_ -]+$/.test(s) && s.trim() === s;

export function objectDir(omsiDir: string, sub: string, name: string): string {
  const parts = sub.split(/[\\/]/).filter(Boolean);
  if (!omsiDir || ![...parts, name].every(safe)) throw new Error('Nazwa i ścieżka: tylko litery bez polskich znaków, cyfry, spacja, - i _ (a w Ustawieniach folder OMSI).');
  return path.join(omsiDir, 'Sceneryobjects', ...parts, name);
}

export function newObject(omsiDir: string, sub: string, name: string): void {
  const dir = objectDir(omsiDir, sub, name);
  if (fs.existsSync(dir)) throw new Error('Taki obiekt już istnieje.');
  for (const d of ['model', 'texture']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.sco`), '[vibeobject]\r\n');
}

/** points w req są w jednostkach kafli (jak na mapie). Zwraca indeks kafla. */
export function saveObject(omsiDir: string, mapDir: string, sub: string, req: VibeObjectReq): number {
  const dir = objectDir(omsiDir, sub, req.name), sco = path.join(dir, `${req.name}.sco`);
  if (!fs.existsSync(sco) || !fs.readFileSync(sco, 'latin1').includes('[vibeobject]')) throw new Error('Najpierw „Nowy” — brak obiektu ze znacznikiem [vibeobject].');
  if (!validOutline(req.points) || !(req.height > 0) || [...req.walls, req.roof].some((f) => !(f.su > 0 && f.sv > 0))) throw new Error('Błędny obrys (przecięcia?), wysokość lub skala UV.');
  const n = req.points.length;
  const cx = req.points.reduce((s, p) => s + p[0], 0) / n, cy = req.points.reduce((s, p) => s + p[1], 0) / n;
  const tiles = readTiles(mapDir) ?? [];
  const ti = tiles.findIndex((t) => t.x === Math.round(cx) && t.y === Math.round(cy));
  if (ti < 0) throw new Error('Obiekt nie leży na żadnym kaflu mapy.');
  const local = req.points.map(([x, y]): P => [(x - cx) * 300, (y - cy) * 300]);

  for (const [file, data] of Object.entries(req.textures)) {
    if (!/^[\w-]+\.(png|jpg|jpeg|bmp)$/i.test(file)) throw new Error(`Zła nazwa tekstury: ${file}`);
    fs.writeFileSync(path.join(dir, 'texture', file), data);
  }
  fs.writeFileSync(path.join(dir, 'model', `${req.name}.o3d`), buildO3d({ ...req, points: local }));
  const rel = path.relative(omsiDir, sco).split(path.sep).join('\\');
  fs.writeFileSync(sco, ['[vibeobject]', '', '[friendlyname]', req.name, '', '[groups]', '1', 'VibeObjekty', '', '[mesh]', `${req.name}.o3d`, ''].join('\r\n'));

  const full = path.join(mapDir, tiles[ti].file), dec = decodeCfg(fs.readFileSync(full)), lines = splitLines(dec.text);
  // ponowny zapis tego samego obiektu nie dubluje go na kaflu
  if (lines.some((l) => l.trim().toLowerCase() === rel.toLowerCase())) return ti;

  const cfg = path.join(mapDir, fs.readdirSync(mapDir).find((f) => f.toLowerCase() === 'global.cfg')!);
  const g = decodeCfg(fs.readFileSync(cfg)), gl = splitLines(g.text);
  const at = gl.findIndex((l) => l.trim().toLowerCase() === '[nextidcode]');
  const id = Math.max(maxId(mapDir, tiles) + 1, at < 0 ? 0 : Number(gl[at + 1]) || 0);
  if (at >= 0) {
    if (!fs.existsSync(`${cfg}.bak`)) fs.copyFileSync(cfg, `${cfg}.bak`);
    gl[at + 1] = String(id + 1);
    fs.writeFileSync(cfg, encodeCfg(gl.join(g.text.includes('\r\n') ? '\r\n' : '\n'), g.encoding, g.bom));
  }
  const m = (v: number, c: number) => ((v - c + 0.5) * 300).toFixed(3);
  lines.push('[object]', '0', rel, String(id), m(cx, tiles[ti].x), m(cy, tiles[ti].y), String(req.z), '0', '0', '0', '0', '');
  writeTiles(new Map([[ti, { full, lines, dec }]]), `VibeObjekt ${req.name}`);
  return ti;
}
