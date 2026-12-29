export type P = [number, number];
/** su/sv: metry na jedno powtórzenie, ou/ov: przesunięcie, rot: stopnie */
export interface Face { tex: string; su: number; sv: number; ou: number; ov: number; rot: number }
export interface VibeObjectReq { name: string; points: P[]; height: number; z: number; walls: Face[]; roof: Face; textures: Record<string, Uint8Array>; edit?: Ref }
export interface Ref { tile: number; id: string }
export interface PlacedVibe extends VibeObjectReq, Ref { sub: string }

const cross = (a: P, b: P, c: P) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const area = (p: P[]) => p.reduce((s, a, i) => s + cross([0, 0], a, p[(i + 1) % p.length]), 0) / 2;

export function validOutline(p: P[]): boolean {
  const n = p.length;
  if (n < 3 || Math.abs(area(p)) < 1e-6) return false;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const a = p[i], b = p[i + 1], c = p[j], d = p[(j + 1) % n];
    if (cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0) return false;
  }
  return true;
}

/** Ear clipping dla obrysu przeciwnego do ruchu wskazówek zegara. */
export function triangulate(p: P[]): number[][] {
  const idx = p.map((_, i) => i), out: number[][] = [];
  while (idx.length > 3) {
    const k = idx.findIndex((b, i) => {
      const a = idx.at(i - 1)!, c = idx[(i + 1) % idx.length];
      return cross(p[a], p[b], p[c]) > 0 && !idx.some((q) => q !== a && q !== b && q !== c &&
        cross(p[a], p[b], p[q]) >= 0 && cross(p[b], p[c], p[q]) >= 0 && cross(p[c], p[a], p[q]) >= 0);
    });
    const i = Math.max(k, 0);
    out.push([idx.at(i - 1)!, idx[i], idx[(i + 1) % idx.length]]);
    idx.splice(i, 1);
  }
  return [...out, idx];
}

export function uv(f: Face, s: number, t: number): P {
  const r = (f.rot * Math.PI) / 180, a = s / f.su, b = t / f.sv;
  return [a * Math.cos(r) - b * Math.sin(r) + f.ou, a * Math.sin(r) + b * Math.cos(r) + f.ov];
}

/** Obrys CCW (metry, względem środka obiektu); ściany zachowują swoje tekstury po odwróceniu. */
export function normalize(points: P[], walls: Face[]): { points: P[]; walls: Face[] } {
  if (area(points) > 0) return { points, walls };
  const n = points.length;
  return { points: [...points].reverse(), walls: points.map((_, i) => walls[(2 * n - 2 - i) % n]) };
}

/** .o3d w wersji 1: Y w górę, Z na północ, trójkąty zgodnie z ruchem wskazówek od zewnątrz. */
export function buildO3d(req: VibeObjectReq): Uint8Array {
  const { points: p, walls } = normalize(req.points, req.walls);
  const H = req.height, verts: number[][] = [], tris: number[][] = [], mats: string[] = [];
  const mat = (t: string) => (mats.includes(t) ? mats.indexOf(t) : mats.push(t) - 1);
  const vert = (x: number, y: number, z: number, nx: number, ny: number, nz: number, [u, v]: P) => verts.push([x, z, y, nx, nz, ny, u, 1 - v]) - 1;
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length], f = walls[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = (b[1] - a[1]) / len, ny = -(b[0] - a[0]) / len, m = mat(f.tex);
    const q = [[a, 0, 0], [b, len, 0], [b, len, H], [a, 0, H]].map(([c, s, t]) => vert((c as P)[0], (c as P)[1], t as number, nx, ny, 0, uv(f, s as number, t as number)));
    // D3D: front = zgodnie z ruchem wskazówek widziany z zewnątrz
    tris.push([q[0], q[2], q[1], m], [q[0], q[3], q[2], m]);
  });
  const roof = p.map((c) => vert(c[0], c[1], H, 0, 0, 1, uv(req.roof, c[0], c[1]))), rm = mat(req.roof.tex);
  for (const t of triangulate(p)) tris.push([roof[t[0]], roof[t[2]], roof[t[1]], rm]);

  const out: number[] = [0x84, 0x19, 1];
  const u16 = (v: number) => out.push(v & 255, v >> 8);
  const f32 = (...v: number[]) => out.push(...new Uint8Array(new Float32Array(v).buffer));
  out.push(0x17); u16(verts.length); verts.forEach((v) => f32(...v));
  out.push(0x49); u16(tris.length); tris.forEach((t) => t.forEach(u16));
  out.push(0x26); u16(mats.length);
  for (const t of mats) { f32(1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0); out.push(t.length, ...Array.from(t, (c) => c.charCodeAt(0))); }
  return new Uint8Array(out);
}
