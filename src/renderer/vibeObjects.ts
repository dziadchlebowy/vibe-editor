import { h } from './dom.ts';
import { normalize, uv, validOutline, type Face, type P } from '../shared/vibeObject.ts';
import type { MapGrid } from './mapView.ts';

const face = (): Face => ({ tex: '', su: 4, sv: 3, ou: 0, ov: 0, rot: 0 });

export function vibeObjectsPanel(grid: MapGrid) {
  let points: P[] = [], walls: Face[] = [], roof = face(), sel = 0, closed = false;
  const textures: Record<string, Uint8Array> = {}, images: Record<string, ImageBitmap> = {};
  const cur = () => (sel < walls.length ? walls[sel] : roof);
  const input = (value: string, type = 'text') => h('input', { type, value, style: 'width:100%' });
  const sub = input(localStorage.getItem('voPath') ?? 'VibeObjekty'), name = input(''), height = input('6', 'number'), z = input('0', 'number');
  const canvas = h('canvas', { width: 300, height: 220 }), msg = h('div', { class: 'status' });
  const say = (t: string) => { msg.textContent = t; };
  const which = h('select', { onChange: () => { sel = Number(which.value); sync(); } });
  const keys = ['su', 'sv', 'ou', 'ov', 'rot'] as const;
  const fields = keys.map((k) => {
    const i = input('0', 'number');
    i.step = k === 'rot' ? '5' : '0.1';
    i.addEventListener('input', () => { cur()[k] = Number(i.value); draw(); });
    return i;
  });
  const file = h('input', { type: 'file', accept: '.png,.jpg,.jpeg,.bmp', onChange: async () => {
    const f = file.files?.[0];
    if (!f) return;
    const n = f.name.replace(/[^\w.-]/g, '_');
    textures[n] = new Uint8Array(await f.arrayBuffer());
    images[n] = await createImageBitmap(f);
    cur().tex = n;
    draw();
  } });
  const turn = h('input', { type: 'range', min: '0', max: '360', value: '30', onInput: () => draw() });

  function draw(): void {
    const c = canvas.getContext('2d')!;
    c.resetTransform();
    c.clearRect(0, 0, 300, 220);
    if (!closed) return;
    const o = normalize(points.map(([x, y]): P => [(x - points[0][0]) * 300, (y - points[0][1]) * 300]), walls);
    const a = (Number(turn.value) * Math.PI) / 180, H = Number(height.value);
    const rot = ([x, y]: P): P => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
    const pts = o.points.map(rot);
    const mid = [0, 1].map((k) => (Math.min(...pts.map((p) => p[k])) + Math.max(...pts.map((p) => p[k]))) / 2);
    const s = 180 / Math.max(H, ...pts.map((p) => 2 * Math.hypot(p[0] - mid[0], p[1] - mid[1])));
    const scr = (p: P, t: number): P => [150 + (p[0] - mid[0]) * s, 110 - ((p[1] - mid[1]) * 0.5 + (t - H / 2)) * s];
    const paint = (poly: P[], f: Face, m: DOMMatrix, on: boolean) => {
      c.beginPath();
      poly.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p)));
      c.closePath();
      const img = images[f.tex];
      let fill: string | CanvasPattern = '#bbb';
      if (img && f.su && f.sv) {
        fill = c.createPattern(img, 'repeat')!;
        fill.setTransform(m.scale(f.su, f.sv).rotate(-f.rot).translate(-f.ou, -f.ov).translate(0, 1).scale(1 / img.width, -1 / img.height));
      }
      c.fillStyle = fill;
      c.fill();
      c.strokeStyle = on ? '#e00' : '#333';
      c.lineWidth = on ? 2 : 1;
      c.stroke();
    };
    const n = pts.length;
    pts.map((p, i) => ({ i, p, q: pts[(i + 1) % n] }))
      .filter(({ p, q }) => q[0] > p[0]) // tylko ściany zwrócone do kamery
      .sort((x, y) => y.p[1] + y.q[1] - x.p[1] - x.q[1])
      .forEach(({ i, p, q }) => {
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]), p0 = scr(p, 0), p1 = scr(q, 0);
        const m = new DOMMatrix([(p1[0] - p0[0]) / len, (p1[1] - p0[1]) / len, 0, -s, p0[0], p0[1]]);
        paint([p0, p1, scr(q, H), scr(p, H)], o.walls[i], m, o.walls[i] === cur());
      });
    const origin = scr(rot([0, 0]), H), ex = scr(rot([1, 0]), H), ey = scr(rot([0, 1]), H);
    paint(pts.map((p) => scr(p, H)), roof, new DOMMatrix([ex[0] - origin[0], ex[1] - origin[1], ey[0] - origin[0], ey[1] - origin[1], ...origin]), sel === n);
  }
  function sync(): void {
    keys.forEach((k, i) => { fields[i].value = String(cur()[k]); });
    draw();
  }
  function reset(): void {
    points = []; walls = []; roof = face(); sel = 0; closed = false;
    which.replaceChildren();
    grid.setOutline([], false);
    draw();
  }
  function close(): void {
    if (!validOutline(points)) return say('Obrys: min. 3 punkty, bez przecięć.');
    closed = true;
    walls = points.map(face);
    which.replaceChildren(...[...walls.map((_, i) => `Ściana ${i + 1}`), 'Dach'].map((t, i) => h('option', { value: String(i) }, t)));
    grid.setOutline(points, true);
    sync();
  }
  async function run(create: boolean): Promise<void> {
    if (!create && !closed) return say('Najpierw zamknij obrys.');
    const r = create ? await window.ve.newVibeObject(sub.value, name.value)
      : await window.ve.saveVibeObject(sub.value, { name: name.value, points, walls, roof, textures, height: Number(height.value), z: Number(z.value) });
    say(r.ok ? (create ? 'Utworzono. Klikaj na mapie narożniki.' : 'Zapisano obiekt na kaflu.') : r.error ?? 'Błąd');
    if (r.ok && create) reset();
  }
  const row = (label: string, el: HTMLElement) => h('label', { style: 'display:block' }, label, el);
  const btn = (label: string, onClick: () => void) => h('button', { class: 'btn', onClick }, label);
  height.addEventListener('input', draw);
  sub.addEventListener('change', () => localStorage.setItem('voPath', sub.value));
  const el = h('div', { style: 'position:absolute;right:8px;top:8px;bottom:8px;width:320px;overflow:auto;padding:8px;background:#ece9d8;color:#000;border:1px solid #316ac5' },
    row('Ścieżka w Sceneryobjects', sub), row('Nazwa', name), btn('Nowy', () => void run(true)),
    btn('Zamknij obrys', close), btn('Cofnij punkt', () => { const p = points.slice(0, -1); reset(); points = p; grid.setOutline(p, false); }),
    row('Wysokość (m)', height), row('Poziom podstawy Z (m)', z), canvas, row('Obrót podglądu', turn),
    row('Płaszczyzna', which), row('Tekstura', file),
    ...['Szerokość powtórzenia (m)', 'Wysokość powtórzenia (m)', 'Przesunięcie U', 'Przesunięcie V', 'Obrót UV (°)'].map((l, i) => row(l, fields[i])),
    btn('Zapisz i umieść', () => void run(false)), msg);
  return { el, reset, click: (x: number, y: number) => { if (!closed) { points.push([x, y]); grid.setOutline(points, false); } } };
}
