/**
 * LearningApps (learningapps.org) für den Übungsimport (Wunsch Jo, 25. Dezember 2026).
 *
 * Stand: Die Adresse wird erkannt (Nummer oder Schlüssel „v“) und die Seite geholt; Titel und Art der App kommen aus
 * der Seite. Wie LearningApps den Inhalt einer App ausliefert, war aus der Entwicklungsumgebung noch nicht prüfbar
 * (learningapps.org nicht erreichbar). Bis dahin liefert readLearningApp app = null, und der Import sagt das.
 */
import { fetchMedia, isPublicAddress, type FetchError } from '../pinnwand/fetchMedia.js';
import type { Allowed } from './webImport.js';

export interface LearningApp {
  /** Vorlage der App, z. B. „Paare zuordnen“ */
  template: string;
  /** Felder der App, wie LearningApps sie liefert */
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

export async function readLearningApp(id: string, allowed: Allowed = isPublicAddress): Promise<{ title: string; app: LearningApp | null } | { error: FetchError }> {
  const page = /^\d+$/.test(id) ? `https://learningapps.org/${id}` : `https://learningapps.org/watch?v=${encodeURIComponent(id)}`;
  const r = await fetchMedia(page, 3 * 1024 * 1024, allowed, { userAgent: UA, accept: 'text/html' });
  if ('error' in r) return r;
  const html = r.data.toString('utf8');
  const title = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\s*[-|–]\s*LearningApps.*$/i, '')
    .trim();
  return { title, app: null };
}
