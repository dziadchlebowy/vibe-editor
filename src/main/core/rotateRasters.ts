import fs from 'node:fs';
import path from 'node:path';

/** Obrót siatek kafli: teren, maski malowania i woda. */
export interface RasterTile { x: number; y: number; file: string; terrain?: Buffer }
export interface Rasters { files: Map<string, Buffer>; water: Map<number, boolean>; warnings: string[] }
type P = [number, number];
const N = 61;

/** Orientacja siatki (transpozycja, odbicie x, odbicie y) z najlepiej pasującymi krawędziami sąsiadów. */
function orientation(tiles: RasterTile[], grids: (Buffer | null)[]): (i: number, j: number) => number {
  const at = new Map(tiles.map((t, i) => [`${t.x},${t.y}`, i]));
  const make = (o: number) => (i: number, j: number) => {
    const a = o & 2 ? N - 1 - i : i, b = o & 4 ? N - 1 - j : j;
    return 4 + 4 * (o & 1 ? a * N + b : b * N + a);
  };
  const errors = Array.from({ length: 8 }, (_, o) => {
    const idx = make(o);
    let e = 0;
    tiles.forEach((t, n) => {
      const g = grids[n], east = grids[at.get(`${t.x + 1},${t.y}`) ?? -1], north = grids[at.get(`${t.x},${t.y + 1}`) ?? -1];
      for (let k = 0; g && k < N; k++) {
        if (east) e += Math.abs(g.readFloatLE(idx(N - 1, k)) - east.readFloatLE(idx(0, k)));
        if (north) e += Math.abs(g.readFloatLE(idx(k, N - 1)) - north.readFloatLE(idx(k, 0)));
      }
    });
    return e;
  });
  // przy płaskim terenie (remis) zostaje układ: wiersze z południa na północ, w wierszu z zachodu na wschód
  return make(errors.indexOf(Math.min(...errors)));
}

/** source(p) zwraca punkt, z którego pochodzą dane w p (metry), albo null gdy p zostaje bez zmian. */
export async function rotateRasters(mapDir: string, tiles: RasterTile[], source: (x: number, y: number) => P | null, progress: (label: string, part: number) => Promise<void>): Promise<Rasters> {
  const out: Rasters = { files: new Map(), water: new Map(), warnings: [] };
  const read = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f) : null);
  const tileAt = (x: number, y: number) => tiles.findIndex((t) => t.x === Math.floor(x / 300) && t.y === Math.floor(y / 300));
  const full = (t: RasterTile, ext: string) => `${path.join(mapDir, t.file)}${ext}`;

  const grids = tiles.map((t) => {
    const b = t.terrain ?? read(full(t, '.terrain'));
    return b && b.length >= 4 + N * N * 4 ? b : null;
  });
  const idx = orientation(tiles, grids);
  for (const [n, t] of tiles.entries()) {
    await progress('Teren', n / tiles.length);
    if (!grids[n]) continue;
    const next = Buffer.from(grids[n]!);
    let changed = !!t.terrain;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const q = source(t.x * 300 + i * 5, t.y * 300 + j * 5);
      if (!q) continue;
      const s = tileAt(q[0], q[1]), g = grids[s];
      if (!g) continue;
      const u = Math.min((q[0] - tiles[s].x * 300) / 5, N - 1.000001), v = Math.min((q[1] - tiles[s].y * 300) / 5, N - 1.000001);
      const a = Math.floor(u), b = Math.floor(v), h = (di: number, dj: number) => g.readFloatLE(idx(a + di, b + dj));
      const z = (h(0, 0) * (1 - u + a) + h(1, 0) * (u - a)) * (1 - v + b) + (h(0, 1) * (1 - u + a) + h(1, 1) * (u - a)) * (v - b);
      next.writeFloatLE(z, idx(i, j));
      changed = true;
    }
    if (changed) out.files.set(full(t, '.terrain'), next);
  }

  // maski malowania: 8-bitowy DDS, nagłówek 128 B, pierwszy wiersz = północ
  const dir = path.join(mapDir, 'texture', 'map');
  const layers = new Map<string, Map<number, Buffer>>();
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const m = /^tile_(-?\d+)_(-?\d+)\.map\.(\d+)\.dds$/i.exec(f);
    if (!m) continue;
    const n = tiles.findIndex((t) => t.x === Number(m[1]) && t.y === Number(m[2]));
    const b = fs.readFileSync(path.join(dir, f));
    if (n < 0) continue;
    if (b.readUInt32LE(88) !== 8 || b.length < 128 + b.readUInt32LE(12) * b.readUInt32LE(16)) {
      out.warnings.push(`Pominięto maskę w nieznanym formacie: ${f}`);
      continue;
    }
    if (!layers.has(m[3])) layers.set(m[3], new Map());
    layers.get(m[3])!.set(n, b);
  }
  for (const [layer, masks] of layers) {
    const sample = [...masks.values()][0];
    for (const [n, t] of tiles.entries()) {
      await progress(`Malowanie, warstwa ${layer}`, n / tiles.length);
      const base = masks.get(n) ?? sample;
      const H = base.readUInt32LE(12), W = base.readUInt32LE(16);
      const next = Buffer.from(base);
      if (!masks.has(n)) next.fill(0, 128);
      let changed = false, painted = false;
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        const q = source(t.x * 300 + ((i + 0.5) * 300) / W, t.y * 300 + 300 - ((j + 0.5) * 300) / H);
        if (!q) continue;
        const s = tileAt(q[0], q[1]);
        if (s < 0) continue;
        const m = masks.get(s);
        let value = 0;
        if (m) {
          const h = m.readUInt32LE(12), w = m.readUInt32LE(16);
          const col = Math.min(w - 1, Math.floor(((q[0] - tiles[s].x * 300) / 300) * w));
          const row = Math.min(h - 1, Math.floor((1 - (q[1] - tiles[s].y * 300) / 300) * h));
          value = m[128 + row * w + col];
        }
        if (value !== next[128 + j * W + i]) { next[128 + j * W + i] = value; changed = true; }
        if (value) painted = true;
      }
      if (!changed || (!masks.has(n) && !painted)) continue;
      // mipmapy liczone od nowa z poziomu 0
      for (let from = 128, w = W, h = H; from + w * h < next.length; ) {
        const to = from + w * h, mw = Math.max(1, w >> 1), mh = Math.max(1, h >> 1);
        for (let y = 0; y < mh && to + y * mw < next.length; y++) for (let x = 0; x < mw; x++) {
          const a = from + Math.min(y * 2, h - 1) * w + Math.min(x * 2, w - 1), c = from + Math.min(y * 2 + 1, h - 1) * w + Math.min(x * 2, w - 1);
          next[to + y * mw + x] = (next[a] + next[c] + next[Math.min(a + 1, to - 1)] + next[Math.min(c + 1, to - 1)]) >> 2;
        }
        from = to; w = mw; h = mh;
      }
      out.files.set(path.join(dir, `tile_${t.x}_${t.y}.map.${layer}.dds`), next);
    }
  }

  // woda: jedna płaszczyzna na kafel (rogi SW, SE, NW, NE); o kaflu decyduje jego środek
  const water = tiles.map((t) => read(full(t, '.water')));
  tiles.forEach((t, n) => {
    const centre = source(t.x * 300 + 150, t.y * 300 + 150);
    if (!centre) return;
    const s = tileAt(centre[0], centre[1]);
    if (s < 0) return;
    const w = water[s];
    if (!w || w.length < 20) {
      if (water[n]) out.water.set(n, false);
      return;
    }
    const next = Buffer.from(w);
    [[0, 0], [300, 0], [0, 300], [300, 300]].forEach(([dx, dy], k) => {
      const q = source(t.x * 300 + dx, t.y * 300 + dy) ?? centre;
      const u = Math.max(0, Math.min(1, q[0] / 300 - tiles[s].x)), v = Math.max(0, Math.min(1, q[1] / 300 - tiles[s].y));
      const h = (i: number) => w.readFloatLE(4 + 4 * i);
      next.writeFloatLE((h(0) * (1 - u) + h(1) * u) * (1 - v) + (h(2) * (1 - u) + h(3) * u) * v, 4 + 4 * k);
    });
    out.files.set(full(t, '.water'), next);
    out.water.set(n, true);
  });
  return out;
}
