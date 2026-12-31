import { h } from './dom.ts';
import type { MapGrid } from './mapView.ts';

export function rotatePanel(grid: MapGrid) {
  let points: [number, number][] = [], closed = false;
  const num = () => h('input', { type: 'number', value: '0', step: '1' });
  const addTiles = h('input', { type: 'checkbox', checked: true });
  const angle = num(), dx = num(), dy = num(), msg = h('div', { class: 'status' });
  const say = (t: string) => { msg.textContent = t; msg.style.whiteSpace = 'pre-line'; };
  let data: Awaited<ReturnType<typeof window.ve.rotatePreview>> = { lines: [], points: [] };
  let frame = 0;
  /** Obszar (czerwony) zostaje; obrócone drogi, obiekty i ramka rysują się na niebiesko. */
  const bar = h('progress', { style: 'width:320px', max: '100' });
  const barText = h('div', {});
  // zasłona blokuje edycję i drugi klik w trakcie pracy
  const busy = h('div', { style: 'position:fixed;inset:0;z-index:100;display:grid;place-content:center;gap:8px;background:#0008;color:#fff;text-align:center' }, barText, bar);
  window.ve.onRotateProgress((label, percent) => {
    bar.value = percent;
    barText.textContent = `${label}… ${percent}%`;
  });
  const connect = h('input', { type: 'checkbox' });
  const show = () => {
    grid.setOutline(points, closed);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!closed) return grid.setPreview({ lines: [], points: [] });
      const a = (Number(angle.value) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
      const cx = points.reduce((s, p) => s + p[0] / points.length, 0), cy = points.reduce((s, p) => s + p[1] / points.length, 0);
      const move = ([x, y]: [number, number]): [number, number] => [
        cx + (x - cx) * cos - (y - cy) * sin + Number(dx.value) / 300,
        cy + (x - cx) * sin + (y - cy) * cos + Number(dy.value) / 300,
      ];
      grid.setPreview({ lines: [[...points, points[0]], ...data.lines].map((l) => l.map(move)), points: data.points.map(move) });
    });
  };
  const slider = h('input', { type: 'range', min: '-180', max: '180', value: '0', onInput: () => { angle.value = slider.value; show(); } });
  angle.addEventListener('input', () => { slider.value = angle.value; show(); });
  dx.addEventListener('input', show);
  dy.addEventListener('input', show);
  const reset = () => { points = []; closed = false; data = { lines: [], points: [] }; say(''); show(); };
  async function run(dryRun: boolean): Promise<void> {
    if (!closed) return say('Najpierw zamknij obszar.');
    if (!dryRun && apply.dataset.sure !== '1') {
      apply.dataset.sure = '1';
      apply.textContent = 'Na pewno? Kliknij jeszcze raz';
      return;
    }
    apply.dataset.sure = '';
    apply.textContent = 'Obróć';
    bar.value = 0;
    barText.textContent = 'Przygotowuję…';
    document.body.append(busy);
    let r;
    try {
      r = await window.ve.rotateArea({ poly: points, angle: Number(angle.value), dx: Number(dx.value), dy: Number(dy.value), dryRun, addTiles: addTiles.checked, connect: connect.checked });
    } finally {
      busy.remove();
    }
    if (!r.ok) return say(r.error ?? 'Błąd');
    const text = [`${dryRun ? 'Próba' : 'Gotowe'}: obiekty ${r.objects}, spliny ${r.splines}, zmiana kafla ${r.moved}.`, ...r.warnings, r.backup ? `Kopia: ${r.backup}` : ''].join('\n');
    if (!dryRun) reset();
    say(text);
  }
  const btn = (label: string, onClick: () => void) => h('button', { class: 'btn', onClick }, label);
  const apply = btn('Obróć', () => void run(false));
  const row = (label: string, el: HTMLElement) => h('label', {}, label, el);
  const el = h('div', { class: 'vo-panel' },
    h('fieldset', {}, h('legend', {}, '1. Obszar — klikaj na mapie'),
      btn('Zamknij obszar', () => { if (points.length < 3) return say('Min. 3 punkty.'); closed = true; show(); void window.ve.rotatePreview(points).then((d) => { data = d; show(); }); }), btn('Od nowa', reset)),
    h('fieldset', {}, h('legend', {}, '2. Obrót wokół środka obszaru'),
      row('Kąt (°, przeciwnie do zegara)', angle), slider, row('Przesunięcie na wschód (m)', dx), row('Przesunięcie na północ (m)', dy), h('label', { class: 'tt-check' }, addTiles, 'Dodaj brakujące kafle'), h('label', { class: 'tt-check' }, connect, 'Automatyczne łączenie jezdni')),
    h('fieldset', {}, h('legend', {}, '3. Wykonanie'), btn('Sprawdź (nic nie zapisuje)', () => void run(true)), apply),
    msg);
  return { el, reset, click: (x: number, y: number) => { if (!closed) { points.push([x, y]); show(); } } };
}
