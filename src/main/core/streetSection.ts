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
 * Gładka oś ulicy (Catmull-Rom przez punkty siatki): kierunek jest ciągły także w punktach, więc przebudowana
 * według niej geometria nie dostaje załamań.
 */
export function axisCurve(points: V[], ends: (V | undefined)[] = []) {
  const dir = (i: number): V => {
    const fixed = i === 0 ? ends[0] : i === points.length - 1 ? ends[1] : undefined;
    if (fixed) return fixed;
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  const chords = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
  /** Punkt i jednostkowa styczna odcinka `i` przy parametrze t ∈ [0, 1]. */
  const at = (i: number, t: number): { x: number; y: number; tx: number; ty: number } => {
    const p = points[i], q = points[i + 1], m = dir(i), n = dir(i + 1), c = chords[i];
    const t2 = t * t, t3 = t2 * t;
    const h = [2 * t3 - 3 * t2 + 1, t3 - 2 * t2 + t, -2 * t3 + 3 * t2, t3 - t2];
    const g = [6 * t2 - 6 * t, 3 * t2 - 4 * t + 1, -6 * t2 + 6 * t, 3 * t2 - 2 * t];
    const mix = (w: number[], k: 0 | 1) => w[0] * p[k] + w[1] * c * m[k] + w[2] * q[k] + w[3] * c * n[k];
    const vx = mix(g, 0), vy = mix(g, 1), l = Math.hypot(vx, vy) || 1;
    return { x: mix(h, 0), y: mix(h, 1), tx: vx / l, ty: vy / l };
  };
  const samples = chords.flatMap((_c, i) => Array.from({ length: 17 }, (_v, k) => ({ i, t: k / 16, ...at(i, k / 16) })));
  /** Najbliższy punkt osi. */
  const project = (x: number, y: number) => {
    let best = samples[0], bd = Infinity;
    for (const q of samples) {
      const d = (x - q.x) ** 2 + (y - q.y) ** 2;
      if (d < bd) (bd = d, (best = q));
    }
    const { i } = best;
    let lo = Math.max(0, best.t - 1 / 16), hi = Math.min(1, best.t + 1 / 16);
    for (let k = 0; k < 30; k++) {
      const mid = (lo + hi) / 2, q = at(i, mid);
      if ((x - q.x) * q.tx + (y - q.y) * q.ty > 0) lo = mid;
      else hi = mid;
    }
    const t = (lo + hi) / 2, q = at(i, t);
    const u = (x - q.x) * q.ty - (y - q.y) * q.tx; // odległość od osi ze znakiem (w prawo +)
    const beyond = (x - q.x) * q.tx + (y - q.y) * q.ty;
    const over = (i === 0 && t < 1e-6) || (i === chords.length - 1 && t > 1 - 1e-6) ? Math.abs(beyond) : 0;
    return { i, t, u, over, d: Math.hypot(x - q.x, y - q.y), tx: q.tx, ty: q.ty };
  };
  return { at, project, dir };
}

const pointsOf = (data: VibeGridData) => new Map(data.points.map((p) => [p.id, [metres(p.x), metres(p.y)] as V]));

/**
 * Dla każdego odcinka (w kolejności streetSegments): ile splinów biegnie wzdłuż niego i do jakiej odległości od osi
 * sięga ciągły przekrój, rosnący od osi na zewnątrz. width 0 = brak splinów przy osi.
 */
export function findSections(data: VibeGridData, arcs: PlannedArc[]): { width: number; splines: number }[] {
  const pts = pointsOf(data);
  const mids = arcs.map((a) => arcEnd({ ...a, length: a.length / 2 }));
  return data.lines.flatMap((l) => {
    const points = l.points.map((id) => pts.get(id)).filter((p): p is V => !!p);
    if (points.length < 2) return [];
    const curve = axisCurve(points);
    const offsets: number[][] = points.slice(1).map(() => []);
    for (const m of mids) {
      const p = curve.project(m.x, m.y);
      const hdg = deg(Math.atan2(p.tx, p.ty));
      // równoległe w obie strony (jezdnie przeciwne mają azymut o 180° inny)
      if (!p.over && Math.abs(p.u) <= 40 && Math.min(angDiff(m.heading, hdg), angDiff(m.heading, hdg + 180)) < 20) offsets[p.i].push(Math.abs(p.u));
    }
    return offsets.map((list) => {
      let width = 0, splines = 0;
      for (const u of list.sort((i, j) => i - j)) {
        if (u - width > MAX_GAP) break;
        width = u;
        splines++;
      }
      return { width: splines ? width + 3 : 0, splines };
    });
  });
}

export interface SectionFrame {
  /** Przesunięcie punktu wynikające z przebudowy pasa, odległość od osi, o ile wystaje za końce ulicy i szerokość pasa obok. */
  at(x: number, y: number): { dx: number; dy: number; d: number; over: number; width: number };
}

/** Układy ulic siatki; `widths` w kolejności streetSegments (0 = pas nierozpoznany). */
export function sectionFrames(before: VibeGridData, after: VibeGridData, widths: number[], arcs: PlannedArc[] = []): SectionFrame[] {
  const next = pointsOf(after);
  const prev = new Map([...next, ...pointsOf(before)]);
  let n = 0;
  return after.lines.flatMap((l) => {
    const ids = l.points.filter((id) => next.has(id));
    if (ids.length < 2) return [];
    const own = widths.slice(n, (n += ids.length - 1));
    if (!own.some((w) => w > 0)) return [];
    // szerokość w punktach (szerszy z sąsiednich odcinków), żeby pas zmieniał się płynnie
    const node = ids.map((_id, i) => Math.max(own[i - 1] ?? 0, own[i] ?? 0));
    const was = ids.map((id) => prev.get(id)!), now = ids.map((id) => next.get(id)!);
    const a = axisCurve(was);
    // jeśli za nieruchomym końcem ulica ma dalszy ciąg, wychodzi z niego w dawnym kierunku, żeby go nie załamać
    const continues = (i: number): boolean => {
      const t = a.dir(i), out = i ? 1 : -1, reach = node[i];
      return arcs.some((arc) => [arc, arcEnd(arc)].some((p) => {
        const x = p.x - was[i][0], y = p.y - was[i][1], ahead = (x * t[0] + y * t[1]) * out;
        return ahead > 3 && ahead < 60 && Math.abs(x * t[1] - y * t[0]) <= reach;
      }));
    };
    const fixed = (i: number) => (was[i][0] === now[i][0] && was[i][1] === now[i][1] && continues(i) ? a.dir(i) : undefined);
    const b = axisCurve(now, [fixed(0), fixed(ids.length - 1)]);
    return [{
      at(x: number, y: number) {
        const p = a.project(x, y), q = a.at(p.i, p.t), r = b.at(p.i, p.t);
        return {
          dx: r.x - q.x + p.u * (r.ty - q.ty),
          dy: r.y - q.y - p.u * (r.tx - q.tx),
          d: p.d,
          over: p.over,
          width: node[p.i] + (node[p.i + 1] - node[p.i]) * p.t,
        };
      },
    }];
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
