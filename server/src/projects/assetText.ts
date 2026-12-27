/**
 * Eingebettete Dateien als eigene Dateien (Wunsch Jo, 27. Dezember 2026): Bilder, Töne, Videos und Schriften, die als
 * data:-Adresse in einem gespeicherten Dokument stehen (Bento-Präsentationen), legt der Server einmal je Projekt in
 * material_assets ab. Im Dokument steht dann nur `ag-bild:<sha256>`. Zum Bearbeiten werden daraus Adressen, für Exporte
 * wieder data:-Adressen, damit die Datei alles enthält.
 *
 * Alles geschieht auf dem JSON-Text, so fallen alle Stellen darunter, ohne dass jede einzeln bekannt sein muss.
 */
import type { Materials } from './materials.js';

/** je Datei höchstens 12 MB: MariaDB nimmt in der Grundeinstellung höchstens 16 MB auf einmal an. Größeres bleibt eingebettet. */
export const ASSET_MAX = 12 * 1024 * 1024;
const DATA_RE = /"data:((?:image|video|audio|font)\/[\w.+-]+);base64,([A-Za-z0-9+/=]{4000,})"/g;
const TOKEN_RE = /ag-bild:([0-9a-f]{64})/g;

export function assetPath(basePath: string, projectId: number, hash: string): string {
  return `${basePath}/api/projects/${projectId}/materials/bild/${hash}`;
}
const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
/** Adressen dieses Projekts (mit oder ohne Unterordner, auch mit Rechnername davor) */
const urlRe = (basePath: string, projectId: number) => new RegExp(`(?:https?://[^"'\\s/]+)?${esc(basePath)}/api/projects/${projectId}/materials/bild/([0-9a-f]{64})`, 'g');

/** Text zum Speichern: eingebettete Dateien ablegen, Adressen des Projekts wieder zu Verweisen */
export async function externalize(text: string, projectId: number, m: Materials, basePath: string): Promise<string> {
  const found = new Map<string, string>();
  for (const x of text.matchAll(DATA_RE)) {
    const bytes = Math.floor((x[2].length * 3) / 4);
    if (bytes <= ASSET_MAX) found.set(x[0], '');
  }
  for (const all of found.keys()) {
    const x = /^"data:([^;]+);base64,(.*)"$/s.exec(all)!;
    found.set(all, await m.putAsset(projectId, x[1], Buffer.from(x[2], 'base64')));
  }
  let out = found.size ? text.replace(DATA_RE, (all) => (found.get(all) ? `"ag-bild:${found.get(all)}"` : all)) : text;
  out = out.replace(urlRe(basePath, projectId), (_a, h: string) => `ag-bild:${h}`);
  return out;
}

/** Text zum Bearbeiten: Verweise werden Adressen (der Browser lädt und behält sie) */
export function toUrls(text: string, projectId: number, basePath: string): string {
  return text.includes('ag-bild:') ? text.replace(TOKEN_RE, (_a, h: string) => assetPath(basePath, projectId, h)) : text;
}

/** Text für Exporte: Verweise und Adressen des Projekts werden wieder data:-Adressen */
export async function embedAll(text: string, projectId: number, m: Materials, basePath: string): Promise<string> {
  const t = text.replace(urlRe(basePath, projectId), (_a, h: string) => `ag-bild:${h}`);
  const hashes = [...new Set([...t.matchAll(TOKEN_RE)].map((x) => x[1]))];
  if (!hashes.length) return t;
  const data = new Map<string, string>();
  for (const h of hashes) {
    const a = await m.asset(projectId, h);
    if (a) data.set(h, `data:${a.mime};base64,${a.data.toString('base64')}`);
  }
  return t.replace(TOKEN_RE, (all, h: string) => data.get(h) ?? all);
}
