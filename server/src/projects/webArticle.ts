/**
 * Aus dem Netz übernehmen (Wunsch Jo, 28. Dezember 2026, „wie im Bento-Importer“): eine Webseite oder ein kopierter
 * Ausschnitt wird Rohmaterial wie ein Inhalt aus Moodle. Der Server holt den Haupttext der Seite und ihre Bilder in die
 * Bilderablage des Projekts (sha256, je Inhalt einmal) und schreibt zu jedem Bild eine Quellennotiz: Titel oder
 * Bildunterschrift, Urheber, Lizenz und Ursprungsseite (Wikimedia über die Schnittstelle, sonst aus der Seite).
 * Am Ende steht eine Quellenzeile für den Text.
 *
 * Nur öffentliche Adressen (fetchMedia prüft jede Weiterleitung).
 */
import { fetchMedia, isPublicAddress } from '../pinnwand/fetchMedia.js';
import { attrs, decodeEntities, decodeHtml, parsePage, sniffImage, textOf, wikimediaFile, wikimediaInfo, type ImageInfo, type PageInfo } from './webImport.js';
import { elementAt, type MoodleDoc } from './moodleImport.js';

const UA = 'Mozilla/5.0 (compatible; Collegare/1.0; Schulserver, Inhalt mit Quellenangabe uebernehmen)';
const PAGE_MAX = 4 * 1024 * 1024;
const IMG_MAX = 12 * 1024 * 1024;
const MAX_IMAGES = 40;
/** Wikimedia-Abfragen je Abruf (jede ist ein eigener Aufruf) */
const MAX_LOOKUPS = 20;

export type WebError = { error: 'invalid' | 'download' | 'notpage' | 'empty' };
export interface WebCtx {
  putImage: (mime: string, data: Buffer) => Promise<string>;
  allowed?: (ip: string) => boolean;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Hauptteil einer Seite: <article>, <main>, role=main, sonst der Block mit dem meisten Fließtext */
export function mainPart(html: string): string {
  const body = elementAt(html, /<body\b[^>]*>/i) ?? html;
  const clean = body
    .replace(/<!-{2}[\s\S]*?-{2}>/g, '')
    .replace(/<(script|style|noscript|template|svg|form|iframe|nav|header|footer|aside|button)\b[\s\S]*?<\/\1>/gi, (m, t: string) => (t.toLowerCase() === 'iframe' ? m : ''));
  const pick =
    elementAt(clean, /<article\b[^>]*>/i) ??
    elementAt(clean, /<main\b[^>]*>/i) ??
    elementAt(clean, /<[a-z]+\b[^>]*\brole=["']main["'][^>]*>/i) ??
    elementAt(clean, /<div\b[^>]*\b(?:id|class)=["'][^"']*\b(?:mw-content-text|article-body|post-content|entry-content|content)\b[^"']*["'][^>]*>/i);
  if (pick && textOf(pick).length > 200) return pick;
  // Block mit den meisten Absätzen
  let best = clean;
  let score = 0;
  for (const m of clean.matchAll(/<(div|section)\b[^>]*>/gi)) {
    const part = elementAt(clean.slice(m.index), /<(div|section)\b[^>]*>/i);
    if (!part) continue;
    const s = [...part.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].reduce((n, p) => n + textOf(p[1]).length, 0);
    if (s > score) (score = s), (best = part);
  }
  return best;
}

/** Quellennotiz zu einem Bild, eine Zeile */
export function creditLine(i: ImageInfo, fallback: { caption: string; page: string }): string {
  const what = (fallback.caption || i.title || '').trim();
  const who = [i.credit, i.license].map((x) => x.trim()).filter(Boolean).join(', ');
  const where = i.origin || fallback.page;
  return [what, who ? `Bild: ${who}` : 'Bild', where ? `Quelle: ${where}` : ''].filter(Boolean).join(' · ');
}

/**
 * Bilder holen und ablegen; jedes Bild kommt als <figure> mit Quellennotiz als figcaption. `page` ist die
 * Ursprungsseite (für Urheber und Lizenz aus der Seite), `info` ihre Angaben, falls schon gelesen.
 */
export async function takeWebImages(html: string, base: string, ctx: WebCtx, info: PageInfo | null): Promise<{ html: string; images: number; missing: number }> {
  const allowed = ctx.allowed ?? isPublicAddress;
  let images = 0;
  let missing = 0;
  let lookups = 0;
  const done = new Map<string, string | null>();
  const out: string[] = [];
  let last = 0;
  // <figure> mit Bildunterschrift oder einzelnes <img>
  const re = /<figure\b[\s\S]*?<\/figure>|<img\b[^>]*>/gi;
  for (const m of html.matchAll(re)) {
    out.push(html.slice(last, m.index));
    last = (m.index ?? 0) + m[0].length;
    const tag = /<img\b[^>]*>/i.exec(m[0])?.[0];
    if (!tag) {
      out.push(m[0].replace(/<img\b[^>]*>/gi, ''));
      continue;
    }
    const a = attrs(tag);
    const srcset = a.srcset || a['data-srcset'] || '';
    const best = srcset
      .split(',')
      .map((x) => x.trim().split(/\s+/))
      .filter((x) => x[0])
      .sort((x, y) => parseFloat(y[1] ?? '0') - parseFloat(x[1] ?? '0'))[0]?.[0];
    const raw = a['data-src'] || a['data-original'] || a['data-lazy-src'] || best || a.src || '';
    let url = '';
    try {
      url = raw && !raw.startsWith('data:') ? new URL(decodeEntities(raw), base).toString() : '';
    } catch {
      url = '';
    }
    const num = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : null);
    if (!url || /^https?:/.test(url) === false || (num(a.width) ?? 999) < 60 || (num(a.height) ?? 999) < 60 || /\b(pixel|spacer|blank|tracking|beacon)\b|\/1x1\.|sprite/i.test(url)) continue;
    if (images >= MAX_IMAGES) continue;
    const caption = textOf(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/i.exec(m[0])?.[1] ?? '') || a.alt || '';
    let ref = done.get(url);
    if (ref === undefined) {
      const r = await fetchMedia(url, IMG_MAX, allowed, { userAgent: UA, accept: 'image/*' });
      const mime = 'error' in r ? null : sniffImage(r.data);
      ref = 'error' in r || !mime || mime === 'image/svg+xml' ? null : `ag-bild:${await ctx.putImage(mime, r.data)}`;
      done.set(url, ref);
      if (ref) images++;
      else missing++;
    }
    if (!ref) continue;
    // Quelle: Wikimedia fragen, sonst Angaben der Seite
    let i: ImageInfo = { title: '', credit: info?.author ?? '', license: info?.license ?? '', licenseUrl: info?.licenseUrl ?? null, origin: info?.url ?? null, via: 'page' };
    const w = wikimediaFile(url);
    if (w && lookups < MAX_LOOKUPS) {
      lookups++;
      i = (await wikimediaInfo(w, allowed)) ?? i;
    }
    out.push(`<figure><img src="${ref}" alt="${esc(a.alt ?? '')}"><figcaption>${esc(creditLine(i, { caption, page: info?.url ?? base }))}</figcaption></figure>`);
  }
  out.push(html.slice(last));
  return { html: out.join(''), images, missing };
}

/** Quellenzeile für den Text */
function sourceLine(info: PageInfo | null, url: string): string {
  const title = info?.title || url;
  const rest = [info?.site, info?.author, info?.license].filter((x) => x && x.trim()).join(', ');
  return `<p><em>Quelle: <a href="${esc(url)}">${esc(title)}</a>${rest ? `, ${esc(rest)}` : ''}</em></p>`;
}

/** Webseite holen: Haupttext, Bilder mit Quellennotiz, Quellenzeile */
export async function fetchWebPage(url: string, ctx: WebCtx): Promise<MoodleDoc | WebError> {
  if (!/^https?:\/\//i.test(url)) return { error: 'invalid' };
  const r = await fetchMedia(url, PAGE_MAX, ctx.allowed ?? isPublicAddress, { userAgent: UA, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1' });
  if ('error' in r) return { error: r.error === 'invalid' ? 'invalid' : 'download' };
  if (!/html|xml/i.test(r.mime) && !/^\s*</.test(r.data.subarray(0, 200).toString('utf8'))) return { error: 'notpage' };
  const page = decodeHtml(r.data, r.mime);
  const info = parsePage(page, r.finalUrl);
  const main = mainPart(page);
  if (textOf(main).length < 40 && !/<img\b/i.test(main)) return { error: 'empty' };
  const t = await takeWebImages(main, r.finalUrl, ctx, info);
  const h1 = textOf(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(main)?.[1] ?? '');
  // die Überschrift der Seite ist schon der Titel
  const html = (h1 ? t.html.replace(/<h1\b[^>]*>[\s\S]*?<\/h1>/i, '') : t.html) + sourceLine(info, r.finalUrl);
  return { kind: 'doc', title: (h1 || info.title || new URL(r.finalUrl).hostname).slice(0, 200), url: r.finalUrl, sections: [{ title: '', html }], images: t.images, missing: t.missing };
}

/** kopierter Ausschnitt (HTML aus der Zwischenablage); `page` optional: Seite, von der er stammt */
export async function fromPasted(html: string, page: string | null, ctx: WebCtx): Promise<MoodleDoc | WebError> {
  const frag = (/<!-{2}StartFragment-{2}>([\s\S]*?)<!-{2}EndFragment-{2}>/.exec(html)?.[1] ?? elementAt(html, /<body\b[^>]*>/i) ?? html).replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, '');
  if (!textOf(frag).trim() && !/<img\b/i.test(frag)) return { error: 'empty' };
  let info: PageInfo | null = null;
  if (page && /^https?:\/\//i.test(page)) {
    const r = await fetchMedia(page, PAGE_MAX, ctx.allowed ?? isPublicAddress, { userAgent: UA, accept: 'text/html' });
    if (!('error' in r)) info = parsePage(decodeHtml(r.data, r.mime), r.finalUrl);
  }
  // Basis für relative Bildadressen: die Seite oder ein <base> im Ausschnitt
  const base = info?.url ?? page ?? attrs(/<base\b[^>]*>/i.exec(html)?.[0] ?? '').href ?? 'https://invalid.invalid/';
  const t = await takeWebImages(frag, base, ctx, info);
  const h = textOf(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(frag)?.[1] ?? '');
  const title = (h || info?.title || textOf(frag).split(/(?<=[.!?])\s/)[0] || 'Eingefügt').slice(0, 120);
  const src = page ? sourceLine(info, info?.url ?? page) : '<p><em>Quelle: bitte ergänzen</em></p>';
  return { kind: 'doc', title, url: info?.url ?? page ?? '', sections: [{ title: '', html: t.html + src }], images: t.images, missing: t.missing };
}
