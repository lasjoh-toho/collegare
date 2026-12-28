/**
 * Bilder der Layouts als eigene Dateien (Wunsch Jo, 27. Dezember 2026: 4 MB je Layout „äußerst geizig“).
 *
 * Gespeichert steht im Layout statt der eingebetteten data:-Adresse nur `ag-bild:<sha256>`; das Bild selbst liegt
 * einmal je Projekt auf dem Server (POST/GET /api/projects/:id/materials/bild). Im Editor arbeitet alles weiter mit
 * gewöhnlichen Adressen: beim Laden werden die Verweise zu Adressen, beim Speichern eingebettete Bilder hochgeladen
 * und Adressen wieder zu Verweisen. Exporte (JSON, SVG) betten die Bilder wieder ein, damit sie alles enthalten.
 *
 * Alles geschieht auf dem JSON-Text, so fallen alle Stellen darunter (Bildrahmen, Original vor dem Freistellen,
 * Malerei im Bild, Seitenhintergründe …), ohne dass jede einzeln bekannt sein muss.
 */
import { API_URL, BASE_PATH } from './api';

const TOKEN = 'ag-bild:';
/** eingebettete Bilder ab etwa 3 KB auslagern; SVG (WordArt) bleibt eingebettet, es wird als Text gebraucht */
const DATA_RE = /"(data:image\/(png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/=]{4000,})"/g;
const known = new Map<string, string>();

export function assetUrl(project: number, hash: string): string {
  return `${API_URL}${BASE_PATH}/api/projects/${project}/materials/bild/${hash}`;
}
const urlRe = (project: number) => new RegExp(escapeRe(`${API_URL}${BASE_PATH}/api/projects/${project}/materials/bild/`) + '([0-9a-f]{64})', 'g');
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** gespeicherter Text → Text für den Editor (Verweise werden Adressen) */
export function inflate(text: string, project: number): string {
  return text.includes(TOKEN) ? text.replace(/ag-bild:([0-9a-f]{64})/g, (_, h: string) => assetUrl(project, h)) : text;
}

async function upload(project: number, dataUrl: string, mime: string): Promise<string> {
  const hit = known.get(dataUrl);
  if (hit) return hit;
  const bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const res = await fetch(`${API_URL}${BASE_PATH}/api/projects/${project}/materials/bild?mime=${encodeURIComponent(mime)}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/octet-stream' },
    body: bytes,
  });
  const json = (await res.json().catch(() => ({}))) as { hash?: string; error?: string };
  if (!res.ok || !json.hash) throw new Error(json.error ?? `Bild ließ sich nicht speichern (Fehler ${res.status})`);
  known.set(dataUrl, json.hash);
  return json.hash;
}

/** Text aus dem Editor → Text zum Speichern: eingebettete Bilder hochladen, Adressen wieder zu Verweisen */
export async function deflate(text: string, project: number): Promise<string> {
  const found = new Map<string, string>();
  for (const m of text.matchAll(DATA_RE)) found.set(m[1], m[2] === 'jpg' ? 'image/jpeg' : `image/${m[2]}`);
  const hashes = new Map<string, string>();
  // nacheinander, damit ein großes Layout den Server nicht mit vielen gleichzeitigen Uploads belastet
  for (const [url, mime] of found) hashes.set(url, await upload(project, url, mime));
  let out = found.size ? text.replace(DATA_RE, (all, url: string) => (hashes.has(url) ? `"${TOKEN}${hashes.get(url)}"` : all)) : text;
  out = out.replace(urlRe(project), (_, h: string) => TOKEN + h);
  return out;
}

/** abgelegte Dateien (Adressen …/api/projects/<id>/materials/bild/<sha256>) in einem Text wieder einbetten */
const ANY_RE = /(?:https?:\/\/[^"'\s/]+)?[^"'\s():]*\/api\/projects\/\d+\/materials\/bild\/[0-9a-f]{64}/g;
/** Export: die Datei soll alles enthalten (Jo, 27. Dezember 2026), auch für Bento-Präsentationen */
export async function embed(text: string, _project?: number): Promise<string> {
  const urls = [...new Set([...text.matchAll(ANY_RE)].map((m) => m[0]))];
  if (!urls.length) return text;
  const data = new Map<string, string>();
  for (const u of urls) {
    const res = await fetch(u, { credentials: 'include' });
    if (!res.ok) continue;
    const blob = await res.blob();
    data.set(
      u,
      await new Promise<string>((ok, bad) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result));
        r.onerror = () => bad(r.error);
        r.readAsDataURL(blob);
      }),
    );
  }
  return text.replace(ANY_RE, (all) => data.get(all) ?? all);
}

/*
 * Lernseiten (Markdown) nutzen dieselbe Ablage (Jo, 28. Dezember 2026: Bilder „in einem Ordner speichern …
 * deduplizieren“). Die Lernseite nimmt nur http(s)-Adressen, deshalb hier absolute Adressen.
 */
const absBase = () => (/^https?:/.test(API_URL) ? '' : typeof location !== 'undefined' ? location.origin : '');
/** gespeicherter Text → Text für Editor und Anzeige, mit absoluten Adressen */
export function inflateAbs(text: string, project: number): string {
  return text.includes(TOKEN) ? text.replace(/ag-bild:([0-9a-f]{64})/g, (_, h: string) => absBase() + assetUrl(project, h)) : text;
}
const DATA_ANY = /data:image\/(png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/=]{4000,}/g;
/** Text (auch Markdown) zum Speichern: eingebettete Bilder hochladen, Adressen der Ablage wieder zu Verweisen */
export async function deflateText(text: string, project: number): Promise<string> {
  const found = new Map<string, string>();
  for (const m of text.matchAll(DATA_ANY)) found.set(m[0], `image/${m[1]}`);
  const hashes = new Map<string, string>();
  for (const [url, mime] of found) hashes.set(url, await upload(project, url, mime));
  let out = found.size ? text.replace(DATA_ANY, (all) => (hashes.has(all) ? TOKEN + hashes.get(all) : all)) : text;
  const path = `${API_URL.replace(/^https?:\/\/[^/]+/, '')}${BASE_PATH}/api/projects/${project}/materials/bild/`;
  const re = new RegExp('(?:https?://[^/\\s"\'()]+)?' + escapeRe(path) + '([0-9a-f]{64})', 'g');
  out = out.replace(re, (_, h: string) => TOKEN + h);
  return out;
}
