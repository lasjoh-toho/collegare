/**
 * Infografiken im Layout-Editor (Wunsch Jo, 23. Dezember 2026: „einen Editor für Infografiken: Tabellen in schöne
 * Diagramme verwandeln“). Daten als Tabelle (erste Zeile Reihen, erste Spalte Kategorien), Farben aus dem
 * Farbschema des Dokuments.
 */
import type { Palette } from './blatt';

/** eigene Arten (selbst gezeichnet) */
export type OwnKind = 'col' | 'bar' | 'stack' | 'line' | 'area' | 'pie' | 'donut' | 'icons' | 'number';
/** weitere Arten, gezeichnet mit Apache ECharts (nachgeladen, Ausgabe als SVG) */
export type EcKind = 'combo' | 'radar' | 'treemap' | 'sunburst' | 'rose' | 'histogram' | 'box' | 'scatter' | 'bubble' | 'heatmap' | 'sankey' | 'funnel' | 'graph' | 'gauge' | 'geoarea' | 'geobubble' | 'geoflow';
export type ChartKind = OwnKind | EcKind;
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
  /** Karte für die Arten mit Orten (welt, europa, deutschland, oesterreich, schweiz) */
  map?: string;
};

export const CHART_LABEL: Record<OwnKind, string> = {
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

// ---------- Überblick über die Darstellungsformen (Wunsch Jo, 23. Dezember 2026: „sortierter Überblick, Schwerpunkt
// auf den Schwergewichten“) ----------

export type ChartForm = {
  kind: ChartKind;
  label: string;
  /** Schwergewicht: groß und vorn in der Übersicht */
  heavy?: boolean;
  /** wofür, in einem Satz */
  hint: string;
  /** wie die Tabelle aussehen muss */
  table: string;
  /** Beispieldaten, wenn die Tabelle nicht passt, mit Titel und Einheit */
  sample?: string[][];
  sampleTitle?: string;
  unit?: string;
};
export type ChartGroup = { id: string; label: string; question: string; forms: ChartForm[] };

const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const SAMPLES: Record<string, string[][]> = {
  combo: [['', 'Niederschlag (mm)', 'Temperatur (°C)'], ...MONTHS.map((m, i) => [m, String([42, 33, 41, 37, 54, 69, 56, 58, 45, 37, 44, 55][i]), String([0.6, 1.4, 4.8, 9.8, 14.4, 17.5, 19.7, 19.2, 14.9, 9.9, 5.1, 1.8][i])])],
  radar: [['', 'Gruppe A', 'Gruppe B'], ['Recherche', '8', '6'], ['Gestaltung', '6', '9'], ['Vortrag', '7', '7'], ['Zeitplan', '9', '5'], ['Quellen', '7', '8']],
  tree: [['Bereich', 'Quelle', 'Anteil'], ['Erneuerbar', 'Wind', '32'], ['Erneuerbar', 'Solar', '14'], ['Erneuerbar', 'Biomasse', '8'], ['Erneuerbar', 'Wasser', '4'], ['Fossil', 'Braunkohle', '17'], ['Fossil', 'Steinkohle', '6'], ['Fossil', 'Erdgas', '15'], ['Sonstige', 'Andere', '4']],
  histogram: [['Person', 'Körpergröße (cm)'], ...[162, 168, 171, 175, 158, 180, 177, 166, 173, 169, 185, 164, 172, 178, 170, 167, 174, 181, 160, 176, 171, 169, 183, 165].map((v, i) => ['P' + (i + 1), String(v)])],
  box: [['', 'Klasse 10a', 'Klasse 10b', 'Klasse 10c'], ...[[12, 9, 14], [8, 11, 10], [15, 13, 9], [10, 7, 12], [11, 12, 15], [9, 10, 11], [14, 15, 8], [7, 9, 13], [13, 11, 10], [6, 14, 12], [12, 8, 16], [10, 12, 9]].map((r, i) => [String(i + 1), ...r.map(String)])],
  scatter: [['Land', 'Einkommen (Tsd. $)', 'Lebenserwartung (Jahre)', 'Einwohner (Mio.)'], ['Deutschland', '54', '81', '84'], ['Frankreich', '46', '82', '68'], ['Polen', '38', '77', '37'], ['Brasilien', '16', '74', '216'], ['Indien', '8', '70', '1430'], ['Nigeria', '5', '53', '224'], ['Japan', '42', '84', '124'], ['USA', '73', '77', '335'], ['Kenia', '5', '62', '55'], ['China', '21', '78', '1410']],
  heatmap: [['', 'Mo', 'Di', 'Mi', 'Do', 'Fr'], ['1. Stunde', '3', '5', '2', '4', '6'], ['2. Stunde', '6', '8', '5', '7', '8'], ['3. Stunde', '9', '7', '8', '9', '6'], ['4. Stunde', '7', '6', '9', '5', '4'], ['5. Stunde', '4', '3', '5', '3', '2']],
  sankey: [['Von', 'Nach', 'Menge'], ['Strom', 'Haushalte', '25'], ['Strom', 'Industrie', '45'], ['Strom', 'Verkehr', '5'], ['Wärme', 'Haushalte', '50'], ['Wärme', 'Industrie', '30'], ['Kraftstoff', 'Verkehr', '60'], ['Kraftstoff', 'Industrie', '5']],
  funnel: [['', 'Personen'], ['Umfrage geöffnet', '480'], ['Erste Frage beantwortet', '390'], ['Hälfte geschafft', '260'], ['Abgeschickt', '210']],
  graph: [['Von', 'Nach', 'Stärke'], ['Anna', 'Ben', '3'], ['Anna', 'Cem', '1'], ['Ben', 'Dana', '2'], ['Cem', 'Dana', '2'], ['Dana', 'Emil', '3'], ['Emil', 'Anna', '1'], ['Ben', 'Emil', '1'], ['Fatma', 'Cem', '2']],
  gauge: [['', 'Wert'], ['Ziel erreicht', '72']],
  geoarea: [['Land', 'Anteil erneuerbarer Energie (%)'], ['Schweden', '66'], ['Finnland', '47'], ['Lettland', '43'], ['Dänemark', '41'], ['Estland', '38'], ['Portugal', '35'], ['Österreich', '34'], ['Kroatien', '28'], ['Spanien', '24'], ['Deutschland', '22'], ['Frankreich', '22'], ['Italien', '19'], ['Polen', '17'], ['Niederlande', '15'], ['Belgien', '14'], ['Irland', '13'], ['Ungarn', '15'], ['Tschechien', '18'], ['Griechenland', '23'], ['Rumänien', '24'], ['Norwegen', '75']],
  geobubble: [['Land', 'Einwohner (Mio.)'], ['Deutschland', '84'], ['Frankreich', '68'], ['Italien', '59'], ['Spanien', '48'], ['Polen', '37'], ['Rumänien', '19'], ['Niederlande', '18'], ['Belgien', '12'], ['Schweden', '10'], ['Portugal', '10'], ['Griechenland', '10'], ['Österreich', '9'], ['Ungarn', '10'], ['Dänemark', '6'], ['Irland', '5']],
  geoflow: [['Von', 'Nach', 'Austausch'], ['Deutschland', 'Frankreich', '40'], ['Deutschland', 'Spanien', '25'], ['Deutschland', 'Polen', '15'], ['Deutschland', 'Italien', '18'], ['Deutschland', 'Schweden', '8'], ['Deutschland', 'Irland', '12']],
};

export const CHART_GROUPS: ChartGroup[] = [
  {
    id: 'compare',
    label: 'Vergleichen',
    question: 'Was ist größer, was kleiner?',
    forms: [
      { kind: 'col', label: 'Säulen', heavy: true, hint: 'Der Standard für wenige Kategorien und Reihen.', table: 'Kategorien untereinander, Reihen nebeneinander' },
      { kind: 'bar', label: 'Balken', heavy: true, hint: 'Für lange Namen und Ranglisten.', table: 'wie Säulen' },
      { kind: 'stack', label: 'Gestapelt', hint: 'Summe und ihre Teile zugleich.', table: 'wie Säulen' },
      { kind: 'radar', label: 'Netzdiagramm', hint: 'Profile über mehrere Merkmale.', table: 'Merkmale untereinander, Personen oder Gruppen nebeneinander', sample: SAMPLES.radar, sampleTitle: 'Was unsere Gruppen gut können' },
    ],
  },
  {
    id: 'time',
    label: 'Entwicklung',
    question: 'Wie verändert sich etwas über die Zeit?',
    forms: [
      { kind: 'line', label: 'Linie', heavy: true, hint: 'Verläufe und Trends über Jahre, Monate, Tage.', table: 'Zeitpunkte untereinander, Reihen nebeneinander' },
      { kind: 'combo', label: 'Säulen + Linie', heavy: true, hint: 'Zwei Größen mit zwei Achsen, z. B. ein Klimadiagramm.', table: 'Zeitpunkte untereinander; 1. Reihe Säulen, weitere Reihen Linien (rechte Achse)', sample: SAMPLES.combo, sampleTitle: 'Klima in Berlin' },
      { kind: 'area', label: 'Fläche', hint: 'Verlauf mit Betonung der Menge.', table: 'wie Linie' },
    ],
  },
  {
    id: 'part',
    label: 'Anteile',
    question: 'Wie setzt sich ein Ganzes zusammen?',
    forms: [
      { kind: 'pie', label: 'Kreis', heavy: true, hint: 'Wenige Anteile, die zusammen 100 % ergeben.', table: 'Teile untereinander, eine Zahlenspalte' },
      { kind: 'treemap', label: 'Kacheln (Treemap)', heavy: true, hint: 'Viele Anteile, auch in Gruppen.', table: 'Gruppe | Teil | Wert (beliebig viele Ebenen, Wert zuletzt)', sample: SAMPLES.tree, sampleTitle: 'Strommix (Beispiel)', unit: '%' },
      { kind: 'donut', label: 'Ring', hint: 'Wie Kreis, mit Platz in der Mitte.', table: 'wie Kreis' },
      { kind: 'sunburst', label: 'Sonnendiagramm', hint: 'Anteile über mehrere Ebenen als Ringe.', table: 'wie Kacheln', sample: SAMPLES.tree, sampleTitle: 'Strommix (Beispiel)', unit: '%' },
      { kind: 'rose', label: 'Rosendiagramm', hint: 'Anteile als Radien, z. B. nach Monaten.', table: 'wie Kreis' },
      { kind: 'icons', label: 'Piktogramm', hint: 'Eine Figur steht für eine Menge.', table: 'erste Zahlenspalte' },
    ],
  },
  {
    id: 'dist',
    label: 'Verteilung',
    question: 'Wie streuen Messwerte?',
    forms: [
      { kind: 'histogram', label: 'Histogramm', heavy: true, hint: 'Wie oft kommen Werte in einem Bereich vor?', table: 'eine Spalte mit allen Messwerten', sample: SAMPLES.histogram, sampleTitle: 'Körpergrößen im Kurs' },
      { kind: 'box', label: 'Boxplot', heavy: true, hint: 'Median, Quartile und Ausreißer von Gruppen vergleichen.', table: 'je Gruppe eine Spalte mit Messwerten', sample: SAMPLES.box, sampleTitle: 'Punkte im Test' },
    ],
  },
  {
    id: 'rel',
    label: 'Zusammenhang',
    question: 'Hängt das eine mit dem anderen zusammen?',
    forms: [
      { kind: 'scatter', label: 'Streudiagramm', heavy: true, hint: 'Zwei Messgrößen je Fall, mit Trendlinie.', table: 'Name | x | y', sample: SAMPLES.scatter, sampleTitle: 'Einkommen und Lebenserwartung' },
      { kind: 'heatmap', label: 'Wärmebild', heavy: true, hint: 'Werte in einer Matrix als Farbe.', table: 'Zeilen untereinander, Spalten nebeneinander', sample: SAMPLES.heatmap, sampleTitle: 'Wie müde sind wir?' },
      { kind: 'bubble', label: 'Blasen', hint: 'Wie Streudiagramm, dazu eine dritte Größe als Fläche.', table: 'Name | x | y | Größe', sample: SAMPLES.scatter, sampleTitle: 'Einkommen und Lebenserwartung' },
    ],
  },
  {
    id: 'flow',
    label: 'Flüsse und Abläufe',
    question: 'Was fließt wohin, wer bleibt dabei?',
    forms: [
      { kind: 'sankey', label: 'Sankey', heavy: true, hint: 'Mengen, die sich aufteilen und wieder treffen.', table: 'Von | Nach | Menge', sample: SAMPLES.sankey, sampleTitle: 'Wofür wir Energie brauchen', unit: '%' },
      { kind: 'funnel', label: 'Trichter', hint: 'Stufen, auf denen immer weniger übrig bleiben.', table: 'Stufen untereinander, eine Zahlenspalte', sample: SAMPLES.funnel, sampleTitle: 'Rücklauf der Umfrage' },
      { kind: 'graph', label: 'Netzwerk', hint: 'Beziehungen zwischen Personen oder Dingen.', table: 'Von | Nach | Stärke (optional)', sample: SAMPLES.graph, sampleTitle: 'Wer arbeitet mit wem?' },
    ],
  },
  {
    id: 'geo',
    label: 'Orte',
    question: 'Wo ist es so, wohin geht es?',
    forms: [
      { kind: 'geoarea', label: 'Karte mit Farben', heavy: true, hint: 'Länder oder Bundesländer nach Wert einfärben.', table: 'Gebiet | Wert', sample: SAMPLES.geoarea, sampleTitle: 'Erneuerbare Energie in Europa', unit: '%' },
      { kind: 'geobubble', label: 'Blasen auf der Karte', heavy: true, hint: 'Mengen als Kreise an ihrem Ort.', table: 'Gebiet | Wert', sample: SAMPLES.geobubble, sampleTitle: 'Einwohner in der EU' },
      { kind: 'geoflow', label: 'Ströme auf der Karte', hint: 'Was von wo nach wo geht, z. B. Handel oder Austausch.', table: 'Von | Nach | Menge', sample: SAMPLES.geoflow, sampleTitle: 'Schüleraustausch' },
    ],
  },
  {
    id: 'single',
    label: 'Einzelne Zahlen',
    question: 'Eine Zahl soll auffallen.',
    forms: [
      { kind: 'number', label: 'Kennzahlen', hint: 'Große Zahlen mit Beschriftung.', table: 'erste Zahlenspalte' },
      { kind: 'gauge', label: 'Tacho', hint: 'Ein Wert zwischen 0 und dem Höchstwert.', table: 'eine Zeile: Name | Wert (Einheit % = bis 100)', sample: SAMPLES.gauge, sampleTitle: 'Unser Ziel', unit: '%' },
    ],
  },
];
export const ALL_FORMS: ChartForm[] = CHART_GROUPS.flatMap((g) => g.forms);
export const formOf = (k: ChartKind): ChartForm | undefined => ALL_FORMS.find((f) => f.kind === k);
export const isGeoKind = (k: ChartKind) => k === 'geoarea' || k === 'geobubble' || k === 'geoflow';
export const isEcKind = (k: ChartKind): k is EcKind => !(k in CHART_LABEL);
/** Name einer Art, auch der weiteren */
export const chartLabel = (k: ChartKind): string => formOf(k)?.label ?? (CHART_LABEL as Record<string, string>)[k] ?? k;
/** Ist die Tabelle noch eine der Beispieltabellen (dann darf ein Wechsel sie ersetzen)? */
export const isSample = (rows: string[][]): boolean => [SAMPLE_ROWS, ...Object.values(SAMPLES)].some((s) => JSON.stringify(s) === JSON.stringify(rows));
