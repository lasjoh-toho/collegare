/**
 * Aus Moodle übernehmen (Wunsch Jo, 28. Dezember 2026): Den Inhalt holt der Server (/api/projects/:id/moodle-holen,
 * server/src/projects/moodleImport.ts), Bilder liegen dann schon in der Bilderablage des Projekts (`ag-bild:<sha256>`,
 * je Inhalt einmal). Hier wird das HTML aus Moodle bereinigt und zu einer Lernseite (Markdown wie lib/tufte.ts) oder
 * zu einer Geschichte für den Layout-Editor.
 *
 * Bereinigt wird in einem Dokument aus DOMParser (dort läuft nichts und lädt nichts); übrig bleiben nur Überschriften,
 * Absätze, Listen, Zitate, Hervorhebungen, Links, Bilder und Videos (YouTube, Vimeo). Tabellen werden Zeilen.
 */
import { post } from './api';
import { assetUrl } from './layoutAssets';
import { editToTufte, imageHtml, videoHtml } from './tufteEdit';
import { videoEmbed } from './tufte';

export type MoodleSection = { title: string; html: string };
export type MoodleDoc = { kind: 'doc'; title: string; url: string; sections: MoodleSection[]; images: number; missing: number };
export type MoodleCourseItem = { cmid: number; name: string; mod: string; url: string; section: string };
export type MoodleCourse = { kind: 'course'; title: string; url: string; items: MoodleCourseItem[] };

export const MOD_LABEL: Record<string, string> = { page: 'Textseite', book: 'Buch', label: 'Textfeld' };

export const fetchMoodle = (project: number, url: string) => post<MoodleDoc | MoodleCourse>(`/api/projects/${project}/moodle-holen`, { url });

/** Adresse eines abgelegten Bildes, auch absolut (die Lernseite nimmt nur http(s)-Adressen) */
export function absAsset(project: number, hash: string): string {
  const u = assetUrl(project, hash);
  return /^https?:/.test(u) ? u : `${location.origin}${u}`;
}

/** Video-Adresse, die die Lernseite einbetten kann, aus einem iframe */
function videoOf(src: string): string | null {
  try {
    const u = new URL(src, location.href);
    const yt = /(?:youtube(?:-nocookie)?\.com\/embed\/)([\w-]{6,})/.exec(u.href)?.[1];
    if (yt) return `https://youtu.be/${yt}`;
    const vm = /player\.vimeo\.com\/video\/(\d+)/.exec(u.href)?.[1];
    if (vm) return `https://vimeo.com/${vm}`;
    return videoEmbed(u.href) ? u.href : null;
  } catch {
    return null;
  }
}

const KEEP = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'B', 'STRONG', 'I', 'EM', 'U', 'A', 'BR', 'IMG', 'FIGURE', 'FIGCAPTION', 'SUB', 'SUP', 'HR', 'MARK', 'CODE']);
const BLOCKS = /^(H[1-6]|P|UL|OL|BLOCKQUOTE|FIGURE|HR|DIV|SECTION|ARTICLE|TABLE)$/;
const DROP = 'script,style,noscript,template,form,input,button,select,textarea,svg,math,object,embed,audio,video,canvas,link,meta,.sr-only,.accesshide';

export type Cleaned = { body: HTMLElement; skipped: number };

/**
 * HTML aus Moodle aufräumen. shift: Überschriften so weit tiefer, dass die höchste Stufe `top` wird.
 * Bilder: ag-bild:<sha256> wird die Adresse der Ablage; leere Bilder (kamen nicht) fallen weg.
 */
export function cleanMoodleHtml(html: string, project: number, top = 2): Cleaned {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const body = doc.body;
  let skipped = 0;
  // Videos merken, bevor iframes verschwinden
  body.querySelectorAll('iframe').forEach((f) => {
    const v = videoOf(f.getAttribute('src') ?? '');
    if (v) {
      const p = doc.createElement('p');
      p.setAttribute('data-video', v);
      p.textContent = v;
      (f.closest('p,div') && f.closest('p,div')!.textContent!.trim() === '' ? f.closest('p,div')! : f).replaceWith(p);
    } else {
      skipped++;
      f.remove();
    }
  });
  body.querySelectorAll(DROP).forEach((n) => n.remove());
  // Tabellen: je Zeile ein Absatz, Zellen mit „·“
  body.querySelectorAll('table').forEach((t) => {
    const frag = doc.createDocumentFragment();
    t.querySelectorAll('tr').forEach((tr) => {
      const cells = [...tr.children].map((c) => (c.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
      if (!cells.length) return;
      const p = doc.createElement('p');
      if (tr.querySelector('th')) p.appendChild(doc.createElement('b')).textContent = cells.join(' · ');
      else p.textContent = cells.join(' · ');
      frag.appendChild(p);
    });
    t.replaceWith(frag);
  });
  // Überschriften verschieben
  const levels = [...body.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((h) => Number(h.tagName[1]));
  const shift = levels.length ? top - Math.min(...levels) : 0;
  body.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach((h) => {
    const n = Math.max(1, Math.min(3, Number(h.tagName[1]) + shift));
    if (`H${n}` !== h.tagName) rename(h, `h${n}`);
  });
  // Elemente durchgehen: Unbekanntes auspacken, Attribute bis auf href/src entfernen
  const walk = (el: Element) => {
    for (const c of [...el.children]) walk(c);
    if (el === body) return;
    const tag = el.tagName;
    if (tag === 'IMG') {
      const src = el.getAttribute('src') ?? '';
      const h = /^ag-bild:([0-9a-f]{64})$/.exec(src)?.[1];
      if (!h && !/^https:\/\//.test(src)) return void el.remove();
      const alt = el.getAttribute('alt') ?? '';
      for (const a of [...el.attributes]) el.removeAttribute(a.name);
      el.setAttribute('src', h ? absAsset(project, h) : src);
      if (alt) el.setAttribute('alt', alt);
      return;
    }
    if (tag === 'P' && el.hasAttribute('data-video')) return;
    if (!KEEP.has(tag)) {
      // Blöcke (div …) als Absatzgrenze erhalten, Inline-Elemente (span, font …) einfach auspacken
      if (BLOCKS.test(tag) && ![...el.children].some((c) => BLOCKS.test(c.tagName) || KEEP.has(c.tagName) && /^(H[1-6]|P|UL|OL|BLOCKQUOTE|FIGURE)$/.test(c.tagName))) rename(el, 'p');
      else return void el.replaceWith(...el.childNodes);
      return void [...el.attributes].forEach((a) => el.removeAttribute(a.name));
    }
    const href = tag === 'A' ? el.getAttribute('href') ?? '' : '';
    for (const a of [...el.attributes]) el.removeAttribute(a.name);
    if (tag === 'A') {
      if (/^https?:\/\//.test(href)) el.setAttribute('href', href);
      else el.replaceWith(...el.childNodes);
    }
  };
  walk(body);
  // leere Absätze weg
  body.querySelectorAll('p,h1,h2,h3,li').forEach((p) => {
    if (!p.textContent?.replace(/\u00a0/g, ' ').trim() && !p.querySelector('img')) p.remove();
  });
  return { body, skipped };
}

function rename(el: Element, tag: string) {
  const n = el.ownerDocument.createElement(tag);
  while (el.firstChild) n.appendChild(el.firstChild);
  el.replaceWith(n);
  return n;
}

/** Markdown der Lernseite aus einem geholten Moodle-Inhalt */
export function toLernseite(d: MoodleDoc, project: number): { md: string; skipped: number } {
  const multi = d.sections.length > 1;
  const parts: string[] = [];
  let skipped = 0;
  for (const s of d.sections) {
    const c = cleanMoodleHtml(s.html, project, multi ? 3 : 2);
    skipped += c.skipped;
    const doc = c.body.ownerDocument;
    // Bilder und Videos als Bausteine der Lernseite (Bildunterschrift aus figcaption, sonst leer)
    c.body.querySelectorAll('img').forEach((img) => {
      const fig = img.closest('figure');
      const cap = fig?.querySelector('figcaption')?.textContent?.trim() ?? '';
      const t = doc.createElement('template');
      t.innerHTML = imageHtml(img.getAttribute('src') ?? '', cap, false);
      const node = t.content.firstElementChild!;
      // Bild mitten im Absatz: Absatz davor und danach teilen
      const host = fig ?? img;
      const block = host.parentElement && host.parentElement !== c.body && /^(P|LI|H[1-6])$/.test(host.parentElement.tagName) ? host.parentElement : null;
      if (block) block.after(node), host.remove();
      else host.replaceWith(node);
    });
    c.body.querySelectorAll('p[data-video]').forEach((p) => {
      const t = doc.createElement('template');
      t.innerHTML = videoHtml(p.getAttribute('data-video')!);
      p.replaceWith(t.content.firstElementChild!);
    });
    const md = editToTufte(c.body).trim();
    if (multi && s.title.trim()) parts.push(`## ${s.title.trim()}`);
    if (md) parts.push(md);
  }
  return { md: parts.join('\n\n') + '\n', skipped };
}

/** Seitenverhältnis eines Bildes (Breite/Höhe); 4:3, wenn es nicht lädt */
function ratioOf(src: string): Promise<number> {
  return new Promise((ok) => {
    const i = new Image();
    i.onload = () => ok(i.naturalWidth && i.naturalHeight ? i.naturalWidth / i.naturalHeight : 4 / 3);
    i.onerror = () => ok(4 / 3);
    i.src = src;
  });
}

/**
 * HTML einer Geschichte im Layout-Editor: Bilder als eigene Absätze (p.ly-fig) mit fester Größe, damit der Textfluss
 * schon vor dem Laden richtig misst: so breit wie die Spalte, aber höchstens maxH mm hoch. Videos werden Links.
 */
export async function toStoryHtml(d: MoodleDoc, project: number, colW: number, maxH: number): Promise<{ html: string; skipped: number }> {
  const sized = await storyHtml(d, project);
  const doc = new DOMParser().parseFromString(`<body>${sized.html}</body>`, 'text/html');
  for (const img of doc.querySelectorAll('p.ly-fig img')) {
    const r = await ratioOf(img.getAttribute('src') ?? '');
    const w = Math.min(colW, maxH * r);
    img.setAttribute('style', `width:${Math.round(w * 10) / 10}mm;height:${Math.round((w / r) * 10) / 10}mm`);
  }
  return { html: doc.body.innerHTML, skipped: sized.skipped };
}

function storyHtml(d: MoodleDoc, project: number): { html: string; skipped: number } {
  const multi = d.sections.length > 1;
  const out: string[] = [];
  let skipped = 0;
  for (const s of d.sections) {
    if (multi && s.title.trim()) out.push(`<h2>${esc(s.title.trim())}</h2>`);
    const c = cleanMoodleHtml(s.html, project, multi ? 3 : 2);
    skipped += c.skipped;
    const doc = c.body.ownerDocument;
    c.body.querySelectorAll('img').forEach((img) => {
      const fig = img.closest('figure');
      const cap = fig?.querySelector('figcaption')?.textContent?.trim() ?? '';
      const p = doc.createElement('p');
      p.className = 'ly-fig';
      const im = doc.createElement('img');
      im.setAttribute('src', img.getAttribute('src') ?? '');
      im.setAttribute('alt', img.getAttribute('alt') ?? '');
      p.appendChild(im);
      const frag = doc.createDocumentFragment();
      frag.appendChild(p);
      if (cap) {
        const q = doc.createElement('p');
        q.className = 'ly-small';
        q.textContent = cap;
        frag.appendChild(q);
      }
      const host = fig ?? img;
      const block = host.parentElement && host.parentElement !== c.body ? host.parentElement.closest('p,li,h1,h2,h3') : null;
      if (block) block.after(frag), host.remove();
      else host.replaceWith(frag);
    });
    c.body.querySelectorAll('p[data-video]').forEach((p) => {
      const v = p.getAttribute('data-video')!;
      p.removeAttribute('data-video');
      p.innerHTML = `▶ Video: <a href="${esc(v)}">${esc(v)}</a>`;
    });
    c.body.querySelectorAll('figure,figcaption').forEach((f) => f.replaceWith(...f.childNodes));
    // Text direkt im Rumpf in Absätze packen
    let run: Node[] = [];
    const flush = () => {
      if (run.some((n) => n.textContent?.trim())) {
        const p = doc.createElement('p');
        run[0].parentNode!.insertBefore(p, run[0]);
        run.forEach((n) => p.appendChild(n));
      }
      run = [];
    };
    for (const n of [...c.body.childNodes]) {
      if (n.nodeType === 1 && /^(H[1-6]|P|UL|OL|BLOCKQUOTE|HR)$/.test((n as Element).tagName)) flush();
      else run.push(n);
    }
    flush();
    out.push(c.body.innerHTML);
  }
  return { html: out.join('') || '<p><br></p>', skipped };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** mehrere geholte Teile (Kurs) zu einem Inhalt: jeder Teil wird ein Abschnitt */
export function joinDocs(title: string, url: string, docs: MoodleDoc[]): MoodleDoc {
  if (docs.length === 1) return docs[0];
  const sections: MoodleSection[] = [];
  for (const d of docs) {
    const one = d.sections.length === 1;
    for (const s of d.sections) sections.push({ title: one ? d.title : s.title.trim() ? `${d.title}: ${s.title.trim()}` : d.title, html: s.html });
  }
  return { kind: 'doc', title, url, sections, images: docs.reduce((a, d) => a + d.images, 0), missing: docs.reduce((a, d) => a + d.missing, 0) };
}

