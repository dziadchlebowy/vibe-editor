import { h } from './dom.ts';
import type { OkResult } from '../shared/types.ts';
import type { BackgroundInfo } from '../shared/background.ts';

/** Karta ustawień z tłem mapy i podglądem na tle siatki kafli. */
export function backgroundSettings(onChange: () => void) {
  let info: BackgroundInfo | null = null;
  let initial = '';
  let image: ImageBitmap | null = null;
  const canvas = h('canvas', { width: '480', height: '320', style: 'width:100%;border:1px solid #888' });
  const file = h('div', { class: 'hint' });
  const enabled = h('input', { type: 'checkbox' });
  const keep = h('input', { type: 'checkbox', checked: true });
  const num = () => h('input', { type: 'number', step: 'any' });
  const w = num(), ht = num(), x = num(), y = num();

  const draw = (): void => {
    const c = canvas.getContext('2d');
    if (!c) return;
    c.clearRect(0, 0, canvas.width, canvas.height);
    if (!info) return;
    const { bg, tiles } = info;
    const boxes = tiles.map(([tx, ty]) => [tx * 300, ty * 300, 300, 300]);
    if (image) boxes.push([bg.x, bg.y, bg.w, bg.h]);
    if (!boxes.length) return;
    const x0 = Math.min(...boxes.map((b) => b[0])), x1 = Math.max(...boxes.map((b) => b[0] + b[2]));
    const y0 = Math.min(...boxes.map((b) => b[1])), y1 = Math.max(...boxes.map((b) => b[1] + b[3]));
    const k = Math.min(canvas.width / (x1 - x0), canvas.height / (y1 - y0));
    const at = (bx: number, by: number, bw: number, bh: number) => [(bx - x0) * k, canvas.height - (by + bh - y0) * k, bw * k, bh * k] as const;
    if (image && bg.enabled) c.drawImage(image, ...at(bg.x, bg.y, bg.w, bg.h));
    c.strokeStyle = '#ff5000';
    for (const [tx, ty] of tiles) c.strokeRect(...at(tx * 300, ty * 300, 300, 300));
  };
  const fill = (): void => {
    if (!info) return;
    const { bg } = info;
    enabled.checked = bg.enabled;
    [w.value, ht.value, x.value, y.value] = [bg.w, bg.h, bg.x, bg.y].map(String);
    file.textContent = bg.file ? `${bg.file}${info.path ? '' : ' (brak pliku)'}` : 'Nie wybrano pliku.';
  };
  const show = async (): Promise<void> => {
    fill();
    const data = info?.path ? await window.ve.readUnderlay(info.path) : null;
    image = data ? await createImageBitmap(new Blob([data as BlobPart])).catch(() => null) : null;
    draw();
  };
  for (const input of [enabled, w, ht, x, y]) {
    input.addEventListener('input', () => {
      if (!info) return;
      const bg = info.bg, ratio = image ? image.height / image.width : bg.h / bg.w;
      Object.assign(bg, { enabled: enabled.checked, w: Number(w.value), h: Number(ht.value), x: Number(x.value), y: Number(y.value) });
      if (keep.checked && ratio && input === w) ht.value = String((bg.h = Math.round(bg.w * ratio * 100) / 100));
      if (keep.checked && ratio && input === ht) w.value = String((bg.w = Math.round((bg.h / ratio) * 100) / 100));
      draw();
    });
  }
  const pick = h('button', { class: 'btn', type: 'button', onClick: async () => {
    if (!info) return;
    const next = await window.ve.pickBackground(info.bg);
    if (next) {
      info = next;
      await show();
      onChange();
    }
  } }, 'Wybierz plik…');
  const field = (label: string, input: HTMLElement) => h('div', { class: 'field' }, h('label', {}, label), input);
  const el = h('div', { class: 'dlg-panel' },
    h('label', { class: 'check' }, enabled, 'Pokazuj backgroundimage'), pick, file,
    field('Szerokość (m)', w), field('Wysokość (m)', ht), h('label', { class: 'check' }, keep, 'Zachowaj proporcje obrazu'),
    field('Przesunięcie X (m, na wschód)', x), field('Przesunięcie Y (m, na północ)', y), canvas);
  void window.ve.getBackground().then(async (r) => {
    info = r;
    initial = JSON.stringify(r?.bg);
    await show();
    onChange();
  });
  return {
    el,
    changed: () => !!info && JSON.stringify(info.bg) !== initial,
    save: async (): Promise<OkResult> => (info ? window.ve.saveBackground(info.dir, info.bg) : { ok: true }),
  };
}
