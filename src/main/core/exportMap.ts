import fs from 'node:fs';
import path from 'node:path';
import { writeMeta, type MapMeta } from './exportMeta.ts';

/** Kopiuje folder mapy do <OMSI>/maps/<nazwa> - VE DDMMRRRR_GGMMSS. */
export async function exportMap(omsiDir: string, mapDir: string, progress: (done: number, total: number) => void = () => {}, now = new Date(), meta?: MapMeta): Promise<string> {
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${p(now.getDate())}${p(now.getMonth() + 1)}${now.getFullYear()}_${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  const dest = path.join(omsiDir, 'maps', `${(meta?.name ?? '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || path.basename(mapDir)} - VE ${stamp}`);
  if (fs.existsSync(dest)) throw new Error('Taki eksport już istnieje — spróbuj za sekundę.');
  const all = await fs.promises.readdir(mapDir, { recursive: true, withFileTypes: true });
  const files = all.filter((e) => !e.isDirectory()).map((e) => path.relative(mapDir, path.join(e.parentPath, e.name)));
  for (const e of all) if (e.isDirectory()) await fs.promises.mkdir(path.join(dest, path.relative(mapDir, path.join(e.parentPath, e.name))), { recursive: true });
  await fs.promises.mkdir(dest, { recursive: true });
  let shown = -1;
  for (const [i, f] of files.entries()) {
    await fs.promises.copyFile(path.join(mapDir, f), path.join(dest, f));
    const percent = Math.floor(((i + 1) * 100) / files.length);
    if (percent !== shown) progress(i + 1, files.length);
    shown = percent;
  }
  if (meta) writeMeta(dest, meta); // tylko kopia; oryginał zostaje bez zmian
  return dest;
}
