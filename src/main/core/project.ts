import fs from 'node:fs';
import path from 'node:path';

/** Plik projektu w folderze roboczym; trafia do repo, więc nie trzymamy w nim ścieżek tego komputera. */
export interface Project { mapFolder?: string; remoteUrl?: string; workOnMain?: boolean }
export interface Recent { dir: string; name: string }

const vepPath = (dir: string): string => path.join(dir, fs.readdirSync(dir).find((f) => f.toLowerCase().endsWith('.vep')) ?? 'projekt.vep');
const readJson = <T>(file: string, fallback: T): T => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
};

export const readProject = (dir: string): Project => readJson<Project>(vepPath(dir), {}) ?? {};
export function writeProject(dir: string, p: Project): void {
  const { mapFolder, remoteUrl, workOnMain } = p;
  fs.writeFileSync(vepPath(dir), JSON.stringify({ version: 1, mapFolder, remoteUrl, workOnMain }, null, 2) + '\n');
}

/** Adres „origin” z .git/config (bez uruchamiania gita). */
export function gitOrigin(dir: string): string {
  try {
    const cfg = fs.readFileSync(path.join(dir, '.git', 'config'), 'utf8');
    const section = cfg.split(/^\[/m).find((s) => s.startsWith('remote "origin"]'));
    return section?.match(/^\s*url\s*=\s*(.+?)\s*$/m)?.[1] ?? '';
  } catch {
    return '';
  }
}

export function listRecent(file: string): Recent[] {
  const list = readJson<Recent[]>(file, []);
  return Array.isArray(list) ? list.filter((r) => fs.existsSync(r.dir)) : [];
}
export function addRecent(file: string, dir: string, name: string): void {
  const list = [{ dir, name }, ...listRecent(file).filter((r) => r.dir !== dir)].slice(0, 10);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(list, null, 2));
}
