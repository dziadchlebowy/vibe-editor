import { clear, h } from './dom.ts';
import type { Recent } from '../main/core/project.ts';

/** Menu „Plik” jak w XP: litery dostępu, ostatnie projekty jako „1 Nazwa”, Alt+P, strzałki, Esc. */
export function fileMenu(button: HTMLElement, menu: HTMLElement, recent: Recent[], openSettings: () => void, exportMap: () => void): void {
  const open = (dir?: string): void => void window.ve.openProject(dir).then((r) => r.ok || alert(r.error));
  const item = (key: string, label: string, action: () => void, extra = '', title = '') => {
    const at = label.indexOf(key);
    return h('button', { class: 'menu-item', title, 'data-key': key.toLowerCase(), onClick: action },
      h('span', {}, label.slice(0, at), h('u', {}, key), label.slice(at + key.length)), h('span', { class: 'menu-key' }, extra));
  };
  const sep = () => h('div', { class: 'menu-sep' });
  clear(menu);
  menu.append(
    item('O', 'Otwórz projekt…', () => open(), 'Ctrl+O'),
    item('Z', 'Zamknij projekt', () => void window.ve.closeProject()),
    sep(),
    item('E', 'Eksportuj do OMSI…', exportMap),
    item('U', 'Ustawienia…', openSettings, 'Ctrl+,'),
    sep(),
    ...recent.slice(0, 9).map((p, i) => item(String(i + 1), `${i + 1} ${p.name}`, () => open(p.dir), '', p.dir)),
    ...(recent.length ? [sep()] : []),
    item('k', 'Zakończ', () => void window.ve.windowControl('close'), 'Alt+F4'),
  );
  const items = () => [...menu.querySelectorAll<HTMLButtonElement>('button')];
  const toggle = (show: boolean): void => {
    menu.hidden = !show;
    button.classList.toggle('open', show);
  };
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    toggle(menu.hidden === true);
  });
  document.addEventListener('click', () => toggle(false));
  document.addEventListener('keydown', (e) => {
    if (e.altKey && e.key.toLowerCase() === 'p') {
      e.preventDefault();
      toggle(true);
      items()[0].focus();
      return;
    }
    if (menu.hidden) return;
    const all = items(), at = all.indexOf(document.activeElement as HTMLButtonElement);
    const hit = all.find((b) => b.dataset.key === e.key.toLowerCase());
    if (e.key === 'Escape') toggle(false);
    else if (e.key === 'ArrowDown') all[(at + 1) % all.length].focus();
    else if (e.key === 'ArrowUp') all[(Math.max(at, 0) + all.length - 1) % all.length].focus();
    else if (hit && !e.ctrlKey) {
      toggle(false);
      hit.click();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }, true);
}
