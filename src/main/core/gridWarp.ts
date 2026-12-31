import type { VibeGridData } from '../../shared/vibeGrid.ts';
import { arcEnd, deg, rad, type PlannedArc } from '../../shared/arcs.ts';

export type Warp = (x: number, y: number) => [number, number];

/**
 * Pole przesunięć (metry świata) z różnicy dwóch siatek. Odległościowo ważona interpolacja po odcinkach ulic
 * i punktach: na linii przesunięcie jest dokładne, a dalej niż radius zanika do zera.
 */
export function gridWarp(before: VibeGridData, after: VibeGridData, radius: number): Warp {
  const old = new Map(before.points.map((p) => [p.id, p]));
  const node = new Map(after.points.flatMap((p) => {
    const o = old.get(p.id);
    return o ? [[p.id, { x: (o.x + 0.5) * 300, y: (o.y + 0.5) * 300, dx: (p.x - o.x) * 300, dy: (p.y - o.y) * 300 }] as const] : [];
  }));
  const segs = before.lines.flatMap((l) => l.points.slice(1).flatMap((id, i) => {
    const a = node.get(l.points[i]), b = node.get(id);
    return a && b ? [[a, b] as const] : [];
  }));
  for (const n of node.values()) segs.push([n, n]);
  return (x, y) => {
    let sw = 0, sx = 0, sy = 0, near = Infinity;
    for (const [a, b] of segs) {
      const vx = b.x - a.x, vy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (y - a.y) * vy) / (vx * vx + vy * vy || 1)));
      const d = Math.hypot(x - a.x - vx * t, y - a.y - vy * t);
      if (d >= radius) continue;
      const w = 1 / (d * d + 1e-6);
      near = Math.min(near, d);
      sw += w;
      sx += w * (a.dx + (b.dx - a.dx) * t);
      sy += w * (a.dy + (b.dy - a.dy) * t);
    }
    if (!sw) return [x, y];
    const q = near / radius, fade = 1 - q * q * (3 - 2 * q);
    return [x + (sx / sw) * fade, y + (sy / sw) * fade];
  };
}

/** Nowy łuk przez przekształcone: początek, środek i koniec starego. */
export function warpArc(a: PlannedArc, warp: Warp): PlannedArc {
  const half = arcEnd({ ...a, length: a.length / 2 }), end = arcEnd(a);
  const s = warp(a.x, a.y), m = warp(half.x, half.y), e = warp(end.x, end.y);
  const ux = e[0] - s[0], uy = e[1] - s[1], c = Math.hypot(ux, uy);
  if (c < 0.01) return { ...a, x: s[0], y: s[1] };
  const left = ((m[0] - s[0]) * -uy + (m[1] - s[1]) * ux) / c;
  const theta = 2 * Math.atan((2 * left) / c);
  const flat = Math.abs(theta) < 1e-4;
  return {
    x: s[0], y: s[1],
    heading: (deg(Math.atan2(ux, uy) - theta) + 360) % 360,
    length: flat ? c : (c * theta) / Math.sin(theta),
    radius: flat ? 0 : c / (2 * Math.sin(theta)),
  };
}

/** Zmiana azymutu (°) w punkcie. */
export function warpTurn(warp: Warp, x: number, y: number): number {
  const a = warp(x, y), b = warp(x, y + 0.5);
  return deg(Math.atan2(b[0] - a[0], b[1] - a[1]));
}
