/**
 * Vorlagen für Seiten, Titelseiten und Inhaltsverzeichnisse (Wunsch Jo, 23. Dezember 2026: „eine Bibliothek an
 * Seitentemplates, und auch Templates für Titelseiten und Inhaltsverzeichnisse“). Maße als Anteile des Satzspiegels
 * (oder mit `page` der ganzen Seite, für randabfallende Flächen), damit jede Vorlage auf A7 wie auf A0 passt.
 */
import { baseSize, gridLines, newTextFrame, uid, type Frame, type LayoutDoc, type Story } from './layout';

export type TplBlock = {
  k: 'text' | 'image' | 'shape';
  x: number;
  y: number;
  w: number;
  h: number;
  /** Maße relativ zur ganzen Seite statt zum Satzspiegel */
  page?: boolean;
  html?: string;
  /** Schriftgrad als Vielfaches der Grundschrift */
  size?: number;
  align?: Story['align'];
  cols?: number;
  color?: string;
  fill?: string;
  shape?: 'rect' | 'ellipse';
  /** Inhaltsverzeichnis: wird aus den Überschriften erzeugt */
  toc?: boolean;
};
export type TplGroup = 'Titelseiten' | 'Inhalt' | 'Textseiten' | 'Bildseiten' | 'Poster';
export type Template = { id: string; name: string; group: TplGroup; blocks: TplBlock[] };

const P = (t: string) => `<p>${t}</p>`;
const LOREM = P('Hier beginnt der Text. Doppelklick zum Schreiben; ist er zu lang, läuft er über das rote Plus in einen weiteren Rahmen.');

export const TEMPLATES: Template[] = [
  // ---------- Titelseiten ----------
  {
    id: 'title-photo',
    name: 'Großes Bild, Titel unten',
    group: 'Titelseiten',
    blocks: [
      { k: 'image', x: 0, y: 0, w: 1, h: 0.68, page: true },
      { k: 'text', x: 0, y: 0.72, w: 1, h: 0.28, html: '<p class="ly-kicker">Ausgabe 1 · Herbst</p><h1>Titel der Ausgabe</h1><p class="ly-lead">Ein Satz, der neugierig macht.</p>', size: 1.4 },
    ],
  },
  {
    id: 'title-band',
    name: 'Farbband mit Titel',
    group: 'Titelseiten',
    blocks: [
      { k: 'shape', x: 0, y: 0, w: 1, h: 0.42, page: true, fill: 'accent' },
      { k: 'text', x: 0, y: 0.06, w: 1, h: 0.3, html: '<p class="ly-kicker">Dachzeile</p><h1>Titel</h1>', size: 1.8, color: 'paper' },
      { k: 'image', x: 0, y: 0.42, w: 1, h: 0.4 },
      { k: 'text', x: 0, y: 0.86, w: 1, h: 0.14, html: P('Namen der Gruppe · Klasse · Schule'), size: 0.9 },
    ],
  },
  {
    id: 'title-type',
    name: 'Nur Schrift, groß',
    group: 'Titelseiten',
    blocks: [
      { k: 'text', x: 0, y: 0.2, w: 1, h: 0.5, html: '<h1>Ein großer Titel</h1><p class="ly-lead">Untertitel in einer Zeile</p>', size: 2.4 },
      { k: 'shape', x: 0, y: 0.74, w: 0.25, h: 0.012, fill: 'accent' },
      { k: 'text', x: 0, y: 0.8, w: 1, h: 0.2, html: P('Herausgegeben von …'), size: 0.9 },
    ],
  },
  {
    id: 'title-zine',
    name: 'Zine-Cover mit Kreis',
    group: 'Titelseiten',
    blocks: [
      { k: 'shape', x: 0.1, y: 0.12, w: 0.8, h: 0.8 * 0.7, shape: 'ellipse', fill: 'accent2' },
      { k: 'image', x: 0.18, y: 0.18, w: 0.64, h: 0.44 },
      { k: 'text', x: 0, y: 0.7, w: 1, h: 0.3, html: '<h1>ZINE</h1><p class="ly-kicker">Nr. 1</p>', size: 2, align: 'center' },
    ],
  },
  // ---------- Inhalt ----------
  {
    id: 'toc',
    name: 'Inhaltsverzeichnis',
    group: 'Inhalt',
    blocks: [{ k: 'text', x: 0, y: 0, w: 1, h: 1, toc: true }],
  },
  {
    id: 'toc-intro',
    name: 'Inhalt mit Vorwort',
    group: 'Inhalt',
    blocks: [
      { k: 'text', x: 0, y: 0, w: 1, h: 0.55, toc: true },
      { k: 'shape', x: 0, y: 0.6, w: 1, h: 0.004, fill: 'ink' },
      { k: 'text', x: 0, y: 0.64, w: 1, h: 0.36, html: '<h3>Vorwort</h3>' + LOREM },
    ],
  },
  // ---------- Textseiten ----------
  {
    id: 'text-2col',
    name: 'Artikel, zwei Spalten',
    group: 'Textseiten',
    blocks: [
      { k: 'text', x: 0, y: 0, w: 1, h: 0.2, html: '<p class="ly-kicker">Rubrik</p><h2>Überschrift des Artikels</h2><p class="ly-lead">Vorspann: worum es geht.</p>' },
      { k: 'text', x: 0, y: 0.22, w: 1, h: 0.78, html: LOREM, cols: 2 },
    ],
  },
  {
    id: 'text-quote',
    name: 'Text mit Zitat',
    group: 'Textseiten',
    blocks: [
      { k: 'text', x: 0, y: 0, w: 1, h: 0.45, html: '<h2>Überschrift</h2>' + LOREM },
      { k: 'text', x: 0.08, y: 0.48, w: 0.84, h: 0.2, html: '<p class="ly-pull">„Ein Satz, der hängen bleibt.“</p>', size: 1.3, align: 'center' },
      { k: 'text', x: 0, y: 0.7, w: 1, h: 0.3, html: LOREM },
    ],
  },
  {
    id: 'text-interview',
    name: 'Interview',
    group: 'Textseiten',
    blocks: [
      { k: 'image', x: 0, y: 0, w: 0.38, h: 0.3 },
      { k: 'text', x: 0.42, y: 0, w: 0.58, h: 0.3, html: '<p class="ly-kicker">Interview</p><h2>Mit wem wir gesprochen haben</h2>' },
      { k: 'text', x: 0, y: 0.34, w: 1, h: 0.66, html: '<p><b>Frage:</b> …</p><p><b>Antwort:</b> …</p>', cols: 2 },
    ],
  },
  // ---------- Bildseiten ----------
  {
    id: 'img-top',
    name: 'Bild oben, Text unten',
    group: 'Bildseiten',
    blocks: [
      { k: 'image', x: 0, y: 0, w: 1, h: 0.5 },
      { k: 'text', x: 0, y: 0.52, w: 1, h: 0.05, html: '<p class="ly-small">Bildunterschrift</p>' },
      { k: 'text', x: 0, y: 0.6, w: 1, h: 0.4, html: '<h2>Überschrift</h2>' + LOREM, cols: 2 },
    ],
  },
  {
    id: 'img-side',
    name: 'Bild links, Text rechts',
    group: 'Bildseiten',
    blocks: [
      { k: 'image', x: 0, y: 0, w: 0.48, h: 1 },
      { k: 'text', x: 0.52, y: 0, w: 0.48, h: 1, html: '<h2>Überschrift</h2>' + LOREM },
    ],
  },
  {
    id: 'img-grid',
    name: 'Galerie 2 × 2',
    group: 'Bildseiten',
    blocks: [
      { k: 'image', x: 0, y: 0, w: 0.485, h: 0.42 },
      { k: 'image', x: 0.515, y: 0, w: 0.485, h: 0.42 },
      { k: 'image', x: 0, y: 0.45, w: 0.485, h: 0.42 },
      { k: 'image', x: 0.515, y: 0.45, w: 0.485, h: 0.42 },
      { k: 'text', x: 0, y: 0.9, w: 1, h: 0.1, html: '<p class="ly-small">Bildunterschriften, von links oben nach rechts unten</p>' },
    ],
  },
  {
    id: 'img-bleed',
    name: 'Randabfallendes Bild',
    group: 'Bildseiten',
    blocks: [
      { k: 'image', x: 0, y: 0, w: 1, h: 1, page: true },
      { k: 'shape', x: 0, y: 0.7, w: 1, h: 0.3, fill: 'paper' },
      { k: 'text', x: 0.04, y: 0.74, w: 0.92, h: 0.24, html: '<h2>Überschrift auf dem Bild</h2><p class="ly-small">Bildunterschrift</p>' },
    ],
  },
  // ---------- Poster ----------
  {
    id: 'poster-science',
    name: 'Wissenschaftsposter, 3 Spalten',
    group: 'Poster',
    blocks: [
      { k: 'shape', x: 0, y: 0, w: 1, h: 0.16, page: true, fill: 'accent' },
      { k: 'text', x: 0, y: 0, w: 1, h: 0.1, html: '<h1>Forschungsfrage als Titel</h1><p>Namen · Kurs · Schule · Jahr</p>', color: 'paper', size: 1.2 },
      { k: 'text', x: 0, y: 0.14, w: 0.31, h: 0.38, html: '<h2>Einleitung</h2>' + LOREM },
      { k: 'text', x: 0, y: 0.55, w: 0.31, h: 0.45, html: '<h2>Methode</h2>' + LOREM },
      { k: 'image', x: 0.345, y: 0.14, w: 0.31, h: 0.3 },
      { k: 'text', x: 0.345, y: 0.46, w: 0.31, h: 0.54, html: '<h2>Ergebnisse</h2>' + LOREM },
      { k: 'text', x: 0.69, y: 0.14, w: 0.31, h: 0.5, html: '<h2>Diskussion</h2>' + LOREM },
      { k: 'shape', x: 0.69, y: 0.67, w: 0.31, h: 0.18, fill: 'accent2' },
      { k: 'text', x: 0.71, y: 0.685, w: 0.27, h: 0.15, html: '<h3>Fazit</h3>' + P('Die wichtigste Aussage in zwei Sätzen.') },
      { k: 'text', x: 0.69, y: 0.88, w: 0.31, h: 0.12, html: '<h3>Quellen</h3><p class="ly-small">…</p>' },
    ],
  },
  {
    id: 'poster-event',
    name: 'Plakat für eine Veranstaltung',
    group: 'Poster',
    blocks: [
      { k: 'image', x: 0, y: 0, w: 1, h: 0.55, page: true },
      { k: 'text', x: 0, y: 0.6, w: 1, h: 0.25, html: '<p class="ly-kicker">Datum · Uhrzeit · Ort</p><h1>Name der Veranstaltung</h1>', size: 1.8 },
      { k: 'text', x: 0, y: 0.88, w: 1, h: 0.12, html: P('Wer lädt ein, was gibt es, Eintritt'), size: 1.2 },
    ],
  },
];

export const TPL_GROUPS: TplGroup[] = ['Titelseiten', 'Inhalt', 'Textseiten', 'Bildseiten', 'Poster'];

/** Rahmen und Geschichten einer Vorlage für Seite pi */
export function templateFrames(d: LayoutDoc, pi: number, t: Template): { frames: Frame[]; stories: Record<string, Story> } {
  const g = gridLines(d, pi);
  const W = g.r - g.l, H = g.b - g.t;
  const frames: Frame[] = [];
  const stories: Record<string, Story> = {};
  const r = (v: number) => Math.round(v * 10) / 10;
  for (const b of t.blocks) {
    const x = r(b.page ? b.x * d.w : g.l + b.x * W);
    const y = r(b.page ? b.y * d.h : g.t + b.y * H);
    const w = r(b.page ? b.w * d.w : b.w * W);
    const h = r(b.page ? b.h * d.h : b.h * H);
    if (b.k === 'image') frames.push({ id: uid(), type: 'image', x, y, w, h, fit: 'cover' });
    else if (b.k === 'shape') frames.push({ id: uid(), type: 'shape', shape: b.shape ?? 'rect', x, y, w, h, fill: b.fill });
    else {
      const { frame, story } = newTextFrame(d, x, y, w, h, {
        html: b.toc ? '<h2>Inhalt</h2><p><br></p>' : (b.html ?? '<p><br></p>'),
        ...(b.size ? { size: Math.round(baseSize(d) * b.size * 2) / 2 } : {}),
        ...(b.align ? { align: b.align } : {}),
        ...(b.color ? { color: b.color } : {}),
      });
      if (b.cols) frame.cols = b.cols;
      if (b.toc) frame.toc = true;
      frames.push(frame);
      stories[story.id] = story;
    }
  }
  return { frames, stories };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Inhaltsverzeichnis aus den Überschriften: Text, Tabulator, Seitenzahl (rechtsbündig, gepunktet) */
export function tocHtml(entries: { level: number; text: string; page: number }[], widthMm: number, maxLevel = 2): string {
  const rows = entries
    .filter((e) => e.level <= maxLevel)
    .map((e) => `<p class="ly-toc ly-toc${e.level}" data-tabs="${Math.round(widthMm * 10) / 10}r">${esc(e.text)}\t${e.page}</p>`);
  return '<h2 class="ly-toc-head">Inhalt</h2>' + (rows.join('') || '<p class="ly-small">Noch keine Überschriften. Überschriften 1 und 2 erscheinen hier, sobald es welche gibt.</p>');
}
