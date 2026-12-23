/**
 * Weitere Formen als Pfade (Wunsch Jo, 23. Dezember 2026: „Pfeile, Sprechblasen, Denkblasen“). Jede Form ist eine
 * Knotenliste im Einheitsquadrat und wird beim Aufziehen ein bearbeitbarer Bézier-Pfad (lib/layoutPath.ts).
 */
import { nodesD, nodesToFrame, type P, type PNode } from './layoutPath';
import type { Frame } from './layout';

type N = [number, number] | [number, number, number, number, number, number];
const C = (...l: N[]): PNode[] => l.map((n) => (n.length === 2 ? { p: [n[0], n[1]], i: [n[0], n[1]], o: [n[0], n[1]] } : { p: [n[0], n[1]], i: [n[2], n[3]], o: [n[4], n[5]] }));
const poly = (k: number, rot = -Math.PI / 2): PNode[] => C(...Array.from({ length: k }, (_, j) => [0.5 + 0.5 * Math.cos(rot + (j * 2 * Math.PI) / k), 0.5 + 0.5 * Math.sin(rot + (j * 2 * Math.PI) / k)] as N));
const flipXY = (n: PNode[]): PNode[] => n.map((q) => ({ p: [q.p[1], q.p[0]], i: [q.i[1], q.i[0]], o: [q.o[1], q.o[0]] }));
const mirX = (n: PNode[]): PNode[] => n.map((q) => ({ p: [1 - q.p[0], q.p[1]], i: [1 - q.i[0], q.i[1]], o: [1 - q.o[0], q.o[1]] }));

/** Wolke: Täler auf einer Ellipse, Bögen nach außen */
function cloud(n: number, cx = 0.5, cy = 0.5, rx = 0.5, ry = 0.5): PNode[] {
  const out: PNode[] = [];
  const st = (2 * Math.PI) / n;
  const at = (a: number, r: number): P => [cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r];
  for (let k = 0; k < n; k++) {
    const a = -Math.PI / 2 + k * st + (k % 2 ? st * 0.08 : 0);
    out.push({ p: at(a, 0.78), i: at(a - st * 0.32, 1.12), o: at(a + st * 0.32, 1.12) });
  }
  return out;
}

const ARROW_R = C([0, 0.3], [0.6, 0.3], [0.6, 0], [1, 0.5], [0.6, 1], [0.6, 0.7], [0, 0.7]);

export type ShapePreset = { id: string; name: string; nodes: PNode[]; /** offene Linie mit Pfeilspitze am Ende */ open?: boolean; /** zusätzliche kleine Ellipsen (Denkblase), Anteile der Fläche */ extra?: { x: number; y: number; w: number; h: number }[]; /** Seitenverhältnis beim Klick ohne Ziehen */ ar?: number };

/** im Menüband sichtbar (die übrigen unter „Alle Formen“) */
export const SHAPE_INLINE = ['arrowR', 'arrowL', 'arrowU', 'arrowD', 'arrowLR', 'arrowSwoosh', 'arrowUturn', 'curveArrow', 'speech', 'speechRect', 'thought', 'shout', 'ribbon', 'ribbonWave', 'ribbonArc', 'banner', 'cloud', 'heart', 'roundRect', 'diamond', 'hexagon', 'plus', 'bolt', 'star6', 'burst'];
export const SHAPE_CATS: [string, string[]][] = [
  ['Pfeile', ['arrowR', 'arrowL', 'arrowU', 'arrowD', 'arrowLR', 'chevron', 'arrowBend', 'arrowSwoosh', 'arrowUturn', 'curveArrow', 'waveArrow']],
  ['Sprech- und Denkblasen', ['speech', 'speechRect', 'thought', 'shout', 'cloud']],
  ['Bänder und Fahnen', ['ribbon', 'ribbonWave', 'ribbonArc', 'banner', 'flag']],
  ['Formen', ['roundRect', 'diamond', 'trapezoid', 'parallelogram', 'pentagon', 'hexagon', 'octagon', 'halfCircle', 'drop', 'moon']],
  ['Symbole', ['heart', 'plus', 'cross', 'bolt', 'star6', 'burst']],
];

export const SHAPE_PRESETS: ShapePreset[] = [
  { id: 'arrowR', name: 'Pfeil nach rechts', nodes: ARROW_R, ar: 1.6 },
  { id: 'arrowL', name: 'Pfeil nach links', nodes: mirX(ARROW_R), ar: 1.6 },
  { id: 'arrowU', name: 'Pfeil nach oben', nodes: mirX(flipXY(mirX(ARROW_R))).map((q) => ({ p: [q.p[0], 1 - q.p[1]], i: [q.i[0], 1 - q.i[1]], o: [q.o[0], 1 - q.o[1]] })), ar: 0.62 },
  { id: 'arrowD', name: 'Pfeil nach unten', nodes: flipXY(ARROW_R), ar: 0.62 },
  { id: 'arrowLR', name: 'Doppelpfeil', nodes: C([0, 0.5], [0.25, 0], [0.25, 0.3], [0.75, 0.3], [0.75, 0], [1, 0.5], [0.75, 1], [0.75, 0.7], [0.25, 0.7], [0.25, 1]), ar: 2 },
  { id: 'chevron', name: 'Winkelpfeil', nodes: C([0, 0], [0.7, 0], [1, 0.5], [0.7, 1], [0, 1], [0.3, 0.5]), ar: 1.3 },
  {
    id: 'arrowBend',
    name: 'Gebogener Pfeil',
    nodes: C([0, 1], [0, 0.55, 0, 0.55, 0, 0.3], [0.45, 0.25, 0.15, 0.25, 0.45, 0.25], [0.65, 0.25], [0.65, 0], [1, 0.38], [0.65, 0.76], [0.65, 0.5], [0.45, 0.5, 0.45, 0.5, 0.3, 0.5], [0.25, 0.7, 0.25, 0.55, 0.25, 0.7], [0.25, 1]),
  },
  {
    id: 'arrowSwoosh',
    name: 'Geschwungener Pfeil',
    nodes: C([0, 1, 0, 1, 0.05, 0.45], [0.66, 0.2, 0.3, 0.2, 0.66, 0.2], [0.62, 0], [1, 0.32], [0.66, 0.62], [0.66, 0.42, 0.66, 0.42, 0.38, 0.42], [0.22, 1, 0.24, 0.62, 0.22, 1]),
    ar: 1.2,
  },
  {
    id: 'arrowUturn',
    name: 'Wendepfeil',
    nodes: C([0, 1], [0, 0.42, 0, 0.42, 0, 0], [0.375, 0, 0.08, 0, 0.67, 0], [0.75, 0.42, 0.75, 0, 0.75, 0.42], [0.75, 0.6], [0.95, 0.6], [0.62, 1], [0.3, 0.6], [0.5, 0.6], [0.5, 0.42, 0.5, 0.42, 0.5, 0.25], [0.375, 0.25, 0.44, 0.25, 0.31, 0.25], [0.25, 0.42, 0.25, 0.25, 0.25, 0.42], [0.25, 1]),
  },
  { id: 'curveArrow', name: 'Geschwungene Linie mit Pfeil', nodes: C([0, 1, 0, 1, 0.15, 0.1], [1, 0.05, 0.75, 0.95, 1, 0.05]), open: true, ar: 1.4 },
  { id: 'waveArrow', name: 'Wellenlinie mit Pfeil', nodes: C([0, 0.5, 0, 0.5, 0.17, 0], [0.5, 0.5, 0.33, 1, 0.67, 0], [1, 0.5, 0.83, 1, 1, 0.5]), open: true, ar: 3 },
  { id: 'ribbon', name: 'Band mit Enden', nodes: C([0, 0.35], [0.18, 0.35], [0.18, 0.15], [0.82, 0.15], [0.82, 0.35], [1, 0.35], [0.9, 0.6], [1, 0.85], [0.75, 0.85], [0.75, 0.7], [0.25, 0.7], [0.25, 0.85], [0, 0.85], [0.1, 0.6]), ar: 3.2 },
  {
    id: 'ribbonWave',
    name: 'Geschwungenes Band',
    nodes: C([0, 0.15, 0, 0.15, 0.2, -0.05], [0.5, 0.15, 0.3, 0.35, 0.7, -0.05], [1, 0.15, 0.8, 0.35, 1, 0.15], [1, 0.75, 1, 0.75, 0.8, 0.95], [0.5, 0.75, 0.7, 0.55, 0.3, 0.95], [0, 0.75, 0.2, 0.55, 0, 0.75]),
    ar: 3.2,
  },
  {
    id: 'ribbonArc',
    name: 'Band im Bogen',
    nodes: C([0, 0.55, 0, 0.55, 0.3, 0.05], [1, 0.55, 0.7, 0.05, 1, 0.55], [0.92, 0.95, 0.92, 0.95, 0.65, 0.5], [0.08, 0.95, 0.35, 0.5, 0.08, 0.95]),
    ar: 3,
  },
  {
    id: 'speech',
    name: 'Sprechblase',
    nodes: C([0.5, 0.02, 0.224, 0.02, 0.776, 0.02], [1, 0.42, 1, 0.2, 1, 0.64], [0.45, 0.82, 0.75, 0.82, 0.45, 0.82], [0.16, 1], [0.27, 0.78, 0.27, 0.78, 0.08, 0.72], [0, 0.42, 0, 0.62, 0, 0.2]),
    ar: 1.4,
  },
  {
    id: 'speechRect',
    name: 'Sprechblase eckig',
    nodes: C([0.1, 0, 0.045, 0, 0.1, 0], [0.9, 0, 0.9, 0, 0.955, 0], [1, 0.1, 1, 0.045, 1, 0.1], [1, 0.68, 1, 0.68, 1, 0.735], [0.9, 0.78, 0.955, 0.78, 0.9, 0.78], [0.42, 0.78], [0.2, 1], [0.26, 0.78], [0.1, 0.78, 0.1, 0.78, 0.045, 0.78], [0, 0.68, 0, 0.735, 0, 0.68], [0, 0.1, 0, 0.1, 0, 0.045]),
    ar: 1.4,
  },
  { id: 'thought', name: 'Denkblase', nodes: cloud(9, 0.5, 0.4, 0.5, 0.4), extra: [{ x: 0.2, y: 0.84, w: 0.11, h: 0.08 }, { x: 0.1, y: 0.94, w: 0.06, h: 0.05 }], ar: 1.4 },
  { id: 'shout', name: 'Ausruf', nodes: C(...Array.from({ length: 24 }, (_, k) => { const a = (k / 24) * 2 * Math.PI - Math.PI / 2; const r = k % 2 ? 0.34 + ((k * 7) % 5) * 0.02 : 0.5 - ((k * 3) % 4) * 0.03; return [0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r] as N; })), ar: 1.3 },
  { id: 'cloud', name: 'Wolke', nodes: cloud(8), ar: 1.5 },
  { id: 'roundRect', name: 'Abgerundetes Rechteck', nodes: C([0.15, 0, 0.067, 0, 0.15, 0], [0.85, 0, 0.85, 0, 0.933, 0], [1, 0.15, 1, 0.067, 1, 0.15], [1, 0.85, 1, 0.85, 1, 0.933], [0.85, 1, 0.933, 1, 0.85, 1], [0.15, 1, 0.15, 1, 0.067, 1], [0, 0.85, 0, 0.933, 0, 0.85], [0, 0.15, 0, 0.15, 0, 0.067]), ar: 1.5 },
  { id: 'trapezoid', name: 'Trapez', nodes: C([0.22, 0], [0.78, 0], [1, 1], [0, 1]), ar: 1.4 },
  { id: 'parallelogram', name: 'Parallelogramm', nodes: C([0.25, 0], [1, 0], [0.75, 1], [0, 1]), ar: 1.6 },
  { id: 'octagon', name: 'Achteck', nodes: poly(8, -Math.PI / 2 + Math.PI / 8) },
  { id: 'halfCircle', name: 'Halbkreis', nodes: C([0, 1, 0, 1, 0, 0.45], [0.5, 0, 0.225, 0, 0.775, 0], [1, 1, 1, 0.45, 1, 1]), ar: 2 },
  { id: 'drop', name: 'Tropfen', nodes: C([0.5, 0, 0.5, 0, 0.62, 0.22], [1, 0.66, 1, 0.4, 1, 0.85], [0.5, 1, 0.78, 1, 0.22, 1], [0, 0.66, 0, 0.85, 0, 0.4]), ar: 0.75 },
  { id: 'moon', name: 'Mond', nodes: C([0.62, 0, 0.62, 0, 0.1, 0.08], [0.62, 1, 0.1, 0.92, 0.62, 1], [0.45, 0.5, 0.25, 0.85, 0.25, 0.15]), ar: 0.7 },
  { id: 'banner', name: 'Banner', nodes: C([0, 0.2], [1, 0.2], [0.85, 0.5], [1, 0.8], [0, 0.8], [0.15, 0.5]), ar: 3 },
  { id: 'flag', name: 'Fahne', nodes: C([0, 0.05, 0, 0.05, 0.3, -0.08], [1, 0.05, 0.7, 0.18, 1, 0.05], [1, 0.75, 1, 0.75, 0.7, 0.88], [0, 0.75, 0.3, 0.62, 0, 0.75]), ar: 1.5 },
  { id: 'cross', name: 'Kreuz', nodes: C([0.2, 0], [0.5, 0.3], [0.8, 0], [1, 0.2], [0.7, 0.5], [1, 0.8], [0.8, 1], [0.5, 0.7], [0.2, 1], [0, 0.8], [0.3, 0.5], [0, 0.2]) },
  { id: 'star6', name: 'Stern mit sechs Zacken', nodes: C(...Array.from({ length: 12 }, (_, j) => { const a = -Math.PI / 2 + (j * Math.PI) / 6, r = j % 2 ? 0.29 : 0.5; return [0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r] as N; })) },
  { id: 'burst', name: 'Siegel', nodes: C(...Array.from({ length: 32 }, (_, j) => { const a = -Math.PI / 2 + (j * Math.PI) / 16, r = j % 2 ? 0.43 : 0.5; return [0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r] as N; })) },
  { id: 'diamond', name: 'Raute', nodes: C([0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]) },
  { id: 'pentagon', name: 'Fünfeck', nodes: poly(5) },
  { id: 'hexagon', name: 'Sechseck', nodes: C([0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]), ar: 1.15 },
  { id: 'plus', name: 'Plus', nodes: C([0.35, 0], [0.65, 0], [0.65, 0.35], [1, 0.35], [1, 0.65], [0.65, 0.65], [0.65, 1], [0.35, 1], [0.35, 0.65], [0, 0.65], [0, 0.35], [0.35, 0.35]) },
  { id: 'heart', name: 'Herz', nodes: C([0.5, 0.25, 0.35, -0.05, 0.65, -0.05], [1, 0.32, 1, 0.05, 1, 0.6], [0.5, 1, 0.75, 0.78, 0.25, 0.78], [0, 0.32, 0, 0.6, 0, 0.05]) },
  { id: 'bolt', name: 'Blitz', nodes: C([0.55, 0], [0.15, 0.55], [0.45, 0.55], [0.3, 1], [0.85, 0.38], [0.55, 0.38], [0.75, 0]), ar: 0.7 },
];

/** Rahmen (und bei der Denkblase kleine Ellipsen) für eine Form in x, y, w, h */
export function presetFrames(id: string, x: number, y: number, w: number, h: number, base: Partial<Frame>, uid: () => string): Frame[] {
  const s = SHAPE_PRESETS.find((p) => p.id === id);
  if (!s) return [];
  const bh = s.extra ? h * 0.82 : h;
  const nodes = s.nodes.map((q) => ({ p: [x + q.p[0] * w, y + q.p[1] * bh] as P, i: [x + q.i[0] * w, y + q.i[1] * bh] as P, o: [x + q.o[0] * w, y + q.o[1] * bh] as P }));
  const main = { id: uid(), type: 'shape' as const, ...base, ...nodesToFrame(nodes, !s.open), ...(s.open ? { fill: undefined, arrow: 'end' as const, stroke: base.stroke ?? 'ink' } : {}) } as Frame;
  const extra = (s.extra ?? []).map((e) => ({ id: uid(), type: 'shape' as const, ...base, shape: 'ellipse' as const, x: x + e.x * w, y: y + e.y * h, w: e.w * w, h: e.h * h }) as Frame);
  return [main, ...extra];
}

/** Symbol für das Menüband: Form in 24 × 24 */
export function presetIcon(s: ShapePreset): string {
  const k = 18, ox = 3, oy = 3;
  const sc = (q: P): P => [ox + q[0] * k, oy + q[1] * (s.extra ? k * 0.8 : k)];
  const d = nodesD(s.nodes.map((q) => ({ p: sc(q.p), i: sc(q.i), o: sc(q.o) })), !s.open);
  if (s.open) {
    const e = s.nodes[s.nodes.length - 1], b = sc(e.p), c = sc(e.i);
    const a = Math.atan2(b[1] - c[1], b[0] - c[0]);
    const h = (t: number): string => `${b[0] + Math.cos(a + t) * 4},${b[1] + Math.sin(a + t) * 4}`;
    return `<svg viewBox="0 0 24 24"><path d="${d}" fill="none" stroke="#1e8bcd" stroke-width="1.6" stroke-linecap="round"/><path d="M${h(Math.PI * 0.82)} L${b[0]},${b[1]} L${h(-Math.PI * 0.82)}" fill="none" stroke="#1e8bcd" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  const ex = (s.extra ?? []).map((e) => `<ellipse cx="${ox + (e.x + e.w / 2) * k}" cy="${oy + (e.y + e.h / 2) * k}" rx="${(e.w * k) / 2}" ry="${(e.h * k) / 2}"/>`).join('');
  return `<svg viewBox="0 0 24 24"><g fill="#cfe5f5" stroke="#1e8bcd" stroke-width="1.1" stroke-linejoin="round"><path d="${d}"/>${ex}</g></svg>`;
}
