/**
 * Dopasowanie splinów do zdeformowanej mapy: spline zastępują łuki o wspólnej stycznej (w razie potrzeby kilka),
 * a wszystko, co się do niego odwołuje (trasy .ttr, przystanki .ttp), dostaje te same odcinki.
 */
import { angDiff, arcEnd, biarc, deg, rad, type PlannedArc } from '../../shared/arcs.ts';
import { parseSliProfile } from '../../shared/sli.ts';
import { warpArc, type Warp } from './gridWarp.ts';

export interface Piece extends PlannedArc {
  /** Zakres długości oryginalnego splinu, który ten łuk zastępuje. */
  s0: number;
  s1: number;
  /** Nie udało się dopasować bez ciasnego łuku. */
  rough?: boolean;
}

/** Dopuszczalny błąd krawędzi profilu (m) i najkrótszy kawałek, który jeszcze dzielimy. */
const TOLERANCE = 0.04;
const MIN_SPLIT = 4;
/** Krawężniki tniemy gęsto, żeby przylegały do jezdni. */
const CURB = { length: 5, tolerance: 0.02, minSplit: 3 };
/** Deformacja może dodać splinowi najwyżej tyle krzywizny (1/m); ciaśniejszy łuk to pętla, nie dopasowanie. */
const MAX_BEND = 1 / 40;
/** Krótszych łuków nie tworzymy (chyba że sam odcinek jest krótki). */
const MIN_ARC = 1.5;
/** Tyle wolno odejść od deformacji, żeby uniknąć ostrego łuku. */
const MAX_SMOOTHING = 0.3;

/** Krawężnik poznajemy po wysokości profilu: ma ściankę (kolejne punkty prawie nad sobą, na różnych wysokościach). */
export function isCurb(text: string | null): boolean {
  return (text ?? '').split(/^\s*\[profile\]\s*$/im).slice(1).some((block) => {
    const points = block.split(/^\s*\[profilepnt\]\s*$/im).slice(1).map((p) => p.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 2).map((v) => Number(v.replace(',', '.'))));
    return points.some(([x, y], i) => i > 0 && Math.abs(x - points[i - 1][0]) < 0.06 && Math.abs(y - points[i - 1][1]) >= 0.05);
  });
}

/** Skrajne krawędzie profilu .sli względem osi (po odbiciu splinu zamieniają strony). */
export function profileEdges(text: string | null, mirror: boolean): number[] {
  const xs = text ? parseSliProfile(text).bands.flatMap((b) => [b.x0, b.x1]) : [];
  if (!xs.length) return [0];
  const [a, b] = [Math.min(...xs), Math.max(...xs)];
  return mirror ? [0, -a, -b] : [0, a, b];
}

/** Punkt i azymut na oryginale w odległości s od początku. */
const along = (a: PlannedArc, s: number) => arcEnd({ ...a, length: s });
/** Punkt odsunięty o u w prawo od osi. */
const aside = (p: { x: number; y: number; heading: number }, u: number): [number, number] => [p.x + u * Math.cos(rad(p.heading)), p.y - u * Math.sin(rad(p.heading))];

/** Odległość od łuku ze znakiem (w prawo +) dla punktu leżącego obok niego; null, gdy leży poza jego końcami. */
function offsetFrom(a: PlannedArc, x: number, y: number): number | null {
  const h = rad(a.heading), dx = x - a.x, dy = y - a.y;
  const ahead = dx * Math.sin(h) + dy * Math.cos(h), right = dx * Math.cos(h) - dy * Math.sin(h);
  if (!a.radius) return ahead >= -0.5 && ahead <= a.length + 0.5 ? right : null;
  const r = a.radius, side = Math.sign(r);
  const turned = Math.atan2(ahead, Math.abs(r) - side * right); // kąt od początku łuku
  const s = turned * Math.abs(r);
  return s >= -0.5 && s <= a.length + 0.5 ? side * (Math.abs(r) - Math.hypot(ahead, right - r)) : null;
}

/** Łuki zastępujące spline po deformacji. Sąsiedzi liczą wspólny koniec z tych samych danych, więc styczna się zgadza. */
export function fitSpline(a: PlannedArc, warp: Warp, edges: number[], curb = false): Piece[] {
  const pose = (s: number) => {
    const p = along(a, s), h = rad(p.heading), e = 0.25;
    const q = warp(p.x, p.y);
    const f = warp(p.x + e * Math.sin(h), p.y + e * Math.cos(h)), b = warp(p.x - e * Math.sin(h), p.y - e * Math.cos(h));
    return { x: q[0], y: q[1], heading: (deg(Math.atan2(f[0] - b[0], f[1] - b[1])) + 360) % 360 };
  };
  // szerokość pasa po deformacji: w pasie ulicy bez zmian, poza nim pole może ją lekko rozciągać
  const width = (s: number, u: number): number => {
    const o = along(a, s), c = pose(s), q = warp(...aside(o, u));
    return (q[0] - c.x) * Math.cos(rad(c.heading)) - (q[1] - c.y) * Math.sin(rad(c.heading));
  };
  const tolerance = curb ? CURB.tolerance : TOLERANCE, minSplit = curb ? CURB.minSplit : MIN_SPLIT;
  const limit = (a.radius ? 1 / Math.abs(a.radius) : 0) + MAX_BEND;
  const number = (arcs: PlannedArc[], s0: number, s1: number): Piece[] => {
    const total = arcs.reduce((n, p) => n + p.length, 0);
    let done = 0;
    return arcs.map((p) => {
      const from = s0 + ((s1 - s0) * done) / total;
      done += p.length;
      return { ...p, s0: from, s1: s0 + ((s1 - s0) * done) / total };
    });
  };
  /** Największe odejście łuków od zdeformowanych krawędzi profilu. */
  const deviation = (arcs: PlannedArc[], s0: number, s1: number): number => {
    let worst = 0;
    for (let i = 1; i < 8; i++) {
      const s = s0 + ((s1 - s0) * i) / 8;
      for (const u of edges) {
        const want = u ? width(s, u) : 0;
        const [x, y] = warp(...aside(along(a, s), u));
        const got = arcs.flatMap((arc) => offsetFrom(arc, x, y) ?? []);
        if (got.length) worst = Math.max(worst, Math.min(...got.map((g) => Math.abs(g - want))));
      }
    }
    return worst;
  };
  const fit = (s0: number, s1: number, depth: number): Piece[] => {
    const arcs = biarc(pose(s0), pose(s1));
    const shortest = Math.min(MIN_ARC, (s1 - s0) / 3);
    const ok = typeof arcs !== 'string' && arcs.every((p) => (!p.radius || 1 / Math.abs(p.radius) <= limit) && p.length >= shortest);
    const off = typeof arcs === 'string' ? Infinity : deviation(arcs, s0, s1);
    const own = ok ? number(arcs as PlannedArc[], s0, s1) : null;
    if (own && off <= tolerance && !(curb && s1 - s0 > CURB.length)) return own;
    if (s1 - s0 > minSplit && depth < 8) {
      const parts = [...fit(s0, (s0 + s1) / 2, depth + 1), ...fit((s0 + s1) / 2, s1, depth + 1)];
      // jeśli cięcie kończy się ostrymi łukami, lepszy jest łagodny łuk odchodzący od deformacji najwyżej o MAX_SMOOTHING
      return own && off <= MAX_SMOOTHING && parts.some((p) => p.rough) ? own : parts;
    }
    if (own && off <= MAX_SMOOTHING) return own;
    // łagodnie się nie da: trzymamy się deformacji (jezdnia i sąsiedzi muszą się zgadzać), ale o tym mówimy
    const one = typeof arcs === 'string' ? warpArc({ ...along(a, s0), length: s1 - s0, radius: a.radius }, warp) : null;
    return number(typeof arcs === 'string' ? (one ? [one] : []) : arcs, s0, s1).map((p) => ({ ...p, rough: true }));
  };
  const pieces = fit(0, a.length, 0);
  // sąsiednie kawałki o tym samym łuku łączymy z powrotem
  const out: Piece[] = [];
  for (const p of pieces) {
    const q = out.at(-1);
    const same = !curb && q && !q.rough === !p.rough && (q.radius ? Math.abs(p.radius / q.radius - 1) < 0.002 : !p.radius) && angDiff(arcEnd(q).heading, p.heading) < 0.05;
    if (same) (q.length += p.length, (q.s1 = p.s1));
    else out.push({ ...p });
  }
  return out;
}

/** Rekordy kawałków z rekordu splinu (x, y już względem kafla docelowego). Pochylenia w plikach OMSI są w %. */
export function pieceRecords(lines: string[], pieces: Piece[], ids: string[], tile: { x: number; y: number }, num: (v: number) => string): string[][] {
  const h = lines[0].trim().toLowerCase() === '[spline_h]';
  const v = (i: number) => Number(lines[i]);
  const L = v(10), p0 = v(12), p1 = v(13), dz = h ? v(14) : (L * (p0 + p1)) / 200;
  // przebieg wysokości: [spline] ma liniowo zmienne pochylenie, [spline_h] krzywą Hermite'a
  const a1 = p0 / 100, e = p1 / 100 - a1;
  const a2 = h ? (3 * (dz - a1 * L) - e * L) / (L * L) : e / (2 * L);
  const a3 = h ? (e * L - 2 * (dz - a1 * L)) / (L * L * L) : 0;
  const height = (s: number) => a1 * s + a2 * s * s + a3 * s * s * s;
  const slope = (s: number) => 100 * (a1 + 2 * a2 * s + 3 * a3 * s * s);
  const ends = h ? [[15, 16], [17, 18]] : [[14, 15], [16, 17]]; // przechyłki i skosy końców
  const offsetAt = h ? 19 : 18; // przesunięcie tekstury
  return pieces.map((p, i) => {
    const out = [...lines];
    const k = (p.s1 - p.s0) / p.length;
    const set = (at: number, val: string) => { if (at < out.length && out[at] !== undefined) out[at] = val; };
    set(3, ids[i]);
    if (i > 0) set(4, ids[i - 1]);
    if (i < pieces.length - 1) set(5, ids[i + 1]);
    set(6, num(p.x - tile.x * 300));
    set(7, num(v(7) + height(p.s0)));
    set(8, num(p.y - tile.y * 300));
    set(9, num(((p.heading % 360) + 360) % 360));
    set(10, num(p.length));
    set(11, num(p.radius));
    set(12, num(slope(p.s0) * k));
    set(13, num(slope(p.s1) * k));
    if (h) set(14, num(height(p.s1) - height(p.s0)));
    ends.forEach(([from, to], pair) => {
      const a = v(from), b = v(to);
      if (pair === 1 && p.radius) {
        if (a || b) (set(from, '0'), set(to, '0')); // na łuku skos zawsze 0
      } else if (a !== b) {
        // skos końca ma w OMSI przeciwny znak niż początku: ta sama płaszczyzna to start = −end
        const last = pair === 1 ? -b : b;
        const at = (s: number) => a + ((last - a) * s) / L;
        set(from, num(at(p.s0)));
        set(to, num(pair === 1 ? -at(p.s1) || 0 : at(p.s1)));
      }
    });
    if (p.s0 > 0 && Number.isFinite(v(offsetAt))) set(offsetAt, num(v(offsetAt) + p.s0));
    return out;
  });
}

export interface SplitSpline {
  ids: string[];
  pieces: Piece[];
  prev: string;
  next: string;
  mirror: boolean;
  sli: string | null;
}

/** Boczne położenie i kierunek n-tej ścieżki .sli. */
function pathInfo(text: string | null, n: number): { off: number; reversed: boolean } | null {
  const blocks = (text ?? '').split(/^\s*\[path\]\s*$/im).slice(1);
  const v = (blocks[n] ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 5).map(Number);
  return v.length === 5 && v.every(Number.isFinite) ? { off: v[1], reversed: v[4] === 1 } : null;
}

interface Entry { at: number; from: number; id: string; path: number; length: number }
/** Gdzie po podziale leży dawny wpis trasy: numer pierwszego nowego wpisu i długości kawałków w kolejności jazdy. */
export interface EntryMap { first: number; lengths: number[] }

/**
 * Wpisy [track_entry] dzielonych splinów zastępuje wpisami kawałków (w kolejności jazdy) i numeruje całość od nowa.
 * `indexOf` daje numer splinu na kaflu po zmianie. Zwraca null, gdy żaden wpis nie dotyczy dzielonego splinu.
 */
export function splitTrack(lines: string[], split: Map<string, SplitSpline>, indexOf: (id: string) => number | null): { lines: string[]; map: EntryMap[]; oldLengths: number[] } {
  const entries: Entry[] = lines.flatMap((l, i) => (l.trim().toLowerCase() === '[track_entry]'
    ? [{ at: i, from: /^\s*\d+:\s*$/.test(lines[i - 1] ?? '') ? i - 1 : i, id: (lines[i + 1] ?? '').trim(), path: Number(lines[i + 2]), length: Number(lines[i + 5]) }]
    : []));
  if (!entries.length) return { lines, map: [], oldLengths: [] };
  const out = lines.slice(0, entries[0].from);
  const map: EntryMap[] = [];
  let n = 0;
  entries.forEach((e, k) => {
    const body = lines.slice(e.at, entries[k + 1]?.from ?? lines.length);
    const s = split.get(e.id);
    let parts: { id: string; length: number }[] = [{ id: e.id, length: e.length }];
    if (s) {
      const info = pathInfo(s.sli, e.path);
      const before = entries[k - 1]?.id, after = entries[k + 1]?.id;
      // kierunek jazdy najpewniej widać po sąsiednich wpisach trasy
      const back = before === s.next || after === s.prev ? true : before === s.prev || after === s.next ? false : (info?.reversed ?? false) !== s.mirror;
      const off = (s.mirror ? -1 : 1) * (info?.off ?? 0);
      parts = s.pieces.map((p, i) => ({ id: s.ids[i], length: p.length * (1 - (p.radius ? off / p.radius : 0)) }));
      if (back) parts.reverse();
    }
    map.push({ first: n, lengths: parts.map((p) => p.length) });
    for (const part of parts) {
      const block = [...body];
      block[1] = part.id;
      const index = indexOf(part.id);
      if (index !== null) block[4] = String(index);
      if (s) block[5] = part.length.toFixed(10);
      if (block.at(-1)?.trim() !== '') block.push('');
      out.push(`   ${n++}:`, ...block);
    }
  });
  return { lines: out, map, oldLengths: entries.map((e) => e.length) };
}

/** Przystanki kursu ([station]: ID, wpis, nazwa, kafel, bok, droga, along, postój) po zmianie numeracji wpisów. */
export function splitStations(lines: string[], map: EntryMap[], oldLengths: number[]): boolean {
  const sum = (a: number[]) => a.reduce((n, v) => n + v, 0);
  const newLengths = map.flatMap((m) => m.lengths);
  let changed = false;
  lines.forEach((l, i) => {
    if (l.trim().toLowerCase() !== '[station]') return;
    const entry = Number(lines[i + 2]), along = Number(lines[i + 7]);
    // droga = długości przed wpisem (entry − 1) + along, zob. routeBases
    const old = map[Math.max(entry - 1, 0)];
    if (!old || !Number.isFinite(along)) return;
    let piece = 0, rest = along;
    while (piece < old.lengths.length - 1 && rest > old.lengths[piece]) rest -= old.lengths[piece++];
    const base = old.first + piece;
    const next = entry === 0 && base === 0 ? 0 : base + 1;
    const route = sum(newLengths.slice(0, Math.max(next - 1, 0))) + rest;
    const shifted = sum(oldLengths.slice(0, Math.max(entry - 1, 0))) + along;
    if (next === entry && Math.abs(route - shifted) < 0.001) return;
    lines[i + 2] = String(next);
    lines[i + 6] = route.toFixed(3);
    lines[i + 7] = rest.toFixed(3);
    changed = true;
  });
  return changed;
}

/**
 * [splineAttachement] (obiekty co `interval` m od `start` przez `range` m) po podziale splinu: każdy kawałek dostaje
 * swoją część szeregu. Linie rekordu: 3 = ID, 7 = start, 11 = interval, 12 = range.
 */
export function splitAttachment(lines: string[], pieces: Piece[], nextId: () => string, num: (v: number) => string): { piece: number; lines: string[] }[] {
  const start = Number(lines[7]), step = Number(lines[11]), range = Number(lines[12]);
  const count = step > 0 && range > 0 ? Math.floor(range / step + 1e-6) + 1 : 1;
  const groups = new Map<number, number[]>();
  for (let k = 0; k < count; k++) {
    const s = start + k * (step || 0);
    const at = pieces.findIndex((p) => s < p.s1);
    const piece = at < 0 ? pieces.length - 1 : at;
    groups.set(piece, [...(groups.get(piece) ?? []), s]);
  }
  return [...groups].map(([piece, list], n) => {
    const p = pieces[piece], k = p.length / (p.s1 - p.s0), out = [...lines];
    if (n) out[3] = nextId();
    out[7] = num((list[0] - p.s0) * k);
    if (count > 1) out[12] = num((list.at(-1)! - list[0]) * k);
    return { piece, lines: out };
  });
}

export interface Joined { lines: string[]; x: number; y: number; changed: boolean }

/**
 * Skosy na stykach z udziałem przebudowanych splinów: przy łuku po obu stronach 0, między prostymi ta sama płaszczyzna
 * cięcia (koniec→początek: przeciwne znaki, jak w plikach OMSI). Zwraca rekordy, które zmieniono.
 */
export function matchSkew<T extends Joined>(records: T[], num: (v: number) => string): Set<T> {
  const byId = new Map(records.map((r) => [r.lines[3].trim(), r]));
  const arc = (r: T) => ({ x: r.x, y: r.y, heading: Number(r.lines[9]), length: Number(r.lines[10]), radius: Number(r.lines[11]) });
  const point = (r: T, end: number) => (end ? arcEnd(arc(r)) : arc(r));
  const field = (r: T, end: number) => (r.lines[0].trim().toLowerCase() === '[spline_h]' ? 17 : 16) + end;
  const touched = new Set<T>();
  const set = (r: T, end: number, value: number) => {
    const at = field(r, end);
    if (r.lines[at] === undefined || Math.abs(Number(r.lines[at]) - value) < 1e-6) return;
    r.lines[at] = num(value || 0);
    touched.add(r);
  };
  for (const a of records) for (const end of [0, 1]) {
    const b = byId.get(a.lines[4 + end]?.trim());
    if (!b || b === a || !(a.changed || b.changed)) continue;
    const here = point(a, end);
    const near = [0, 1].map((e) => { const p = point(b, e); return Math.hypot(p.x - here.x, p.y - here.y); });
    const other = near[0] <= near[1] ? 0 : 1;
    if (near[other] > 0.5) continue;
    if (arc(a).radius || arc(b).radius) (set(a, end, 0), set(b, other, 0));
    else {
      const sign = end !== other ? -1 : 1;
      // wzorem jest spline, którego nie przebudowano
      if (a.changed && !b.changed) set(a, end, sign * Number(b.lines[field(b, other)]));
      else set(b, other, sign * Number(a.lines[field(a, end)]));
    }
  }
  return touched;
}
