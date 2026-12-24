import { readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

/**
 * Eingebettete Apps (GeoGebra, mmmusik, …) liegen im Client unter <pfad>/<stand>/ (scripts/eingebettet.list).
 * Der Bau schreibt client/eingebettet.txt mit Zeilen „name pfad stand“. Dateien darunter ändern sich nie, solange der
 * Stand gleich bleibt; neue Stände bekommen einen neuen Ordner. Browser dürfen sie daher ein Jahr behalten.
 */
export function embedDirs(clientDir: string): string[] {
  let text: string;
  try {
    text = readFileSync(join(clientDir, 'eingebettet.txt'), 'utf8');
  } catch {
    return [];
  }
  const root = resolve(clientDir);
  const dirs: string[] = [];
  for (const line of text.split('\n')) {
    const [name, pfad, stand] = line.trim().split(/\s+/);
    if (!name || !pfad || !stand) continue;
    if (!/^[A-Za-z0-9._/-]+$/.test(pfad) || pfad.includes('..') || !/^[A-Za-z0-9._-]+$/.test(stand)) continue;
    dirs.push(resolve(root, pfad, stand) + sep);
  }
  return dirs;
}

export const EMBED_CACHE = 'public, max-age=31536000, immutable';

/** true, wenn die Datei in einem Stand-Ordner einer eingebetteten App liegt */
export function inEmbedDir(dirs: string[], file: string): boolean {
  const f = resolve(file);
  return dirs.some((d) => f.startsWith(d));
}
