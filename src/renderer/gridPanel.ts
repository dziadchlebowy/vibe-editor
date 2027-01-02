import { clear, h } from './dom.ts';
import type { MapGrid } from './mapView.ts';
import type { VibeGridData } from '../shared/vibeGrid.ts';

export function gridPanel(grid: MapGrid) {
  let data: VibeGridData = { points: [], lines: [] };
  let dir: string | null = null; // null = nie wczytano, edycja zablokowana
  let point: string | null = null, line: string | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  const msg = h('div', { class: 'status' });
  const name = h('input', { type: 'text', placeholder: 'Nazwa zaznaczonego elementu' });
  const list = h('div', { style: 'overflow:auto;flex:1' });
  const btn = (label: string, onClick: () => void) => h('button', { class: 'btn', onClick }, label);
  const pending = new Map<string, { x: number; y: number }>(); // pozycje sprzed przeciągnięcia
  const radius = h('input', { type: 'number', value: '60', min: '5', step: '5' });
  const selected = () => data.points.find((p) => p.id === point) ?? data.lines.find((l) => l.id === line);

  const show = (): void => {
    grid.setStreetGrid(data, point, line);
    clear(list);
    const item = (label: string, on: boolean, pick: () => void) =>
      h('button', { class: `btn${on ? ' active' : ''}`, style: 'display:block;width:100%;text-align:left', onClick: () => { pick(); name.value = selected()?.name ?? ''; show(); } }, label);
    list.append(h('b', {}, 'Ulice'), ...data.lines.map((l) => item(`${l.name || '(bez nazwy)'} (${l.points.length} pkt)`, l.id === line, () => { line = l.id; point = null; })));
    list.append(h('b', {}, 'Punkty'), ...data.points.map((p) => item(p.name || '(bez nazwy)', p.id === point, () => { point = p.id; line = null; })));
  };
  const save = (): void => {
    const d = dir, copy = structuredClone(data);
    if (!d) return;
    for (const p of copy.points) Object.assign(p, pending.get(p.id)); // nowe pozycje dopiero po „Zastosuj”
    queue = queue.then(() => window.ve.saveVibeGrid(d, copy)).then((r) => {
      msg.textContent = (r as { ok: boolean; error?: string }).ok ? 'Zapisano.' : `Błąd zapisu: ${(r as { error?: string }).error}`;
    });
  };
  const changed = (): void => { show(); save(); };

  name.addEventListener('change', () => {
    const s = selected();
    if (s) { s.name = name.value.trim(); changed(); }
  });

  const newLine = btn('➕ Nowa ulica', () => {
    if (!dir) return;
    const l = { id: crypto.randomUUID(), name: '', points: point ? [point] : [] };
    data.lines.push(l);
    line = l.id; point = null; name.value = '';
    changed();
    name.focus();
  });
  const done = btn('✔ Zakończ / odznacz', () => { point = line = null; name.value = ''; show(); });
  const back = btn('↶ Cofnij punkt ulicy', () => {
    const l = data.lines.find((x) => x.id === line);
    if (l?.points.pop()) changed();
  });
  const del = btn('🗑 Usuń zaznaczone', () => {
    if (point) {
      data.points = data.points.filter((p) => p.id !== point);
      for (const l of data.lines) l.points = l.points.filter((id) => id !== point);
    } else if (line) data.lines = data.lines.filter((l) => l.id !== line);
    else return;
    point = line = null; name.value = '';
    changed();
  });

  grid.onStreetDrag = (id, from) => {
    if (!pending.has(id)) pending.set(id, from);
    msg.textContent = 'Przesunięcie czeka: „Zastosuj do mapy” albo „Anuluj”.';
    apply.disabled = cancel.disabled = false;
    show();
  };
  const apply = btn('✔ Zastosuj do mapy', async () => {
    const d = dir;
    if (!d) return;
    apply.disabled = cancel.disabled = true;
    await queue;
    const run = (dry: boolean) => window.ve.moveVibeGrid(d, structuredClone(data), Number(radius.value), dry);
    let r = await run(true);
    const shifts = data.points.map((p) => { const o = pending.get(p.id); return o ? Math.hypot(p.x - o.x, p.y - o.y) * 300 : 0; });
    if (r.ok && confirm(`Przesunięte punkty: ${shifts.filter((s) => s > 0).length}, najdalej o ${Math.round(Math.max(0, ...shifts))} m. Zmienić ${r.splines} splinów i ${r.objects} obiektów? Kopia trafi do _vibe_backup.\n\n${r.warnings.filter((w) => /^(Przekrój|Dla płynnych|\d+ splinów)/.test(w)).join('\n')}`)) {
      r = await run(false);
      if (r.ok) { pending.clear(); msg.textContent = r.warnings.join('\n'); show(); return; }
    }
    if (!r.ok) msg.textContent = r.error ?? 'Nie udało się.';
    apply.disabled = cancel.disabled = false;
  });
  const cancel = btn('✖ Anuluj przesunięcie', () => {
    for (const p of data.points) Object.assign(p, pending.get(p.id));
    pending.clear();
    apply.disabled = cancel.disabled = true;
    msg.textContent = '';
    show();
  });
  apply.disabled = cancel.disabled = true;

  const click = (x: number, y: number, maxDist: number): void => {
    if (!dir) return;
    let p = data.points.find((q) => Math.hypot(q.x - x, q.y - y) <= maxDist);
    const created = !p;
    if (!p) data.points.push((p = { id: crypto.randomUUID(), x, y, name: '' }));
    const l = data.lines.find((q) => q.id === line);
    if (l) {
      if (l.points.at(-1) !== p.id) l.points.push(p.id);
      changed();
    } else {
      point = p.id; name.value = p.name;
      if (created) { changed(); name.focus(); } else show();
    }
  };

  const load = async (): Promise<void> => {
    reset();
    await queue;
    const r = await window.ve.loadVibeGrid();
    if (r.ok) { dir = r.dir!; data = r.data!; msg.textContent = ''; show(); }
    else msg.textContent = r.error ?? 'Nie udało się wczytać siatki.';
  };
  const reset = (): void => {
    pending.clear(); apply.disabled = cancel.disabled = true;
    dir = null; point = line = null; name.value = ''; msg.textContent = '';
    data = { points: [], lines: [] };
    clear(list);
    grid.setStreetGrid(data, null, null);
  };

  const el = h('div', { class: 'rt-panel lk-panel' }, name, newLine, done, back, del, h('label', {}, 'Zasięg dopasowania (m) ', radius), apply, cancel, list, msg);
  return { el, load, reset, click };
}
