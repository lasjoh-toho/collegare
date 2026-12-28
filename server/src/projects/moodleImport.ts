/**
 * Aus Moodle übernehmen (Wunsch Jo, 28. Dezember 2026): Lehrkräfte geben die Adresse einer Moodle-Seite, eines Buchs
 * oder eines Kurses ein; Collegare holt den Inhalt und macht daraus eine Lernseite oder eine Broschüre.
 *
 * Kursinhalte liegen hinter der Anmeldung. LTI überträgt keine Inhalte, deshalb fragt der Server Moodle über dessen
 * Webdienst (REST) mit einem Schlüssel (Token), den die Administration bei der Moodle-Verbindung einträgt. Damit
 * niemand über diesen Schlüssel Kurse liest, in die er nicht gehört, prüft der Server vorher, ob die Person über
 * Moodle angemeldet ist und im Kurs eingeschrieben ist (Administration ausgenommen).
 *
 * Bilder legt der Server gleich in der Bilderablage des Projekts ab (material_assets, je Inhalt einmal, sha256); im
 * Text steht dann `ag-bild:<sha256>`. So wird die Seite nicht groß, und dasselbe Bild in mehreren Seiten liegt nur
 * einmal da (Jo: „in einem Ordner speichern … deduplizieren“).
 *
 * Ohne Schlüssel geht nur, was Moodle ohne Anmeldung zeigt (Gastzugang).
 *
 * Gebrauchte Webdienst-Funktionen (alle im „Moodle mobile web service“ enthalten):
 * core_webservice_get_site_info, core_course_get_course_module, core_course_get_contents,
 * mod_page_get_pages_by_courses, core_enrol_get_users_courses.
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { fetchMedia, isPublicAddress } from '../pinnwand/fetchMedia.js';
import { sniffImage } from './webImport.js';

export const MOODLE_TOKEN_KEY = (platformId: number) => `moodle.ws.${platformId}`;
const UA = 'Mozilla/5.0 (compatible; Collegare/1.0; Schulserver, Aus Moodle uebernehmen)';
const IMG_MAX = 12 * 1024 * 1024;
const MAX_IMAGES = 80;

export type MoodleLink =
  | { base: string; kind: 'module'; mod: string; cmid: number; chapter?: number }
  | { base: string; kind: 'course'; course: number; section?: number };

/** Adresse einer Moodle-Seite zerlegen: Grundadresse (auch in Unterordnern), Art und Nummer */
export function parseMoodleUrl(raw: string): MoodleLink | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  const m = /^(.*?)\/(mod\/([a-z0-9_]+)\/view\.php|course\/view\.php|course\/section\.php)$/.exec(u.pathname);
  if (!m) return null;
  const base = `${u.origin}${m[1]}`;
  const id = Number(u.searchParams.get('id'));
  if (m[3]) {
    if (!Number.isInteger(id) || id <= 0) return null;
    const ch = Number(u.searchParams.get('chapterid'));
    return { base, kind: 'module', mod: m[3], cmid: id, ...(Number.isInteger(ch) && ch > 0 ? { chapter: ch } : {}) };
  }
  if (m[2] === 'course/section.php') return Number.isInteger(id) && id > 0 ? { base, kind: 'course', course: 0, section: id } : null;
  if (!Number.isInteger(id) || id <= 0) return null;
  const sec = /^#section-(\d+)$/.exec(u.hash)?.[1] ?? u.searchParams.get('section');
  return { base, kind: 'course', course: id, ...(sec !== null && sec !== undefined && /^\d+$/.test(String(sec)) ? { section: Number(sec) } : {}) };
}

export type MoodleError = { error: 'nomoodle' | 'notoken' | 'login' | 'noaccess' | 'notfound' | 'unsupported' | 'download' | 'ws'; message?: string };

export interface MoodleSection {
  title: string;
  /** HTML aus Moodle, Bilder als ag-bild:<sha256>; der Browser bereinigt es beim Umwandeln */
  html: string;
}
export interface MoodleDoc {
  kind: 'doc';
  title: string;
  url: string;
  sections: MoodleSection[];
  images: number;
  /** Bilder, die nicht kamen */
  missing: number;
}
export interface MoodleCourseItem {
  cmid: number;
  name: string;
  mod: string;
  url: string;
  section: string;
}
export interface MoodleCourse {
  kind: 'course';
  title: string;
  url: string;
  items: MoodleCourseItem[];
}

export interface MoodleCtx {
  /** Webdienst-Schlüssel (fehlt: nur Gastzugang) */
  token: string | null;
  /** Moodle-Kennung der Person (sub aus LTI), null bei Administration ohne Moodle-Konto */
  moodleUser: string | null;
  /** Administration: keine Prüfung der Einschreibung */
  admin: boolean;
  /** Bild ablegen → sha256 */
  putImage: (mime: string, data: Buffer) => Promise<string>;
  /** Moodle ist bei der Moodle-Verbindung eingetragen: darf auch im Schulnetz liegen */
  trusted: boolean;
  /** nur für Tests: Adressen, die erreichbar sein dürfen */
  allowed?: (ip: string) => boolean;
}

/** Moodle wurde von der Administration eingetragen: auch im Schulnetz erreichbar, aber nur dieser Rechner */
async function allowedFor(base: string, test?: (ip: string) => boolean): Promise<(ip: string) => boolean> {
  if (test) return test;
  const host = new URL(base).hostname.replace(/^\[|\]$/g, '');
  const ips = new Set(isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map((a) => a.address));
  return (ip) => ips.has(ip) || isPublicAddress(ip);
}

class Ws {
  constructor(private base: string, private token: string, private allowed: (ip: string) => boolean) {}
  async call<T>(fn: string, params: Record<string, unknown> = {}): Promise<T | MoodleError> {
    const q = new URLSearchParams({ wstoken: this.token, wsfunction: fn, moodlewsrestformat: 'json' });
    const flat = (k: string, v: unknown) => {
      if (Array.isArray(v)) v.forEach((x, i) => flat(`${k}[${i}]`, x));
      else if (v && typeof v === 'object') for (const [kk, vv] of Object.entries(v)) flat(`${k}[${kk}]`, vv);
      else q.append(k, String(v));
    };
    for (const [k, v] of Object.entries(params)) flat(k, v);
    const r = await fetchMedia(`${this.base}/webservice/rest/server.php?${q}`, 30 * 1024 * 1024, this.allowed, { userAgent: UA, accept: 'application/json' });
    if ('error' in r) return { error: 'download' };
    let j: unknown;
    try {
      j = JSON.parse(r.data.toString('utf8'));
    } catch {
      return { error: 'ws', message: 'Moodle hat keine gültige Antwort geschickt.' };
    }
    const e = j as { exception?: string; errorcode?: string; message?: string };
    if (e && typeof e === 'object' && !Array.isArray(e) && e.exception) {
      if (e.errorcode === 'invalidtoken') return { error: 'notoken', message: 'Der Schlüssel für Moodle gilt nicht (mehr).' };
      if (e.errorcode === 'accessexception' || e.errorcode === 'nopermissions' || e.errorcode === 'requireloginerror') return { error: 'noaccess', message: e.message };
      if (e.errorcode === 'invalidrecord' || e.errorcode === 'invalidcoursemodule') return { error: 'notfound' };
      return { error: 'ws', message: `${e.message ?? 'Fehler'}${e.errorcode ? ` (${e.errorcode})` : ''}` };
    }
    return j as T;
  }
  /** Datei aus Moodle (pluginfile) mit Schlüssel */
  fileUrl(u: string): string {
    const x = new URL(u);
    x.pathname = x.pathname.replace(/\/(webservice\/)?pluginfile\.php\//, '/webservice/pluginfile.php/');
    x.searchParams.set('token', this.token);
    return x.toString();
  }
}

const isErr = (x: unknown): x is MoodleError => !!x && typeof x === 'object' && 'error' in (x as object) && typeof (x as MoodleError).error === 'string';

type CmInfo = { cm: { id: number; course: number; name: string; modname: string; instance: number } };
type Content = { type: string; filename: string; filepath: string | null; fileurl?: string; content?: string; mimetype?: string };
type Module = { id: number; name: string; modname: string; url?: string; description?: string; contents?: Content[]; uservisible?: boolean; visible?: number };
type Section = { id: number; section: number; name: string; summary: string; modules: Module[] };

/** Bilder einer HTML-Stelle holen und ablegen; Moodle-Dateien mit Schlüssel, andere nur öffentlich */
async function takeImages(html: string, ctx: MoodleCtx, base: string, ws: Ws | null, allowed: (ip: string) => boolean, files: Content[] = [], count = { n: 0, missing: 0 }): Promise<string> {
  const origin = new URL(base).origin;
  const byName = new Map(files.filter((f) => f.fileurl).map((f) => [`${f.filepath ?? '/'}${f.filename}`, f.fileurl!]));
  const done = new Map<string, string | null>();
  const srcs = [...new Set([...html.matchAll(/<img\b[^>]*?\ssrc\s*=\s*("([^"]*)"|'([^']*)')/gi)].map((m) => (m[2] ?? m[3] ?? '').replace(/&amp;/g, '&')))];
  for (const src of srcs) {
    if (count.n >= MAX_IMAGES) break;
    let url = src;
    if (src.startsWith('@@PLUGINFILE@@')) {
      const rel = decodeURIComponent(src.slice('@@PLUGINFILE@@'.length));
      url = byName.get(rel) ?? [...byName.entries()].find(([k]) => k.endsWith(rel))?.[1] ?? '';
    } else if (!/^https?:/i.test(src)) {
      try {
        url = new URL(src, `${base}/`).toString();
      } catch {
        url = '';
      }
    }
    if (!url) {
      done.set(src, null);
      continue;
    }
    const own = url.startsWith(origin) && /\/pluginfile\.php\//.test(url);
    const r = await fetchMedia(own && ws ? ws.fileUrl(url) : url, IMG_MAX, own ? allowed : (ctx.allowed ?? isPublicAddress), { userAgent: UA, accept: 'image/*' });
    const mime = 'error' in r ? null : sniffImage(r.data);
    if ('error' in r || !mime || mime === 'image/svg+xml') {
      done.set(src, null);
      count.missing++;
      continue;
    }
    done.set(src, `ag-bild:${await ctx.putImage(mime, r.data)}`);
    count.n++;
  }
  return html.replace(/(<img\b[^>]*?\ssrc\s*=\s*)("([^"]*)"|'([^']*)')/gi, (all, pre: string, _q, a?: string, b?: string) => {
    const k = (a ?? b ?? '').replace(/&amp;/g, '&');
    const v = done.get(k);
    return v === undefined ? all : v === null ? `${pre}""` : `${pre}"${v}"`;
  });
}

/** Moodle-Kennung der Person muss im Kurs eingeschrieben sein */
async function mayRead(ws: Ws, ctx: MoodleCtx, course: number): Promise<true | MoodleError> {
  if (ctx.admin) return true;
  if (!ctx.moodleUser || !/^\d+$/.test(ctx.moodleUser)) return { error: 'noaccess', message: 'Öffne Collegare einmal über Moodle, damit Collegare weiß, welche Kurse du in Moodle hast.' };
  const r = await ws.call<{ id: number }[]>('core_enrol_get_users_courses', { userid: Number(ctx.moodleUser) });
  if (isErr(r)) return r;
  return Array.isArray(r) && r.some((c) => c.id === course) ? true : { error: 'noaccess', message: 'Du bist in diesem Moodle-Kurs nicht eingeschrieben.' };
}

/** Kapitel eines Buchs: Struktur (Reihenfolge, Unterkapitel) und je Kapitel index.html mit Bildern */
async function readBook(ws: Ws, ctx: MoodleCtx, base: string, allowed: (ip: string) => boolean, mod: Module, only: number | undefined, count: { n: number; missing: number }): Promise<MoodleSection[]> {
  const contents = mod.contents ?? [];
  type Ch = { title: string; href: string; level?: number; subitems?: Ch[] };
  let order: { id: string; title: string; level: number }[] = [];
  const st = contents.find((c) => c.filename === 'structure' && c.content);
  try {
    const walk = (xs: Ch[], level: number) => {
      for (const x of xs) {
        order.push({ id: x.href.split('/')[0], title: x.title, level });
        if (x.subitems?.length) walk(x.subitems, level + 1);
      }
    };
    if (st) walk(JSON.parse(st.content!) as Ch[], 1);
  } catch {
    order = [];
  }
  const pages = contents.filter((c) => c.filename === 'index.html' && c.fileurl);
  if (!order.length) order = pages.map((p) => ({ id: (p.filepath ?? '').replace(/\//g, ''), title: p.content ?? '', level: 1 }));
  const out: MoodleSection[] = [];
  for (const ch of order) {
    if (only && String(only) !== ch.id) continue;
    const p = pages.find((x) => (x.filepath ?? '').replace(/\//g, '') === ch.id);
    if (!p) continue;
    const r = await fetchMedia(ws.fileUrl(p.fileurl!), 5 * 1024 * 1024, allowed, { userAgent: UA, accept: 'text/html' });
    if ('error' in r) continue;
    let html = r.data.toString('utf8');
    html = await takeImages(html, ctx, base, ws, allowed, contents.filter((c) => c.filepath === p.filepath), count);
    out.push({ title: (ch.level > 1 ? '\u2002' : '') + ch.title, html });
  }
  return out;
}

/** Inhalt einer Moodle-Adresse: Textseite, Buch, Textfeld oder Kursübersicht */
export async function fetchMoodle(raw: string, ctx: MoodleCtx): Promise<MoodleDoc | MoodleCourse | MoodleError> {
  const link = parseMoodleUrl(raw);
  if (!link) return { error: 'nomoodle' };
  const allowed = ctx.trusted ? await allowedFor(link.base, ctx.allowed) : (ctx.allowed ?? isPublicAddress);
  if (!ctx.token) return fetchPublic(raw, link, ctx, allowed);
  const ws = new Ws(link.base, ctx.token, allowed);
  const count = { n: 0, missing: 0 };

  if (link.kind === 'course') {
    if (!link.course) return { error: 'unsupported', message: 'Bitte die Adresse des Kurses (course/view.php?id=…) oder einer Aktivität eingeben.' };
    const ok = await mayRead(ws, ctx, link.course);
    if (ok !== true) return ok;
    const secs = await ws.call<Section[]>('core_course_get_contents', { courseid: link.course, options: [{ name: 'excludecontents', value: 1 }] });
    if (isErr(secs)) return secs;
    const items: MoodleCourseItem[] = [];
    for (const s of secs) {
      if (link.section !== undefined && s.section !== link.section) continue;
      for (const m of s.modules ?? []) {
        if (m.uservisible === false) continue;
        if (!['page', 'book', 'label'].includes(m.modname)) continue;
        items.push({ cmid: m.id, name: m.modname === 'label' ? plain(m.description ?? m.name).slice(0, 80) : m.name, mod: m.modname, url: `${link.base}/mod/${m.modname}/view.php?id=${m.id}`, section: s.name || `Abschnitt ${s.section}` });
      }
    }
    return { kind: 'course', title: secs.find((s) => s.section === link.section)?.name ?? '', url: raw, items };
  }

  const info = await ws.call<CmInfo>('core_course_get_course_module', { cmid: link.cmid });
  if (isErr(info)) return info;
  const cm = info.cm;
  const ok = await mayRead(ws, ctx, cm.course);
  if (ok !== true) return ok;

  if (cm.modname === 'page') {
    const r = await ws.call<{ pages: { coursemodule: number; name: string; intro: string; content: string; contentfiles?: Content[]; introfiles?: Content[] }[] }>('mod_page_get_pages_by_courses', { courseids: [cm.course] });
    if (isErr(r)) return r;
    const p = r.pages.find((x) => x.coursemodule === cm.id);
    if (!p) return { error: 'notfound' };
    const html = await takeImages(p.content ?? '', ctx, link.base, ws, allowed, p.contentfiles ?? [], count);
    return { kind: 'doc', title: p.name, url: raw, sections: [{ title: '', html }], images: count.n, missing: count.missing };
  }
  const secs = await ws.call<Section[]>('core_course_get_contents', { courseid: cm.course, options: [{ name: 'cmid', value: cm.id }] });
  if (isErr(secs)) return secs;
  const mod = secs.flatMap((s) => s.modules ?? []).find((m) => m.id === cm.id);
  if (!mod) return { error: 'notfound' };
  if (cm.modname === 'book') {
    const sections = await readBook(ws, ctx, link.base, allowed, mod, link.kind === 'module' ? link.chapter : undefined, count);
    if (!sections.length) return { error: 'notfound', message: 'Das Buch hat keine lesbaren Kapitel.' };
    return { kind: 'doc', title: mod.name, url: raw, sections, images: count.n, missing: count.missing };
  }
  // andere Aktivitäten: nur die Beschreibung
  if (!mod.description?.trim()) return { error: 'unsupported', message: `„${mod.name}“ ist eine Aktivität ohne Text, den Collegare übernehmen kann (übernehmen lassen sich Textseiten, Bücher und Textfelder).` };
  const html = await takeImages(mod.description, ctx, link.base, ws, allowed, [], count);
  return { kind: 'doc', title: cm.modname === 'label' ? plain(mod.description).slice(0, 80) : mod.name, url: raw, sections: [{ title: '', html }], images: count.n, missing: count.missing };
}

const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

/** Teil ab dem ersten Element, das „re“ trifft, bis zu seinem schließenden Tag (gleiche Tags gezählt) */
export function elementAt(html: string, re: RegExp): string | null {
  const m = re.exec(html);
  if (!m) return null;
  const tag = /^<([a-z0-9]+)/i.exec(m[0])?.[1]?.toLowerCase();
  if (!tag) return null;
  const tagRe = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  tagRe.lastIndex = m.index;
  let depth = 0;
  let start = -1;
  for (let t = tagRe.exec(html); t; t = tagRe.exec(html)) {
    if (start < 0) start = t.index + t[0].length;
    if (t[1]) depth--;
    else if (!t[0].endsWith('/>')) depth++;
    if (depth === 0) return html.slice(start, t.index);
  }
  return null;
}

/** ohne Schlüssel: nur was Moodle Gästen zeigt */
async function fetchPublic(raw: string, link: MoodleLink, ctx: MoodleCtx, allowed: (ip: string) => boolean): Promise<MoodleDoc | MoodleError> {
  const r = await fetchMedia(raw, 8 * 1024 * 1024, allowed, { userAgent: UA, accept: 'text/html' });
  if ('error' in r) return { error: 'download' };
  if (/\/login\/(index|enrol)\.php|\/enrol\/index\.php/.test(r.finalUrl)) return { error: 'login' };
  const page = r.data.toString('utf8');
  if (!/<body[^>]*\bpage-mod-|<body[^>]*\bpath-mod-|<body[^>]*\bpath-course-/i.test(page) && !/M\.cfg\s*=/.test(page)) return { error: 'nomoodle' };
  if (link.kind === 'course') return { error: 'notoken', message: 'Kursübersichten liest Collegare nur mit dem Moodle-Schlüssel der Administration.' };
  const title = (/<h2[^>]*>([\s\S]*?)<\/h2>/i.exec(elementAt(page, /<div[^>]*\brole="main"[^>]*>/i) ?? '')?.[1] ?? /<title[^>]*>([\s\S]*?)<\/title>/i.exec(page)?.[1] ?? '').replace(/<[^>]+>/g, '').trim();
  // Textseite: div.box.generalbox (page), Buch: div.book_content, sonst der Hauptbereich
  const body =
    elementAt(page, /<div[^>]*class="[^"]*\bbox\b[^"]*\bgeneralbox\b[^"]*"[^>]*>/i) ??
    elementAt(page, /<div[^>]*class="[^"]*\bbook_content\b[^"]*"[^>]*>/i) ??
    elementAt(page, /<div[^>]*\brole="main"[^>]*>/i);
  if (!body) return { error: 'notfound' };
  const count = { n: 0, missing: 0 };
  const html = await takeImages(body, ctx, link.base, null, allowed, [], count);
  return { kind: 'doc', title, url: raw, sections: [{ title: '', html }], images: count.n, missing: count.missing };
}

/** Schlüssel prüfen: Name der Seite, Konto des Schlüssels und fehlende Funktionen */
export async function checkToken(base: string, token: string, allowedTest?: (ip: string) => boolean): Promise<{ site: string; user: string; missing: string[] } | MoodleError> {
  const ws = new Ws(base.replace(/\/$/, ''), token, await allowedFor(base, allowedTest));
  const r = await ws.call<{ sitename: string; username: string; fullname: string; functions: { name: string }[] }>('core_webservice_get_site_info');
  if (isErr(r)) return r;
  const need = ['core_course_get_course_module', 'core_course_get_contents', 'mod_page_get_pages_by_courses', 'core_enrol_get_users_courses'];
  const have = new Set((r.functions ?? []).map((f) => f.name));
  return { site: r.sitename, user: r.fullname || r.username, missing: need.filter((n) => !have.has(n)) };
}
