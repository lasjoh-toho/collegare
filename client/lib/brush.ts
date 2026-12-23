/**
 * Zeichenwerkzeuge des Layout-Editors (Wunsch Jo, 23. Dezember 2026: „im Reiter Zeichnen erwarte ich echte
 * Zeichenwerkzeuge, Pinsel, Füller und so“). Strichumrisse mit perfect-freehand (MIT): der Strich wird als
 * gefüllte Fläche gezeichnet, dünner und dicker je nach Druck (Stift am Tablet) oder Tempo (Maus).
 */
import { getStroke } from 'perfect-freehand';

/** Einstellungen eines Zeichenwerkzeugs (Wunsch Jo, 23. Dezember 2026: „konfigurierbare Pinsel und Spraydosen“).
 * Jeder Strich speichert seine Einstellungen mit (Frame.bp), damit er gleich bleibt, wenn die Vorlage sich ändert. */
export type BrushParams = {
  kind: 'stroke' | 'spray';
  /** Breite als Vielfaches der Stärke */
  size: number;
  /** wie stark Druck oder Tempo die Breite ändern (0 gleichmäßig … 0,95 stark) */
  thinning: number;
  /** Glättung des Umrisses und Nachziehen der Linie (0–1) */
  smoothing: number;
  streamline: number;
  /** spitzer Anfang und spitzes Ende, Vielfache der Breite (0 = rund) */
  taperStart: number;
  taperEnd: number;
  /** Deckkraft 0–1, Multiplizieren wie ein Textmarker */
  opacity: number;
  multiply?: boolean;
  /** Spraydose: Tropfen je mm Weg, Tropfengröße (Vielfaches der Stärke), Verteilung (0 gleichmäßig, 1 zur Mitte dichter) */
  density?: number;
  dot?: number;
  falloff?: number;
  /** Härte der Kante wie bei Photoshop-Pinseln: 1 hart (Standard) … 0 ganz weich */
  hardness?: number;
};
export type BrushDef = { id: string; name: string; p: BrushParams; own?: boolean; group?: 'round' | 'pen' | 'spray' };

const S = (p: Partial<BrushParams>): BrushParams => ({ kind: 'stroke', size: 2, thinning: 0.5, smoothing: 0.5, streamline: 0.5, taperStart: 0, taperEnd: 0, opacity: 1, ...p });
export const BRUSHES: BrushDef[] = [
  // einfache runde Pinsel wie in Photoshop (Wunsch Jo, 23. Dezember 2026): gleich breit, runde Enden, Kante hart bis weich
  ...[1, 0.75, 0.5, 0.25, 0].map((h): BrushDef => ({ id: `round-${Math.round(h * 100)}`, name: `Rund, Härte ${Math.round(h * 100)} %`, group: 'round', p: S({ size: 4, thinning: 0, smoothing: 0.6, streamline: 0.5, hardness: h }) })),
  { id: 'airbrush', name: 'Airbrush', group: 'round', p: S({ size: 10, thinning: 0, smoothing: 0.8, streamline: 0.6, hardness: 0, opacity: 0.4 }) },
  { id: 'fountain', name: 'Füller', p: S({ size: 2.2, thinning: 0.65, smoothing: 0.5, streamline: 0.45, taperStart: 1.5, taperEnd: 4 }) },
  { id: 'brush', name: 'Pinsel', p: S({ size: 5, thinning: 0.55, smoothing: 0.7, streamline: 0.6, taperStart: 2, taperEnd: 3 }) },
  { id: 'marker', name: 'Textmarker', p: S({ size: 8, thinning: 0, smoothing: 0.6, streamline: 0.5, opacity: 0.5, multiply: true }) },
  { id: 'ink', name: 'Tusche', p: S({ size: 3, thinning: 0.85, smoothing: 0.4, streamline: 0.3, taperStart: 3, taperEnd: 6 }) },
  { id: 'felt', name: 'Filzstift', p: S({ size: 3, thinning: 0.1, smoothing: 0.6, streamline: 0.55, opacity: 0.9 }) },
  { id: 'watercolor', name: 'Aquarell', p: S({ size: 9, thinning: 0.4, smoothing: 0.9, streamline: 0.7, taperStart: 1, taperEnd: 1, opacity: 0.35, multiply: true }) },
  { id: 'spray', name: 'Spraydose', group: 'spray', p: S({ kind: 'spray', size: 12, opacity: 1, density: 5, dot: 0.25, falloff: 0.6 }) },
  { id: 'spray-fine', name: 'Feine Sprühdose', group: 'spray', p: S({ kind: 'spray', size: 6, opacity: 0.9, density: 10, dot: 0.2, falloff: 0.8 }) },
  { id: 'spray-coarse', name: 'Grobe Sprühdose', group: 'spray', p: S({ kind: 'spray', size: 20, opacity: 1, density: 3, dot: 0.5, falloff: 0.3 }) },
  { id: 'spray-soft', name: 'Weiche Sprühdose', group: 'spray', p: S({ kind: 'spray', size: 14, opacity: 0.9, density: 4, dot: 0.4, falloff: 0.7, hardness: 0.2 }) },
];
export type Brush = string;
export const BRUSH_LABEL: Record<string, string> = Object.fromEntries(BRUSHES.map((b) => [b.id, b.name]));
/** 1 pt in mm */
const PT = 25.4 / 72;

/** Einstellungen eines Strichs: eigene, sonst die der Vorlage */
export const paramsOf = (id: string | undefined, bp?: BrushParams): BrushParams => bp ?? BRUSHES.find((b) => b.id === id)?.p ?? BRUSHES[0].p;

/** Weichzeichnung der Kante in mm (Standardabweichung für feGaussianBlur); 0 = hart */
export function softness(p: BrushParams, sw: number): number {
  const h = p.hardness ?? 1;
  if (h >= 1) return 0;
  const base = p.kind === 'spray' ? sw * PT * (p.dot ?? 0.25) * 1.2 : brushSize(p, sw);
  return Math.round(base * (1 - h) * 0.32 * 1000) / 1000;
}

/** Breite des Strichs in mm aus der Stärke in pt */
export function brushSize(kind: Brush | BrushParams, sw: number): number {
  const p = typeof kind === 'string' ? paramsOf(kind) : kind;
  return sw * PT * p.size;
}

/** Umriss als SVG-Pfad; pts in mm, pr optional Druck 0–1 je Punkt */
export function brushPath(kind: Brush | BrushParams, sw: number, pts: [number, number][], pr?: number[]): string {
  const p = typeof kind === 'string' ? paramsOf(kind) : kind;
  const size = brushSize(p, sw);
  const real = !!pr && pr.length === pts.length;
  const input = pts.map(([x, y], i) => [x, y, real ? pr![i] : 0.5]);
  const opts = {
    size,
    thinning: p.thinning,
    smoothing: p.smoothing,
    streamline: p.streamline,
    simulatePressure: !real && p.thinning > 0,
    start: p.taperStart ? { taper: size * p.taperStart } : { cap: true },
    end: p.taperEnd ? { taper: size * p.taperEnd } : { cap: true },
  };
  return svgPath(getStroke(input, opts));
}

/** Tropfen der Spraydose zwischen zwei Punkten: [x, y, r] in mm; rnd liefert Zufallszahlen 0–1 */
export function sprayDots(p: BrushParams, sw: number, a: [number, number], b: [number, number], rnd: () => number = Math.random): number[] {
  const R = brushSize(p, sw) / 2;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.round((len + R * 0.3) * (p.density ?? 5) * Math.max(0.5, R / 4)));
  const out: number[] = [];
  const fo = p.falloff ?? 0.5;
  for (let k = 0; k < n; k++) {
    const t = rnd();
    const cx = a[0] + (b[0] - a[0]) * t, cy = a[1] + (b[1] - a[1]) * t;
    const ang = rnd() * Math.PI * 2;
    // zur Mitte dichter: Radius mit Potenz verteilt
    const r = R * Math.pow(rnd(), 0.5 + fo * 1.5);
    const dr = sw * PT * (p.dot ?? 0.25) * (0.4 + rnd() * 1.2);
    out.push(Math.round((cx + Math.cos(ang) * r) * 100) / 100, Math.round((cy + Math.sin(ang) * r) * 100) / 100, Math.round(dr * 100) / 100);
  }
  return out;
}

/** Vorschau-Strich einer Vorlage als SVG-Inhalt (für die Liste in der Seitenleiste), Maße 0–100 × 0–24 */
export function brushPreview(p: BrushParams, sw = 2.5): { d?: string; dots?: number[] } {
  const pts: [number, number][] = [];
  for (let k = 0; k <= 30; k++) pts.push([6 + k * 2.9, 12 + Math.sin(k / 4.8) * 6]);
  if (p.kind === 'spray') {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const dots: number[] = [];
    for (let k = 1; k < pts.length; k += 2) dots.push(...sprayDots(p, sw, pts[k - 1], pts[k], rnd));
    return { dots };
  }
  return { d: brushPath(p, sw, pts) };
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
export const BRUSH_ICON: Record<string, string> = {
  fountain:
    '<svg viewBox="0 0 24 24"><path d="M14.5 3.5l6 6-8.5 8.5-5 1.5 1.5-5z" fill="#fafafa" stroke="#3a3a38" stroke-linejoin="round"/><path d="M8.5 14l-5.5 7" stroke="#3a3a38" stroke-linecap="round"/><circle cx="11.5" cy="12.5" r="1.3" fill="#1e8bcd"/><path d="M14.5 3.5l6 6 1-1c.6-.6.6-1.4 0-2l-4-4c-.6-.6-1.4-.6-2 0z" fill="#1e8bcd"/><path d="M3 21c3-.5 5-.5 8 .5" fill="none" stroke="#1e8bcd" stroke-width="1.6" stroke-linecap="round"/></svg>',
  brush:
    '<svg viewBox="0 0 24 24"><path d="M20.5 2.5l1 1-9 10-2-2z" fill="#c8a165" stroke="#8a6a3a" stroke-linejoin="round"/><path d="M10.5 11.5l2 2-1 1-2-2z" fill="#797774"/><path d="M9.5 12.5l2 2c-.5 3-3.5 5.5-8.5 6.5 1-2 1-4 2.5-6 1-1.5 2.5-2.5 4-2.5z" fill="#ed3d3b" stroke="#a32a28" stroke-linejoin="round"/></svg>',
  marker:
    '<svg viewBox="0 0 24 24"><path d="M3 21h11" stroke="#f5d33a" stroke-width="3.5" stroke-linecap="square" opacity=".85"/><path d="M15.5 3.5l5 5-7 7-5-5z" fill="#fafafa" stroke="#3a3a38" stroke-linejoin="round"/><path d="M8.5 10.5l5 5-2 1.5-4.5-4.5z" fill="#f5d33a" stroke="#3a3a38" stroke-linejoin="round"/><path d="M7 12.5l4.5 4.5-3 1-2.5-2.5z" fill="#f5d33a"/></svg>',
  spray:
    '<svg viewBox="0 0 24 24"><rect x="9" y="8" width="8" height="14" rx="2" fill="#ed3d3b" stroke="#a32a28"/><rect x="11" y="4.5" width="4" height="3.5" fill="#797774"/><rect x="11.5" y="3" width="3" height="2" fill="#3a3a38"/><g fill="#ed3d3b"><circle cx="6" cy="4" r=".9"/><circle cx="4" cy="6.5" r=".8"/><circle cx="7" cy="7" r=".7"/><circle cx="3" cy="3.5" r=".6"/><circle cx="5" cy="9" r=".6"/><circle cx="2.5" cy="8.5" r=".5"/></g></svg>',
  eraser:
    '<svg viewBox="0 0 24 24"><path d="M13.5 3.5l7 7-8 8h-5l-4-4z" fill="#f7b5c3" stroke="#3a3a38" stroke-linejoin="round"/><path d="M3.5 14.5l4-4 7 7-1 1h-5z" fill="#fafafa" stroke="#3a3a38" stroke-linejoin="round"/><path d="M7.5 18.5h13" stroke="#3a3a38" stroke-linecap="round"/></svg>',
};
