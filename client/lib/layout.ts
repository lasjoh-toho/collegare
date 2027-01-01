/**
 * Layout-Editor (Material „layout“, Wunsch Jo, 22. Dezember 2026): Fanzines, Broschüren, Wissenschaftsposter.
 * Anders als das Arbeitsblatt kein Textfluss aus Bausteinen, sondern frei platzierte Rahmen auf Seiten (Maße in mm),
 * ein Gestaltungsraster mit Hilfslinien, verkettete Textrahmen (ein Text läuft durch mehrere Rahmen und Spalten),
 * Formen und Zeichnungen, Bilder mit Filtern. Speicherformat JSON „ag-layout/1“.
 */
import { SIZES, PALETTES, type PageSize, type Palette } from './blatt';
import { gradCss, parseGrad } from './gradient';

export const LAYOUT_FORMAT = 'ag-layout/1';
export type LyKind = 'zine' | 'broschuere' | 'poster' | 'flyer';
export const LY_KIND_LABEL: Record<LyKind, string> = { zine: 'Fanzine', broschuere: 'Broschüre', poster: 'Poster', flyer: 'Flyer' };

export type Align = 'left' | 'center' | 'right' | 'justify';
/** Text, der durch eine Kette von Rahmen läuft; Typografie gilt für die ganze Kette */
export type Story = {
  id: string;
  /** Absätze als HTML (p, h1–h3, blockquote, ul/ol, figcaption-artige p.ly-small) */
  html: string;
  /** Rahmen in Lesefolge */
  frames: string[];
  font: string;
  headFont?: string;
  /** Schriftgrad in pt */
  size: number;
  /** Zeilenabstand als Faktor */
  lead: number;
  /** Laufweite in Tausendstel Geviert */
  track?: number;
  /** Wortabstand in Hundertstel Geviert (zusätzlich) */
  word?: number;
  align: Align;
  color?: string;
  hyph?: boolean;
  /** Erstzeileneinzug in mm */
  indent?: number;
  /** Abstand nach Absatz in mm */
  space?: number;
  /** Initiale über n Zeilen */
  cap?: number;
  caps?: 'upper' | 'small';
  /** Kerning und Ligaturen aus (Standard: an) */
  noKern?: boolean;
  noLig?: boolean;
  /** Zeilen ans Grundlinienraster */
  baseline?: boolean;
  weight?: 400 | 700;
  italic?: boolean;
  /** Seiten anfügen, bis der Text passt (Text aus Moodle; verbundene Texte: link.grow) */
  grow?: boolean;
  /** verbunden mit der Ausarbeitung (lib/layoutLink.ts): Text kommt von dort, Elemente stehen am Rand */
  link?: import('./layoutLink').StoryLink;
};

export type ShapeKind = 'rect' | 'ellipse' | 'triangle' | 'star' | 'path' | 'folio';
export type FxMode = 'none' | 'gray' | 'poster' | 'threshold' | 'fs' | 'atkinson' | 'bayer' | 'halftone' | 'lines' | 'xerox' | 'trace';
export type ImgFx = {
  mode: FxMode;
  /** Stufen (Tontrennung, Vektorisieren) */
  levels?: number;
  /** Schwelle 0–255 */
  thresh?: number;
  /** Rasterweite in Bildpunkten der Arbeitskopie */
  cell?: number;
  angle?: number;
  bright?: number;
  contrast?: number;
  invert?: boolean;
  /** Druckfarbe für einfarbige Filter */
  ink?: string;
  /** Papier: durchsichtig (Standard) oder deckend */
  paper?: string;
  /** Körnung (Xerox) 0–100 */
  noise?: number;
  /** Tontrennung farbig statt grau */
  color?: boolean;
  // Vorbereitung (Seitenleiste Bildbearbeitung, Wunsch Jo 23. Dezember 2026)
  /** Gradation −100–100 (Mitteltöne heller oder dunkler) */
  grad?: number;
  /** Schatten ausgleichen 0–100 (wie im Scanner) */
  flat?: number;
  /** Helligkeitsverlauf −100–100 und seine Richtung in Grad (0 = nach rechts heller) */
  ramp?: number;
  rampA?: number;
  /** Abwedeln/Nachbelichten: Tupfer u, v (0–1), r (Anteil der Bildbreite), s (+ heller, − dunkler) */
  dabs?: number[];
  /** Weichzeichnen 0–20 und Schärfen 0–200 */
  blur?: number;
  sharp?: number;
  // Vektorisieren
  /** Glätten 0–4 */
  smooth?: number;
  /** kleinste Fläche in Bildpunkten */
  omit?: number;
  /** Ecken betonen */
  corners?: boolean;
  /** Vorab weichzeichnen 0–5 (gegen Rauschen) */
  tblur?: number;
};

export type Frame = {
  id: string;
  type: 'text' | 'image' | 'shape' | 'chart';
  x: number;
  y: number;
  w: number;
  h: number;
  rot?: number;
  locked?: boolean;
  /** Löcher eines Pfads (je Kontur Punkte, Griffe rein, Griffe raus: p, i, o als 6 Zahlen relativ zum Rahmen) */
  holes?: number[][];
  hidden?: boolean;
  fill?: string;
  stroke?: string;
  /** Konturstärke in pt */
  sw?: number;
  dash?: 'dash' | 'dot';
  radius?: number;
  opacity?: number;
  blend?: 'multiply' | 'screen' | 'overlay' | 'darken' | 'difference';
  /** Text anderer Rahmen weicht aus (Umfluss), Abstand in mm */
  wrap?: boolean;
  wrapGap?: number;
  /** Umfluss nach: Rahmen (Vorgabe), Umriss der Form, Transparenz oder Helligkeit des Bildes (lib/wrapContour.ts) */
  wrapBy?: 'frame' | 'shape' | 'alpha' | 'luma';
  /** Helligkeit: Schwellwert in Prozent; wrapLight = helle statt dunkle Teile weichen aus */
  wrapT?: number;
  wrapLight?: boolean;
  /** berechneter Umriss eines Bildes: je Zeile links, rechts (0–1, -1 = leer) */
  wrapRows?: number[];
  /** unsichtbare Umfluss-Kontur (nur im Editor gestrichelt, nie im Druck) */
  guide?: boolean;
  /** Gruppe (Wunsch Jo, 25. Dezember 2026): Rahmen mit derselben Kennung werden zusammen gewählt und verschoben */
  grp?: string;
  /** eigener Name in den Ebenen (sonst aus Art und Inhalt) */
  name?: string;
  flipX?: boolean;
  flipY?: boolean;
  shadow?: boolean;
  // Text
  story?: string;
  cols?: number;
  gap?: number;
  pad?: number;
  valign?: 'top' | 'middle' | 'bottom';
  /** Linie zwischen den Spalten */
  rule?: boolean;
  // Bild
  src?: string;
  /** unbearbeitetes Bild vor dem Freistellen */
  orig?: string;
  /** Bild kommt von der Kamera (liegt nirgends sonst; Warnung beim Ersetzen) */
  cam?: boolean;
  fit?: 'cover' | 'contain';
  zoom?: number;
  px?: number;
  py?: number;
  fx?: ImgFx;
  alt?: string;
  /** Herkunft, z. B. aus den Notizen gezogen: Notiz und Quellenangabe (Wunsch Jo, 1. Januar 2027) */
  cite?: string;
  // Form
  shape?: ShapeKind;
  /** Punkte 0–1 relativ zum Rahmen, abwechselnd x, y */
  pts?: number[];
  /** Bézier-Griffe je Punkt (hinein, hinaus), relativ wie pts; fehlen sie, sind alle Punkte Ecken */
  hin?: number[];
  hout?: number[];
  closed?: boolean;
  smooth?: boolean;
  arrow?: 'end' | 'both';
  /** Zeichenwerkzeug (Füller, Pinsel, Textmarker): Strich als Fläche, lib/brush.ts */
  brush?: string;
  /** Einstellungen des Zeichenwerkzeugs zum Zeitpunkt des Strichs (lib/brush.ts BrushParams) */
  bp?: import('./brush').BrushParams;
  /** Spraydose: Tropfen relativ zum Rahmen (u, v) und Radius in mm, je drei Zahlen */
  dots?: number[];
  /** Textrahmen mit Inhaltsverzeichnis (wird aus den Überschriften erzeugt) */
  toc?: boolean;
  /** Infografik: Tabelle und Darstellung (lib/infographic.ts) */
  chart?: import('./infographic').ChartSpec;
  /** Infografik aus dem Fenster Infografik (Bausteine); Breite = Rahmenbreite */
  info?: import('./infoDoc').InfoDoc;
  /** Bild aus einem Editor der Pinnwand (WordArt, Formen) oder Formel; Doppelklick öffnet den Editor wieder */
  pw?: { kind: 'wordart' | 'shape' | 'formula'; data: string };
  /** Druck je Punkt (Stift am Tablet) */
  pr?: number[];
  /** Seitenzahl: Vorsatz, z. B. „Seite “ */
  label?: string;
  font?: string;
  size?: number;
  /** Ebene (Layer.id); fehlt sie, liegt der Rahmen auf der untersten */
  /** Auswahlwerkzeug (Wunsch Jo, 23. Dezember 2026): sichtbarer Teil (in) und ausgeschnittene Löcher (out), Polygone
   * relativ zum Rahmen wie pts. Nichts wird gelöscht, der Rahmen wird nur maskiert. */
  clip?: { in?: number[]; out?: number[][]; /** mehrere Ringe (Gerade-ungerade), z. B. vom Zauberstab */ inR?: number[][]; outR?: number[][][] };
  /** Im Bild malen (Wunsch Jo, 26. Dezember 2026): Striche der Zeichenwerkzeuge gehören zum Bildrahmen. x, y, w, h
   * als Anteil des Bildrahmens (0–1), damit sie mit dem Bild wandern und mitwachsen; der Radierer maskiert beides. */
  paint?: Frame[];
  layer?: string;
  /** Randspalte für die Elemente einer verbundenen Geschichte: außen, innen, links oder rechts; Breite und Abstand mm */
  aside?: { side: 'out' | 'in' | 'l' | 'r'; w: number; gap: number };
};

/** free: Anordnung der Elemente auf dieser Seite aufgehoben (Wunsch Jo, 24. Dezember 2026) */
/** sec: Abschnitt einer Gruppe in einer gemeinsamen Broschüre (lib/layoutTeam.ts); ohne sec gehört die Seite der Redaktion */
export type LyPage = { id: string; frames: Frame[]; bg?: string; free?: boolean; sec?: string };
/** Ebene (Wunsch Jo, 23. Dezember 2026): gilt für das ganze Dokument; erste Ebene liegt ganz unten */
export type Layer = { id: string; name: string; hidden?: boolean; locked?: boolean; color?: string };
export type Grid = { cols: number; rows: number; gutter: number; top: number; bottom: number; inner: number; outer: number; base: number; show: boolean; snap: boolean };
export type PrintOrder = 'single' | 'zine' | 'booklet' | 'tiles';
export type LayoutDoc = {
  format: typeof LAYOUT_FORMAT;
  kind: LyKind;
  size: PageSize | 'custom';
  w: number;
  h: number;
  /** Doppelseiten (Broschüre): linke und rechte Seite nebeneinander, Ränder innen/außen */
  facing: boolean;
  grid: Grid;
  guides: { v: number[]; h: number[] };
  palette: Palette;
  paletteId?: string;
  pages: LyPage[];
  stories: Record<string, Story>;
  print: { order: PrintOrder; paper: 'a4' | 'a3'; overlap: number; marks: boolean };
  /** Ebenen; fehlt das Feld, gibt es eine einzige */
  layers?: Layer[];
  /** eigene Schriften, die im Dokument benutzt werden (Datei als data-URL), damit alle sie sehen */
  fonts?: { css: string; label: string; group: string; src: string }[];
  /** Namen der Gruppen (Kennung → Name) */
  groups?: Record<string, string>;
  /** gemeinsame Broschüre mehrerer Gruppen: Redaktion und Abschnitte mit fester Seitenzahl */
  team?: import('./layoutTeam').Team;
  /** Notizen auf den Seiten (gehen nie mit dem Speichern, sondern über …/notiz) */
  notes?: import('./layoutTeam').LyNote[];
};

export const uid = () => Math.random().toString(36).slice(2, 10);

/** Schriften des Layout-Editors: Schlüssel = CSS-Familie; Gruppen für das Menü */
export const LY_FONTS: { css: string; label: string; group: 'Ohne Serifen' | 'Mit Serifen' | 'Plakat' | 'Schreibmaschine' | 'Handschrift und Besonderes'; bold?: boolean; italic?: boolean }[] = [
  { css: 'Inter', label: 'Inter', group: 'Ohne Serifen', bold: true, italic: true },
  { css: 'Atkinson Hyperlegible', label: 'Atkinson Hyperlegible', group: 'Ohne Serifen', bold: true, italic: true },
  { css: 'IBM Plex Sans', label: 'IBM Plex Sans', group: 'Ohne Serifen', bold: true, italic: true },
  { css: 'Work Sans', label: 'Work Sans', group: 'Ohne Serifen', bold: true, italic: true },
  { css: 'Libre Franklin', label: 'Libre Franklin', group: 'Ohne Serifen', bold: true, italic: true },
  { css: 'Source Sans 3', label: 'Source Sans', group: 'Ohne Serifen', bold: true, italic: true },
  { css: 'Fira Sans', label: 'Fira Sans', group: 'Ohne Serifen', bold: true, italic: true },
  { css: 'PT Sans', label: 'PT Sans', group: 'Ohne Serifen', bold: true, italic: true },
  { css: 'Lato', label: 'Lato', group: 'Ohne Serifen', bold: true, italic: true },
  { css: 'Noto Sans', label: 'Noto Sans', group: 'Ohne Serifen', bold: true, italic: true },
  { css: 'Space Grotesk', label: 'Space Grotesk', group: 'Ohne Serifen', bold: true },
  { css: 'Syne', label: 'Syne', group: 'Ohne Serifen', bold: true },
  { css: 'Barlow Condensed', label: 'Barlow Condensed (schmal)', group: 'Ohne Serifen', bold: true, italic: true },
  { css: 'Oswald', label: 'Oswald (schmal)', group: 'Ohne Serifen', bold: true },
  { css: 'Carlito', label: 'Carlito (wie Calibri)', group: 'Ohne Serifen', bold: true, italic: true },
  { css: 'Source Serif 4', label: 'Source Serif', group: 'Mit Serifen', bold: true, italic: true },
  { css: 'EB Garamond', label: 'EB Garamond', group: 'Mit Serifen', bold: true, italic: true },
  { css: 'Cormorant Garamond', label: 'Cormorant Garamond', group: 'Mit Serifen', bold: true, italic: true },
  { css: 'Lora', label: 'Lora', group: 'Mit Serifen', bold: true, italic: true },
  { css: 'IBM Plex Serif', label: 'IBM Plex Serif', group: 'Mit Serifen', bold: true, italic: true },
  { css: 'Fraunces', label: 'Fraunces', group: 'Mit Serifen', bold: true, italic: true },
  { css: 'Merriweather', label: 'Merriweather', group: 'Mit Serifen', bold: true, italic: true },
  { css: 'Crimson Pro', label: 'Crimson Pro', group: 'Mit Serifen', bold: true, italic: true },
  { css: 'Libre Baskerville', label: 'Libre Baskerville', group: 'Mit Serifen', bold: true, italic: true },
  { css: 'Literata', label: 'Literata (Lesetext)', group: 'Mit Serifen', bold: true, italic: true },
  { css: 'PT Serif', label: 'PT Serif', group: 'Mit Serifen', bold: true, italic: true },
  { css: 'Spectral', label: 'Spectral', group: 'Mit Serifen', bold: true, italic: true },
  { css: 'Bitter', label: 'Bitter (Serifen betont)', group: 'Mit Serifen', bold: true, italic: true },
  { css: 'Linux Libertine', label: 'Libertine', group: 'Mit Serifen', bold: true, italic: true },
  { css: 'Playfair Display', label: 'Playfair Display', group: 'Plakat', bold: true },
  { css: 'DM Serif Display', label: 'DM Serif Display', group: 'Plakat', italic: true },
  { css: 'Abril Fatface', label: 'Abril Fatface', group: 'Plakat' },
  { css: 'Alfa Slab One', label: 'Alfa Slab One', group: 'Plakat' },
  { css: 'Bebas Neue', label: 'Bebas Neue (nur Großbuchstaben)', group: 'Plakat' },
  { css: 'Anton', label: 'Anton', group: 'Plakat' },
  { css: 'Archivo Black', label: 'Archivo Black', group: 'Plakat' },
  { css: 'Staatliches', label: 'Staatliches', group: 'Plakat' },
  { css: 'Bungee', label: 'Bungee', group: 'Plakat' },
  { css: 'Rubik Mono One', label: 'Rubik Mono One', group: 'Plakat' },
  { css: 'IBM Plex Mono', label: 'IBM Plex Mono', group: 'Schreibmaschine', bold: true, italic: true },
  { css: 'Space Mono', label: 'Space Mono', group: 'Schreibmaschine', bold: true, italic: true },
  { css: 'Courier Prime', label: 'Courier Prime', group: 'Schreibmaschine', bold: true, italic: true },
  { css: 'Special Elite', label: 'Special Elite (alte Maschine)', group: 'Schreibmaschine' },
  { css: 'VT323', label: 'VT323 (Bildschirm)', group: 'Schreibmaschine' },
  { css: 'Permanent Marker', label: 'Permanent Marker (Filzstift)', group: 'Handschrift und Besonderes' },
  { css: 'Rock Salt', label: 'Rock Salt (Kreide)', group: 'Handschrift und Besonderes' },
  { css: 'Caveat', label: 'Caveat (Handschrift)', group: 'Handschrift und Besonderes', bold: true },
  { css: 'UnifrakturMaguntia', label: 'Unifraktur (Fraktur)', group: 'Handschrift und Besonderes' },
];
const FALLBACK: Record<string, string> = { 'Ohne Serifen': 'sans-serif', 'Mit Serifen': 'serif', Plakat: 'sans-serif', Schreibmaschine: 'monospace', 'Handschrift und Besonderes': 'cursive' };
export const fontCss = (f?: string) => {
  const x = LY_FONTS.find((y) => y.css === f);
  // eigene Schriften (Schriftensammlung) kennt LY_FONTS nicht
  if (!x && f) return `'${f.replace(/'/g, '')}', sans-serif`;
  const y = x ?? LY_FONTS[0];
  return `'${y.css}', ${FALLBACK[y.group]}`;
};

/** Farbe: Schlüssel des Schemas (ink, accent, accent2, paper) oder CSS-Farbe */
export const PAL_KEYS = ['ink', 'accent', 'accent2', 'paper'] as const;
export const PAL_LABEL: Record<(typeof PAL_KEYS)[number], string> = { ink: 'Text', accent: 'Akzent', accent2: 'Zweitfarbe', paper: 'Papier' };
export function col(c: string | undefined, pal: Palette): string | undefined {
  if (!c) return undefined;
  const g = parseGrad(c);
  if (g) return gradCss(g, (x) => col(x, pal));
  return (PAL_KEYS as readonly string[]).includes(c) ? pal[c as keyof Palette] : c;
}

export const pageSizeOf = (d: Pick<LayoutDoc, 'w' | 'h'>) => ({ w: d.w, h: d.h });

function story(id: string, p: Partial<Story> = {}): Story {
  return { id, html: '<p><br></p>', frames: [], font: 'Inter', size: 10, lead: 1.35, align: 'left', hyph: true, ...p };
}

/** neues leeres Dokument: Seiten mit Raster, ohne Vorlage (Jo: die Vorlage half nicht) */
export function newLayout(kind: LyKind): LayoutDoc {
  const base = { format: LAYOUT_FORMAT, kind, guides: { v: [], h: [] }, stories: {}, palette: PALETTES[0].p, paletteId: PALETTES[0].id } as const;
  const pages = (n: number) => Array.from({ length: n }, () => ({ id: uid(), frames: [] as Frame[] }));
  if (kind === 'zine')
    return { ...base, guides: { v: [], h: [] }, stories: {}, size: 'a7', w: 74, h: 105, facing: false, grid: { cols: 2, rows: 4, gutter: 3, top: 6, bottom: 6, inner: 5, outer: 5, base: 0, show: true, snap: true }, pages: pages(8), print: { order: 'zine', paper: 'a4', overlap: 0, marks: true } };
  if (kind === 'broschuere')
    return { ...base, guides: { v: [], h: [] }, stories: {}, size: 'a5', w: 148, h: 210, facing: true, grid: { cols: 2, rows: 6, gutter: 4, top: 14, bottom: 18, inner: 16, outer: 12, base: 4.2, show: true, snap: true }, pages: pages(8), print: { order: 'booklet', paper: 'a4', overlap: 0, marks: false } };
  if (kind === 'flyer')
    return { ...base, guides: { v: [], h: [] }, stories: {}, size: 'a4', w: 210, h: 297, facing: false, grid: { cols: 3, rows: 6, gutter: 5, top: 15, bottom: 15, inner: 15, outer: 15, base: 0, show: true, snap: true }, pages: pages(1), print: { order: 'single', paper: 'a4', overlap: 0, marks: false } };
  return { ...base, guides: { v: [], h: [] }, stories: {}, size: 'a1', w: 594, h: 841, facing: false, grid: { cols: 4, rows: 8, gutter: 12, top: 30, bottom: 30, inner: 30, outer: 30, base: 0, show: true, snap: true }, pages: pages(1), print: { order: 'tiles', paper: 'a4', overlap: 10, marks: true } };
}

export function parseLayout(body: string): LayoutDoc {
  try {
    const d = JSON.parse(body) as LayoutDoc;
    if (d && d.format === LAYOUT_FORMAT && Array.isArray(d.pages)) {
      d.stories ??= {};
      d.guides ??= { v: [], h: [] };
      d.print ??= { order: 'single', paper: 'a4', overlap: 0, marks: false };
      // Ketten bereinigen: nur vorhandene Rahmen
      const ids = new Set(d.pages.flatMap((p) => p.frames.map((f) => f.id)));
      for (const s of Object.values(d.stories)) s.frames = s.frames.filter((f) => ids.has(f));
      return d;
    }
  } catch {}
  return newLayout('poster');
}

/** Standardgröße der Grundschrift je Format (Poster aus ein bis zwei Metern lesbar) */
export function baseSize(d: Pick<LayoutDoc, 'w' | 'h'>): number {
  const a = Math.max(d.w, d.h);
  return a >= 1100 ? 32 : a >= 800 ? 26 : a >= 560 ? 20 : a >= 400 ? 14 : a >= 280 ? 10 : a >= 200 ? 9.5 : 8;
}

/** neuer Textrahmen samt eigener Geschichte */
export function newTextFrame(d: LayoutDoc, x: number, y: number, w: number, h: number, p: Partial<Story> = {}): { frame: Frame; story: Story } {
  const fid = uid();
  const sid = uid();
  const s = story(sid, { size: baseSize(d), font: 'Inter', ...p, frames: [fid] });
  if (d.grid.base) (s.baseline = true), (s.lead = Math.max(1, (d.grid.base * 2.835) / s.size));
  return { frame: { id: fid, type: 'text', x, y, w, h, story: sid, cols: 1, gap: d.grid.gutter, pad: 0 }, story: s };
}

/** Ränder der Seite i (innen/außen bei Doppelseiten): links, rechts */
export function sideMargins(d: LayoutDoc, i: number): { l: number; r: number } {
  const right = !d.facing || i % 2 === 0; // Seite 1 ist rechts
  return right ? { l: d.grid.inner, r: d.grid.outer } : { l: d.grid.outer, r: d.grid.inner };
}

/** Spalten- und Zeilenkanten des Rasters (mm) */
export function gridLines(d: LayoutDoc, i: number): { cols: [number, number][]; rows: [number, number][]; l: number; r: number; t: number; b: number } {
  const g = d.grid;
  const { l, r } = sideMargins(d, i);
  const W = d.w - l - r;
  const H = d.h - g.top - g.bottom;
  const cw = (W - g.gutter * (g.cols - 1)) / Math.max(1, g.cols);
  const rh = (H - g.gutter * (g.rows - 1)) / Math.max(1, g.rows);
  const cols: [number, number][] = Array.from({ length: Math.max(1, g.cols) }, (_, k) => [l + k * (cw + g.gutter), l + k * (cw + g.gutter) + cw]);
  const rows: [number, number][] = Array.from({ length: Math.max(1, g.rows) }, (_, k) => [g.top + k * (rh + g.gutter), g.top + k * (rh + g.gutter) + rh]);
  return { cols, rows, l, r: d.w - r, t: g.top, b: d.h - g.bottom };
}

/** Seitengröße wählen */
export function sizeOfKey(k: PageSize, landscape: boolean): { w: number; h: number } {
  const [w, h] = SIZES[k];
  return landscape ? { w: h, h: w } : { w, h };
}

/**
 * Aus einem Blatt der Version 0.7.58 (Fanzine, Broschüre oder Poster im Arbeitsblatt-Editor) ein Layout machen:
 * Überschriften und Texte laufen als eine Geschichte durch einen Textrahmen je Seite im Satzspiegel, Bilder werden
 * Bildrahmen auf der ersten Seite unten (zum Weiterverschieben).
 */
type OldBlock = { type: string; text?: string; md?: string; src?: string; ar?: number; level?: number; cols?: OldBlock[][] };
export function fromBlatt(b: { page: { kind?: string; size?: string; landscape?: boolean; palette?: Palette; cols?: number }; blocks: OldBlock[] }, pageCount: number): LayoutDoc {
  const kind: LyKind = b.page.kind === 'zine' ? 'zine' : b.page.kind === 'broschuere' ? 'broschuere' : 'poster';
  const d = newLayout(kind);
  const size = (b.page.size && b.page.size in SIZES ? b.page.size : d.size) as PageSize;
  const g = sizeOfKey(size, !!b.page.landscape);
  d.size = size;
  d.w = g.w;
  d.h = g.h;
  if (b.page.palette) (d.palette = b.page.palette), (d.paletteId = undefined);
  const n = kind === 'zine' ? Math.max(8, Math.ceil(pageCount / 8) * 8) : kind === 'broschuere' ? Math.max(4, Math.ceil(pageCount / 4) * 4) : Math.max(1, pageCount);
  d.pages = Array.from({ length: n }, () => ({ id: uid(), frames: [] }));
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // Auszeichnungen des Arbeitsblatts grob in HTML: **fett**, *kursiv*, Fußnoten und Randnotizen weg
  const md = (t: string) =>
    esc(t)
      .replace(/\^\^?\[[^\]]*\]/g, '')
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/\*(.+?)\*/g, '<i>$1</i>')
      .replace(/\+\+(.+?)\+\+/g, '<u>$1</u>');
  const html: string[] = [];
  const images: { src: string; ar: number }[] = [];
  const walk = (list: OldBlock[]) => {
    for (const x of list) {
      if (Array.isArray(x.cols)) for (const c of x.cols) walk(c);
      if (x.type === 'image' && x.src) images.push({ src: x.src, ar: x.ar || 0.75 });
      else if ((x.type === 'heading' || x.type === 'wordart') && x.text) html.push(x.level === 1 || x.type === 'wordart' ? `<h1>${md(x.text)}</h1>` : `<h2>${md(x.text)}</h2>`);
      else {
        if (x.type === 'box' && x.text) html.push(`<h3>${md(x.text)}</h3>`);
        const body = x.md ?? (x.type === 'box' ? '' : x.text) ?? '';
        for (const line of body.split('\n')) if (line.trim()) html.push(x.type === 'quote' ? `<blockquote>${md(line)}</blockquote>` : `<p>${md(line)}</p>`);
      }
    }
  };
  walk(b.blocks);
  const sid = uid();
  const s = story(sid, { html: html.join('') || '<p><br></p>', size: baseSize(d) });
  d.pages.forEach((p, i) => {
    const gl = gridLines(d, i);
    const f: Frame = { id: uid(), type: 'text', x: gl.l, y: gl.t, w: gl.r - gl.l, h: gl.b - gl.t, story: sid, cols: kind === 'poster' ? Math.max(2, b.page.cols ?? 3) : 1, gap: d.grid.gutter };
    p.frames.push(f);
    s.frames.push(f.id);
  });
  d.stories[sid] = s;
  const gl = gridLines(d, 0);
  const cw = gl.cols[0][1] - gl.cols[0][0];
  images.forEach((im, k) => {
    const w = cw;
    const h = w * im.ar;
    d.pages[0].frames.push({ id: uid(), type: 'image', x: gl.l + (k % d.grid.cols) * (cw + d.grid.gutter), y: Math.max(gl.t, gl.b - h - Math.floor(k / d.grid.cols) * (h + d.grid.gutter)), w, h, src: im.src, fit: 'cover', wrap: true, wrapGap: d.grid.gutter / 2 });
  });
  return d;
}

/** Druckbögen: Zellen mit Seite, Lage auf dem Bogen (mm), Drehung, Ausschnitt (Kacheln) */
export type Cell = { page: number; x: number; y: number; w: number; h: number; rot?: boolean; clip?: { x: number; y: number; w: number; h: number }; label?: string };
export type Sheet = { w: number; h: number; cells: Cell[]; cuts?: { x1: number; y1: number; x2: number; y2: number }[] };
const PAPER = { a4: [210, 297], a3: [297, 420] } as const;

export function sheets(d: LayoutDoc): Sheet[] {
  const n = d.pages.length;
  const o = d.print.order;
  if (o === 'zine') {
    // Mini-Zine: A4 quer, oben 5 4 3 2 kopfüber, unten 6 7 8 1; Schnitt in der Mitte zwischen den inneren Zellen
    const [W, H] = [297, 210];
    const cw = W / 4, ch = H / 2;
    const top = [4, 3, 2, 1], bottom = [5, 6, 7, 0];
    const out: Sheet[] = [];
    for (let s = 0; s < Math.ceil(n / 8); s++) {
      const cells: Cell[] = [];
      top.forEach((p, k) => p + s * 8 < n && cells.push({ page: p + s * 8, x: k * cw, y: 0, w: cw, h: ch, rot: true }));
      bottom.forEach((p, k) => p + s * 8 < n && cells.push({ page: p + s * 8, x: k * cw, y: ch, w: cw, h: ch }));
      out.push({ w: W, h: H, cells, cuts: d.print.marks ? [{ x1: cw, y1: ch, x2: 3 * cw, y2: ch }] : [] });
    }
    return out;
  }
  if (o === 'booklet') {
    const m = Math.ceil(n / 4) * 4;
    const out: Sheet[] = [];
    const W = d.w * 2, H = d.h;
    for (let i = 0; i < m / 2; i += 2) {
      const front = [m - 1 - i, i], back = [i + 1, m - 2 - i];
      for (const [a, b] of [front, back]) {
        const cells: Cell[] = [];
        if (a < n) cells.push({ page: a, x: 0, y: 0, w: d.w, h: d.h });
        if (b < n) cells.push({ page: b, x: d.w, y: 0, w: d.w, h: d.h });
        out.push({ w: W, h: H, cells, cuts: d.print.marks ? [{ x1: d.w, y1: 0, x2: d.w, y2: 4 }, { x1: d.w, y1: H - 4, x2: d.w, y2: H }] : [] });
      }
    }
    return out;
  }
  if (o === 'tiles') {
    const [pw, ph] = PAPER[d.print.paper];
    const out: Sheet[] = [];
    const land = d.w > d.h;
    const [W, H] = land ? [ph, pw] : [pw, ph];
    const m = 8; // nicht bedruckbarer Rand
    const vw = W - 2 * m, vh = H - 2 * m;
    const ov = Math.min(d.print.overlap, vw / 3, vh / 3);
    d.pages.forEach((_, pi) => {
      const nx = Math.max(1, Math.ceil((d.w - ov) / (vw - ov)));
      const ny = Math.max(1, Math.ceil((d.h - ov) / (vh - ov)));
      for (let r = 0; r < ny; r++)
        for (let c = 0; c < nx; c++) {
          const cx = c * (vw - ov), cy = r * (vh - ov);
          out.push({ w: W, h: H, cells: [{ page: pi, x: m, y: m, w: vw, h: vh, clip: { x: cx, y: cy, w: vw, h: vh }, label: `${d.pages.length > 1 ? `Seite ${pi + 1} · ` : ''}Reihe ${r + 1} · Spalte ${c + 1} von ${ny}×${nx}` }], cuts: d.print.marks && ov ? [{ x1: m + ov, y1: m, x2: m + ov, y2: m + vh }, { x1: m, y1: m + ov, x2: m + vw, y2: m + ov }].filter((_, k) => (k === 0 ? c > 0 : r > 0)) : [] });
        }
    });
    return out;
  }
  return d.pages.map((_, i) => ({ w: d.w, h: d.h, cells: [{ page: i, x: 0, y: 0, w: d.w, h: d.h }] }));
}

/** Pfad aus Punkten (mm), geglättet als Catmull-Rom-Bézier */
export function pathD(p: [number, number][], closed: boolean, smooth: boolean): string {
  if (p.length < 2) return '';
  const f = (n: number) => Math.round(n * 100) / 100;
  if (!smooth || p.length < 3) return `M${p.map(([x, y]) => `${f(x)} ${f(y)}`).join(' L')}${closed ? ' Z' : ''}`;
  const pts = closed ? [p[p.length - 1], ...p, p[0], p[1]] : [p[0], ...p, p[p.length - 1]];
  let d = `M${f(pts[1][0])} ${f(pts[1][1])}`;
  for (let i = 1; i < pts.length - 2; i++) {
    const [p0, p1, p2, p3] = [pts[i - 1], pts[i], pts[i + 1], pts[i + 2]];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d + (closed ? ' Z' : '');
}

/** Punkte vereinfachen (Ramer-Douglas-Peucker), Toleranz in mm */
export function simplify(p: [number, number][], tol: number): [number, number][] {
  if (p.length < 3) return p;
  const dist = (q: [number, number], a: [number, number], b: [number, number]) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l)) : 0;
    return Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy);
  };
  let max = 0, idx = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const dd = dist(p[i], p[0], p[p.length - 1]);
    if (dd > max) (max = dd), (idx = i);
  }
  if (max <= tol) return [p[0], p[p.length - 1]];
  return [...simplify(p.slice(0, idx + 1), tol).slice(0, -1), ...simplify(p.slice(idx), tol)];
}

/** Stern mit 5 Zacken als Punkte 0–1 */
export const STAR_PTS = Array.from({ length: 10 }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI) / 5;
  const r = i % 2 ? 0.2 : 0.5;
  return [0.5 + r * Math.cos(a) * 1, 0.5 + r * Math.sin(a) * 1.05] as [number, number];
});

// ---------- Ebenen ----------
export const LAYER_COLORS = ['#3f8fd8', '#e0245e', '#18a058', '#e8a317', '#8a5cf6', '#0ea5a5'];
/**
 * Drei feste Ebenen in jedem Dokument (Jo, 26. Dezember 2026): Hintergrund (hinter dem Text, Text fließt darüber
 * hinweg), Text (die normale Ebene, früher „Ebene 1“) und Vordergrund (vor dem Text). Eigene Ebenen liegen dazwischen;
 * Hintergrund bleibt unten, Vordergrund oben, keine der drei lässt sich löschen.
 */
export const BG_LAYER: Layer = { id: 'bg', name: 'Hintergrund', color: '#8a8f98' };
export const BASE_LAYER: Layer = { id: 'base', name: 'Text' };
export const FG_LAYER: Layer = { id: 'fg', name: 'Vordergrund', color: '#d9541a' };
export const FIXED_LAYERS = new Set(['bg', 'base', 'fg']);
/** Ebenenliste mit den drei festen Ebenen in der richtigen Lage */
export function normLayers(ls: Layer[] | undefined): Layer[] {
  let out = (ls?.length ? ls : [BASE_LAYER]).map((l) => (l.id === 'base' && (!l.name || l.name === 'Ebene 1') ? { ...l, name: 'Text' } : l));
  const bg = out.find((l) => l.id === 'bg') ?? BG_LAYER;
  const fg = out.find((l) => l.id === 'fg') ?? FG_LAYER;
  out = out.filter((l) => l.id !== 'bg' && l.id !== 'fg');
  if (!out.some((l) => l.id === 'base')) out.unshift(BASE_LAYER);
  return [bg, ...out, fg];
}
export function layersOf(d: Pick<LayoutDoc, 'layers'>): Layer[] {
  return normLayers(d.layers);
}
/** Ebene eines Rahmens (unbekannte oder fehlende: die Textebene) */
export function layerOf(d: Pick<LayoutDoc, 'layers'>, f: Frame): Layer {
  const ls = layersOf(d);
  return ls.find((l) => l.id === f.layer) ?? ls.find((l) => l.id === 'base')!;
}
/** Rahmen in Zeichenreihenfolge: nach Ebene, innerhalb der Ebene wie gespeichert; ausgeblendete Ebenen fehlen */
export function stackFrames(d: Pick<LayoutDoc, 'layers'>, frames: Frame[]): Frame[] {
  const ls = layersOf(d);
  const idx = new Map(ls.map((l, i) => [l.id, i]));
  return frames
    .map((f, i) => ({ f, i, l: idx.get(layerOf(d, f).id) ?? 0 }))
    .filter((x) => !ls[x.l].hidden)
    .sort((a, b) => a.l - b.l || a.i - b.i)
    .map((x) => x.f);
}
/** Partnerseite einer Doppelseite (die erste Seite steht allein rechts, dann 2|3, 4|5 …), sonst null */
export function spreadPartner(d: Pick<LayoutDoc, 'facing' | 'pages'>, i: number): number | null {
  if (!d.facing || i === 0) return null;
  const j = i % 2 === 1 ? i + 1 : i - 1;
  return j >= 1 && j < d.pages.length ? j : null;
}
/** Rahmen der Partnerseite, die auf Seite i hinüberragen, in den Koordinaten von i (grob über das umgebende Rechteck) */
export function spreadOverhang(d: Pick<LayoutDoc, 'facing' | 'pages' | 'w'>, i: number): Frame[] {
  const j = spreadPartner(d, i);
  if (j === null) return [];
  const dx = j > i ? d.w : -d.w;
  return d.pages[j].frames
    .filter((f) => {
      const r = Math.abs(((f.rot ?? 0) * Math.PI) / 180);
      const hw = (Math.abs(f.w * Math.cos(r)) + Math.abs(f.h * Math.sin(r))) / 2;
      const cx = f.x + f.w / 2 + dx;
      return cx - hw < d.w && cx + hw > 0;
    })
    .map((f) => ({ ...f, x: f.x + dx }));
}
/**
 * Was auf Seite i zu sehen ist, in Zeichenreihenfolge (Jo, 26. Dezember 2026: Doppelseiten als Einheit): eigene Rahmen
 * und die von der Partnerseite herüberragenden, gemeinsam nach Ebenen sortiert, innerhalb einer Ebene erst die linke
 * Seite, dann die rechte. `own` = Rahmen gehört zu dieser Seite; sonst ist x schon in die Koordinaten von i verschoben.
 */
export function spreadFrames(d: Pick<LayoutDoc, 'facing' | 'pages' | 'w' | 'layers'>, i: number): { f: Frame; own: boolean; page: number }[] {
  const j = spreadPartner(d, i);
  const own = d.pages[i].frames.map((f) => ({ f, own: true, page: i }));
  if (j === null) return stackFrames(d, d.pages[i].frames).map((f) => ({ f, own: true, page: i }));
  const over = spreadOverhang(d, i).map((f) => ({ f, own: false, page: j }));
  const all = j < i ? [...over, ...own] : [...own, ...over];
  const ls = layersOf(d);
  const idx = new Map(ls.map((l, k) => [l.id, k]));
  return all
    .map((x, k) => ({ x, k, l: idx.get(layerOf(d, x.f).id) ?? 0 }))
    .filter((y) => !ls[y.l].hidden)
    .sort((a, b) => a.l - b.l || a.k - b.k)
    .map((y) => y.x);
}
/** gesperrt: Rahmen selbst oder seine Ebene */
export function isLocked(d: Pick<LayoutDoc, 'layers'>, f: Frame): boolean {
  return !!f.locked || !!layerOf(d, f).locked;
}

/** Farben der Textflüsse (Wunsch Jo, 23. Dezember 2026: „Unterschiedliche Farben für unterschiedliche threads“) */
export const STORY_COLORS = ['#077568', '#7c3aed', '#d97706', '#2563eb', '#db2777', '#65a30d', '#0891b2', '#dc2626'];

/** Farbe je Geschichte, in der Reihenfolge, in der ihr erster Rahmen im Dokument auftaucht */
export function storyColors(d: LayoutDoc): Record<string, string> {
  const out: Record<string, string> = {};
  let k = 0;
  for (const p of d.pages) for (const f of p.frames) if (f.type === 'text' && f.story && d.stories[f.story] && !(f.story in out)) out[f.story] = STORY_COLORS[k++ % STORY_COLORS.length];
  return out;
}

/** Seite, auf der ein Rahmen liegt (-1, wenn es ihn nicht gibt) */
export function pageOfFrame(d: LayoutDoc, fid: string): number {
  return d.pages.findIndex((p) => p.frames.some((f) => f.id === fid));
}

/** Auswahl um alle Mitglieder der Gruppen ergänzen, zu denen gewählte Rahmen gehören */
export function withGroups(frames: Frame[], ids: string[]): string[] {
  const gs = new Set(frames.filter((f) => ids.includes(f.id) && f.grp).map((f) => f.grp!));
  if (!gs.size) return ids;
  return [...new Set([...ids, ...frames.filter((f) => f.grp && gs.has(f.grp)).map((f) => f.id)])];
}

/** Namen nicht mehr benutzter Gruppen entfernen */
export function pruneGroups(d: LayoutDoc): LayoutDoc {
  if (!d.groups) return d;
  const used = new Set(d.pages.flatMap((p) => p.frames.map((f) => f.grp).filter(Boolean)));
  const g = Object.fromEntries(Object.entries(d.groups).filter(([k]) => used.has(k)));
  return { ...d, groups: Object.keys(g).length ? g : undefined };
}
