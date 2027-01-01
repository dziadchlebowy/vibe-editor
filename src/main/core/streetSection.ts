/**
 * Przekroje ulic siatki: które spliny biegną wzdłuż ulicy i jak szeroki pas tworzą, oraz układ współrzędnych
 * (pozycja wzdłuż osi, odległość od osi), w którym taki pas przebudowuje się po przesunięciu punktów.
 * Metry świata, azymut w ° od północy zgodnie z zegarem.
 */
import fs from 'node:fs';
import path from 'node:path';
import { angDiff, arcEnd, deg, type PlannedArc } from '../../shared/arcs.ts';
import type { VibeGridData } from '../../shared/vibeGrid.ts';
import { decodeCfg, splitLines } from './globalCfg.ts';
import { readTiles } from './tripRoute.ts';

type V = [number, number];
const metres = (u: number): number => (u + 0.5) * 300;

/** Wszystkie spliny z kafli mapy jako łuki w metrach świata. */
export function readArcs(mapDir: string): PlannedArc[] {
  const out: PlannedArc[] = [];
  for (const t of readTiles(mapDir) ?? []) {
    const full = path.join(mapDir, t.file);
    if (!fs.existsSync(full)) continue;
    const lines = splitLines(decodeCfg(fs.readFileSync(full)).text);
    lines.forEach((l, i) => {
      if (!/^\[spline(_h)?\]$/i.test(l.trim())) return;
      const v = (k: number) => Number(lines[i + k]);
      out.push({ x: t.x * 300 + v(6), y: t.y * 300 + v(8), heading: v(9), length: v(10), radius: v(11) });
    });
  }
  return out;
}

/** Pary kolejnych punktów ulic. */
export function streetSegments(data: VibeGridData): { line: number; i: number; a: string; b: string }[] {
  return data.lines.flatMap((l, line) => l.points.slice(1).map((b, i) => ({ line, i, a: l.points[i], b })));
}

/** Sąsiednie pasy przekroju dzieli najwyżej tyle metrów; dalsze równoległe drogi to już co innego. */
const MAX_GAP = 10;

/**
 * Dla każdego odcinka (w kolejności streetSegments): ile splinów biegnie wzdłuż niego i do jakiej odległości od osi
 * sięga ciągły przekrój, rosnący od osi na zewnątrz. width 0 = brak splinów przy osi.
 */
export function findSections(data: VibeGridData, arcs: PlannedArc[]): { width: number; splines: number }[] {
  const pts = new Map(data.points.map((p) => [p.id, [metres(p.x), metres(p.y)] as V]));
  const mids = arcs.map((a) => arcEnd({ ...a, length: a.length / 2 }));
  return streetSegments(data).map(({ a, b }) => {
    const p = pts.get(a), q = pts.get(b);
    const len = p && q ? Math.hypot(q[0] - p[0], q[1] - p[1]) : 0;
    if (!p || !q || !len) return { width: 0, splines: 0 };
    const dx = (q[0] - p[0]) / len, dy = (q[1] - p[1]) / len, hdg = deg(Math.atan2(dx, dy));
    const offsets: number[] = [];
    for (const m of mids) {
      const s = (m.x - p[0]) * dx + (m.y - p[1]) * dy, u = Math.abs((m.x - p[0]) * dy - (m.y - p[1]) * dx);
      // równoległe w obie strony (jezdnie przeciwne mają azymut o 180° inny)
      if (s >= 0 && s <= len && u <= 40 && Math.min(angDiff(m.heading, hdg), angDiff(m.heading, hdg + 180)) < 20) offsets.push(u);
    }
    let width = 0, splines = 0;
    for (const u of offsets.sort((i, j) => i - j)) {
      if (u - width > MAX_GAP) break;
      width = u;
      splines++;
    }
    return { width: splines ? width + 3 : 0, splines };
  });
}

/** Wektory poprzeczne w punktach ulicy (dwusieczne załamań): przekrój o stałej szerokości nie rwie się na zakrętach. */
function miters(points: (V | undefined)[]): (V | undefined)[] {
  const normal = (i: number): V | undefined => {
    const a = points[i], b = points[i + 1];
    const len = a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0;
    return a && b && len ? [(b[1] - a[1]) / len, -(b[0] - a[0]) / len] : undefined;
  };
  return points.map((_p, i) => {
    const m = normal(i - 1), n = normal(i);
    if (!m || !n) return m ?? n;
    const c = 1 + m[0] * n[0] + m[1] * n[1];
    return c < 0.5 ? n : [(m[0] + n[0]) / c, (m[1] + n[1]) / c];
  });
}

export interface SectionFrame {
  /** Przesunięcie punktu wynikające z przebudowy pasa, odległość od osi i o ile metrów punkt wystaje za końce odcinka. */
  at(x: number, y: number): { dx: number; dy: number; d: number; over: number };
}

/** Układy odcinków ulic w kolejności streetSegments (null = odcinek zdegenerowany). */
export function sectionFrames(before: VibeGridData, after: VibeGridData): (SectionFrame | null)[] {
  const old = new Map(before.points.map((p) => [p.id, p]));
  const next = new Map(after.points.map((p) => [p.id, [metres(p.x), metres(p.y)] as V]));
  const prev = new Map(after.points.map((p) => { const o = old.get(p.id) ?? p; return [p.id, [metres(o.x), metres(o.y)] as V]; }));
  const lines = after.lines.map((l) => {
    const a = l.points.map((id) => prev.get(id)), b = l.points.map((id) => next.get(id));
    return { a, b, ma: miters(a), mb: miters(b) };
  });
  return streetSegments(after).map(({ line, i }) => {
    const l = lines[line];
    const A = l.a[i], B = l.a[i + 1], C = l.b[i], D = l.b[i + 1];
    const m = l.ma[i], n = l.ma[i + 1], mc = l.mb[i], nc = l.mb[i + 1];
    if (!A || !B || !C || !D || !m || !n || !mc || !nc) return null;
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (!len) return null;
    const ex = (B[0] - A[0]) / len, ey = (B[1] - A[1]) / len;
    return {
      at(x, y) {
        const u = (x - A[0]) * ey - (y - A[1]) * ex; // odległość od osi ze znakiem, zachowywana po przebudowie
        const along = (x - A[0]) * ex + (y - A[1]) * ey;
        const skew = len + u * (ex * (n[0] - m[0]) + ey * (n[1] - m[1]));
        const raw = skew > len * 0.1 ? (along - u * (ex * m[0] + ey * m[1])) / skew : along / len;
        const t = Math.max(0, Math.min(1, raw));
        const point = (p: V, q: V, mp: V, mq: V, k: 0 | 1) => p[k] + (q[k] - p[k]) * t + u * (mp[k] + (mq[k] - mp[k]) * t);
        const s = Math.max(0, Math.min(len, along));
        return {
          dx: point(C, D, mc, nc, 0) - point(A, B, m, n, 0),
          dy: point(C, D, mc, nc, 1) - point(A, B, m, n, 1),
          d: Math.hypot(x - A[0] - ex * s, y - A[1] - ey * s),
          over: Math.abs(raw - t) * len,
        };
      },
    };
  });
}

/** Opis rozpoznanych przekrojów przesuwanych ulic, do potwierdzenia przed zapisem. */
export function sectionReport(before: VibeGridData, after: VibeGridData, arcs: PlannedArc[], radius: number): string[] {
  const old = new Map(before.points.map((p) => [p.id, p]));
  const moved = new Set(after.points.filter((p) => { const o = old.get(p.id); return o && (o.x !== p.x || o.y !== p.y); }).map((p) => p.id));
  const found = findSections(before, arcs);
  return streetSegments(after).flatMap(({ line, i, a, b }, n) => {
    if (!moved.has(a) && !moved.has(b)) return [];
    const name = `${after.lines[line].name || '(bez nazwy)'}, odcinek ${i + 1}`;
    const sec = found[n];
    if (!sec?.splines) return [`Przekrój: ${name} — nie rozpoznano splinów wzdłuż osi, zwykłe dopasowanie.`];
    const cut = sec.width > radius * 0.8 ? ` (szerszy niż pozwala zasięg, ustaw co najmniej ${Math.ceil(sec.width / 0.8)} m)` : '';
    return [`Przekrój: ${name} — ${sec.splines} splinów, do ${Math.round(sec.width)} m od osi${cut}.`];
  });
}
