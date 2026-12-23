/**
 * Zeichenwerkzeuge des Layout-Editors (Wunsch Jo, 23. Dezember 2026: „im Reiter Zeichnen erwarte ich echte
 * Zeichenwerkzeuge, Pinsel, Füller und so“). Strichumrisse mit perfect-freehand (MIT): der Strich wird als
 * gefüllte Fläche gezeichnet, dünner und dicker je nach Druck (Stift am Tablet) oder Tempo (Maus).
 */
import { getStroke } from 'perfect-freehand';

export type Brush = 'fountain' | 'brush' | 'marker';
export const BRUSH_LABEL: Record<Brush, string> = { fountain: 'Füller', brush: 'Pinsel', marker: 'Textmarker' };
/** 1 pt in mm */
const PT = 25.4 / 72;

/** Breite des Strichs in mm aus der Stärke in pt */
export function brushSize(kind: Brush, sw: number): number {
  return sw * PT * (kind === 'fountain' ? 2.2 : kind === 'brush' ? 5 : 8);
}

/** Umriss als SVG-Pfad; pts in mm, pr optional Druck 0–1 je Punkt */
export function brushPath(kind: Brush, sw: number, pts: [number, number][], pr?: number[]): string {
  const size = brushSize(kind, sw);
  const real = !!pr && pr.length === pts.length;
  const input = pts.map(([x, y], i) => [x, y, real ? pr![i] : 0.5]);
  const opts =
    kind === 'fountain'
      ? { size, thinning: 0.65, smoothing: 0.5, streamline: 0.45, simulatePressure: !real, start: { taper: size * 1.5 }, end: { taper: size * 4 } }
      : kind === 'brush'
        ? { size, thinning: 0.55, smoothing: 0.7, streamline: 0.6, simulatePressure: !real, start: { taper: size * 2 }, end: { taper: size * 3 } }
        : { size, thinning: 0, smoothing: 0.6, streamline: 0.5, simulatePressure: false, start: { cap: true }, end: { cap: true } };
  return svgPath(getStroke(input, opts));
}

function svgPath(points: number[][]): string {
  const n = points.length;
  if (n < 4) return '';
  const r = (v: number) => Math.round(v * 1000) / 1000;
  let a = points[0], b = points[1];
  const c = points[2];
  let d = `M${r(a[0])},${r(a[1])} Q${r(b[0])},${r(b[1])} ${r((b[0] + c[0]) / 2)},${r((b[1] + c[1]) / 2)} T`;
  for (let i = 2; i < n - 1; i++) {
    a = points[i];
    b = points[i + 1];
    d += `${r((a[0] + b[0]) / 2)},${r((a[1] + b[1]) / 2)} `;
  }
  return d + 'Z';
}

/** Symbole im Stil der übrigen (Colibre-Farben) */
export const BRUSH_ICON: Record<Brush | 'eraser', string> = {
  fountain:
    '<svg viewBox="0 0 24 24"><path d="M14.5 3.5l6 6-8.5 8.5-5 1.5 1.5-5z" fill="#fafafa" stroke="#3a3a38" stroke-linejoin="round"/><path d="M8.5 14l-5.5 7" stroke="#3a3a38" stroke-linecap="round"/><circle cx="11.5" cy="12.5" r="1.3" fill="#1e8bcd"/><path d="M14.5 3.5l6 6 1-1c.6-.6.6-1.4 0-2l-4-4c-.6-.6-1.4-.6-2 0z" fill="#1e8bcd"/><path d="M3 21c3-.5 5-.5 8 .5" fill="none" stroke="#1e8bcd" stroke-width="1.6" stroke-linecap="round"/></svg>',
  brush:
    '<svg viewBox="0 0 24 24"><path d="M20.5 2.5l1 1-9 10-2-2z" fill="#c8a165" stroke="#8a6a3a" stroke-linejoin="round"/><path d="M10.5 11.5l2 2-1 1-2-2z" fill="#797774"/><path d="M9.5 12.5l2 2c-.5 3-3.5 5.5-8.5 6.5 1-2 1-4 2.5-6 1-1.5 2.5-2.5 4-2.5z" fill="#ed3d3b" stroke="#a32a28" stroke-linejoin="round"/></svg>',
  marker:
    '<svg viewBox="0 0 24 24"><path d="M3 21h11" stroke="#f5d33a" stroke-width="3.5" stroke-linecap="square" opacity=".85"/><path d="M15.5 3.5l5 5-7 7-5-5z" fill="#fafafa" stroke="#3a3a38" stroke-linejoin="round"/><path d="M8.5 10.5l5 5-2 1.5-4.5-4.5z" fill="#f5d33a" stroke="#3a3a38" stroke-linejoin="round"/><path d="M7 12.5l4.5 4.5-3 1-2.5-2.5z" fill="#f5d33a"/></svg>',
  eraser:
    '<svg viewBox="0 0 24 24"><path d="M13.5 3.5l7 7-8 8h-5l-4-4z" fill="#f7b5c3" stroke="#3a3a38" stroke-linejoin="round"/><path d="M3.5 14.5l4-4 7 7-1 1h-5z" fill="#fafafa" stroke="#3a3a38" stroke-linejoin="round"/><path d="M7.5 18.5h13" stroke="#3a3a38" stroke-linecap="round"/></svg>',
};
