/**
 * Infografik als übergreifendes Werkzeug (Wunsch Jo, 23. Dezember 2026: „ein übergreifendes Werkzeug wie den
 * WordArt-Editor“, Vorbild die Infografiken bei Canva: Zeitachsen, Bildstatistik, Prozessdiagramme, Karten).
 * Eine Infografik ist eine hohe Seite aus Bausteinen untereinander: Kopf, Schritte, Kennzahlen, Diagramm,
 * Zeitachse, Piktogramm, Text. Jeder Baustein hat mehrere Formen; Farben und Schriften kommen aus einer
 * Stilvorlage. Ergebnis ist ein SVG mit den Daten dazu, so dass jeder Editor es einsetzen und wieder öffnen kann.
 */
import { newChart, type ChartSpec } from './infographic';

export type InfoKind = 'head' | 'steps' | 'facts' | 'chart' | 'timeline' | 'icons' | 'compare' | 'map' | 'mindmap' | 'text';
export type InfoItem = { t: string; d?: string; v?: string; img?: string; /** Mindmap: 1 = Ast, 2 = Zweig daran */ lv?: number };
export type InfoBlock = {
  id: string;
  kind: InfoKind;
  /** Form des Bausteins (je Art verschieden, siehe VARIANTS) */
  variant?: string;
  title?: string;
  sub?: string;
  items?: InfoItem[];
  chart?: ChartSpec;
  /** Bild (data:-Adresse) z. B. im Kopf */
  img?: string;
  /** Farbe des Bausteins: 0 = Stil, 1–3 Akzentfarben */
  tone?: number;
  /** Karte: Ausschnitt auf die genannten Gebiete, Namen und Werte zeigen */
  zoom?: boolean;
  labels?: boolean;
  /** Schritte abwechselnd links und rechts; ohne Rahmen und Flächen */
  alt?: boolean;
  plain?: boolean;
  /** Mindmap wie in Collegare: abgenommenes SVG (Inhalt, Breite, Höhe in px) */
  snap?: { svg: string; w: number; h: number };
};
export type InfoTheme = {
  id: string;
  label: string;
  bg: string;
  card: string;
  ink: string;
  soft: string;
  accent: string;
  accent2: string;
  accent3: string;
  head: string;
  body: string;
  /** Ecken in mm */
  radius: number;
  upper?: boolean;
};
export type InfoDoc = {
  v: 1;
  /** Breite in mm */
  w: number;
  theme: string;
  blocks: InfoBlock[];
  /** Seitenhintergrund (ganze Infografik) oder durchsichtig (einzelner Baustein) */
  bg?: boolean;
  /** festes Seitenverhältnis Höhe : Breite (ohne: Höhe aus dem Inhalt) */
  ratio?: number;
  /** eigene Farben über der Vorlage */
  own?: Partial<InfoTheme>;
};

export const THEMES: InfoTheme[] = [
  { id: 'mint', label: 'Pastell Mintgrün', bg: '#f7f5ee', card: '#d5e9df', ink: '#2c3b39', soft: '#6c7b78', accent: '#5f9e8f', accent2: '#a993d6', accent3: '#efb38c', head: 'Work Sans', body: 'Inter', radius: 4 },
  { id: 'senf', label: 'Senf und Creme', bg: '#f1e8d4', card: '#ecd79f', ink: '#3a2c1a', soft: '#7d6a4e', accent: '#c98a1c', accent2: '#6f8f60', accent3: '#c0603a', head: 'Caveat', body: 'Inter', radius: 6 },
  { id: 'blau', label: 'Blau liniert', bg: '#e9edf2', card: '#d3dbe6', ink: '#24365a', soft: '#5d6f8c', accent: '#2f4f86', accent2: '#5f86c2', accent3: '#9db3d6', head: 'Archivo Black', body: 'Inter', radius: 0, upper: true },
  { id: 'gruen', label: 'Beige und Grün', bg: '#f1eee6', card: '#7f9266', ink: '#2b2b26', soft: '#6e6b60', accent: '#6c7f55', accent2: '#b8a17a', accent3: '#3e4a35', head: 'Space Grotesk', body: 'Inter', radius: 0, upper: true },
  { id: 'koralle', label: 'Koralle und Salbei', bg: '#f3efe8', card: '#a8c3bb', ink: '#2e2a28', soft: '#6f6660', accent: '#ea9a82', accent2: '#8fb3a9', accent3: '#5a7d76', head: 'Bebas Neue', body: 'Source Serif 4', radius: 0, upper: true },
  { id: 'flieder', label: 'Flieder bunt', bg: '#faf6ee', card: '#ece4f7', ink: '#3b2f5a', soft: '#766c90', accent: '#8a63d2', accent2: '#f2c84b', accent3: '#78c2ad', head: 'Permanent Marker', body: 'Inter', radius: 10 },
  { id: 'erde', label: 'Erdtöne', bg: '#ecebe8', card: '#ffffff', ink: '#2a2725', soft: '#7a736c', accent: '#b9907a', accent2: '#8a8f7c', accent3: '#d8c3a5', head: 'Playfair Display', body: 'Inter', radius: 12 },
  { id: 'kontrast', label: 'Schwarz auf Weiß', bg: '#ffffff', card: '#efefef', ink: '#111111', soft: '#555555', accent: '#111111', accent2: '#777777', accent3: '#bbbbbb', head: 'Oswald', body: 'Inter', radius: 2, upper: true },
];

export const KIND_LABEL: Record<InfoKind, string> = {
  head: 'Kopf',
  steps: 'Schritte',
  facts: 'Kennzahlen',
  chart: 'Diagramm',
  timeline: 'Zeitachse',
  icons: 'Piktogramm',
  compare: 'Vergleich',
  map: 'Karte',
  mindmap: 'Mindmap',
  text: 'Text',
};

/** Formen je Art: id, Name */
export const VARIANTS: Record<InfoKind, [string, string][]> = {
  head: [
    ['center', 'Mittig'],
    ['left', 'Links mit Bild'],
    ['band', 'Farbband'],
  ],
  steps: [
    ['snake', 'Roter Faden'],
    ['pills', 'Pillen mit Nummer'],
    ['bands', 'Nummerierte Bänder'],
    ['arrows', 'Pfeilkarten'],
    ['path', 'Zickzack-Weg'],
    ['row', 'Pfeile in einer Reihe'],
    ['cycle', 'Kreislauf'],
    ['pyramid', 'Pyramide'],
    ['funnel', 'Trichter'],
  ],
  facts: [
    ['tiles', 'Kacheln'],
    ['big', 'Große Zahlen'],
    ['rings', 'Ringe (Prozent)'],
    ['bars', 'Fortschrittsbalken'],
  ],
  chart: [['chart', 'Diagramm']],
  timeline: [
    ['axis', 'Waagrecht'],
    ['vertical', 'Senkrecht'],
    ['zigzag', 'Wechselnd links und rechts'],
  ],
  icons: [
    ['person', 'Personen'],
    ['dot', 'Punkte'],
  ],
  compare: [
    ['two', 'Zwei Spalten'],
    ['venn', 'Schnittmenge'],
  ],
  map: [
    ['deutschland', 'Deutschland'],
    ['europa', 'Europa'],
    ['welt', 'Welt'],
    ['oesterreich', 'Österreich'],
    ['schweiz', 'Schweiz'],
  ],
  mindmap: [
    ['real', 'Wie in Collegare: Äste'],
    ['realcards', 'Wie in Collegare: Karten'],
    ['branches', 'Äste'],
    ['cards', 'Karten'],
    ['tree', 'Gliederung'],
  ],
  text: [
    ['plain', 'Absatz'],
    ['box', 'Kasten'],
    ['list', 'Aufzählung'],
  ],
};

let n = 0;
export const infoId = () => 'b' + Date.now().toString(36) + (n++).toString(36);

export function newBlock(kind: InfoKind): InfoBlock {
  const id = infoId();
  switch (kind) {
    case 'head':
      return { id, kind, variant: 'center', title: 'Titel der Infografik', sub: 'Ein Satz, worum es geht und für wen sie gedacht ist.' };
    case 'steps':
      return {
        id,
        kind,
        variant: 'pills',
        title: 'In vier Schritten',
        items: [
          { t: 'Fragen', d: 'Was wollen wir herausfinden? Eine klare Frage hilft bei allem Weiteren.' },
          { t: 'Recherchieren', d: 'Quellen suchen, lesen und das Wichtigste festhalten.' },
          { t: 'Auswerten', d: 'Ergebnisse ordnen, vergleichen und eine Antwort formulieren.' },
          { t: 'Präsentieren', d: 'Die Antwort anschaulich zeigen und Fragen beantworten.' },
        ],
      };
    case 'facts':
      return {
        id,
        kind,
        variant: 'tiles',
        title: 'Zahlen und Fakten',
        items: [
          { v: '84 Mio.', t: 'Menschen', d: 'leben in Deutschland' },
          { v: '16', t: 'Bundesländer' },
          { v: '357 000', t: 'km² Fläche' },
        ],
      };
    case 'chart':
      return { id, kind, variant: 'chart', chart: { ...newChart(), title: undefined }, title: 'Wie wir zur Schule kommen' };
    case 'timeline':
      return {
        id,
        kind,
        variant: 'axis',
        title: 'Zeitachse',
        items: [
          { v: '1440', t: 'Buchdruck', d: 'Gutenberg druckt mit beweglichen Lettern.' },
          { v: '1876', t: 'Telefon', d: 'Sprache reist durch Kabel.' },
          { v: '1969', t: 'Internet', d: 'Das ARPANET verbindet erste Rechner.' },
          { v: '1991', t: 'World Wide Web', d: 'Die erste Webseite geht online.' },
          { v: '2007', t: 'Smartphone', d: 'Das Netz passt in die Hosentasche.' },
        ],
      };
    case 'icons':
      return { id, kind, variant: 'person', title: 'Jede vierte Person', items: [{ v: '25', t: 'von 100 Jugendlichen lesen täglich' }] };
    case 'compare':
      return {
        id,
        kind,
        variant: 'two',
        title: 'Vergleich',
        items: [
          { t: 'Früher', d: 'Briefe\nFestnetz\nLexikon' },
          { t: 'Heute', d: 'Messenger\nSmartphone\nSuchmaschine' },
          { t: 'Gemeinsam', d: 'Menschen wollen sich austauschen' },
        ],
      };
    case 'map':
      return {
        id,
        kind,
        variant: 'deutschland',
        title: 'Anteil Ökostrom 2023',
        labels: true,
        items: [
          { t: 'Schleswig-Holstein', v: '78' },
          { t: 'Mecklenburg-Vorpommern', v: '71' },
          { t: 'Niedersachsen', v: '62' },
          { t: 'Brandenburg', v: '60' },
          { t: 'Bayern', v: '52' },
          { t: 'Nordrhein-Westfalen', v: '25' },
          { t: 'Berlin', v: '9' },
        ],
      };
    case 'mindmap':
      return {
        id,
        kind,
        variant: 'real',
        sub: 'Wasser',
        items: [
          { t: 'Kreislauf', lv: 1 },
          { t: 'Verdunsten', lv: 2 },
          { t: 'Regen', lv: 2 },
          { t: 'Nutzung', lv: 1 },
          { t: 'Trinkwasser', lv: 2 },
          { t: 'Landwirtschaft', lv: 2 },
          { t: 'Probleme', lv: 1 },
          { t: 'Dürre', lv: 2 },
          { t: 'Verschmutzung', lv: 2 },
          { t: 'Lösungen', lv: 1 },
          { t: 'Sparen', lv: 2 },
        ],
      };
    case 'text':
      return { id, kind, variant: 'plain', title: 'Gut zu wissen', sub: 'Hier steht ein kurzer erklärender Text. Er darf auch zwei oder drei Sätze lang sein.' };
  }
}

/** neue Infografik: ganze Seite mit Kopf, Schritten und Kennzahlen, oder ein einzelner Baustein ohne Hintergrund */
export const newInfoDoc = (kind?: InfoKind, w = 180): InfoDoc =>
  kind ? { v: 1, w, theme: 'mint', blocks: [newBlock(kind)] } : { v: 1, w, theme: 'mint', bg: true, blocks: [newBlock('head'), newBlock('steps'), newBlock('facts')] };

export function themeOf(d: InfoDoc): InfoTheme {
  const t = THEMES.find((x) => x.id === d.theme) ?? THEMES[0];
  return { ...t, ...(d.own ?? {}) };
}

export function parseInfo(s: string | undefined | null): InfoDoc | null {
  if (!s) return null;
  try {
    const d = JSON.parse(s) as InfoDoc;
    return d && d.v === 1 && Array.isArray(d.blocks) ? d : null;
  } catch {
    return null;
  }
}

/** Formate für Start → Format: Name, Höhe/Breite */
export const RATIOS: [string, number | undefined][] = [
  ['frei (Höhe aus dem Inhalt)', undefined],
  ['A4 hoch', Math.SQRT2],
  ['A4 quer', 1 / Math.SQRT2],
  ['Quadrat', 1],
  ['4 : 5 hoch', 1.25],
  ['16 : 9 Folie', 9 / 16],
  ['9 : 16 Story', 16 / 9],
  ['Plakat 2 : 3', 1.5],
];
