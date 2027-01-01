import { h } from './dom.ts';
import type { Recent } from '../main/core/project.ts';

/** Ekran powitalny zasłaniający program, dopóki nie wybrano projektu. */
export function showWelcome(recent: Recent[]): void {
  const error = h('div', { class: 'status' });
  const open = async (dir?: string): Promise<void> => {
    const r = await window.ve.openProject(dir);
    if (!r.ok) error.textContent = r.error ?? 'Nie udało się otworzyć projektu.';
  };
  document.body.append(h('div', { style: 'position:fixed;inset:30px 0 0 0;z-index:100;overflow:auto;padding:16px;background:var(--bg, #ece9d8)' },
    h('h2', {}, 'Witaj w VibeEditor'),
    ...(recent.length ? recent.map((p) => h('button', { class: 'btn', style: 'display:block;width:100%;text-align:left;margin-bottom:6px', onClick: () => void open(p.dir) },
      h('b', {}, p.name), h('div', { class: 'hint' }, p.dir))) : [h('p', {}, 'Brak ostatnich projektów.')]),
    h('button', { class: 'btn primary', onClick: () => void open() }, '📂 Otwórz projekt…'),
    error));
}
