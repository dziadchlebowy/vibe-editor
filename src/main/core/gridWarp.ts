/**
 * Deformacja mapy przy przesuwaniu punktów siatki ulic.
 * Współrzędne: metry świata, x na wschód, y na północ; azymut w ° zgodnie z zegarem od północy.
 */
import { angDelta, deg, rad, type PlannedArc } from '../../shared/arcs.ts';
import type { VibeGridData } from '../../shared/vibeGrid.ts';
import { findSections, sectionFrames } from './streetSection.ts';

export type Warp = (x: number, y: number) => [number, number];

/** Odcinek ulicy (albo samotny punkt: a = b) z przesunięciem obu końców. */
interface Seg { ax: number; ay: number; bx: number; by: number; adx: number; ady: number; bdx: number; bdy: number; moved: boolean }

/**
 * Geometria przy przesuniętej ulicy idzie razem z nią (przesunięcie interpolowane wzdłuż odcinka), a nieprzesunięte
 * punkty i ulice trzymają swoje otoczenie w miejscu. Efekt zanika do zera w odległości `radius` metrów od przesuwanej
 * ulicy i nigdy nie sięga dalej.
 * Gdy podane są spliny (`arcs`), pas ulicy rozpoznany wzdłuż osi jest przebudowywany w układzie tej osi: odległości
 * od niej (szerokości jezdni i chodników) się nie zmieniają, a płynne pole działa tylko poza pasem.
 * Zbyt duże przesunięcie jak na ten zasięg rzuca błąd, bo geometria zawinęłaby się.
 */
export function gridWarp(before: VibeGridData, after: VibeGridData, radius: number, arcs: PlannedArc[] = []): Warp {
  const old = new Map(before.points.map((p) => [p.id, p]));
  const metres = (u: number) => (u + 0.5) * 300;
  const nodes = new Map(after.points.map((p) => {
    const o = old.get(p.id) ?? p;
    return [p.id, { x: metres(o.x), y: metres(o.y), dx: (p.x - o.x) * 300, dy: (p.y - o.y) * 300 }];
  }));
  const segs: Seg[] = [];
  const used = new Set<string>();
  const add = (i: string, j: string): void => {
    const a = nodes.get(i), b = nodes.get(j);
    if (!a || !b) return;
    used.add(i).add(j);
    const shift = Math.max(Math.hypot(a.dx, a.dy), Math.hypot(b.dx, b.dy));
    // powyżej 2/3 zasięgu zanik (smoothstep) zawija geometrię na siebie
    if (shift * 1.5 > radius) {
      throw new Error(`Punkt przesunięto o ${Math.round(shift)} m — przy zasięgu ${radius} m mapa by się zawinęła. Ustaw zasięg co najmniej ${Math.ceil(shift * 1.5)} m albo przesuń mniej. Nic nie zmieniono.`);
    }
    segs.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, adx: a.dx, ady: a.dy, bdx: b.dx, bdy: b.dy, moved: shift > 1e-6 });
  };
  for (const l of after.lines) for (let i = 1; i < l.points.length; i++) add(l.points[i - 1], l.points[i]);
  for (const id of nodes.keys()) if (!used.has(id)) add(id, id);

  const field: Warp = (x, y) => {
    let sum = 0, dx = 0, dy = 0, strength = 0;
    for (const s of segs) {
      const vx = s.bx - s.ax, vy = s.by - s.ay, len2 = vx * vx + vy * vy;
      const t = len2 ? Math.max(0, Math.min(1, ((x - s.ax) * vx + (y - s.ay) * vy) / len2)) : 0;
      const d = Math.hypot(x - s.ax - t * vx, y - s.ay - t * vy);
      const w = 1 / (d * d + 1e-6);
      sum += w;
      dx += w * (s.adx + (s.bdx - s.adx) * t);
      dy += w * (s.ady + (s.bdy - s.ady) * t);
      if (s.moved) {
        const k = Math.min(1, d / radius);
        strength = Math.max(strength, 1 - k * k * (3 - 2 * k));
      }
    }
    return strength ? [x + (strength * dx) / sum, y + (strength * dy) / sum] : [x, y];
  };

  const frames = sectionFrames(before, after);
  // pas najwyżej 0,8 zasięgu, żeby zostało miejsce na płynne przejście
  const strips = findSections(before, arcs).flatMap((sec, i) => {
    const frame = frames[i];
    return frame && sec.width ? [{ frame, width: Math.min(sec.width, radius * 0.8) }] : [];
  });
  if (!strips.length) return field;

  return (x, y) => {
    let cover = 0, sum = 0, dx = 0, dy = 0;
    for (const { frame, width } of strips) {
      const p = frame.at(x, y);
      if (p.d >= radius) continue;
      const k = Math.max(0, Math.min(1, (p.d - width) / (radius - width)));
      const c = 1 - k * k * (3 - 2 * k);
      // na załamaniu rządzi odcinek, w którego zakresie leży punkt
      const weight = (c * Math.max(1e-6, 1 - p.over / 3) ** 4) / (p.d * p.d + 1);
      cover = Math.max(cover, c);
      sum += weight;
      dx += weight * p.dx;
      dy += weight * p.dy;
    }
    const [fx, fy] = field(x, y);
    if (!sum) return [fx, fy];
    return [fx + cover * (x + dx / sum - fx), fy + cover * (y + dy / sum - fy)];
  };
}

/** Zmiana azymutu (°, zgodnie z zegarem) wywołana deformacją w punkcie. */
export function warpTurn(warp: Warp, x: number, y: number): number {
  const e = 0.5;
  const [w, east, s, north] = [warp(x - e, y), warp(x + e, y), warp(x, y - e), warp(x, y + e)];
  // średni obrót lokalny z obu osi (samo ścinanie się znosi)
  return deg(Math.atan2((north[0] - s[0]) - (east[1] - w[1]), (east[0] - w[0]) + (north[1] - s[1])));
}

/**
 * Łuk po deformacji: przechodzi przez przesunięty początek, środek i koniec. Końce wspólne z sąsiednimi splinami
 * trafiają w to samo miejsce, więc jezdnia się nie rozrywa. null, gdy punkty się zlewają.
 */
export function warpArc(a: PlannedArc, warp: Warp): PlannedArc | null {
  const k = a.radius ? 1 / a.radius : 0;
  const at = (s: number): [number, number] => {
    const h = rad(a.heading), phi = h + k * s;
    return warp(
      a.x + (k ? (Math.cos(h) - Math.cos(phi)) / k : Math.sin(h) * s),
      a.y + (k ? (Math.sin(phi) - Math.sin(h)) / k : Math.cos(h) * s),
    );
  };
  const p = at(0), m = at(a.length / 2), q = at(a.length);
  const chord = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (chord < 1e-6 || Math.hypot(m[0] - p[0], m[1] - p[1]) < 1e-6 || Math.hypot(q[0] - m[0], q[1] - m[1]) < 1e-6) return null;
  const hdg = (from: [number, number], to: [number, number]) => deg(Math.atan2(to[0] - from[0], to[1] - from[1]));
  // okrąg przez trzy punkty: kąt skrętu = 2 × załamanie łamanej w punkcie środkowym
  const turn = 2 * angDelta(hdg(p, m), hdg(m, q));
  const half = rad(turn) / 2;
  const straight = Math.abs(half) < 1e-7;
  const length = straight ? chord : (chord * half) / Math.sin(half);
  const radius = straight ? 0 : length / rad(turn);
  return {
    x: p[0],
    y: p[1],
    heading: (((hdg(p, q) - turn / 2) % 360) + 360) % 360,
    length,
    radius: Math.abs(radius) > 1e6 ? 0 : radius,
  };
}
