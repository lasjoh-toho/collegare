/**
 * LearningApps (learningapps.org) für den Übungsimport (Wunsch Jo, 25. Dezember 2026).
 *
 * Jede App hat eine Nummer (learningapps.org/1234567) und einen Schlüssel (watch.php?v=p…). Den Inhalt liefert
 * learningapps.org/data?id=<Schlüssel>&version=3 als JSON (so lädt ihn auch die App selbst): „tool“ ist die Vorlage
 * (71 Paare zuordnen, 77 Multiple-Choice …), „initparameters“ die Felder als URL-Parameter, Werte wie
 * „text|Hund|“ oder „image|https://…|Bildunterschrift“. Umgewandelt wird im Browser (client/lib/uebungImport.ts).
 */
import { fetchMedia, isPublicAddress, type FetchError } from '../pinnwand/fetchMedia.js';
import type { Allowed } from './webImport.js';

export interface LearningApp {
  /** Nummer der Vorlage, z. B. „71“ (Paare zuordnen) */
  tool: string;
  title: string;
  /** Aufgabenstellung der App */
  tasktext: string;
  /** Felder der App (initparameters), Werte unverändert */
  fields: Record<string, string>;
}

const HOST = /^(www\.)?learningapps\.org$/i;

/** Nummer oder Schlüssel einer LearningApp aus ihrer Adresse */
export function learningAppsId(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (!HOST.test(u.hostname)) return null;
  const v = u.searchParams.get('v') ?? u.searchParams.get('id') ?? u.searchParams.get('app');
  if (v && /^[\w-]{3,40}$/.test(v)) return v;
  const m = /^\/(?:view|app|display|watch)?(\d{3,12})\/?$/.exec(u.pathname);
  return m ? m[1] : null;
}

const UA = 'Mozilla/5.0 (compatible; Collegare/1.0; Schulserver, Uebung uebernehmen)';
const BASE = 'https://learningapps.org';

/** Felder aus initparameters (URL-Parameter, + als Leerzeichen) */
export function laFields(init: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(init)) out[k] = v;
  return out;
}

export async function readLearningApp(id: string, allowed: Allowed = isPublicAddress, base = BASE): Promise<{ title: string; app: LearningApp | null } | { error: FetchError }> {
  let key = id;
  let title = '';
  if (/^\d+$/.test(id)) {
    // Nummer: der Schlüssel steht im eingebetteten Fenster der Seite
    const r = await fetchMedia(`${base}/${id}`, 3 * 1024 * 1024, allowed, { userAgent: UA, accept: 'text/html' });
    if ('error' in r) return r;
    const html = r.data.toString('utf8');
    title = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ').trim();
    const v = /watch(?:\.php)?\?v=([\w-]+)/.exec(html)?.[1];
    if (!v) return { title, app: null };
    key = v;
  }
  const r = await fetchMedia(`${base}/data?id=${encodeURIComponent(key)}&version=3`, 3 * 1024 * 1024, allowed, { userAgent: UA, accept: 'application/json' });
  if ('error' in r) return r;
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(r.data.toString('utf8'));
  } catch {
    return { title, app: null };
  }
  if (d.result !== 'SUCCESS') return { title, app: null };
  const app: LearningApp = { tool: String(d.tool ?? ''), title: String(d.title ?? title), tasktext: String(d.tasktext ?? ''), fields: laFields(String(d.initparameters ?? '')) };
  return { title: app.title, app };
}
