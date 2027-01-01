import { h } from './dom.ts';
import type { Recent } from '../main/core/project.ts';

/** Ekran powitalny w stylu logowania Windows XP, dopóki nie wybrano projektu. */
export function showWelcome(recent: Recent[]): void {
  const error = h('div', { class: 'xpl-error' });
  const open = async (dir?: string): Promise<void> => {
    const r = await window.ve.openProject(dir);
    if (!r.ok) error.textContent = r.error ?? 'Nie udało się otworzyć projektu.';
  };
  const users = recent.map((p, i) => h('button', { class: 'xpl-user', title: p.dir, onClick: () => void open(p.dir) },
    h('span', { class: `xpl-avatar a${i % 4}` }, p.name.charAt(0).toUpperCase()),
    h('span', { class: 'xpl-text' }, h('span', { class: 'xpl-name' }, p.name), h('span', { class: 'xpl-dir' }, p.dir))));
  document.body.append(h('div', { class: 'xpl' },
    h('div', { class: 'xpl-band' }),
    h('div', { class: 'xpl-main' },
      h('div', { class: 'xpl-brand' }, h('b', {}, 'VibeEditor'), h('span', {}, recent.length ? 'Aby rozpocząć, kliknij swój projekt' : 'Otwórz pierwszy projekt')),
      h('div', { class: 'xpl-list' }, ...users, error)),
    h('div', { class: 'xpl-band bottom' },
      h('button', { class: 'xpl-action', onClick: () => void open() }, h('span', { class: 'xpl-ico green' }, '➜'), 'Otwórz projekt…'),
      h('button', { class: 'xpl-action', onClick: () => void window.ve.windowControl('close') }, h('span', { class: 'xpl-ico red' }, '⏻'), 'Zakończ'))));
  users[0]?.focus();
  document.addEventListener('keydown', (e) => {
    const at = users.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      users[(Math.max(at, 0) + (e.key === 'ArrowDown' ? 1 : users.length - 1)) % users.length]?.focus();
    } else if (/^[1-9]$/.test(e.key) && !e.ctrlKey) users[Number(e.key) - 1]?.click();
  });
}
