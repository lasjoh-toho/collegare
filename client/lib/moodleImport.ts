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
import { renderTufte, videoEmbed } from './tufte';

export type MoodleSection = { title: string; html: string; /** 2 bis 4 = Unterabschnitt */ level?: number };
export type MoodleDoc = { kind: 'doc'; title: string; url: string; sections: MoodleSection[]; images: number; missing: number };
export type MoodleCourseItem = { cmid: number; name: string; mod: string; url: string; section: string };
export type MoodleCourse = { kind: 'course'; title: string; url: string; items: MoodleCourseItem[] };

export const MOD_LABEL: Record<string, string> = { page: 'Textseite', book: 'Buch', label: 'Textfeld' };

export const fetchMoodle = (project: number, url: string) => post<MoodleDoc | MoodleCourse>(`/api/projects/${project}/moodle-holen`, { url });
/**
 * Ausschnitt von einer Webseite in der Zwischenablage? (Jo, 28. Dezember 2026: das Schreibfeld der Lernseite dient
 * dann als Importfeld.) Ja bei Bildern, Tabellen, Überschriften oder mehreren Absätzen; ein einzelner Satz bleibt
 * ein normales Einfügen mit Quellenfrage.
 */
export function webClip(html: string): { html: string; chars: number; imgs: number } | null {
  if (!html || typeof DOMParser === 'undefined') return null;
  const d = new DOMParser().parseFromString(html, 'text/html');
  const chars = (d.body.textContent ?? '').trim().length;
  const imgs = d.querySelectorAll('img').length;
  const blocks = d.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,table,figure,blockquote').length;
  if (!imgs && !d.querySelector('table,h1,h2,h3,h4') && blocks < 2 && chars < 400) return null;
  return { html, chars, imgs };
}
/** kopierter Ausschnitt einer Webseite (Jo, 28. Dezember 2026); page = Seite, von der er stammt (für die Quellen) */
export const pasteWeb = (project: number, html: string, page: string | null) => post<MoodleDoc>(`/api/projects/${project}/web-einfuegen`, { html, page });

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

const KEEP = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'B', 'STRONG', 'I', 'EM', 'U', 'A', 'BR', 'IMG', 'FIGURE', 'FIGCAPTION', 'SUB', 'SUP', 'HR', 'MARK', 'CODE', 'TABLE', 'TBODY', 'TR', 'TH', 'TD']);
const BLOCKS = /^(H[1-6]|P|UL|OL|BLOCKQUOTE|FIGURE|HR|DIV|SECTION|ARTICLE|TABLE)$/;
const DROP = 'script,style,noscript,template,form,input,button,select,textarea,svg,math,object,embed,audio,video,canvas,link,meta,.sr-only,.accesshide';

export type Cleaned = { body: HTMLElement; skipped: number };

/**
 * HTML aus Moodle aufräumen. shift: Überschriften so weit tiefer, dass die höchste Stufe `top` wird.
 * Bilder: ag-bild:<sha256> wird die Adresse der Ablage; leere Bilder (kamen nicht) fallen weg.
 */
/**
 * Sternchen, die als Text im Moodle-Inhalt stehen (oft aus KI-Texten kopiert), werden zu echter Auszeichnung
 * (Jo, 29. Dezember 2026): **fett**, __fett__, *kursiv*. Nur innerhalb eines Textknotens, damit nichts verrutscht.
 */
export function markdownMarks(root: HTMLElement) {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (/\*|__/.test(n.nodeValue ?? '') && !(n.parentElement?.closest('code,pre'))) nodes.push(n as Text);
  const re = /\*\*(?=\S)([^*]+?)(?<=\S)\*\*|__(?=\S)([^_]+?)(?<=\S)__|(?<![\w*])\*(?=\S)([^*]+?)(?<=\S)\*(?![\w*])/g;
  for (const t of nodes) {
    const v = t.nodeValue ?? '';
    if (!re.test(v)) continue;
    re.lastIndex = 0;
    const frag = doc.createDocumentFragment();
    let at = 0;
    for (const m of v.matchAll(re)) {
      frag.append(v.slice(at, m.index));
      const el = doc.createElement(m[3] !== undefined ? 'em' : 'strong');
      el.textContent = m[1] ?? m[2] ?? m[3];
      frag.append(el);
      at = m.index! + m[0].length;
    }
    frag.append(v.slice(at));
    t.replaceWith(frag);
  }
}

export function cleanMoodleHtml(html: string, project: number, top = 2, tables: 'keep' | 'rows' = 'keep'): Cleaned {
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
  markdownMarks(body);
  // Tabellen (Jo, 28. Dezember 2026: Struktur behalten): schlicht mit Kopfzeile, Bilder kommen dahinter.
  // Fürs Layout (tables = 'rows') wie bisher je Zeile ein Absatz, Zellen mit „·“.
  if (tables === 'keep') body.querySelectorAll('table').forEach((t) => {
    const rows = [...t.querySelectorAll('tr')].filter((tr) => tr.closest('table') === t);
    const imgs = [...t.querySelectorAll('img')];
    const out = doc.createElement('table');
    const tb = out.appendChild(doc.createElement('tbody'));
    rows.forEach((tr, ri) => {
      const cells = [...tr.children].filter((c) => /^T[HD]$/.test(c.tagName));
      if (!cells.length) return;
      const row = tb.appendChild(doc.createElement('tr'));
      for (const c of cells) {
        c.querySelectorAll('img,table').forEach((x) => x.remove());
        const cell = row.appendChild(doc.createElement(ri === 0 || c.tagName === 'TH' ? 'th' : 'td'));
        // Blöcke in der Zelle werden Zeilen mit Abstand
        c.querySelectorAll('p,div,li,br').forEach((b) => b.after(doc.createTextNode(' ')));
        cell.append(...c.childNodes);
      }
    });
    const frag = doc.createDocumentFragment();
    if (tb.children.length) frag.appendChild(out);
    for (const img of imgs) frag.appendChild(doc.createElement('p')).appendChild(img);
    t.replaceWith(frag);
  });
  else body.querySelectorAll('table').forEach((t) => {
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
      if (!h && !/^https:\/\//.test(src) && !/^https?:\/\/[^\s]*\/api\/projects\/\d+\/materials\/bild\/[0-9a-f]{64}$/.test(src)) return void el.remove();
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
  // in Tabellenzellen nur Text mit Auszeichnung
  body.querySelectorAll('th p, td p, th ul, td ul, th ol, td ol, th li, td li, th h1, th h2, th h3, th h4, th h5, th h6, td h1, td h2, td h3, td h4, td h5, td h6, th blockquote, td blockquote, th figure, td figure').forEach((x) => x.replaceWith(...x.childNodes));
  // Überschriften (Jo, 28. Dezember 2026, echtes Moodle): Bilder darin kommen dahinter, Fett und Kursiv fallen weg,
  // sonst stünden Sternchen und „ohne Unterschrift“ im Titel
  body.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach((h) => {
    const imgs = [...h.querySelectorAll('img')];
    for (const img of imgs.reverse()) {
      const p = doc.createElement('p');
      p.appendChild(img);
      h.after(p);
    }
    h.querySelectorAll('strong,b,em,i,u,mark').forEach((x) => x.replaceWith(...x.childNodes));
    h.normalize();
  });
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
      // auch wenn das Bild in <strong>, <a> oder <span> steckt: der ganze Absatz zählt
      const block = (host.parentElement?.closest('p,li,h1,h2,h3,h4,h5,h6') as HTMLElement | null) ?? null;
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
    if (multi && s.title.trim()) {
      const h = Math.min(5, (s.level ?? 1) + 1);
      out.push(`<h${h}>${esc(s.title.trim())}</h${h}>`);
    }
    const c = cleanMoodleHtml(s.html, project, multi ? 3 : 2, 'rows');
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


/*
 * Zwischenansicht (Wunsch Jo, 28. Dezember 2026): Der geholte Inhalt kommt erst in eine vorläufige Ausarbeitung.
 * Überschriften werden Abschnitte (Ebene 1) und Unterabschnitte (Ebene 2), wie die Punkte der Gliederung. Dort lassen
 * sie sich verbinden (Plus zwischen zwei Karten), an einer Trennmarke teilen, umbenennen, eine Ebene höher oder tiefer
 * setzen und weglassen. Erst dann geht alles in die Lernseite oder ins Layout.
 */
/** Ebene 1 = Abschnitt, 2 bis 4 = Unterabschnitte (wie die vier Ebenen der Gliederung) */
export type Part = { id: string; level: 1 | 2 | 3 | 4; title: string; md: string; skip?: boolean; /** in der Gliederung entfernt (zurückholbar) */ removed?: boolean };
export type Staged = { title: string; url: string; parts: Part[]; images: number; missing: number; skipped: number };

const pid = () => Math.random().toString(36).slice(2, 10);

/** Titel aus dem Anfang eines Textes (erster Satz, höchstens 50 Zeichen), wie in der Gliederung */
export function titleFrom(md: string): string {
  const line = md.split('\n').find((l) => l.trim() && !/^!\[|^---$|^https?:\/\//.test(l.trim()))?.replace(/^[#>\-\d.)\s]+/, '') ?? '';
  const plain = line.replace(/\\(.)/g, '$1').replace(/\*\*|\*|==|\+\+|`/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\^\^?\[[^\]]*\]/g, '').replace(/\{([^|}]*)\|[^}]*\}/g, '$1').trim();
  const first = /^(.{8,}?[.!?])\s/.exec(plain + ' ')?.[1] ?? plain;
  return first.length > 50 ? first.slice(0, 48).replace(/\s+\S*$/, '') + ' …' : first || 'Neuer Abschnitt';
}

/** Titel ohne Auszeichnung (Sternchen, Unterstriche) */
export function plainTitle(t: string): string {
  return t.replace(/\*\*|__|(?<![\w*])\*(?!\s)|(?<!\s)\*(?![\w*])/g, '').replace(/\s+/g, ' ').trim();
}

/** Markdown in Teile: „## “ = Abschnitt, „### “ = Unterabschnitt; Text davor bekommt den Titel des Inhalts */
export function partsFromMd(md: string, title: string): Part[] {
  const parts: Part[] = [];
  let cur: Part | null = null;
  for (const line of md.split('\n')) {
    const h = /^(#{2,5}) (.+)$/.exec(line);
    if (h) {
      const t = plainTitle(h[2]);
      const lv = Math.max(h[1].length - 1, t.startsWith('\u2002') ? 2 : 1) as Part['level'];
      cur = { id: pid(), level: lv, title: t.replace(/^\u2002/, ''), md: '' };
      parts.push(cur);
      continue;
    }
    if (!cur) {
      if (!line.trim()) continue;
      cur = { id: pid(), level: 1, title, md: '' };
      parts.push(cur);
    }
    cur.md += line + '\n';
  }
  for (const p of parts) p.md = p.md.replace(/\n{3,}/g, '\n\n').trim() + '\n';
  // Unterabschnitt ganz am Anfang: wird Abschnitt
  if (parts[0] && parts[0].level > 1) parts[0].level = 1;
  // keine Sprünge um mehr als eine Ebene
  for (let i = 1; i < parts.length; i++) if (parts[i].level > parts[i - 1].level + 1) parts[i].level = (parts[i - 1].level + 1) as Part['level'];
  return parts.length ? parts : [{ id: pid(), level: 1, title, md: '' }];
}

export function stage(d: MoodleDoc, project: number): Staged {
  const r = toLernseite(d, project);
  return { title: d.title, url: d.url, parts: partsFromMd(r.md, d.title), images: d.images, missing: d.missing, skipped: r.skipped };
}

/** Teil an Trennmarken („---“) teilen; die neuen Teile heißen nach ihrem ersten Satz */
export function splitAtMarks(p: Part): Part[] {
  const pieces = p.md.split(/^---$/m).map((x) => x.trim());
  if (pieces.length < 2) return [p];
  // eine fette Zeile direkt vor der Marke ist meist die Überschrift des neuen Teils; am Anfang eines Teils wird sie sein Titel
  const BOLD = /^\*\*([^*\n]+)\*\*$/;
  for (let i = 0; i < pieces.length - 1; i++) {
    const lines = pieces[i].split('\n');
    const last = lines[lines.length - 1].trim();
    if (BOLD.test(last) && lines.length > 1) {
      pieces[i] = lines.slice(0, -1).join('\n').trim();
      pieces[i + 1] = `${last}\n\n${pieces[i + 1]}`;
    }
  }
  return pieces.map((md, i) => {
    if (i === 0) return { ...p, md: md + '\n' };
    const m = BOLD.exec(md.split('\n')[0].trim());
    const body = m ? md.split('\n').slice(1).join('\n').trim() : md;
    return { id: pid(), level: p.level, title: m ? m[1].trim() : titleFrom(md), md: body + '\n' };
  });
}

/** zwei Teile verbinden: der Titel des zweiten bleibt als fette Zeile im Text, damit nichts verloren geht */
export function joinParts(a: Part, b: Part): Part {
  const head = b.title.trim() && b.title.trim() !== a.title.trim() ? `**${b.title.trim().replace(/\*/g, '')}**\n\n` : '';
  return { ...a, md: `${a.md.trim()}\n\n${head}${b.md.trim()}\n` };
}

/** Teile → Markdown der Lernseite; der erste Abschnitt ohne Überschrift, wenn er so heißt wie die Seite */
export function partsToMd(parts: Part[], pageTitle: string): string {
  return (
    parts
      .filter((p) => !p.skip && !p.removed)
      .map((p, i) => {
        const omit = i === 0 && p.level === 1 && p.title.trim() === pageTitle.trim();
        return `${omit ? '' : `${'#'.repeat(p.level + 1)} ${p.title.trim() || 'Ohne Titel'}\n\n`}${p.md.trim()}`;
      })
      .join('\n\n') + '\n'
  );
}

/**
 * Teile → Inhalt fürs Layout: je Teil das HTML der Lernseite, Randnotizen und Worterklärungen in Klammern, Bild-
 * unterschriften als figcaption (der Layout-Editor kennt keine Randspalte für freie Texte).
 */
export function partsToDoc(st: Staged): MoodleDoc {
  const sections: MoodleSection[] = st.parts
    .filter((p) => !p.skip && !p.removed)
    .map((p) => {
      const doc = new DOMParser().parseFromString(`<body>${renderTufte(p.md)}</body>`, 'text/html');
      doc.querySelectorAll('figure').forEach((f) => {
        const cap = f.querySelector('span.marginnote, span.sidenote');
        if (cap) {
          const fc = doc.createElement('figcaption');
          fc.textContent = cap.textContent ?? '';
          cap.remove();
          f.appendChild(fc);
        }
      });
      doc.querySelectorAll('span.sidenote, span.marginnote').forEach((n) => n.replaceWith(doc.createTextNode(` (${(n.textContent ?? '').trim()})`)));
      doc.querySelectorAll('label.glossnote').forEach((n) => n.replaceWith(doc.createTextNode(` (${(n.textContent ?? '').trim()})`)));
      doc.querySelectorAll('label.margin-toggle, input').forEach((n) => n.remove());
      return { title: p.title, level: p.level, html: doc.body.innerHTML };
    });
  return { kind: 'doc', title: st.title, url: st.url, sections, images: st.images, missing: st.missing };
}

/**
 * Rohmaterial (Jo, 28. Dezember 2026): Übernommenes bleibt als eigener Eintrag in der Materialübersicht, bis daraus
 * eine Lernseite oder Broschüre wird. „Entwurf“ heißt derselbe Eintrag, sobald er als eigene Arbeit geführt wird.
 * Bilder stehen darin als ag-bild: (Bilderablage des Projekts).
 */
export type RawKind = 'roh' | 'entwurf';
export const RAW_LABEL: Record<RawKind, string> = { roh: 'Rohmaterial', entwurf: 'Entwurf' };
export function rawBody(s: Staged): string {
  return JSON.stringify({ v: 'ag-roh/1', ...s });
}
/** früher geholtes Rohmaterial: als Text maskierte Sternchen (\\*\\*fett\\*\\*) werden zu echter Auszeichnung */
export const unescapeMarks = (md: string) => md.replace(/\\\*\\\*(?=\S)((?:(?!\\\*).)+?)(?<=\S)\\\*\\\*/g, '**$1**');

export function parseRaw(body: string): Staged | null {
  try {
    const j = JSON.parse(body) as Partial<Staged> & { v?: string };
    if (j.v !== 'ag-roh/1' || !Array.isArray(j.parts)) return null;
    const parts = j.parts.filter((p) => p && typeof p.md === 'string').map((p) => ({ id: String(p.id || pid()), level: Math.min(4, Math.max(1, Math.round(Number(p.level) || 1))) as Part['level'], title: String(p.title ?? ''), md: unescapeMarks(p.md), skip: !!p.skip, removed: !!p.removed }) as Part);
    return { title: String(j.title ?? ''), url: String(j.url ?? ''), parts, images: Number(j.images) || 0, missing: Number(j.missing) || 0, skipped: Number(j.skipped) || 0 };
  } catch {
    return null;
  }
}
