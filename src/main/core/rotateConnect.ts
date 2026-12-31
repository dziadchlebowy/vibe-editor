import { arcEnd } from '../../shared/arcs.ts';
import { fmt, planConnector, splineRecord } from './pathLink.ts';

interface Rec { type: string; lines: string[]; tile: number; inside: boolean; index: number }
interface Doc { lines: string[]; changed: boolean }
interface Ctx {
  tiles: { x: number; y: number }[]; docs: (Doc | null)[]; out: Rec[][]; target: Map<Rec, number>;
  splines: Rec[]; byId: Map<string, Rec>; tileAt: (x: number, y: number) => number; cfg: Doc; nextId: number;
}

/** Jak „Complete to…”: rozerwane połączenia (koniec → początek) dostają 1–2 łuki z profilem jezdni. */
export function connectSeams(c: Ctx): { joints: number; splines: number } {
  const res = { joints: 0, splines: 0 };
  const at = c.cfg.lines.findIndex((l) => l.trim().toLowerCase() === '[nextidcode]');
  let id = Math.max(c.nextId, at < 0 ? 0 : Number(c.cfg.lines[at + 1]) || 0);
  const pose = (r: Rec, end: boolean) => {
    const t = c.tiles[c.target.get(r) ?? r.tile], v = (i: number) => Number(r.lines[i]);
    const start = { x: t.x * 300 + v(6), y: t.y * 300 + v(8), heading: v(9) };
    const p = end ? arcEnd({ ...start, length: v(10), radius: v(11) }) : start;
    return { ...p, z: v(7) + (end ? v(14) : 0), pitch: v(end ? 13 : 12), skew: v(end ? 18 : 17) };
  };
  const touch = (r: Rec, i: number, value: string) => {
    r.lines[i] = value;
    c.docs[c.target.get(r) ?? r.tile]!.changed = true;
  };
  for (const a of c.splines) {
    // prev = linia 4, next = linia 5; A to spline kończący się w szwie
    const bId = a.lines[5]?.trim(), b = c.byId.get(bId);
    if (!b || b.index < 0 || a.inside === b.inside || b.lines[4]?.trim() !== a.lines[3].trim()) continue;
    const from = pose(a, true), to = pose(b, false);
    const gap = Math.hypot(to.x - from.x, to.y - from.y);
    if (gap < 0.05) continue;
    const plan = planConnector(from, to, 0);
    // zbyt długi albo skręcający o ponad 90° łuk to pętla, a nie połączenie
    if (typeof plan === 'string' || plan.reduce((n, p) => n + p.length, 0) > gap * 2 + 20 || plan.some((p) => p.radius && Math.abs(p.length / p.radius) > Math.PI / 2)) continue;
    const places = plan.map((p) => c.tileAt(p.x, p.y));
    if (places.some((t) => t < 0 || !c.docs[t])) continue;
    const ids = plan.map(() => String(id++));
    plan.forEach((p, i) => {
      const t = c.tiles[places[i]];
      const lines = splineRecord({ ...p, id: ids[i], prev: ids[i - 1] ?? a.lines[3].trim(), next: ids[i + 1] ?? bId,
        xLocal: p.x - t.x * 300, yLocal: p.y - t.y * 300, mirror: a.lines.some((l) => l.trim() === 'mirror') });
      lines[2] = a.lines[2]; // profil jezdni zamiast invis_street
      lines[9] = fmt(((p.heading % 360) + 360) % 360);
      c.out[places[i]].push({ type: 'spline_h', lines, tile: places[i], inside: false, index: 0 });
      c.docs[places[i]]!.changed = true;
    });
    touch(a, 5, ids[0]);
    touch(b, 4, ids.at(-1)!);
    res.joints++;
    res.splines += plan.length;
  }
  if (res.joints && at >= 0) {
    c.cfg.lines[at + 1] = String(id);
    c.cfg.changed = true;
  }
  return res;
}
