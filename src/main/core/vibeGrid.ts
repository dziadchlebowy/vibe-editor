import fs from 'node:fs';
import path from 'node:path';
import type { VibeGridData } from '../../shared/vibeGrid.ts';

const file = (mapDir: string): string => path.join(mapDir, 'VibeGrid', 'grid.json');

/** Brak pliku = pusta siatka; uszkodzony plik rzuca błąd, żeby go nie nadpisać. */
export function loadVibeGrid(mapDir: string): VibeGridData {
  if (!fs.existsSync(file(mapDir))) return { points: [], lines: [] };
  const d = JSON.parse(fs.readFileSync(file(mapDir), 'utf8'));
  if (!Array.isArray(d?.points) || !Array.isArray(d?.lines)) throw new Error('Nieprawidłowy plik VibeGrid/grid.json');
  return { points: d.points, lines: d.lines };
}

export function saveVibeGrid(mapDir: string, data: VibeGridData): void {
  fs.mkdirSync(path.dirname(file(mapDir)), { recursive: true });
  fs.writeFileSync(file(mapDir) + '.tmp', JSON.stringify({ version: 1, ...data }, null, 2));
  fs.renameSync(file(mapDir) + '.tmp', file(mapDir));
}
