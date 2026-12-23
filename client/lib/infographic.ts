/**
 * Infografiken im Layout-Editor (Wunsch Jo, 23. Dezember 2026: „einen Editor für Infografiken: Tabellen in schöne
 * Diagramme verwandeln“). Daten als Tabelle (erste Zeile Reihen, erste Spalte Kategorien), Farben aus dem
 * Farbschema des Dokuments.
 */
import type { Palette } from './blatt';

export type ChartKind = 'col' | 'bar' | 'stack' | 'line' | 'area' | 'pie' | 'donut' | 'icons' | 'number';
export type ChartSpec = {
  kind: ChartKind;
  rows: string[][];
  title?: string;
  /** Werte an Säulen und Punkten, Legende, Hilfslinien, runde Ecken */
  values?: boolean;
  legend?: boolean;
  grid?: boolean;
  round?: boolean;
  /** Einheit hinter den Zahlen, z. B. „%“ */
  unit?: string;
  /** Piktogramm: Figur, Kreis oder Quadrat; wie viel eine Figur bedeutet (0 = automatisch) */
  icon?: 'person' | 'dot' | 'square';
  per?: number;
  /** eigene Farben je Reihe (Schemafarben oder Hex) */
  colors?: string[];
};

export const CHART_LABEL: Record<ChartKind, string> = {
  col: 'Säulen',
  bar: 'Balken',
  stack: 'Gestapelt',
  line: 'Linie',
  area: 'Fläche',
  pie: 'Kreis',
  donut: 'Ring',
  icons: 'Piktogramm',
  number: 'Kennzahlen',
};

export const SAMPLE_ROWS: string[][] = [
  ['', '2024', '2025'],
  ['Fahrrad', '34', '41'],
  ['Bus', '28', '25'],
  ['Auto', '22', '18'],
  ['zu Fuß', '16', '16'],
];

export const newChart = (kind: ChartKind = 'col'): ChartSpec => ({ kind, rows: SAMPLE_ROWS.map((r) => [...r]), title: 'Wie wir zur Schule kommen', values: true, legend: true, grid: true, round: true, unit: '%' });

function hex(c: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})/i.exec(c);
  const n = m ? parseInt(m[1], 16) : 0;
  return [n >> 16, (n >> 8) & 255, n & 255];
}
/** zwei Farben mischen (t = Anteil von b) */
export function mix(a: string, b: string, t: number): string {
  const x = hex(a), y = hex(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
/** Farben der Reihen aus dem Schema: Akzent, Zweitfarbe, dann aufgehellt und Text */
export function seriesColors(pal: Palette, n: number, own?: string[], res?: (c: string) => string | undefined): string[] {
  const base = [pal.accent, pal.accent2, mix(pal.accent, pal.paper, 0.45), mix(pal.accent2, pal.paper, 0.45), mix(pal.ink, pal.paper, 0.25), mix(pal.accent, pal.ink, 0.4), mix(pal.ink, pal.paper, 0.6), mix(pal.accent2, pal.ink, 0.4)];
  // Schemata mit gleichen Farben (Schwarz-Weiß-Zine): in Graustufen abstufen
  const flat = pal.accent.toLowerCase() === pal.accent2.toLowerCase();
  return Array.from({ length: n }, (_, k) => {
    const o = own?.[k] && (res?.(own[k]) ?? own[k]);
    if (o) return o;
    if (flat) return mix(pal.accent, pal.paper, Math.min(0.8, k * (0.7 / Math.max(1, n - 1))));
    return base[k % base.length];
  });
}

export function niceStep(range: number, parts = 4): number {
  const raw = range / parts;
  const p = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  for (const m of [1, 2, 2.5, 5, 10]) if (raw <= m * p) return m * p;
  return 10 * p;
}
export const fmt = (n: number, unit?: string) => (Math.round(n * 100) / 100).toLocaleString('de-DE') + (unit ? (unit === '%' ? ' %' : ' ' + unit) : '');

/** Tabelle aus eingefügtem Text (Tabellenkalkulation: Tabulatoren; CSV: Semikolon oder Komma) */
export function parseTable(text: string): string[][] {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
  if (!lines.length) return [];
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
  return lines.map((l) => l.split(sep).map((c) => c.trim().replace(/^"(.*)"$/, '$1')));
}
