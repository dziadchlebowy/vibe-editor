import { h } from './dom.ts';
import { normalize, uv, validOutline, type Face, type P, type PlacedVibe, type Ref } from '../shared/vibeObject.ts';
import type { MapGrid } from './mapView.ts';

const face = (): Face => ({ tex: '', su: 4, sv: 3, ou: 0, ov: 0, rot: 0 });

function inside(x: number, y: number, p: P[]): boolean {
  return p.reduce((odd, a, i) => {
    const b = p[(i + 1) % p.length];
    return (a[1] > y) !== (b[1] > y) && x < a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]) ? !odd : odd;
  }, false);
}

export function vibeObjectsPanel(grid: MapGrid) {
  let points: P[] = [], walls: Face[] = [], roof = face(), sel = 0, closed = false;
  const textures: Record<string, Uint8Array> = {}, images: Record<string, ImageBitmap> = {};
  let edit: Ref | undefined, picked = -1; // picked: -1 nic, -2 cały budynek
  const cur = () => (sel < walls.length ? walls[sel] : roof);
  const input = (value: string, type = 'text') => h('input', { type, value, style: 'width:100%' });
  const sub = input(localStorage.getItem('voPath') ?? 'VibeObjekty'), name = input(''), height = input('6', 'number'), z = input('0', 'number');
  const canvas = h('canvas', { width: 300, height: 220 }), msg = h('div', { class: 'status' });
  const say = (t: string) => { msg.textContent = t; };
  const which = h('select', { onChange: () => { sel = Number(which.value); file.value = ''; face2camera(); sync(); } });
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
    const bytes = new Uint8Array(await f.arrayBuffer());
    const dot = f.name.lastIndexOf('.'), base = f.name.slice(0, dot).replace(/[^\w-]/g, '_'), ext = f.name.slice(dot).toLowerCase();
    let n = base + ext; // ta sama nazwa, inny obraz → nowy plik, żeby nie podmienić innej ściany
    for (let i = 2; textures[n] && (textures[n].length !== bytes.length || textures[n].some((v, k) => v !== bytes[k])); i++) n = `${base}_${i}${ext}`;
    textures[n] = bytes;
    images[n] = await createImageBitmap(f);
    cur().tex = n;
    draw();
  } });
  const turn = h('input', { type: 'range', min: '0', max: '360', value: '30', onInput: () => draw() });

  const mean = (k: 0 | 1) => points.reduce((s, p) => s + p[k] / points.length, 0); // ten sam środek co w .o3d
  const texName = h('div', {});
  /** Obraca podgląd tak, żeby wybrana ściana była przodem. */
  function face2camera(): void {
    if (!closed || sel >= walls.length) return;
    const n = points.length, a = points[sel], b = points[(sel + 1) % n];
    const ccw = points.reduce((s, p, i) => s + p[0] * (points[(i + 1) % n][1] - p[1]) - p[1] * (points[(i + 1) % n][0] - p[0]), 0) > 0;
    const dir = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI + (ccw ? 0 : 180);
    turn.value = String(Math.round((360 - dir + 20 + 720) % 360));
  }
  function draw(): void {
    texName.textContent = `Tekstura płaszczyzny: ${cur().tex || 'brak'}${cur().tex && !images[cur().tex] ? ' (nie znaleziono w folderze texture)' : ''}`;
    editStep.hidden = !closed;
    outlineStep.hidden = closed;
    const c = canvas.getContext('2d')!;
    c.resetTransform();
    c.clearRect(0, 0, 300, 220);
    if (!closed) return;
    const o = normalize(points.map(([x, y]): P => [(x - mean(0)) * 300, (y - mean(1)) * 300]), walls);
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
    points = []; walls = []; roof = face(); sel = 0; closed = false; edit = undefined; picked = -1;
    for (const k of Object.keys(textures)) { delete textures[k]; delete images[k]; }
    which.replaceChildren();
    grid.setOutline([], false);
    draw();
  }
  function close(): void {
    if (!validOutline(points)) return say('Obrys: min. 3 punkty, bez przecięć.');
    closed = true;
    walls = points.map(face);
    showFaces();
  }
  function showFaces(): void {
    which.replaceChildren(...[...walls.map((_, i) => `Ściana ${i + 1}`), 'Dach'].map((t, i) => h('option', { value: String(i) }, t)));
    grid.setOutline(points, true);
    sync();
  }
  async function open(o: PlacedVibe): Promise<void> {
    reset();
    ({ roof } = o);
    points = [...o.points]; walls = o.walls; closed = true; edit = { tile: o.tile, id: o.id };
    sub.value = o.sub; name.value = o.name; height.value = String(o.height); z.value = String(o.z);
    for (const [n, bytes] of Object.entries(o.textures)) {
      textures[n] = bytes;
      images[n] = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
    }
    showFaces();
    say(`Edycja „${o.name}”: klik w narożnik, potem w nowe miejsce.`);
  }
  function click(x: number, y: number): void {
    const hit = grid.placed.find((o) => o.id !== edit?.id && inside(x, y, o.points));
    if (picked !== -1) {
      const c = points.reduce((s, p): P => [s[0] + p[0] / points.length, s[1] + p[1] / points.length], [0, 0] as P);
      const next = points.map((p, i): P => (picked === -2 ? [p[0] + x - c[0], p[1] + y - c[1]] : i === picked ? [x, y] : p));
      if (!validOutline(next)) return say('Obrys nie może się przecinać.');
      points = next;
      picked = -1;
      grid.setOutline(points, true);
      draw();
    } else if (closed) {
      picked = points.findIndex((p) => Math.hypot(p[0] - x, p[1] - y) * 300 < 2);
      if (picked >= 0) say('Kliknij nowe położenie narożnika.');
      else if (hit) void open(hit);
    } else if (!points.length && hit) void open(hit);
    else {
      points.push([x, y]);
      grid.setOutline(points, false);
    }
  }
  async function run(create: boolean): Promise<void> {
    if (!create && !closed) return say('Najpierw zamknij obrys.');
    const r = create ? await window.ve.newVibeObject(sub.value, name.value)
      : await window.ve.saveVibeObject(sub.value, { edit, name: name.value, points, walls, roof, textures, height: Number(height.value), z: Number(z.value) });
    say(r.ok ? (create ? 'Utworzono. Klikaj na mapie narożniki.' : 'Zapisano obiekt na kaflu.') : r.error ?? 'Błąd');
    if (!r.ok) return;
    if (create) reset();
    else if ('ref' in r) edit = r.ref as Ref;
    grid.setPlaced(await window.ve.listVibeObjects());
  }
  const row = (label: string, el: HTMLElement) => h('label', { style: 'display:block' }, label, el);
  const btn = (label: string, onClick: () => void) => h('button', { class: 'btn', onClick }, label);
  height.addEventListener('input', draw);
  sub.addEventListener('change', () => localStorage.setItem('voPath', sub.value));
  const group = (title: string, ...children: HTMLElement[]) => h('fieldset', {}, h('legend', {}, title), ...children);
  const grid2 = (...children: HTMLElement[]) => h('div', { class: 'vo-grid' }, ...children);
  const save = btn('Zapisz i umieść', () => void run(false));
  save.classList.add('primary');
  const outlineStep = group('2. Obrys — klikaj narożniki na mapie',
    btn('Cofnij punkt', () => { if (edit) return; const p = points.slice(0, -1); reset(); points = p; grid.setOutline(p, false); }),
    btn('Gotowe, zamknij obrys', close));
  const editStep = group('3. Wygląd',
    grid2(row('Wysokość (m)', height), row('Poziom Z (m)', z)),
    canvas, row('Obrót podglądu', turn),
    row('Ściana lub dach', which), row('Tekstura', file), texName,
    grid2(...['Szerokość wzoru (m)', 'Wysokość wzoru (m)', 'Przesunięcie U', 'Przesunięcie V', 'Obrót (°)'].map((l, i) => row(l, fields[i]))),
    btn('Przesuń budynek', () => { picked = -2; say('Kliknij nowy środek budynku.'); }),
    save);
  const el = h('div', { class: 'vo-panel' },
    group('1. Budynek', row('Nazwa', name), btn('Nowy', () => void run(true)),
      h('details', {}, h('summary', {}, 'Zaawansowane'), row('Ścieżka w Sceneryobjects', sub))),
    outlineStep, editStep, msg);
  editStep.hidden = true;
  return { el, reset, click };
}
