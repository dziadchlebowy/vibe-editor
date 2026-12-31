import fs from 'node:fs';
import path from 'node:path';
import { decodeCfg, encodeCfg, splitLines } from './globalCfg.ts';
import type { Background } from '../../shared/background.ts';

function open(mapDir: string) {
  const full = path.join(mapDir, fs.readdirSync(mapDir).find((f) => f.toLowerCase() === 'global.cfg')!);
  const dec = decodeCfg(fs.readFileSync(full));
  const lines = splitLines(dec.text);
  return { full, dec, lines, at: lines.findIndex((l) => l.trim().toLowerCase() === '[backgroundimage]') };
}

export function readBackground(mapDir: string): Background {
  const { lines, at } = open(mapDir);
  if (at < 0) return { enabled: true, file: '', w: 300, h: 300, x: 0, y: 0 };
  const [w, h, x, y] = [3, 4, 5, 6].map((k) => Number(lines[at + k]) || 0);
  return { enabled: lines[at + 1].trim() !== '0', file: (lines[at + 2] ?? '').trim(), w, h, x, y };
}

export function writeBackground(mapDir: string, bg: Background): void {
  if (![bg.w, bg.h, bg.x, bg.y].every(Number.isFinite) || bg.w <= 0 || bg.h <= 0) throw new Error('Rozmiar tła musi być dodatni, a przesunięcie liczbą.');
  const { full, dec, lines, at } = open(mapDir);
  const block = ['[backgroundimage]', bg.enabled ? '1' : '0', bg.file, ...[bg.w, bg.h, bg.x, bg.y].map(String)];
  if (at >= 0) lines.splice(at, block.length, ...block);
  else lines.push(...block, '');
  fs.writeFileSync(full, encodeCfg(lines.join(dec.text.includes('\r\n') ? '\r\n' : '\n'), dec.encoding, dec.bom));
}
