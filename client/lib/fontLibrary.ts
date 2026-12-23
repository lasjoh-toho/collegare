/**
 * Schriftensammlung des Layout-Editors (Wunsch Jo, 24. Dezember 2026: „mach das gerne so, das man fonts hinzufügen kann
 * und einsortieren kann“). Mitgelieferte Schriften stehen in LY_FONTS. Jede Person kann sie in eigene Gruppen
 * einsortieren, ausblenden und eigene Schriftdateien hinzufügen; das liegt im Browser (localStorage). Wird eine eigene
 * Schrift in einem Dokument benutzt, wandert die Datei mit ins Dokument (LayoutDoc.fonts), damit alle sie sehen.
 */
import { useEffect, useState } from 'react';
import { LY_FONTS, type LayoutDoc } from './layout';

export type LibFont = { css: string; label: string; group: string; bold?: boolean; italic?: boolean; /** eigene Schrift: Datei als data-URL */ src?: string };
type Prefs = { groups: string[]; move: Record<string, string>; hidden: string[]; own: LibFont[] };

export const BASE_GROUPS = ['Mit Serifen', 'Ohne Serifen', 'Plakat', 'Schreibmaschine', 'Handschrift und Besonderes'];
export const OWN_GROUP = 'Eigene Schriften';
const KEY = 'cg-schriften';
const EVENT = 'cg-schriften';
/** größte Schriftdatei, die angenommen wird (landet im Dokument) */
export const MAX_FONT_BYTES = 1.5 * 1024 * 1024;

let cache: Prefs | null = null;
function load(): Prefs {
  if (cache) return cache;
  cache = read();
  return cache;
}
function read(): Prefs {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Prefs> | null;
    if (v && typeof v === 'object') return { groups: Array.isArray(v.groups) ? v.groups : [...BASE_GROUPS], move: v.move ?? {}, hidden: v.hidden ?? [], own: Array.isArray(v.own) ? v.own : [] };
  } catch {}
  return { groups: [...BASE_GROUPS], move: {}, hidden: [], own: [] };
}

export function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
    cache = p;
  } catch {
    throw new Error('Der Browser hat keinen Platz mehr für diese Schrift. Entferne eine eigene Schrift oder nimm eine kleinere Datei.');
  }
  registerFonts(p.own);
  window.dispatchEvent(new Event(EVENT));
}

const registered = new Set<string>();
/** eigene Schriften im Browser bekannt machen (FontFace), einmal je Name */
export function registerFonts(list: LibFont[] | undefined) {
  if (typeof document === 'undefined' || !list) return;
  for (const f of list) {
    if (!f.src || registered.has(f.css)) continue;
    registered.add(f.css);
    try {
      const face = new FontFace(f.css, `url(${f.src})`);
      document.fonts.add(face);
      void face.load().catch(() => {});
    } catch {}
  }
}

/** Sammlung mit den Einstellungen dieser Person; aktualisiert sich, wenn sie anderswo geändert wird */
export function useFontLibrary(doc?: LayoutDoc | null) {
  const [prefs, setPrefs] = useState<Prefs>(() => ({ groups: [...BASE_GROUPS], move: {}, hidden: [], own: [] }));
  useEffect(() => {
    const read = () => {
      const p = load();
      registerFonts(p.own);
      setPrefs(p);
    };
    read();
    const other = (e: StorageEvent) => e.key === KEY && ((cache = null), read());
    window.addEventListener(EVENT, read);
    window.addEventListener('storage', other);
    return () => (window.removeEventListener(EVENT, read), window.removeEventListener('storage', other));
  }, []);
  const builtIn: LibFont[] = LY_FONTS.map((f) => ({ ...f, group: prefs.move[f.css] ?? f.group }));
  const own = prefs.own.map((f) => ({ ...f, group: prefs.move[f.css] ?? f.group }));
  // Schriften, die nur das Dokument mitbringt (von jemand anderem hinzugefügt)
  const fromDoc = (doc?.fonts ?? []).filter((f) => !own.some((o) => o.css === f.css)).map((f) => ({ ...f, group: OWN_GROUP }));
  const all = [...builtIn, ...own, ...fromDoc];
  const groups = [...prefs.groups.filter((g) => all.some((f) => f.group === g)), ...[...new Set(all.map((f) => f.group))].filter((g) => !prefs.groups.includes(g))];
  return { prefs, all, list: all.filter((f) => !prefs.hidden.includes(f.css)), groups, allGroups: [...new Set([...prefs.groups, ...groups])] };
}

/** eigene Schriften, die in einem Dokument benutzt werden und ihm noch fehlen */
export function missingDocFonts(d: LayoutDoc): LibFont[] {
  const own = load().own;
  if (!own.length) return [];
  const used = new Set<string>();
  for (const s of Object.values(d.stories)) {
    used.add(s.font);
    if (s.headFont) used.add(s.headFont);
    for (const m of s.html.matchAll(/font-family:\s*(?:&quot;|'|")([^'"&]+)/g)) used.add(m[1]);
  }
  return own.filter((f) => used.has(f.css) && !(d.fonts ?? []).some((x) => x.css === f.css));
}

/** Schriftdatei lesen: Name aus dem Dateinamen, Inhalt als data-URL */
export async function readFontFile(file: File): Promise<{ name: string; src: string }> {
  if (file.size > MAX_FONT_BYTES) throw new Error(`Die Datei ist zu groß (höchstens ${Math.round(MAX_FONT_BYTES / 1024)} KB). Nimm am besten eine WOFF2-Datei.`);
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const mime = { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' }[ext];
  if (!mime) throw new Error('Bitte eine Schriftdatei wählen: WOFF2, WOFF, TTF oder OTF.');
  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  const src = `data:${mime};base64,${btoa(bin)}`;
  // prüfen, ob der Browser die Datei lesen kann
  const test = new FontFace('cg-probe-' + Date.now(), `url(${src})`);
  await test.load().catch(() => {
    throw new Error('Diese Datei lässt sich nicht als Schrift lesen.');
  });
  // „lato-latin-700-normal.woff2“ → „Lato“, „OpenSans-Regular.ttf“ → „Open Sans“
  const name = file.name
    .replace(/\.[^.]+$/, '')
    .replace(/[-_ ](latin|ext|normal|regular|variable|vf|wght|\d{3})\b.*$/i, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .trim()
    .replace(/^./, (c) => c.toUpperCase());
  return { name: name || 'Eigene Schrift', src };
}
