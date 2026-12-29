import fs from 'node:fs';
import path from 'node:path';

/** Kopiuje folder mapy do <OMSI>/maps/<nazwa> - VE DDMMRRRR_GGMMSS. */
export async function exportMap(omsiDir: string, mapDir: string, now = new Date()): Promise<string> {
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${p(now.getDate())}${p(now.getMonth() + 1)}${now.getFullYear()}_${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  const dest = path.join(omsiDir, 'maps', `${path.basename(mapDir)} - VE ${stamp}`);
  if (fs.existsSync(dest)) throw new Error('Taki eksport już istnieje — spróbuj za sekundę.');
  await fs.promises.cp(mapDir, dest, { recursive: true });
  return dest;
}
