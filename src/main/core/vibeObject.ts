import fs from 'node:fs';
import path from 'node:path';
import { buildO3d, validOutline, type P, type PlacedVibe, type Ref, type VibeObjectReq } from '../../shared/vibeObject.ts';
import { decodeCfg, encodeCfg, splitLines } from './globalCfg.ts';
import { maxId } from './pathLink.ts';
import { readTiles } from './tripRoute.ts';
import { writeTiles, type TileWrite } from './undo.ts';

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
export function saveObject(omsiDir: string, mapDir: string, sub: string, req: VibeObjectReq): Ref {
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
  const { points: _p, textures: _t, edit: _e, z: _z, name: _n, ...data } = req;
  fs.writeFileSync(path.join(dir, `${req.name}.vibe.json`), JSON.stringify({ ...data, points: local }));
  const rel = path.relative(omsiDir, sco).split(path.sep).join('\\');
  fs.writeFileSync(sco, ['[vibeobject]', '', '[friendlyname]', req.name, '', '[groups]', '1', 'VibeObjekty', '', '[mesh]', `${req.name}.o3d`, ''].join('\r\n'));

  const writes = new Map<number, TileWrite>();
  const load = (i: number) => {
    if (!writes.has(i)) {
      const full = path.join(mapDir, tiles[i].file), dec = decodeCfg(fs.readFileSync(full));
      writes.set(i, { full, dec, lines: splitLines(dec.text) });
    }
    return writes.get(i)!.lines;
  };
  const lines = load(ti);
  const m = (v: number, c: number) => ((v - c + 0.5) * 300).toFixed(3);
  const pos = [m(cx, tiles[ti].x), m(cy, tiles[ti].y), String(req.z)];
  let id: number | string;
  if (req.edit) {
    const old = load(req.edit.tile);
    const at = old.findIndex((l, i) => l.trim().toLowerCase() === '[object]' && old[i + 3]?.trim() === req.edit!.id);
    if (at < 0) throw new Error('Nie znaleziono obiektu na kaflu (zmieniony poza edytorem?).');
    const rec = old.slice(at, at + 11 + (Number(old[at + 10]) || 0));
    rec.splice(4, 4, ...pos, '0'); // obrót jest już wliczony w obrys
    id = req.edit.id;
    if (req.edit.tile === ti) old.splice(at, rec.length, ...rec);
    else {
      old.splice(at, rec.length);
      lines.push(...rec, '');
    }
  } else {
  const cfg = path.join(mapDir, fs.readdirSync(mapDir).find((f) => f.toLowerCase() === 'global.cfg')!);
  const g = decodeCfg(fs.readFileSync(cfg)), gl = splitLines(g.text);
  const at = gl.findIndex((l) => l.trim().toLowerCase() === '[nextidcode]');
  id = Math.max(maxId(mapDir, tiles) + 1, at < 0 ? 0 : Number(gl[at + 1]) || 0);
  if (at >= 0) {
    if (!fs.existsSync(`${cfg}.bak`)) fs.copyFileSync(cfg, `${cfg}.bak`);
    gl[at + 1] = String(id + 1);
    fs.writeFileSync(cfg, encodeCfg(gl.join(g.text.includes('\r\n') ? '\r\n' : '\n'), g.encoding, g.bom));
  }
    lines.push('[object]', '0', rel, String(id), ...pos, '0', '0', '0', '0', '');
  }
  writeTiles(writes, `VibeObjekt ${req.name}`);
  return { tile: ti, id: String(id) };
}

/** Wszystkie VibeObjekty stojące na kaflach mapy, z obrysem w jednostkach kafli. */
export function listObjects(omsiDir: string, mapDir: string): PlacedVibe[] {
  const out: PlacedVibe[] = [];
  if (!omsiDir) return out;
  type Def = { d: Pick<VibeObjectReq, 'points' | 'height' | 'walls' | 'roof'>; textures: Record<string, Uint8Array> } | null;
  const cache = new Map<string, Def>();
  const load = (dir: string, name: string): Def => {
    const key = path.join(dir, name);
    if (cache.has(key)) return cache.get(key)!;
    let def: Def = null;
    try {
      const json = path.join(dir, `${name}.vibe.json`);
      let d: NonNullable<Def>['d'] | null = null;
      if (fs.existsSync(json)) d = JSON.parse(fs.readFileSync(json, 'utf-8'));
      else if (fs.readFileSync(path.join(dir, `${name}.sco`), 'latin1').includes('[vibeobject]')) d = fromO3d(fs.readFileSync(path.join(dir, 'model', `${name}.o3d`)));
      if (d) {
        const textures: Record<string, Uint8Array> = {};
        for (const f of [...d.walls, d.roof]) {
          const file = path.join(dir, 'texture', f.tex);
          if (f.tex && fs.existsSync(file)) textures[f.tex] = fs.readFileSync(file);
        }
        def = { d, textures };
      }
    } catch {
      // zwykły obiekt OMSI albo uszkodzone pliki
    }
    cache.set(key, def);
    return def;
  };
  (readTiles(mapDir) ?? []).forEach((t, tile) => {
    const full = path.join(mapDir, t.file);
    if (!fs.existsSync(full)) return;
    const lines = splitLines(decodeCfg(fs.readFileSync(full)).text);
    lines.forEach((l, i) => {
      if (l.trim().toLowerCase() !== '[object]') return;
      const parts = (lines[i + 2] ?? '').trim().split('\\');
      const name = parts.at(-2) ?? '';
      const dir = path.join(omsiDir, ...parts.slice(0, -1));
      const json = path.join(dir, `${name}.vibe.json`), o3d = path.join(dir, 'model', `${name}.o3d`);
      const def = load(dir, name);
      if (!def) return;
      const { d, textures } = def;
      const [x, y, z, rot] = [4, 5, 6, 7].map((k) => Number(lines[i + k]));
      const a = (rot * Math.PI) / 180;
      const points = d.points.map(([px, py]): P => [
        t.x - 0.5 + (x + px * Math.cos(a) + py * Math.sin(a)) / 300,
        t.y - 0.5 + (y - px * Math.sin(a) + py * Math.cos(a)) / 300,
      ]);
      out.push({ ...d, points, z, name, sub: parts.slice(1, -2).join('/'), textures, tile, id: lines[i + 3].trim() });
    });
  });
  return out;
}

/** Obiekty sprzed pliku .vibe.json: obrys, tekstury i UV odczytane z ich własnego .o3d. */
function fromO3d(b: Buffer) {
  const nv = b.readUInt16LE(4);
  const verts = Array.from({ length: nv }, (_, i) => Array.from({ length: 8 }, (_, k) => b.readFloatLE(6 + i * 32 + k * 4)));
  let o = 6 + nv * 32 + 1;
  const nt = b.readUInt16LE(o);
  const tris = Array.from({ length: nt }, (_, i) => [0, 1, 2, 3].map((k) => b.readUInt16LE(o + 2 + i * 8 + k * 2)));
  o += 2 + nt * 8 + 1;
  const mats: string[] = [];
  for (let i = 0, n = b.readUInt16LE(o), p = o + 2; i < n; i++) {
    const len = b[p + 44];
    mats.push(b.toString('latin1', p + 45, p + 45 + len));
    p += 45 + len;
  }
  const n = verts.length / 5; // 4 wierzchołki na ścianę + 1 na dach
  const roofVerts = verts.slice(4 * n);
  const points = roofVerts.map((v): P => [v[0], v[2]]);
  const height = roofVerts[0][1];
  /** Odtwarza parametry UV z gradientów u,v wzdłuż obu osi płaszczyzny. */
  const face = (tex: string, us: number, vs: number, ut: number, vt: number, ou: number, ov: number) => ({
    tex, su: 1 / Math.hypot(us, vs), sv: 1 / Math.hypot(ut, vt), ou, ov, rot: Math.round((Math.atan2(vs, us) * 180) / Math.PI),
  });
  const walls = points.map((p, i) => {
    const q = points[(i + 1) % n], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const [a, c, , d] = verts.slice(4 * i, 4 * i + 4).map((v) => [v[6], 1 - v[7]]);
    return face(mats[tris[2 * i][3]], (c[0] - a[0]) / len, (c[1] - a[1]) / len, (d[0] - a[0]) / height, (d[1] - a[1]) / height, a[0], a[1]);
  });
  const t = tris[2 * n];
  const [a, c, d] = t.slice(0, 3).map((i) => ({ x: verts[i][0], y: verts[i][2], u: verts[i][6], v: 1 - verts[i][7] }));
  const x1 = c.x - a.x, y1 = c.y - a.y, x2 = d.x - a.x, y2 = d.y - a.y, det = x1 * y2 - x2 * y1;
  const grad = (k: 'u' | 'v'): P => [((c[k] - a[k]) * y2 - (d[k] - a[k]) * y1) / det, ((d[k] - a[k]) * x1 - (c[k] - a[k]) * x2) / det];
  const [ux, uy] = grad('u'), [vx, vy] = grad('v');
  const roof = face(mats[t[3]], ux, vx, uy, vy, a.u - ux * a.x - uy * a.y, a.v - vx * a.x - vy * a.y);
  return { points, height, walls, roof };
}
