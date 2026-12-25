/**
 * Übung von einer Adresse holen (Wunsch Jo, 25. Dezember 2026): Lehrkräfte geben die Adresse einer Übung ein,
 * der Server holt sie (nur öffentliche Adressen, fetchMedia) und sagt dem Browser, was dort liegt. Umgewandelt wird
 * im Browser (client/lib/uebungImport.ts), damit Datei und Adresse dieselben Regeln haben.
 *
 * Erkannt wird:
 *  - Dateien: .h5p (ZIP), GIFT, Moodle-XML, CSV/Text, eigene Übungen
 *  - Seiten mit H5P (h5p.org, h5p.com, Moodle, WordPress …): Inhalt steht als H5PIntegration in der Seite oder in
 *    einem eingebetteten iframe (ein Sprung)
 *  - LearningApps (learningapps.org): Nummer der App; der Inhalt kommt aus learningapps.ts
 *  - sonst: welche bekannten Werkzeuge die Seite einbettet, damit die Lehrkraft weiß, warum nichts kam
 */
import { fetchMedia, isPublicAddress, type FetchError } from '../pinnwand/fetchMedia.js';
import type { Allowed } from './webImport.js';
import { learningAppsId, readLearningApp, type LearningApp } from './learningapps.js';

export const UEBUNG_MAX_BYTES = 20 * 1024 * 1024;
const UA = 'Mozilla/5.0 (compatible; Collegare/1.0; Schulserver, Uebung uebernehmen)';

export interface H5pItem {
  library: string;
  params: unknown;
  title: string;
  /** Adresse des Inhaltsordners: Bilder liegen relativ dazu */
  base: string;
}

export type UebungFetch =
  | { kind: 'text'; name: string; text: string; url: string }
  | { kind: 'zip'; name: string; data: string; url: string }
  | { kind: 'h5p'; title: string; url: string; items: H5pItem[] }
  | { kind: 'learningapps'; id: string; url: string; title: string; app: LearningApp | null }
  | { kind: 'none'; title: string; url: string; found: string[] };

/** Objekt ab der ersten { nach „start“ mit ausgeglichenen Klammern (Zeichenketten beachtet) */
export function balancedJson(s: string, start: number): string | null {
  const i = s.indexOf('{', start);
  if (i < 0) return null;
  let depth = 0;
  let str: string | null = null;
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (str) {
      if (c === '\\') k++;
      else if (c === str) str = null;
      continue;
    }
    if (c === '"' || c === "'") str = c;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return s.slice(i, k + 1);
  }
  return null;
}

const decode = (data: Buffer) => data.toString('utf8').replace(/^\uFEFF/, '');
const titleOf = (html: string) => (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ').replace(/&amp;/g, '&').trim();

/** H5P-Inhalte aus H5PIntegration einer Seite */
export function h5pFromHtml(html: string, pageUrl: string): H5pItem[] {
  const at = html.search(/H5PIntegration\s*=\s*\{/);
  if (at < 0) return [];
  const raw = balancedJson(html, at);
  if (!raw) return [];
  let integ: Record<string, any>;
  try {
    integ = JSON.parse(raw);
  } catch {
    return [];
  }
  const items: H5pItem[] = [];
  for (const [key, c] of Object.entries((integ.contents ?? {}) as Record<string, any>)) {
    if (!c || typeof c.library !== 'string') continue;
    let params: unknown;
    try {
      params = typeof c.jsonContent === 'string' ? JSON.parse(c.jsonContent) : c.jsonContent;
    } catch {
      continue;
    }
    const id = key.replace(/^cid-/, '');
    const folder = typeof c.contentUrl === 'string' ? c.contentUrl : `${String(integ.url ?? '/h5p')}/content/${id}`;
    let base: string;
    try {
      base = new URL(folder.replace(/\/?$/, '/'), pageUrl).href;
    } catch {
      base = pageUrl;
    }
    items.push({ library: c.library, params, title: String(c.title ?? c.metadata?.title ?? ''), base });
  }
  return items;
}

const TOOLS: [RegExp, string][] = [
  [/learningapps\.org/i, 'LearningApps'],
  [/h5p/i, 'H5P'],
  [/wordwall\.net/i, 'Wordwall'],
  [/quizlet\.com/i, 'Quizlet'],
  [/kahoot\.(it|com)/i, 'Kahoot'],
  [/learningsnacks\.de/i, 'LearningSnacks'],
  [/genial\.ly|genially/i, 'Genially'],
  [/forms\.(office|microsoft)\.com|forms\.gle|docs\.google\.com\/forms/i, 'Formular (Microsoft/Google)'],
  [/geogebra\.org/i, 'GeoGebra'],
];

/** iframes einer Seite (absolute Adressen) */
function iframes(html: string, pageUrl: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<iframe[^>]+src=["']([^"']+)["']/gi)) {
    try {
      out.push(new URL(m[1].replace(/&amp;/g, '&'), pageUrl).href);
    } catch {
      /* übergehen */
    }
  }
  return out;
}

export async function fetchUebung(url: string, allowed: Allowed = isPublicAddress, hop = 0): Promise<UebungFetch | { error: FetchError }> {
  const la = learningAppsId(url);
  if (la) {
    const app = await readLearningApp(la, allowed);
    if ('error' in app) return app;
    return { kind: 'learningapps', id: la, url, title: app.title, app: app.app };
  }
  const r = await fetchMedia(url, UEBUNG_MAX_BYTES, allowed, { userAgent: UA, accept: 'text/html,application/xhtml+xml,application/xml,text/plain,application/zip,*/*;q=0.5' });
  if ('error' in r) return r;
  const { data, finalUrl } = r;
  const name = r.name || 'uebung';
  if (data[0] === 0x50 && data[1] === 0x4b) return { kind: 'zip', name: /\.\w+$/.test(name) ? name : name + '.h5p', data: data.toString('base64'), url: finalUrl };
  const text = decode(data);
  const isHtml = /text\/html|xhtml/i.test(r.mime) || /^\s*(<!doctype html|<html)/i.test(text);
  if (!isHtml) return { kind: 'text', name, text, url: finalUrl };

  const title = titleOf(text);
  const items = h5pFromHtml(text, finalUrl);
  if (items.length) return { kind: 'h5p', title, url: finalUrl, items };
  const frames = iframes(text, finalUrl);
  // eingebettete LearningApp oder H5P: einen Sprung weiter
  if (hop === 0) {
    const laFrame = frames.find((f) => learningAppsId(f));
    if (laFrame) return fetchUebung(laFrame, allowed, 1);
    const h5pFrame = frames.find((f) => /h5p/i.test(f));
    if (h5pFrame) {
      const inner = await fetchUebung(h5pFrame, allowed, 1);
      if (!('error' in inner) && inner.kind !== 'none') return inner;
    }
    // Verweis auf eine .h5p-Datei (z. B. „Herunterladen“)
    const file = /href=["']([^"']+\.h5p)["']/i.exec(text)?.[1];
    if (file) {
      try {
        const inner = await fetchUebung(new URL(file.replace(/&amp;/g, '&'), finalUrl).href, allowed, 1);
        if (!('error' in inner) && inner.kind !== 'none') return inner;
      } catch {
        /* weiter */
      }
    }
  }
  const found = new Set<string>();
  for (const f of frames) for (const [re, n] of TOOLS) if (re.test(f)) found.add(n);
  return { kind: 'none', title, url: finalUrl, found: [...found] };
}
