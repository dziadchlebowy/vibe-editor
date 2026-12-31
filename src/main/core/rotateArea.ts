import fs from 'node:fs';
import path from 'node:path';
import { decodeCfg, encodeCfg, splitLines } from './globalCfg.ts';
import { connectSeams } from './rotateConnect.ts';
import { rotateRasters } from './rotateRasters.ts';
import { arcEnd, rad } from '../../shared/arcs.ts';
import { warpArc, warpTurn, type Warp } from './gridWarp.ts';
import { maxId } from './pathLink.ts';
import { readTiles } from './tripRoute.ts';

/** poly w jednostkach kafli (jak na mapie); angle w stopniach przeciwnie do zegara; dx, dy w metrach. */
export interface RotateReq { poly: [number, number][]; angle: number; dx: number; dy: number; dryRun: boolean; addTiles?: boolean; connect?: boolean }
export interface RotateReport { ok: boolean; error?: string; objects: number; splines: number; moved: number; warnings: string[]; backup?: string }

const KEY = /^\[(object|attachobj|spline|spline_h|splineattachement|splineattachement_repeater)\]$/i;
interface Rec { type: string; lines: string[]; tile: number; inside: boolean; index: number }
interface Doc { full: string; dec: ReturnType<typeof decodeCfg>; lines: string[]; eol: string; changed: boolean }

function read(full: string): Doc {
  const dec = decodeCfg(fs.readFileSync(full));
  return { full, dec, lines: splitLines(dec.text), eol: dec.text.includes('\r\n') ? '\r\n' : '\n', changed: false };
}
const set = (d: Doc, lines: string[], i: number, v: string) => {
  if (lines[i] !== v) { lines[i] = v; d.changed = true; }
};
const num = (v: number) => String(Math.round(v * 1e6) / 1e6);

export async function rotateArea(mapDir: string, req: RotateReq, onProgress: (label: string, percent: number) => void = () => {}, warp?: Warp): Promise<RotateReport> {
  /** Zgłasza postęp i oddaje pętlę zdarzeń, żeby okno nie zamarzało. */
  const step = async (from: number, to: number, label: string, part: number) => {
    onProgress(label, Math.round(from + (to - from) * part));
    await new Promise((resolve) => setImmediate(resolve));
  };
  const rep: RotateReport = { ok: false, objects: 0, splines: 0, moved: 0, warnings: [] };
  const fail = (error: string) => ({ ...rep, error });
  if ((!warp && req.poly.length < 3) || ![req.angle, req.dx, req.dy].every(Number.isFinite)) return fail('Zaznacz obszar i podaj liczby.');
  const tiles = readTiles(mapDir) ?? [];
  const cfg = read(path.join(mapDir, fs.readdirSync(mapDir).find((f) => f.toLowerCase() === 'global.cfg')!));
  if (cfg.lines.some((l) => l.trim().toLowerCase() === '[worldcoordinates]')) return fail('Mapa z [worldcoordinates] ma kafle inne niż 300 m — nieobsługiwane.');
  const poly = req.poly.map(([u, v]) => [(u + 0.5) * 300, (v + 0.5) * 300]);
  const inside = (x: number, y: number) => poly.reduce((odd, a, i) => {
    const b = poly[(i + 1) % poly.length];
    return (a[1] > y) !== (b[1] > y) && x < a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]) ? !odd : odd;
  }, false);
  const cx = poly.reduce((s, p) => s + p[0] / poly.length, 0), cy = poly.reduce((s, p) => s + p[1] / poly.length, 0);
  const a = (req.angle * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const move = (x: number, y: number) => [cx + (x - cx) * cos - (y - cy) * sin + req.dx, cy + (x - cx) * sin + (y - cy) * cos + req.dy];
  const turn = (h: number) => ((h - req.angle) % 360 + 360) % 360;
  const added: { x: number; y: number; file: string; terrain?: Buffer }[] = [];
  /** Indeks kafla pod punktem; brakujący kafel dopisuje na koniec listy (stare indeksy zostają). */
  const tileAt = (x: number, y: number): number => {
    const tx = Math.floor(x / 300), ty = Math.floor(y / 300);
    const found = tiles.findIndex((t) => t.x === tx && t.y === ty);
    const template = docs.findIndex((d) => d);
    if (found >= 0 || !req.addTiles || template < 0) return found;
    const file = `tile_${tx}_${ty}.map`, full = path.join(mapDir, file);
    if (fs.existsSync(full)) return -1; // pliku spoza global.cfg nie nadpisujemy
    const src = docs[template]!;
    const v = src.lines.findIndex((l) => l.trim().toLowerCase() === '[version]');
    const head = ['[version]', src.lines[v + 1] ?? '14', ''];
    if (src.lines.some((l) => l.trim().toLowerCase() === '[terrain]')) head.push('[terrain]', '');
    // płaski teren na średniej wysokości najbliższego kafla
    const near = tiles.map((t, i) => ({ full: `${path.join(mapDir, t.file)}.terrain`, d: Math.hypot(t.x - tx, t.y - ty), i }))
      .filter((n) => n.i < all.length && fs.existsSync(n.full)).sort((p, q) => p.d - q.d)[0];
    let terrain: Buffer | undefined;
    if (near) {
      terrain = Buffer.from(fs.readFileSync(near.full));
      const count = Math.floor((terrain.length - 4) / 4);
      let sum = 0;
      for (let i = 0; i < count; i++) sum += terrain.readFloatLE(4 + i * 4);
      for (let i = 0; i < count; i++) terrain.writeFloatLE(sum / count, 4 + i * 4);
    }
    added.push({ x: tx, y: ty, file, terrain });
    tiles.push({ x: tx, y: ty, file } as (typeof tiles)[number]);
    docs.push({ full, dec: src.dec, lines: [], eol: src.eol, changed: true });
    heads.push(head);
    out.push([]);
    return tiles.length - 1;
  };
  const moved = new Map<string, number>(); // ID → nowy kafel (do TTData i punktów startowych)
  let outside = 0;

  /** Obraca rekord w miejscu i zwraca kafel docelowy. */
  const place = (d: Doc, r: Rec, xi: number, yi: number, hi: number): number => {
    const t = tiles[r.tile];
    const ox = t.x * 300 + Number(r.lines[xi]), oy = t.y * 300 + Number(r.lines[yi]);
    const arc = warp && r.index >= 0 ? warpArc({ x: ox, y: oy, heading: Number(r.lines[hi]), length: Number(r.lines[10]), radius: Number(r.lines[11]) }, warp) : null;
    const [x, y] = arc ? [arc.x, arc.y] : warp ? warp(ox, oy) : move(ox, oy);
    const to = tileAt(x, y);
    if (to < 0) { outside++; return r.tile; }
    set(d, r.lines, xi, num(x - tiles[to].x * 300));
    set(d, r.lines, yi, num(y - tiles[to].y * 300));
    set(d, r.lines, hi, num(arc ? arc.heading : warp ? (Number(r.lines[hi]) + warpTurn(warp, ox, oy) + 360) % 360 : turn(Number(r.lines[hi]))));
    if (arc) {
      set(d, r.lines, 10, num(arc.length));
      set(d, r.lines, 11, num(arc.radius));
    }
    return to;
  };

  const docs: (Doc | null)[] = [], heads: string[][] = [], out: Rec[][] = tiles.map(() => []);
  const all: Rec[][] = [];
  for (const [ti, t] of [...tiles].entries()) {
    await step(0, 30, 'Czytanie kafli', ti / tiles.length);
    const full = path.join(mapDir, t.file);
    if (!fs.existsSync(full)) { docs.push(null); heads.push([]); all.push([]); continue; }
    const d = read(full);
    docs.push(d);
    const starts = d.lines.flatMap((l, i) => (KEY.test(l.trim()) ? [i] : []));
    heads.push(d.lines.slice(0, starts[0] ?? d.lines.length));
    let splines = 0;
    all.push(starts.map((s, k) => {
      const lines = d.lines.slice(s, starts[k + 1] ?? d.lines.length);
      const type = lines[0].trim().slice(1, -1).toLowerCase();
      const isSpline = type === 'spline' || type === 'spline_h';
      return { type, lines, tile: ti, inside: false, index: isSpline ? splines++ : -1 };
    }));
  }

  const target = new Map<Rec, number>();
  const byId = new Map<string, Rec>(), splineAt = new Map<string, Rec>();
  for (const recs of all) for (const r of recs) {
    const d = docs[r.tile]!, t = tiles[r.tile];
    const isSpline = r.index >= 0;
    if (r.type !== 'splineattachement_repeater') byId.set(r.lines[3]?.trim(), r);
    if (isSpline) splineAt.set(`${r.tile}:${r.index}`, r);
    if (!isSpline && r.type !== 'object') continue;
    const [xi, yi, hi] = isSpline ? [6, 8, 9] : [4, 5, 7];
    const px = t.x * 300 + Number(r.lines[xi]), py = t.y * 300 + Number(r.lines[yi]);
    if (warp) {
      const pts: [number, number][] = [[px, py]];
      if (isSpline) {
        const arc = { x: px, y: py, heading: Number(r.lines[hi]), length: Number(r.lines[10]), radius: Number(r.lines[11]) };
        for (const f of [0.5, 1]) { const q = arcEnd({ ...arc, length: arc.length * f }); pts.push([q.x, q.y]); }
      }
      r.inside = pts.some(([x, y]) => { const q = warp(x, y); return Math.hypot(q[0] - x, q[1] - y) > 0.01; });
    } else r.inside = inside(px, py);
    if (!r.inside) continue;
    target.set(r, place(d, r, xi, yi, hi));
    if (isSpline) rep.splines++;
    else rep.objects++;
  }
  // doczepione elementy idą za rodzicem
  for (const recs of all) for (const r of recs) {
    const parent = r.type === 'attachobj' ? byId.get(r.lines[4]?.trim()) : r.type === 'splineattachement' ? splineAt.get(`${r.tile}:${Number(r.lines[4])}`) : undefined;
    if (parent && target.has(parent)) { target.set(r, target.get(parent)!); r.inside = true; }
  }
  for (const recs of all) {
    if (recs.some((r) => r.type === 'splineattachement_repeater') && all.some((o) => o.some((r) => r.index >= 0 && r.inside))) {
      return fail('Mapa ma [splineAttachement_repeater], którego przenoszenie nie jest obsługiwane — nic nie zmieniono.');
    }
  }
  if (outside) return fail(`${outside} elementów trafiłoby poza istniejące kafle — dodaj kafle albo zmień kąt/przesunięcie.`);
  const rasters = { files: new Map<string, Buffer>(), warnings: [] as string[], water: new Map<number, boolean>() };
  if (!warp) {
  // kafle pod obróconym obszarem (także takie, gdzie trafia sam teren), potem siatki
  const source = (x: number, y: number): [number, number] | null => {
    const u = x - cx - req.dx, v = y - cy - req.dy;
    const qx = cx + u * cos + v * sin, qy = cy - u * sin + v * cos;
    return inside(qx, qy) ? [qx, qy] : null;
  };
  const image = poly.map(([x, y]) => move(x, y));
  const xs = image.map((p) => p[0]), ys = image.map((p) => p[1]);
  let lost = false;
  for (let x = Math.min(...xs) + 1; x < Math.max(...xs); x += 25) for (let y = Math.min(...ys) + 1; y < Math.max(...ys); y += 25) {
    if (source(x, y) && tileAt(x, y) < 0) lost = true;
  }
  if (lost) rep.warnings.push('Część terenu i malowania wypada poza kafle i przepadnie.');
  const res = await rotateRasters(mapDir, tiles.map((t) => ({ ...t, terrain: added.find((n) => n.file === t.file)?.terrain })), source, (label, part) => step(30, 85, label, part));
  rep.warnings.push(...res.warnings);
  Object.assign(rasters, res);
  for (const [ti, has] of rasters.water) {
    const at = heads[ti]?.findIndex((l) => l.trim().toLowerCase() === '[water]') ?? -1;
    if (has === at >= 0 || !docs[ti]) continue;
    if (has) heads[ti] = [...heads[ti], '[water]', ''];
    else heads[ti].splice(at, 2);
    docs[ti]!.changed = true;
  }

  }
  // rozkład rekordów: kto zostaje, kto zmienia kafel
  for (const stay of [true, false]) for (const recs of all) for (const r of recs) {
    const to = target.get(r) ?? r.tile;
    if ((to === r.tile) !== stay) continue;
    out[to].push(r);
    if (!stay) {
      rep.moved++;
      moved.set(r.lines[3].trim(), to);
      docs[to]!.changed = docs[r.tile]!.changed = true;
    }
  }
  let connected = 0;
  if (req.connect) {
    await step(85, 90, 'Łączenie jezdni', 0);
    const res = connectSeams({ tiles, docs, out, target, splines: [...splineAt.values()], byId, tileAt, cfg, nextId: maxId(mapDir, tiles.filter((t) => !added.some((n) => n.file === t.file))) + 1 });
    connected = res.joints;
    if (res.joints) rep.warnings.push(`Połączono automatycznie: ${res.joints} miejsc (${res.splines} nowych splinów). Sprawdź trasy rozkładów przechodzące przez szew.`);
  }
  // splineAttachement wskazuje spline numerem w kaflu
  const newIndex = new Map<Rec, number>();
  for (const recs of out) recs.filter((r) => r.index >= 0).forEach((r, i) => newIndex.set(r, i));
  for (const recs of out) for (const r of recs) {
    if (r.type !== 'splineattachement') continue;
    const s = splineAt.get(`${r.tile}:${Number(r.lines[4])}`);
    if (s) set(docs[target.get(r) ?? r.tile]!, r.lines, 4, String(newIndex.get(s)));
  }
  // zerwane połączenia na szwie
  let seams = 0;
  for (const r of splineAt.values()) for (const i of [4, 5]) {
    const n = byId.get(r.lines[i]?.trim());
    if (n && n.index >= 0 && r.inside && !n.inside) seams++;
  }
  if (!warp && seams > connected) rep.warnings.push(`Szew: ${seams - connected} połączeń splinów zostanie rozerwanych (popraw ręcznie).`);
  rep.warnings.push(warp ? 'Teren i malowanie zostają na miejscu. Sprawdź styki splinów, skew i trasy rozkładów.' : 'Mapy świetlne, podkłady i Chrono nie są obracane. Stare miejsce obszaru zachowuje teren i malowanie.');

  // odwołania „ID + indeks kafla”
  const extra: Doc[] = [];
  const retile = (d: Doc, key: string, idAt: number, tileAt_: number) => d.lines.forEach((l, i) => {
    if (l.trim().toLowerCase() !== key) return;
    const to = moved.get(d.lines[i + idAt]?.trim());
    if (to !== undefined) set(d, d.lines, i + tileAt_, String(to));
  });
  const tt = path.join(mapDir, 'TTData');
  for (const f of fs.existsSync(tt) ? fs.readdirSync(tt) : []) {
    if (!/\.(cfg|ttr|ttp)$/i.test(f)) continue;
    const d = read(path.join(tt, f));
    retile(d, '[busstop]', 3, 2);
    retile(d, '[track_entry]', 1, 3);
    retile(d, '[stnlink_entry]', 1, 3);
    retile(d, '[station]', 1, 4);
    extra.push(d);
  }
  const ep = cfg.lines.findIndex((l) => l.trim().toLowerCase() === '[entrypoints]');
  for (let k = 0, i = ep + 2; ep >= 0 && k < Number(cfg.lines[ep + 1]); k++, i += 12) {
    const id = cfg.lines[i + 1].trim(), r = byId.get(id);
    if (!r || !target.has(r)) continue;
    const t = tiles[Number(cfg.lines[i + 10])];
    const ox = t.x * 300 + Number(cfg.lines[i + 3]), oy = t.y * 300 + Number(cfg.lines[i + 5]);
    const [x, y] = warp ? warp(ox, oy) : move(ox, oy);
    const to = target.get(r)!;
    const h = warp ? rad(warpTurn(warp, ox, oy)) / 2 : -a / 2, c = Math.cos(h), s = Math.sin(h);
    const [qx, qy, qz, qw] = [6, 7, 8, 9].map((n) => Number(cfg.lines[i + n]));
    [num(x - tiles[to].x * 300), cfg.lines[i + 4], num(y - tiles[to].y * 300), num(c * qx + s * qz), num(c * qy + s * qw), num(c * qz - s * qx), num(c * qw - s * qy), String(to)]
      .forEach((v, n) => set(cfg, cfg.lines, i + 3 + n, v));
  }

  for (const t of added) cfg.lines.push('[map]', String(t.x), String(t.y), t.file, '');
  if (added.length) {
    cfg.changed = true;
    rep.warnings.push(`Nowe kafle (${added.length}, płaski teren): ${added.map((t) => `${t.x},${t.y}`).join('; ')}`);
  }

  rep.ok = true;
  if (req.dryRun) return rep;
  docs.forEach((d, ti) => {
    if (d?.changed) d.lines = [...heads[ti], ...out[ti].flatMap((r) => (r.lines.at(-1) === '' ? r.lines : [...r.lines, '']))];
  });
  const changed = [...docs, cfg, ...extra].filter((d): d is Doc => !!d?.changed);
  rep.backup = path.join(mapDir, '_vibe_backup', `${warp ? 'siatka' : 'obrot'}-${Date.now()}`);
  for (const [i, d] of changed.entries()) {
    await step(90, 94, 'Kopia zapasowa', i / changed.length);
    const copy = path.join(rep.backup, path.relative(mapDir, d.full));
    fs.mkdirSync(path.dirname(copy), { recursive: true });
    if (fs.existsSync(d.full)) fs.copyFileSync(d.full, copy);
  }
  for (const [i, d] of changed.entries()) {
    await step(94, 97, 'Zapis kafli', i / changed.length);
    fs.writeFileSync(d.full, encodeCfg(d.lines.join(d.eol), d.dec.encoding, d.dec.bom));
  }
  let written = 0;
  for (const [full, data] of rasters.files) {
    await step(97, 100, 'Zapis terenu i malowania', written++ / rasters.files.size);
    if (fs.existsSync(full)) {
      const copy = path.join(rep.backup, path.relative(mapDir, full));
      fs.mkdirSync(path.dirname(copy), { recursive: true });
      fs.copyFileSync(full, copy);
    }
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, data);
  }
  // nowe kafle poza obróconym obszarem też muszą mieć teren
  for (const t of added) {
    const file = `${path.join(mapDir, t.file)}.terrain`;
    if (t.terrain && !rasters.files.has(file)) fs.writeFileSync(file, t.terrain);
  }
  return rep;
}
