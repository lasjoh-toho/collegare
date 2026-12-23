/** Vorschaubilder der Darstellungsformen: dieselben Beispieldaten im Fenster und beim Erzeugen (client/scripts/diagramm-vorschau.mts) */
import { formOf, newChart, type ChartKind, type ChartSpec } from '@/lib/infographic';

export const THUMB_PAL = { ink: '#3a3a3a', paper: '#ffffff', accent: '#2f7fd0', accent2: '#e07a3f' };
export const THUMB_FONT = 'Inter, sans-serif';
/** Größe in mm: wichtige Formen groß, seltenere klein */
export const thumbSize = (heavy?: boolean): [number, number] => (heavy ? [60, 38] : [40, 28]);
export const thumbKey = (k: ChartKind, w: number, h: number) => `${k}-${w}x${h}`;

export function thumbSpec(kind: ChartKind): ChartSpec {
  const f = formOf(kind);
  return { kind, rows: f?.sample ?? newChart('col').rows, values: false, legend: false, grid: false, round: true, unit: kind === 'gauge' ? '%' : undefined };
}
