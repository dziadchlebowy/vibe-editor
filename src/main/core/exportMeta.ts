import fs from 'node:fs';
import path from 'node:path';
import { decodeCfg, encodeCfg, splitLines } from './globalCfg.ts';

export interface MapMeta { name: string; friendlyname: string; description: string; addDate?: boolean }

const cfgPath = (dir: string) => path.join(dir, fs.readdirSync(dir).find((f) => f.toLowerCase() === 'global.cfg')!);
const find = (lines: string[], key: string) => lines.findIndex((l) => l.trim().toLowerCase() === key);

export function readMeta(mapDir: string): MapMeta {
  const l = splitLines(decodeCfg(fs.readFileSync(cfgPath(mapDir))).text);
  const one = (key: string) => (find(l, key) < 0 ? '' : (l[find(l, key) + 1] ?? '').trim());
  const d = find(l, '[description]');
  const end = l.findIndex((s, i) => i > d && s.trim().toLowerCase() === '[end]');
  return { name: one('[name]') || path.basename(mapDir), friendlyname: one('[friendlyname]'), description: d < 0 || end < 0 ? '' : l.slice(d + 1, end).join('\n') };
}

/** Nadpisuje nazwę, friendlyname i opis w global.cfg (używane tylko na kopii z eksportu). */
export function writeMeta(mapDir: string, meta: MapMeta): void {
  const file = cfgPath(mapDir), dec = decodeCfg(fs.readFileSync(file)), l = splitLines(dec.text);
  const one = (key: string, value: string) => {
    const i = find(l, key), v = value.replace(/[\r\n]+/g, ' ').trim();
    if (i < 0) l.unshift(key, v, '');
    else l[i + 1] = v;
  };
  one('[name]', meta.name);
  one('[friendlyname]', meta.friendlyname);
  const text = meta.description.split(/\r?\n/).filter((s) => s.trim().toLowerCase() !== '[end]');
  const d = find(l, '[description]');
  const end = l.findIndex((s, i) => i > d && s.trim().toLowerCase() === '[end]');
  if (d < 0 || end < 0) l.unshift('[description]', ...text, '[end]', '');
  else l.splice(d + 1, end - d - 1, ...text);
  fs.writeFileSync(file, encodeCfg(l.join(dec.text.includes('\r\n') ? '\r\n' : '\n'), dec.encoding, dec.bom));
}
