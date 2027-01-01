'use client';
/**
 * Mindmap als Äste (Wunsch Jo, 11. November 2026): Thema in der Mitte, Äste als gleichmäßig dicke Linien im
 * U-Bahn-Stil mit Pfeilspitze; je Ast wählbar: U-Bahn (45°), rechtwinklig, Kurve oder gerade, dazu die Lage des
 * Knicks. Knoten sind eckige Flächen (andere Formen wählbar) und lassen sich frei ziehen. Lockere Ideen ohne Form.
 * Gleiche Daten wie die Karten-Fläche (MindMap.tsx): Hauptast = Cluster (wird Abschnitt der Gliederung),
 * Unterast = Karte im Cluster (mit zuständiger Person). Die Lage ergibt sich automatisch; x/y der Karten-Fläche
 * bleiben unberührt, damit beide Ansichten nebeneinander funktionieren.
 */
import { registerObjectClip, type ObjEditor } from '@/lib/objectClip';
import { mapCopy, mapPaste } from '@/lib/mapClip';
import { ContextMenu, clipEntries, type MenuAt, type MenuEntry } from './ContextMenu';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { COLUMN_COLORS } from '@/lib/colors';
import { isDimmed, isPicked, pickOps, type MapCard, type MapDim, type MapFork, type MapOp, type MapRoute, type MapShape, type MapStart, type MapVia, type MindMap as MapData } from '@/lib/types';
import { cardFromChat, isChatDrag, readChatDrop } from '@/lib/chatDrag';
import { CardEditor } from './CardEditor';
import { useDupAsk } from './DupAsk';
import { findSimilar } from '@/lib/similar';
import { GroupAdder, MapBackground, type BgHook, type GroupItem, type MapNav } from './MapBackground';
import { Icon } from './Icon';
import type { Person } from './MindMap';
import b from './branchmap.module.css';

const ROW = 46; // Höhe je Unterast
const GAP = 22; // Abstand zwischen Hauptästen
const MAIN_X = 230; // Abstand Mitte → Hauptast
const SUB_X = 250; // Abstand Hauptast → Unterast
const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

const ROUTES: { key: MapRoute; label: string }[] = [
  { key: 'metro', label: 'U-Bahn (45°)' },
  { key: 'ortho', label: 'Rechtwinklig' },
  { key: 'curve', label: 'Kurve' },
  { key: 'straight', label: 'Gerade' },
];

const SHAPES: { key: MapShape; label: string }[] = [
  { key: 'none', label: 'Ohne Form' },
  { key: 'rect', label: 'Rechteck' },
  { key: 'oval', label: 'Oval' },
  { key: 'diamond', label: 'Raute' },
  { key: 'para', label: 'Parallelogramm' },
];

/** Schriftgröße je Knoten (Wunsch Jo, 7. Dezember 2026) */
interface Geo {
  n: Node;
  from: Box;
  a: { p: V; dir: V };
  z: { p: V; dir: V };
  via: V[];
  hv: V[];
  tip: V;
  w: number;
  d: string;
  kind: MapRoute;
  fork: MapFork | null;
  color: string;
  /** Vorschau beim Packen: würde frei */
  loose?: boolean;
  /** Eckpunkte der gezeichneten Linie (U-Bahn, rechtwinklig, gerade) und Radius der Rundung */
  poly?: V[];
  rad?: number;
}

interface Node {
  card: MapCard;
  side: 1 | -1;
  x: number;
  y: number;
  color: string;
  depth: number;
  /** lockere Idee: Karte ohne Ast, wie „no shape“ (Text unterbricht den Ast), noch kein Abschnitt */
  idea: boolean;
  parentId: string | null;
}

/** Lesereihenfolge wie die Gliederung: von oben nach unten, dann links nach rechts. */
function readingOrder(cards: MapCard[]): MapCard[] {
  return [...cards].sort((a, b) => (Math.abs(a.y - b.y) < 60 ? a.x - b.x : a.y - b.y));
}

/** Linienzug mit abgerundeten Ecken (Radius r), wie auf einem U-Bahn-Plan. */
function rounded(pts: [number, number][], r = 12): string {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1];
    const [cx, cy] = pts[i];
    const [nx, ny] = pts[i + 1];
    const l1 = Math.hypot(cx - px, cy - py);
    const l2 = Math.hypot(nx - cx, ny - cy);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    if (rr < 0.5) {
      d += ` L${cx},${cy}`;
      continue;
    }
    const ax = cx - ((cx - px) / l1) * rr;
    const ay = cy - ((cy - py) / l1) * rr;
    const bx = cx + ((nx - cx) / l2) * rr;
    const by = cy + ((ny - cy) / l2) * rr;
    d += ` L${ax},${ay} Q${cx},${cy} ${bx},${by}`;
  }
  const [lx, ly] = pts[pts.length - 1];
  return d + ` L${lx},${ly}`;
}

const LEAD = 18; // gerades Stück vor der Pfeilspitze
const LINE = 14; // alle Äste gleich dick, breit wie ein Schriftband (Wunsch Jo)
const TIP = 1.5; // Länge der Spitze in Linienbreiten (ohne Widerhaken, Wunsch Jo)

type V = [number, number];
interface Box {
  x: number; // Mitte
  y: number;
  w: number;
  h: number;
}

/**
 * Anschluss an der Form: Der Ast verlässt die Form an der Seite, die zum Ziel zeigt, und dort an der Stelle, die dem
 * Ziel am nächsten ist (an allen vier Seiten, an jeder Stelle). Ergebnis: Punkt und Richtung nach außen.
 */
function port(box: Box, tx: number, ty: number, middle = false): { p: V; dir: V } {
  const dx = tx - box.x;
  const dy = ty - box.y;
  // nicht in die Ecke: der Ast (halbe Linienbreite) soll ganz an der Seite ansetzen, auch neben abgerundeten Ecken
  const m = LINE / 2 + 6;
  // Seite nach dem Abstand außerhalb der Form wählen, nicht nach dem Winkel (breite Formen sonst fast nur oben/unten)
  if (Math.abs(dx) - box.w / 2 >= Math.abs(dy) - box.h / 2) {
    const s = dx >= 0 ? 1 : -1;
    const y = middle || box.h / 2 <= m ? box.y : Math.max(box.y - box.h / 2 + m, Math.min(box.y + box.h / 2 - m, ty));
    return { p: [box.x + (s * box.w) / 2, y], dir: [s, 0] };
  }
  const s = dy >= 0 ? 1 : -1;
  const x = middle || box.w / 2 <= m ? box.x : Math.max(box.x - box.w / 2 + m, Math.min(box.x + box.w / 2 - m, tx));
  return { p: [x, box.y + (s * box.h) / 2], dir: [0, s] };
}

/** Raute und Oval: Anschluss nur in der Mitte einer Seite, sonst endet der Ast neben der Form. */
const pointy = (c: MapCard | null, idea: boolean) => !!c && ['diamond', 'oval'].includes(c.shape ?? (idea ? 'none' : 'rect'));

const axis = (v: V): V => (Math.abs(v[0]) >= Math.abs(v[1]) ? [Math.sign(v[0]) || 1, 0] : [0, Math.sign(v[1]) || 1]);

/**
 * Ein Teilstück von a (Richtung da hinaus) nach e (Richtung de aus e zurück zu a), als Punktfolge.
 * U-Bahn: gerade, 45° schräg, gerade; bend legt fest, wo die Schräge liegt.
 */
function leg(kind: MapRoute, bend: number, a: V, da: V, e: V, de: V): V[] {
  const horizA = da[0] !== 0;
  const horizB = de[0] !== 0;
  const dx = e[0] - a[0];
  const dy = e[1] - a[1];
  const sx = Math.sign(dx) || 1;
  const sy = Math.sign(dy) || 1;
  if (kind === 'ortho') {
    if (horizA && horizB) {
      const mx = a[0] + dx * bend;
      return [a, [mx, a[1]], [mx, e[1]], e];
    }
    if (!horizA && !horizB) {
      const my = a[1] + dy * bend;
      return [a, [a[0], my], [e[0], my], e];
    }
    return horizA ? [a, [e[0], a[1]], e] : [a, [a[0], e[1]], e];
  }
  if (horizA && horizB) {
    // waagerecht – schräg – waagerecht
    const free = Math.abs(dx) - Math.abs(dy);
    if (free < 0) return [a, [a[0] + dx * bend, a[1]], [a[0] + dx * bend, e[1]], e];
    const x1 = a[0] + sx * free * bend;
    return [a, [x1, a[1]], [x1 + sx * Math.abs(dy), e[1]], e];
  }
  if (!horizA && !horizB) {
    const free = Math.abs(dy) - Math.abs(dx);
    if (free < 0) return [a, [a[0], a[1] + dy * bend], [e[0], a[1] + dy * bend], e];
    const y1 = a[1] + sy * free * bend;
    return [a, [a[0], y1], [e[0], y1 + sy * Math.abs(dx)], e];
  }
  const d = Math.min(Math.abs(dx), Math.abs(dy));
  // waagerecht hinaus, senkrecht hinein (oder umgekehrt): Schräge dazwischen
  if (horizA) return [a, [e[0] - sx * d, a[1]], [e[0], a[1] + sy * d], e];
  return [a, [a[0], e[1] - sy * d], [a[0] + sx * d, e[1]], e];
}

const endOf = (b: V, db: V): V => [b[0] + db[0] * LEAD, b[1] + db[1] * LEAD]; // vor der Pfeilspitze

/**
 * Bézier-Griffe an den Zwischenstopps (Vektor vom Stopp zum vorderen Griff; der hintere liegt gespiegelt gegenüber).
 * Von Hand gesetzt (hs) oder automatisch: Richtung von davor nach danach, Länge nach dem kürzeren Nachbarabstand.
 */
function handles(a: V, da: V, via: V[], end: V, db: V, bend: number, hs: (V | null)[] = []): V[] {
  const pts: V[] = [a, ...via, end];
  return via.map((w, j) => {
    if (hs[j]) return hs[j]!;
    const prev = pts[j];
    const next = pts[j + 2];
    const v: V = [next[0] - prev[0], next[1] - prev[1]];
    const l = Math.hypot(v[0], v[1]) || 1;
    const len = Math.min(Math.hypot(w[0] - prev[0], w[1] - prev[1]), Math.hypot(next[0] - w[0], next[1] - w[1])) * (0.25 + 0.4 * bend);
    return [(v[0] / l) * len, (v[1] / l) * len];
  });
}

/**
 * Weg von Anschluss a (Richtung da nach außen) über die Zwischenstopps zu Anschluss b (Richtung db nach außen aus
 * dem Ziel). Zwischen zwei Stopps läuft die Linie im gewählten Stil; das letzte Stück zeigt gerade in das Ziel.
 */
function route(kind: MapRoute, bend: number, a: V, da: V, via: V[], b: V, db: V, hs: (V | null)[] = [], out?: { pts: V[]; r: number }): string {
  const end: V = endOf(b, db);
  if (kind === 'straight') {
    if (out) (out.pts = [a, ...via, b]), (out.r = 10);
    return rounded([a, ...via, b], 10);
  }
  const stops: V[] = [a, ...via, end];
  if (kind === 'curve') {
    // Bézierkurve durch alle Stopps; an jedem Stopp ein Griff (von Hand gezogen oder automatisch glatt)
    const hv = handles(a, da, via, end, db, bend, hs);
    let d = `M${a[0]},${a[1]}`;
    for (let i = 0; i < stops.length - 1; i++) {
      const p = stops[i];
      const q = stops[i + 1];
      const dist = Math.hypot(q[0] - p[0], q[1] - p[1]);
      // mit Stopps nach der Länge des Teilstücks, sonst schlägt die Kurve kurz vor dem Ziel eine Schleife
      const k = via.length ? dist * (0.15 + 0.35 * bend) : Math.max(40, dist * (0.2 + 0.6 * bend));
      const c1: V = i === 0 ? [p[0] + da[0] * k, p[1] + da[1] * k] : [p[0] + hv[i - 1][0], p[1] + hv[i - 1][1]];
      const c2: V = i === stops.length - 2 ? [q[0] + db[0] * k, q[1] + db[1] * k] : [q[0] - hv[i][0], q[1] - hv[i][1]];
      d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${q[0]},${q[1]}`;
    }
    return d + ` L${b[0]},${b[1]}`;
  }
  const pts: V[] = [a];
  for (let i = 0; i < stops.length - 1; i++) {
    const p = stops[i];
    const q = stops[i + 1];
    const last = i === stops.length - 2;
    // An Zwischenstopps knickt die Linie nur einmal (L bzw. gerade + 45°), das sieht ruhiger aus als ein Z
    const dp: V = i === 0 ? da : last ? (db[0] !== 0 ? [0, Math.sign(q[1] - p[1]) || 1] : [Math.sign(q[0] - p[0]) || 1, 0]) : axis([q[0] - p[0], q[1] - p[1]]);
    const dq: V = last ? db : dp[0] !== 0 ? [0, Math.sign(p[1] - q[1]) || 1] : [Math.sign(p[0] - q[0]) || 1, 0];
    pts.push(...leg(kind, bend, p, dp, q, dq).slice(1));
  }
  if (out) (out.pts = [...pts, b]), (out.r = 14);
  return rounded([...pts, b], 14);
}

/** Von Hand gesetzter Ansatz: Seite und Stelle entlang der Seite. */
function anchorAt(box: Box, st: MapStart): { p: V; dir: V } {
  const l = box.x - box.w / 2;
  const t = box.y - box.h / 2;
  if (st.side === 'l') return { p: [l, t + st.t * box.h], dir: [-1, 0] };
  if (st.side === 'r') return { p: [l + box.w, t + st.t * box.h], dir: [1, 0] };
  if (st.side === 't') return { p: [l + st.t * box.w, t], dir: [0, -1] };
  return { p: [l + st.t * box.w, t + box.h], dir: [0, 1] };
}

/** Nächste Stelle am Rand der Form zu einem Punkt (beim Ziehen des Ansatzes). */
function anchorFrom(box: Box, [x, y]: V): MapStart {
  const l = box.x - box.w / 2;
  const r = box.x + box.w / 2;
  const t = box.y - box.h / 2;
  const btm = box.y + box.h / 2;
  const cl = (v: number) => Math.max(0, Math.min(1, v));
  const tx = cl((x - l) / box.w);
  const ty = cl((y - t) / box.h);
  const opts: [MapStart, number][] = [
    [{ side: 'l', t: ty }, Math.abs(x - l)],
    [{ side: 'r', t: ty }, Math.abs(x - r)],
    [{ side: 't', t: tx }, Math.abs(y - t)],
    [{ side: 'b', t: tx }, Math.abs(y - btm)],
  ];
  opts.sort((p, q) => p[1] - q[1]);
  const st = opts[0][0];
  return { side: st.side, t: Math.round(st.t * 100) / 100 };
}

/** Abstand eines Punkts zu einer Strecke (zum Einfügen eines Zwischenstopps an der richtigen Stelle). */
function segDist([px, py]: V, [ax, ay]: V, [bx, by]: V): number {
  const l2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / l2));
  return Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay));
}

/**
 * Punkt auf der gezeichneten Linie am Zwischenstopp c: an Ecken rundet rounded() ab, die Linie läuft dort nicht genau
 * durch c. Abzweigungen setzen an diesem Punkt an, damit ihr Anfang ganz unter dem Hauptast liegt.
 */
function onLine(poly: V[] | undefined, r: number, c: V): V {
  if (!poly) return c;
  const k = poly.findIndex((p, i) => i > 0 && i < poly.length - 1 && Math.hypot(p[0] - c[0], p[1] - c[1]) < 0.5);
  if (k < 0) return c;
  const [pv, nx] = [poly[k - 1], poly[k + 1]];
  const l1 = Math.hypot(c[0] - pv[0], c[1] - pv[1]) || 1;
  const l2 = Math.hypot(nx[0] - c[0], nx[1] - c[1]) || 1;
  const rr = Math.min(r, l1 / 2, l2 / 2);
  const a: V = [c[0] - ((c[0] - pv[0]) / l1) * rr, c[1] - ((c[1] - pv[1]) / l1) * rr];
  const b: V = [c[0] + ((nx[0] - c[0]) / l2) * rr, c[1] + ((nx[1] - c[1]) / l2) * rr];
  return [0.25 * a[0] + 0.5 * c[0] + 0.25 * b[0], 0.25 * a[1] + 0.5 * c[1] + 0.25 * b[1]];
}

const snap = (v: number) => Math.round(v / 10) * 10;

/**
 * Spitze ohne Widerhaken (Wunsch Jo): an der Wurzel so breit wie die Linie und tangential aus ihr heraus, die Flanken
 * leicht gewölbt bis zu einer fein gerundeten Spitze, damit Linie und Spitze wie aus einem Stück wirken.
 */
function arrow(x: number, y: number, [dx, dy]: [number, number], w: number): string {
  const px = (-dy * w) / 2;
  const py = (dx * w) / 2;
  const L = w * TIP;
  const bx = x - dx * L;
  const by = y - dy * L;
  // Kontrollpunkte: an der Wurzel noch parallel zur Linie, dann zur Spitze hin einziehen
  const c = (sg: number): V => [bx + dx * L * 0.45 + sg * px * 0.95, by + dy * L * 0.45 + sg * py * 0.95];
  const r = 0.08; // Rundung der Spitze
  const t1: V = [x - dx * L * r + px * r * 0.9, y - dy * L * r + py * r * 0.9];
  const t2: V = [x - dx * L * r - px * r * 0.9, y - dy * L * r - py * r * 0.9];
  const [c1, c2] = [c(1), c(-1)];
  return `M${bx + px},${by + py} Q${c1[0]},${c1[1]} ${t1[0]},${t1[1]} Q${x},${y} ${t2[0]},${t2[1]} Q${c2[0]},${c2[1]} ${bx - px},${by - py} Z`;
}

/** Farbe leicht abwandeln (k-te Abzweigung): Farbton abwechselnd nach beiden Seiten, etwas heller. */
function shade(hex: string, k: number): string {
  if (!k || !/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, bl = (n & 255) / 255;
  const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl);
  let h = 0;
  const l = (mx + mn) / 2;
  const d = mx - mn;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d) h = mx === r ? ((g - bl) / d) % 6 : mx === g ? (bl - r) / d + 2 : (r - g) / d + 4;
  const step = Math.ceil(k / 2);
  const h2 = (h * 60 + (k % 2 ? 1 : -1) * 9 * step + 360) % 360;
  const l2 = Math.min(0.68, l + 0.035 * step);
  const c = (1 - Math.abs(2 * l2 - 1)) * sat;
  const x = c * (1 - Math.abs(((h2 / 60) % 2) - 1));
  const m = l2 - c / 2;
  const [a, b2, e] = h2 < 60 ? [c, x, 0] : h2 < 120 ? [x, c, 0] : h2 < 180 ? [0, c, x] : h2 < 240 ? [0, x, c] : h2 < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + [a, b2, e].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
}

const IDEA = '#9a9a94';

/**
 * Eigenschaften, die eine neue Abzweigung bzw. ein neuer Unterast erbt (Wunsch Jo, 21. November 2026): vom zuletzt an
 * dieser Stelle angehängten Ast, sonst vom Ast, an dem man abzweigt. Die Farbe bleibt automatisch und wird dadurch
 * je Abzweigung leicht abgewandelt.
 */
function inherit(from: MapCard | undefined): Partial<MapCard> {
  if (!from) return {};
  const o: Partial<MapCard> = {};
  if (from.route) o.route = from.route;
  if (from.shape) o.shape = from.shape;
  if (from.bend != null) o.bend = from.bend;
  return o;
}

/** Gültiger Knoten, an dem eine Karte in der Ast-Ansicht hängt (gleicher Cluster bzw. beide lose, kein Kreis). */
function underOf(map: MapData, c: MapCard): string | null {
  const u = c.under ? map.cards[c.under] : null;
  if (!u || u.id === c.id || u.kind !== 'card' || c.kind !== 'card' || u.parent !== c.parent) return null;
  let x: MapCard | undefined = u;
  for (let guard = 0; x?.under && guard < 50; guard++) {
    if (x.under === c.id) return null;
    x = map.cards[x.under];
  }
  return u.id;
}

/** Farbe je Karte wie in der Ast-Ansicht (Hauptast, darin dieselbe Farbe, lockere Ideen grau): für die Karten-Ansicht */
export function branchColors(map: MapData): Map<string, string> {
  return new Map(layout(map).nodes.map((n) => [n.card.id, n.card.color ?? n.color]));
}
export { underOf };

function layout(map: MapData): { nodes: Node[]; height: number } {
  // Knoten an Knoten: Karten mit „under“ hängen in der Ast-Ansicht an einer anderen Karte (beliebig tief)
  const subs = new Map<string, MapCard[]>();
  for (const c of Object.values(map.cards)) {
    const u = underOf(map, c);
    if (u) subs.set(u, [...(subs.get(u) ?? []), c]);
  }
  const byY = (l: MapCard[]) => [...l].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows = (c: MapCard): number => {
    const l = subs.get(c.id) ?? [];
    return l.length ? l.reduce((sum, k) => sum + rows(k), 0) : 1;
  };
  const direct = (c: MapCard) => c.children.map((id) => map.cards[id]).filter((k) => k && !underOf(map, k));
  const roots = map.roots.map((id) => map.cards[id]).filter((c) => c && !underOf(map, c));
  const all = readingOrder(roots);
  const mains = all.filter((c) => c.kind === 'cluster');
  const size = (c: MapCard) => (c.kind === 'card' ? rows(c) * ROW : Math.max(1, direct(c).reduce((sum, k) => sum + rows(k), 0)) * ROW + GAP);
  // Erste Hälfte rechts, zweite links (im Uhrzeigersinn lesbar)
  const right: MapCard[] = [];
  let acc = 0;
  const total2 = all.reduce((s, c) => s + size(c), 0);
  for (const c of all) {
    if (acc < total2 / 2 || right.length === 0) {
      right.push(c);
      acc += size(c);
    }
  }
  const left = all.filter((c) => !right.includes(c));
  const nodes: Node[] = [];
  /** Kinder eines Knotens auffächern, jedes so hoch wie seine eigenen Unteräste */
  const fan = (list: MapCard[], pn: Node, idea: boolean) => {
    const ordered = byY(list);
    let y = pn.y - (ordered.reduce((sum, k) => sum + rows(k), 0) * ROW) / 2;
    for (const k of ordered) {
      const r = rows(k);
      const ky = k.by ?? y + (r * ROW) / 2;
      const kx = k.bx ?? pn.x + pn.side * (pn.depth === 1 ? SUB_X : SUB_X * 0.8);
      const node: Node = { card: k, side: kx >= pn.x ? 1 : -1, x: kx, y: ky, color: pn.color, depth: pn.depth + 1, idea, parentId: pn.card.id };
      nodes.push(node);
      fan(subs.get(k.id) ?? [], node, idea);
      y += r * ROW;
    }
  };
  const place = (list: MapCard[], side: 1 | -1) => {
    const h = list.reduce((s, c) => s + size(c), 0);
    let y = -h / 2;
    list.forEach((c) => {
      const idx = mains.indexOf(c);
      const idea = c.kind === 'card';
      const color = c.color ?? (idea ? IDEA : COLUMN_COLORS[(idx + 1) % COLUMN_COLORS.length]);
      const sz = size(c);
      const autoY = y + sz / 2;
      const mx = c.bx ?? side * (MAIN_X + 60);
      const my = c.by ?? autoY;
      const s: 1 | -1 = mx >= 0 ? 1 : -1;
      const node: Node = { card: c, side: s, x: mx, y: my, color, depth: 1, idea, parentId: null };
      nodes.push(node);
      fan(idea ? (subs.get(c.id) ?? []) : direct(c), node, idea);
      y += sz;
    });
    return h;
  };
  const hr = place(right, 1);
  const hl = place(left, -1);
  return { nodes, height: Math.max(hr, hl, 200) };
}

/** Verbindung zur Gliederung (Konzept 8h): in der gerade gezeigten Linie? umschalten, ausgegraut, Ablegen auf der Linie */
export interface LineHook {
  has: (id: string) => boolean;
  toggle: (c: MapCard, whole?: boolean) => void;
  greyed: Set<string>;
  /** Karte wurde über der Gliederung losgelassen: true, wenn sie dort angekommen ist */
  drop: (id: string, x: number, y: number) => boolean;
  hover: (x: number | null, y?: number) => void;
  /** Ast bzw. Cluster vorübergehend als Gliederung anzeigen */
  preview?: (id: string) => void;
}

export function BranchMap({
  map,
  topic,
  people,
  canEdit,
  send,
  dim = 'none',
  onToGroup,
  line,
  groups,
  bg,
  nav,
  byName,
  dock,
}: {
  map: MapData;
  topic: string;
  people: Person[];
  canEdit: boolean;
  send: (op: MapOp, join?: boolean) => Promise<boolean>;
  dim?: MapDim;
  onToGroup?: (title: string, cardId: string) => void;
  line?: LineHook;
  /** Gruppen des Projekts, die noch nicht als Knoten in der Mindmap stehen */
  groups?: { missing: GroupItem[]; total: number };
  /** Hintergrundbild */
  bg?: BgHook;
  /** Navigation (Zoom, Einpassen) für den Knopf oben rechts */
  nav?: React.MutableRefObject<MapNav | null>;
  /** Lehrkraft „Mit Namen“: Name der Person, die den Knoten angelegt hat */
  byName?: (uid: number) => string;
  /** Ansicht und Werkzeuge (Drop-up „+“ der Seite), steht in der Leiste unten */
  dock?: React.ReactNode;
}) {
  const { nodes, height } = useMemo(() => layout(map), [map]);
  const mains = nodes.filter((n) => n.depth === 1 && !n.idea);
  const [sel, setSel] = useState<string | null>(null);
  const [edit, setEdit] = useState<string | null>(null);
  // Karten-Editor (Titel und Text) für die gewählte Idee
  const [editor, setEditor] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [cam, setCam] = useState({ x: 0, y: 0, k: 1 });
  const wrap = useRef<HTMLDivElement>(null);
  const pan = useRef<{ sx: number; sy: number; x: number; y: number } | null>(null);
  const selected = sel ? map.cards[sel] : null;
  const stage = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<Record<string, [number, number]>>({});
  const drag = useRef<{ id: string; sx: number; sy: number; x: number; y: number; moved: boolean } | null>(null);
  const [dragPos, setDragPos] = useState<{ id: string; x: number; y: number } | null>(null);
  const [hd, setHd] = useState<{ id: string; kind: 'start' | 'via' | 'hand'; i: number; x: number; y: number; moved?: boolean } | null>(null);
  // angetippter Punkt am gewählten Ast (Stopp, Bézier-Griff oder Ansatz): Entf entfernt nur ihn
  const [pick, setPick] = useState<{ kind: 'start' | 'via' | 'hand'; i: number } | null>(null);
  useEffect(() => setPick(null), [sel]);
  // Abzweigung am Zwischenstopp: Auswahldialog (Titel, Zwischenstopp löschen, Abbrechen)
  const [forkAt, setForkAt] = useState<{ id: string; i: number } | null>(null);
  const [forkTitle, setForkTitle] = useState('');
  useEffect(() => setForkAt(null), [sel]);
  // Rückfrage bei doppelten Ideen
  const [dupDialog, askDup] = useDupAsk();
  // Schriftgröße per Schieberegler (Wunsch Jo): beim Ziehen nur Vorschau, beim Loslassen speichern
  const [fsPreview, setFsPreview] = useState<{ id: string; fs: number } | null>(null);
  const centerFs = () => (fsPreview?.id === '__root' ? fsPreview.fs : (map.center?.fs ?? 1));
  const setCenter = (patch: Partial<NonNullable<MapData['center']>>) => send({ type: 'center', center: { ...(map.center ?? {}), ...patch } });
  const fsOf = (c: MapCard) => (fsPreview?.id === c.id ? fsPreview.fs : (c.fs ?? 1));
  async function commitFs(id: string, fs: number) {
    const v = Math.abs(fs - 1) < 0.025 ? null : Math.round(fs * 100) / 100;
    await (id === '__root' ? setCenter({ fs: v }) : send({ type: 'update', id, patch: { fs: v } }));
    setFsPreview(null);
  }
  // Ast aus dem Plus ziehen (Wunsch Jo, 7. Dezember 2026): auf einem Knoten loslassen bindet ihn dort an
  const [wire, setWire] = useState<{ from: string; sx: number; sy: number; x: number; y: number; moved: boolean; over: string | null } | null>(null);
  // langer Druck auf einen Knoten packt den Ansatz seines Asts
  const press = useRef<number | null>(null);
  const grab = useRef<string | null>(null);

  // Breiten der Knoten messen, damit die Linien genau an den Kanten ansetzen
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const next: Record<string, [number, number]> = {};
    el.querySelectorAll<HTMLElement>('[data-node]').forEach((n) => (next[n.dataset.node!] = [n.offsetWidth, n.offsetHeight]));
    if (Object.keys(next).length !== Object.keys(sizes).length || Object.entries(next).some(([k, v]) => sizes[k]?.[0] !== v[0] || sizes[k]?.[1] !== v[1])) setSizes(next);
  });

  const pos = (n: Node) => (dragPos && dragPos.id === n.card.id ? { x: dragPos.x, y: dragPos.y } : { x: n.x, y: n.y });

  useEffect(() => {
    if (sel && sel !== '__root' && !map.cards[sel]) setSel(null);
  }, [map, sel]);

  // Ganze Mindmap einpassen, wenn sich die Größe ändert
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const fit = () => {
      const k = Math.min(1.1, Math.max(0.35, Math.min(el.clientWidth / (2 * (MAIN_X + SUB_X) + 420), el.clientHeight / (height + 120))));
      setCam({ x: el.clientWidth / 2, y: el.clientHeight / 2, k });
    };
    fit();
    // danach bei Größenänderungen (Menü, Chat, Gliederung) nur mitschieben, nicht neu einpassen: nichts springt (Wunsch Jo)
    let last = [el.clientWidth, el.clientHeight];
    const ro = new ResizeObserver(() => {
      const [w, h] = [el.clientWidth, el.clientHeight];
      const [dw, dh] = [w - last[0], h - last[1]];
      last = [w, h];
      if (dw || dh) setCam((c) => ({ ...c, x: c.x + dw / 2, y: c.y + dh / 2 }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [height]);

  /** Alles sichtbar machen: alle Knoten (und das Hintergrundbild) passen in die Fläche */
  const fitAll = () => {
    const el = wrap.current;
    if (!el) return;
    const xs = [0, ...nodes.map((n) => n.x)];
    const ys = [0, ...nodes.map((n) => n.y)];
    let [x0, x1, y0, y1] = [Math.min(...xs) - 160, Math.max(...xs) + 160, Math.min(...ys) - 60, Math.max(...ys) + 60];
    if (bg) {
      const p = bg.bg.aeste;
      [x0, x1, y0, y1] = [Math.min(x0, p.x), Math.max(x1, p.x + p.w), Math.min(y0, p.y), Math.max(y1, p.y + p.w / bg.bg.ratio)];
    }
    const k = Math.min(1.5, Math.max(0.2, Math.min(el.clientWidth / (x1 - x0 + 80), (el.clientHeight - 60) / (y1 - y0 + 80))));
    setCam({ k, x: el.clientWidth / 2 - ((x0 + x1) / 2) * k, y: el.clientHeight / 2 + 20 - ((y0 + y1) / 2) * k });
  };
  const zoomBy = (k: number) => {
    const el = wrap.current;
    if (!el) return;
    const mx = el.clientWidth / 2;
    const my = el.clientHeight / 2;
    setCam((c) => {
      const nk = Math.min(2.5, Math.max(0.2, k));
      return { k: nk, x: mx - ((mx - c.x) * nk) / c.k, y: my - ((my - c.y) * nk) / c.k };
    });
  };
  if (nav) nav.current = { k: cam.k, zoom: (f) => zoomBy(cam.k * f), scale: zoomBy, fit: fitAll };

  async function addMain() {
    const id = newId();
    const max = Math.max(0, ...Object.values(map.cards).filter((c) => !c.parent).map((c) => c.y + c.h));
    if (await send({ type: 'add', card: { id, kind: 'cluster', title: 'Neuer Ast', text: '', x: 0, y: max + 40, w: 340, h: 230, color: null, parent: null, owner: null } })) {
      setSel(id);
      startEdit(id, 'Neuer Ast');
    }
  }

  /** Schnell denken: lockere Idee direkt am Thema, ohne Abschnitt */
  async function addIdea() {
    const id = newId();
    const max = Math.max(0, ...Object.values(map.cards).filter((c) => !c.parent).map((c) => c.y + c.h));
    if (await send({ type: 'add', card: { id, kind: 'card', title: '', text: '', x: 0, y: max + 30, w: 180, h: 100, color: null, parent: null, owner: null } })) {
      setSel(id);
      startEdit(id, '');
    }
  }

  /** Lockere Idee an einen Hauptast hängen */
  async function attach(id: string, parentId: string) {
    const p = map.cards[parentId];
    if (!p) return;
    const y = p.children.reduce((m, c) => Math.max(m, (map.cards[c]?.y ?? 0) + (map.cards[c]?.h ?? 0) + 10), 0);
    await send({ type: 'move', id, x: 0, y, parent: parentId });
  }

  /** Lockere Idee wird Hauptast (Abschnitt der Gliederung) */
  async function promote(id: string) {
    const c = map.cards[id];
    if (!c) return;
    const nid = newId();
    if (await send({ type: 'add', card: { id: nid, kind: 'cluster', title: c.title, text: c.text, x: c.x, y: c.y, w: 340, h: 230, color: null, parent: null, owner: null, shape: c.shape } })) {
      await send({ type: 'remove', ids: [id] }, true);
      setSel(nid);
    }
  }

  /** Beitrag aus dem Chat: auf einen Knoten gezogen hängt er dort, sonst lockere Idee an der Stelle */
  async function dropChat(e: React.DragEvent) {
    const d = readChatDrop(e);
    if (!d || !canEdit) return;
    e.preventDefault();
    const { title, text, noteId } = cardFromChat(d);
    const at = toStage(e);
    const onId = (e.target as HTMLElement).closest<HTMLElement>('[data-node]')?.dataset.node;
    const on = onId && onId !== '__root' ? map.cards[onId] : null;
    const id = newId();
    const base = { id, kind: 'card' as const, title, text, w: 180, h: 100, color: null, owner: null, ...(noteId ? { noteId } : {}) };
    let ok: boolean;
    if (on?.kind === 'cluster') {
      const y = on.children.reduce((m, c) => Math.max(m, (map.cards[c]?.y ?? 0) + (map.cards[c]?.h ?? 0) + 10), 0);
      ok = await send({ type: 'add', card: { ...base, x: 0, y, parent: on.id } });
    } else if (on) {
      const p = on.parent ? map.cards[on.parent] : null;
      const y = p ? p.children.reduce((m, c) => Math.max(m, (map.cards[c]?.y ?? 0) + (map.cards[c]?.h ?? 0) + 10), 0) : on.y + on.h + 20;
      ok = await send({ type: 'add', card: { ...base, x: p ? 0 : on.x + on.w + 30, y, parent: on.parent, under: on.id } });
    } else {
      const max = Math.max(0, ...Object.values(map.cards).filter((c) => !c.parent).map((c) => c.y + c.h));
      ok = await send({ type: 'add', card: { ...base, x: 0, y: max + 30, parent: null, bx: Math.round(at[0]), by: Math.round(at[1]) } });
    }
    if (ok) setSel(id);
  }

  /** Neue Idee direkt an einem Knoten (Unterast oder lockere Idee), beliebig tief */
  async function addUnder(nodeId: string) {
    const n = map.cards[nodeId];
    if (!n) return;
    if (n.kind === 'cluster') return addChild(n.id);
    const id = newId();
    const p = n.parent ? map.cards[n.parent] : null;
    const y = p ? p.children.reduce((m, c) => Math.max(m, (map.cards[c]?.y ?? 0) + (map.cards[c]?.h ?? 0) + 10), 0) : n.y + n.h + 20;
    const x = p ? 0 : n.x + n.w + 30;
    const lastSub = Object.values(map.cards).filter((k) => k.under === n.id).sort((a, b2) => a.y - b2.y).at(-1);
    if (await send({ type: 'add', card: { id, kind: 'card', title: '', text: '', x, y, w: 180, h: 100, color: null, parent: n.parent, owner: null, under: n.id, ...inherit(lastSub ?? n) } })) {
      setSel(id);
      startEdit(id, '');
    }
  }

  async function addChild(parentId: string) {
    const p = map.cards[parentId];
    if (!p) return;
    const id = newId();
    const y = p.children.reduce((m, c) => Math.max(m, (map.cards[c]?.y ?? 0) + (map.cards[c]?.h ?? 0) + 10), 0);
    const lastSub = p.children.map((k) => map.cards[k]).filter((k) => k && !k.under).sort((a, b2) => a.y - b2.y).at(-1);
    if (await send({ type: 'add', card: { id, kind: 'card', title: '', text: '', x: 0, y, w: 180, h: 100, color: null, parent: parentId, owner: null, ...inherit(lastSub) } })) {
      setSel(id);
      startEdit(id, '');
    }
  }

  function startEdit(id: string, text: string) {
    if (!canEdit) return;
    setEdit(id);
    setDraft(text);
  }

  async function commit() {
    const id = edit;
    setEdit(null);
    wrap.current?.focus({ preventScroll: true });
    if (!id || !map.cards[id]) return;
    // Leer gelassene neue Idee verschwindet wieder
    if (!draft.trim() && !map.cards[id].title && map.cards[id].kind === 'card' && !map.cards[id].text) {
      await send({ type: 'remove', ids: [id] });
      return;
    }
    if (map.cards[id].title === draft.trim()) return;
    if (!(await notTwice(id, draft.trim()))) return;
    await send({ type: 'update', id, patch: { title: draft.trim().slice(0, 200) } });
  }

  /**
   * Gibt es die Idee schon (auch leicht abweichend)? Dann nachfragen. „Nein“ verwirft eine eben angelegte leere Idee und
   * zeigt die vorhandene. true = speichern.
   */
  async function notTwice(id: string | null, title: string): Promise<boolean> {
    const dup = findSimilar(map, title, id ?? undefined);
    if (!dup) return true;
    if ((await askDup(title, dup)) === 'yes') return true;
    const c = id ? map.cards[id] : null;
    if (c && !c.title && !c.text && c.kind === 'card' && !Object.values(map.cards).some((k) => k.under === c.id)) await send({ type: 'remove', ids: [c.id] }, true);
    setSel(dup.id);
    const n = byId.get(dup.id);
    const el = wrap.current;
    if (n && el) setCam((k) => ({ ...k, x: el.clientWidth / 2 - n.x * k.k, y: el.clientHeight / 2 - n.y * k.k }));
    return false;
  }

  async function remove(id: string) {
    const c = map.cards[id];
    if (!c) return;
    const ids = c.kind === 'cluster' ? [id, ...c.children] : [id];
    if (ids.length > 1 && !confirm(`Ast „${c.title || 'Ohne Titel'}“ mit ${c.children.length} Unterästen löschen?`)) return;
    if (await send({ type: 'remove', ids })) setSel(null);
  }

  function onKey(e: React.KeyboardEvent) {
    if (edit || editor || !selected || !canEdit) return;
    if (e.key === 'Tab') {
      e.preventDefault();
      void addUnder(selected.id);
    } else if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      startEdit(selected.id, selected.title);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (pick) return void removePick();
      void remove(selected.id);
    } else if (e.key === 'Escape' && pick) setPick(null);
  }

  // Strg+C/X/V für den gewählten Knoten (Wunsch Jo, 1. Januar 2027; lib/mapClip.ts)
  const clipEd = useRef<ObjEditor | null>(null);
  clipEd.current = {
    kind: 'mindmap',
    active: () => !edit && !editor,
    copy: () => mapCopy(map, selected?.id ?? null),
    cut: () => {
      if (canEdit && selected) void remove(selected.id);
    },
    paste: (c) => {
      if (!canEdit) return false;
      const below = (pid: string) => map.cards[pid].children.reduce((m, k) => Math.max(m, (map.cards[k]?.y ?? 0) + (map.cards[k]?.h ?? 0) + 10), 0);
      const max = () => Math.max(0, ...Object.values(map.cards).filter((k) => !k.parent).map((k) => k.y + k.h));
      void mapPaste(c, send, (k) =>
        k.kind === 'cluster'
          ? { parent: null, x: 0, y: max() + 40 }
          : k.parent && map.cards[k.parent]
            ? { parent: k.parent, x: 0, y: below(k.parent) }
            : { parent: null, x: 0, y: max() + 30, bx: Math.round((k.bx ?? 0) + 40), by: Math.round((k.by ?? 0) + 40) },
      ).then((id) => id && setSel(id));
      return true;
    },
  };
  useEffect(() => (canEdit ? registerObjectClip(() => clipEd.current!) : undefined), [canEdit]);
  // Kontextmenü (Wunsch Jo, 1. Januar 2027): Rechtsklick auf einen Knoten wählt ihn
  const [ctx, setCtx] = useState<MenuAt | null>(null);
  function ctxEntries(): MenuEntry[] {
    const out: MenuEntry[] = clipEntries(canEdit, () => {});
    const c = selected;
    if (c) out.push({ head: c.kind === 'cluster' ? 'Ast' : 'Idee' }, { label: 'Auf Objekt zoomen', onClick: () => {
      const n = byId.get(c.id);
      const el = wrap.current;
      // Knoten in die Mitte, etwas größer (höchstens doppelt)
      if (n && el) setCam((k) => { const kk = Math.min(2, Math.max(k.k, 1.4)); return { ...k, k: kk, x: el.clientWidth / 2 - n.x * kk, y: el.clientHeight / 2 - n.y * kk }; });
    } });
    if (canEdit && c) out.push({ label: 'Darunter anhängen', keys: 'Tab', onClick: () => void addUnder(c.id) }, { label: 'Titel bearbeiten', keys: 'F2', onClick: () => startEdit(c.id, c.title) }, { label: 'Löschen', keys: 'Entf', onClick: () => void remove(c.id) });
    if (canEdit) out.push({ head: 'Neu' }, { label: 'Neuer Ast', onClick: () => void addMain() }, { label: 'Lockere Idee', onClick: () => void addIdea() });
    return out;
  }

  /** Nur den angetippten Punkt entfernen: Stopp weg, Bézier-Griff wieder automatisch, Ansatz wieder automatisch */
  async function removePick() {
    const c = selected;
    const p = pick;
    if (!c || !p) return;
    setPick(null);
    const via = c.via ?? [];
    if (p.kind === 'start') await send({ type: 'update', id: c.id, patch: { start: null, fork: null } });
    else if (p.kind === 'hand' && via[p.i]) await send({ type: 'update', id: c.id, patch: { via: via.map((v, j): MapVia => (j === p.i ? [v[0], v[1]] : v)) } });
    else if (p.kind === 'via' && via[p.i]) {
      if (await send({ type: 'update', id: c.id, patch: { via: via.filter((_, j) => j !== p.i) } })) await shiftForks(c.id, p.i, -1);
    }
  }

  /** Koordinaten in der Mindmap aus einem Zeiger-Ereignis */
  const toStage = (e: { clientX: number; clientY: number }): V => {
    const r = wrap.current!.getBoundingClientRect();
    return [(e.clientX - r.left - cam.x) / cam.k, (e.clientY - r.top - cam.y) / cam.k];
  };

  // Linien je Ast: Ansatz (automatisch, von Hand oder als Abzweigung), Zwischenstopps, Ziel
  const byId = new Map(nodes.map((n) => [n.card.id, n]));
  /** führt die Kette der Abzweigungen von n zurück zu id? (dann wäre es ein Kreis) */
  const forksFrom = (n: Node, id: string): boolean => {
    let f = n.card.fork?.from;
    for (let guard = 0; f && guard < 50; guard++) {
      if (f === id) return true;
      f = byId.get(f)?.card.fork?.from;
    }
    return false;
  };
  /** Zwischenstopp eines Geschwister-Asts in der Nähe (beim Ziehen des Ansatzes): dort abzweigen */
  const snapFork = (n: Node, [x, y]: V): MapFork | null => {
    for (const o of nodes) {
      if (o === n || o.parentId !== n.parentId || o.card.id === n.card.id || forksFrom(o, n.card.id)) continue;
      const i = (o.card.via ?? []).findIndex((v) => Math.hypot(v[0] - x, v[1] - y) < 18 / cam.k);
      if (i >= 0) return { from: o.card.id, i };
    }
    return null;
  };
  const memo = new Map<string, Geo>();
  const busy = new Set<string>();
  const geoOf = (n: Node): Geo => {
    const done = memo.get(n.card.id);
    if (done) return done;
    busy.add(n.card.id);
    const parent = n.parentId ? (byId.get(n.parentId) ?? null) : null;
    const me = pos(n);
    const pp = parent ? pos(parent) : { x: 0, y: 0 };
    const sz = (id: string, d: [number, number]) => sizes[id] ?? d;
    const [pw, ph] = sz(parent ? parent.card.id : '__root', [160, 48]);
    const [cw, ch] = sz(n.card.id, [120, 32]);
    const from: Box = { x: pp.x, y: pp.y, w: pw, h: ph };
    const to: Box = { x: me.x, y: me.y, w: cw, h: ch };
    const h = hd && hd.id === n.card.id ? hd : null;
    const via: V[] = (n.card.via ?? []).map((v, i) => (h && h.kind === 'via' && h.i === i ? [h.x, h.y] : [v[0], v[1]]));
    const hs: (V | null)[] = (n.card.via ?? []).map((v, i) => (h && h.kind === 'hand' && h.i === i ? [h.x - via[i][0], h.y - via[i][1]] : v.length === 4 ? [v[2], v[3]] : null));
    const first = via[0] ?? [me.x, me.y];
    const last = via[via.length - 1] ?? [pp.x, pp.y];
    const kind = n.card.route ?? (n.idea ? 'curve' : 'metro');
    const bend = n.card.bend ?? 0.5;
    // Abzweigung: beim Ziehen des Ansatzes rastet er an Stopps der Geschwister-Äste ein
    const wantFork = h && h.kind === 'start' ? snapFork(n, [h.x, h.y]) : (n.card.fork ?? null);
    const trunkNode = wantFork ? byId.get(wantFork.from) : undefined;
    const trunk = wantFork && trunkNode && trunkNode !== n && trunkNode.parentId === n.parentId && !busy.has(trunkNode.card.id) ? geoOf(trunkNode) : null;
    const fork = trunk && wantFork && trunk.via.length > wantFork.i ? wantFork : null;
    let a: { p: V; dir: V };
    let loose = false;
    if (fork && trunk) {
      // Abzweigung läuft zunächst in Fahrtrichtung des Hauptasts weiter (wie eine Weiche) und biegt dann ab
      const p = onLine(trunk.poly, trunk.rad ?? 0, trunk.via[fork.i]);
      const nextT = trunk.via[fork.i + 1] ?? trunk.z.p;
      let fwd: V = trunk.kind === 'curve' ? trunk.hv[fork.i] : [nextT[0] - p[0], nextT[1] - p[1]];
      const fl = Math.hypot(fwd[0], fwd[1]) || 1;
      fwd = [fwd[0] / fl, fwd[1] / fl];
      // liegt das Ziel hinter der Weiche, direkt zum Ziel hin abbiegen statt eine Schleife zu fahren
      const tv: V = [first[0] - p[0], first[1] - p[1]];
      const ahead = fwd[0] * tv[0] + fwd[1] * tv[1] > -0.2 * Math.hypot(tv[0], tv[1]);
      const dir: V = !ahead ? axis(tv) : kind === 'metro' || kind === 'ortho' ? axis(fwd) : fwd;
      a = { p, dir };
    } else if (h && h.kind === 'start' && h.moved && grab.current === n.card.id && n.card.kind === 'card' && Math.max(Math.abs(h.x - from.x) - from.w / 2, Math.abs(h.y - from.y) - from.h / 2) >= 40) {
      // gepackter Ansatz weit weg von der Form: so würde der Knoten frei (gestrichelt zum Zeiger)
      loose = true;
      a = { p: [h.x, h.y], dir: axis([first[0] - h.x, first[1] - h.y]) };
    } else {
      const start = h && h.kind === 'start' ? anchorFrom(from, [h.x, h.y]) : n.card.start;
      a = start ? anchorAt(from, start) : port(from, first[0], first[1], pointy(parent?.card ?? null, false));
    }
    const z = port(to, last[0], last[1], pointy(n.card, n.idea));
    const w = LINE;
    const tip: V = z.p;
    const stop: V = [tip[0] + z.dir[0] * w * TIP, tip[1] + z.dir[1] * w * TIP];
    // Linie endet etwas in der Spitze, damit kein Haarspalt bleibt; Abzweigungen beginnen leicht im Hauptast
    const into: V = [stop[0] - z.dir[0] * 2, stop[1] - z.dir[1] * 2];
    const out = { pts: [] as V[], r: 0 };
    const d = route(kind, bend, a.p, a.dir, via, into, z.dir, hs, out);
    const hv = kind === 'curve' ? handles(a.p, a.dir, via, endOf(stop, z.dir), z.dir, bend, hs) : [];
    // Farbe: eigene Wahl, sonst bei jeder Abzweigung leicht abgewandelt
    let color = n.card.color ?? n.color;
    if (!n.card.color) {
      if (fork && trunk) color = shade(trunk.color, nodes.filter((o) => o.parentId === n.parentId && o.card.fork?.from === fork.from).indexOf(n) + 1);
      else if (parent) color = shade(geoOf(parent).color, nodes.filter((o) => o.parentId === parent.card.id).indexOf(n) + 1);
    }
    const g: Geo = { n, from, a, z, via, hv, tip, w, d, kind, fork, color, loose, poly: out.pts.length ? out.pts : undefined, rad: out.r };
    busy.delete(n.card.id);
    memo.set(n.card.id, g);
    return g;
  };
  const geo = nodes.map(geoOf);
  const colorOf = (id: string) => memo.get(id)?.color ?? byId.get(id)?.color ?? IDEA;

  const selGeo = sel ? geo.find((g) => g.n.card.id === sel) ?? null : null;

  /** Zwischenstopp dort einfügen, wo geklickt wurde (zwischen den nächsten beiden Punkten) */
  async function addVia(g: Geo, at: V) {
    const pts: V[] = [g.a.p, ...g.via, g.z.p];
    let best = 0;
    for (let i = 1; i < pts.length - 1; i++) if (segDist(at, pts[i], pts[i + 1]) < segDist(at, pts[best], pts[best + 1])) best = i;
    const via = [...(g.n.card.via ?? [])];
    if (via.length >= 12) return;
    via.splice(best, 0, [snap(at[0]), snap(at[1])] as MapVia);
    setSel(g.n.card.id);
    if (await send({ type: 'update', id: g.n.card.id, patch: { via } })) await shiftForks(g.n.card.id, best, 1);
  }

  /** Abzweigungen an einem Ast nachführen, wenn dort ein Stopp eingefügt (+1) oder entfernt (-1, null: alle) wird */
  async function shiftForks(id: string, at: number | null, delta: 1 | -1) {
    for (const o of nodes) {
      const f = o.card.fork;
      if (!f || f.from !== id) continue;
      if (at === null || (delta < 0 && f.i === at)) await send({ type: 'update', id: o.card.id, patch: { fork: null } }, true);
      else if (f.i > at || (delta > 0 && f.i === at)) await send({ type: 'update', id: o.card.id, patch: { fork: { from: id, i: f.i + delta } } }, true);
    }
  }

  /** Griffe für Ansatz, Zwischenstopps und Bézier-Griffe (sg: welcher der beiden gespiegelten Griffe) */
  const handleDrag = (g: Geo, kind: 'start' | 'via' | 'hand', i: number, sg = 1) => {
    // beim Bézier-Griff wird der vordere Griff gespeichert; der hintere zieht gespiegelt mit
    const at = (e: React.PointerEvent): [number, number] => {
      const [x, y] = toStage(e);
      if (kind === 'via') return [snap(x), snap(y)];
      if (kind === 'hand') return [g.via[i][0] + sg * (x - g.via[i][0]), g.via[i][1] + sg * (y - g.via[i][1])];
      return [x, y];
    };
    return {
      onPointerDown: (e: React.PointerEvent) => {
        e.stopPropagation();
        const [x, y] = at(e);
        setHd({ id: g.n.card.id, kind, i, x, y });
        setPick({ kind, i });
        wrap.current?.focus({ preventScroll: true });
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (!hd) return;
        const [x, y] = at(e);
        if (!hd.moved && Math.hypot(x - hd.x, y - hd.y) < 2) return;
        setHd({ ...hd, x, y, moved: true });
      },
      onPointerUp: () => {
        const h = hd;
        if (!h) return;
        // nur angetippt: Zwischenstopp öffnet den Dialog „Abzweigung“ (Wunsch Jo, kein eigenes Plus), sonst nur wählen
        if (!h.moved) {
          setHd(null);
          if (kind === 'via') {
            setForkTitle('');
            setForkAt({ id: g.n.card.id, i });
          }
          return;
        }
        commitHandle(g, h);
      },
    };
  };

  /** gezogenen Griff speichern: Ansatz (rastet als Abzweigung an Stopps ein), Zwischenstopp oder Bézier-Griff */
  function commitHandle(g: Geo, h: NonNullable<typeof hd>) {
    const c = g.n.card;
    const r = Math.round;
    const patch =
      h.kind === 'start'
        ? (() => {
            const f = snapFork(g.n, [h.x, h.y]);
            return f ? { fork: f, start: null } : { start: anchorFrom(g.from, [h.x, h.y]), fork: null };
          })()
        : { via: (c.via ?? []).map((v, j): MapVia => (j !== h.i ? v : h.kind === 'via' ? (v.length === 4 ? [h.x, h.y, v[2], v[3]] : [h.x, h.y]) : [v[0], v[1], r(h.x - v[0]), r(h.y - v[1])])) };
    void send({ type: 'update', id: c.id, patch }).then(() => setHd(null));
  }

  /**
   * Abzweigung am Zwischenstopp i (Wunsch Jo, 20. November 2026): neue Idee, deren Ast an diesem Stopp beginnt. Am
   * Hauptast wird sie eine lockere Idee (ohne Anbindung an spätere Knoten), sonst ein Geschwister im selben Ast.
   */
  async function addFork(g: Geo, i: number, title: string) {
    const c = g.n.card;
    const main = g.n.depth === 1;
    const v = g.via[i];
    // Fahrtrichtung des Asts am Stopp: die neue Idee liegt voraus und seitlich, wie hinter einer Weiche
    const next = g.via[i + 1] ?? g.z.p;
    let fw: V = g.kind === 'curve' && g.hv[i] ? g.hv[i] : [next[0] - v[0], next[1] - v[1]];
    const dl = Math.hypot(fw[0], fw[1]) || 1;
    fw = [fw[0] / dl, fw[1] / dl];
    const nrm: V = [-fw[1], fw[0]];
    // die Seite nehmen, auf der weniger Knoten stehen
    const spot = (sg: number): V => [v[0] + fw[0] * 90 + sg * nrm[0] * 170, v[1] + fw[1] * 90 + sg * nrm[1] * 170];
    // Abstand zu allen Knoten und zum Thema in der Mitte
    const room = (sg: number) => Math.min(...nodes.map((o) => Math.hypot(o.x - spot(sg)[0], o.y - spot(sg)[1])), Math.hypot(spot(sg)[0], spot(sg)[1]) - 60, 1e9);
    const sg = room(1) >= room(-1) ? 1 : -1;
    const bx = Math.round(spot(sg)[0]);
    const by = Math.round(spot(sg)[1]);
    const id = newId();
    // zuletzt an diesem Stopp angehängte Abzweigung, sonst der Ast selbst
    const lastFork = nodes.filter((o) => o.card.fork?.from === c.id && o.card.fork.i === i).at(-1)?.card;
    const props = inherit(lastFork ?? c);
    // Lage in der Karten-Ansicht: am Hauptast unter allem anderen, sonst unter dem Geschwister im Cluster
    const kx = main ? 0 : c.x;
    const ky = main ? Math.max(0, ...Object.values(map.cards).filter((k) => !k.parent).map((k) => k.y + k.h)) + 30 : c.y + c.h + 10;
    const ok = await send({
      type: 'add',
      card: { id, kind: 'card', title: title.slice(0, 200), text: '', x: kx, y: ky, w: 180, h: 100, color: null, parent: main ? null : c.parent, owner: null, under: main ? null : (c.under ?? null), fork: { from: c.id, i }, bx, by, ...props },
    });
    if (ok) setSel(id);
  }

  /**
   * Gepackten Ansatz loslassen (Wunsch Jo, 21. November 2026): an einem Stopp eines Geschwister-Asts abzweigen, an
   * einem anderen Knoten neu anbinden, nah an der Form davor dort ansetzen, sonst frei stellen (Knoten ohne Ast).
   */
  async function release(g: Geo, h: NonNullable<typeof hd>, cx: number, cy: number) {
    const c = g.n.card;
    if (snapFork(g.n, [h.x, h.y])) return commitHandle(g, h);
    const onId = document
      .elementsFromPoint(cx, cy)
      .map((el) => (el as HTMLElement).closest?.<HTMLElement>('[data-node]')?.dataset.node)
      .find((id) => id && id !== c.id);
    const reset = { fork: null, start: null, free: false } as const;
    if (onId) {
      setHd(null);
      if (c.kind === 'cluster') return void send({ type: 'update', id: c.id, patch: { fork: null, start: null } });
      if (onId === '__root') {
        if (c.parent) await send({ type: 'move', id: c.id, ...absXY(c), parent: null });
        return void send({ type: 'update', id: c.id, patch: { ...reset, under: null } }, !!c.parent);
      }
      const t = map.cards[onId];
      if (!t) return;
      if (t.kind === 'cluster') {
        if (c.parent !== t.id) await attach(c.id, t.id);
        return void send({ type: 'update', id: c.id, patch: { ...reset, under: null } }, c.parent !== t.id);
      }
      // kein Kreis: das Ziel darf nicht an diesem Knoten hängen
      for (let x: MapCard | undefined = t, guard = 0; x && guard < 50; x = x.under ? map.cards[x.under] : undefined, guard++) if (x.id === c.id) return;
      const moved = t.parent !== c.parent;
      if (moved) {
        const host = t.parent ? map.cards[t.parent] : null;
        const y = host ? host.children.reduce((m, k) => Math.max(m, (map.cards[k]?.y ?? 0) + (map.cards[k]?.h ?? 0) + 10), 0) : t.y + t.h + 20;
        await send({ type: 'move', id: c.id, x: host ? 0 : t.x + t.w + 30, y, parent: t.parent });
      }
      return void send({ type: 'update', id: c.id, patch: { ...reset, under: t.id } }, moved);
    }
    const b0 = g.from;
    const out = Math.max(Math.abs(h.x - b0.x) - b0.w / 2, Math.abs(h.y - b0.y) - b0.h / 2);
    if (c.kind === 'cluster' || out < 40) return commitHandle(g, h);
    setHd(null);
    if (c.parent) await send({ type: 'move', id: c.id, ...absXY(c), parent: null });
    void send({ type: 'update', id: c.id, patch: { free: true, under: null, fork: null, start: null, bx: Math.round(g.n.x), by: Math.round(g.n.y + 60) } }, !!c.parent);
  }

  /** Lage einer Karte auf der Karten-Fläche ohne Cluster (beim Herauslösen aus dem Cluster) */
  const absXY = (c: MapCard) => {
    const p = c.parent ? map.cards[c.parent] : null;
    return p ? { x: p.x + c.x, y: p.y + c.y + 40 } : { x: c.x, y: c.y };
  };

  /** freier Knoten irgendwo auf der Fläche (wird angebunden oder sammelt eigene Ideen wie ein zweites Zentrum) */
  async function addFree() {
    const id = newId();
    const el = wrap.current;
    const bx = el ? Math.round((el.clientWidth * 0.5 - cam.x) / cam.k) : 0;
    const by = el ? Math.round((el.clientHeight * 0.2 - cam.y) / cam.k) : -200;
    const max = Math.max(0, ...Object.values(map.cards).filter((c) => !c.parent).map((c) => c.y + c.h));
    if (await send({ type: 'add', card: { id, kind: 'card', title: '', text: '', x: 0, y: max + 30, w: 180, h: 100, color: null, parent: null, owner: null, free: true, shape: 'rect', bx, by } })) {
      setSel(id);
      startEdit(id, '');
    }
  }

  /** Gruppen des Projekts als freie Knoten oberhalb der Mindmap (ein Rückgängig-Schritt) */
  async function addGroups(list: GroupItem[]) {
    const top = Math.min(0, ...nodes.map((n) => n.y)) - 150;
    const max = Math.max(0, ...Object.values(map.cards).filter((c) => !c.parent).map((c) => c.y + c.h));
    let first = true;
    for (let i = 0; i < list.length; i++) {
      const g = list[i];
      const bx = Math.round((i - (list.length - 1) / 2) * 240);
      const card = { id: newId(), kind: 'card' as const, title: g.title.slice(0, 200), text: '', x: (i % 4) * 210, y: max + 30 + Math.floor(i / 4) * 130, w: 180, h: 100, color: g.color, parent: null, owner: null, free: true, shape: 'rect' as const, bx, by: Math.round(top), group: g.id };
      if (!(await send({ type: 'add', card }, !first))) return;
      first = false;
    }
  }

  /** Knoten im Unterbaum von id (über „under“), id eingeschlossen */
  const subtree = (id: string): MapCard[] => {
    const out: MapCard[] = [];
    const walk = (x: string) => {
      const c = map.cards[x];
      if (!c || out.includes(c)) return;
      out.push(c);
      for (const k of Object.values(map.cards)) if (k.under === x && k.kind === 'card') walk(k.id);
    };
    walk(id);
    return out;
  };

  /**
   * Ast von from (Knoten oder „__root“ = Thema) zu Knoten id ziehen (Wunsch Jo, 7. Dezember 2026): Der Knoten bleibt, wo er
   * steht, und hängt ab jetzt an from; seine eigenen Ideen kommen mit. Kein Kreis, Cluster bleiben Hauptäste.
   */
  async function connect(from: string, id: string) {
    const t = map.cards[id];
    if (!t || t.kind !== 'card' || from === id) return;
    const s0 = from === '__root' ? null : map.cards[from];
    if (from !== '__root' && !s0) return;
    // kein Kreis: from darf nicht schon an t hängen
    if (s0) for (let x: MapCard | undefined = s0, guard = 0; x && guard < 60; x = x.under ? map.cards[x.under] : undefined, guard++) if (x.id === t.id) return;
    const n = byId.get(t.id);
    const keep = n ? { bx: Math.round(n.x), by: Math.round(n.y) } : {};
    const parent = !s0 ? null : s0.kind === 'cluster' ? s0.id : s0.parent;
    const under = s0 && s0.kind === 'card' ? s0.id : null;
    let join = false;
    if (t.parent !== parent) {
      // mit allen eigenen Ideen umziehen, sonst rissen deren Äste ab (gleicher Cluster nötig)
      const host = parent ? map.cards[parent] : null;
      let y = host ? host.children.reduce((m, k) => Math.max(m, (map.cards[k]?.y ?? 0) + (map.cards[k]?.h ?? 0) + 10), 0) : Math.max(0, ...Object.values(map.cards).filter((c) => !c.parent).map((c) => c.y + c.h)) + 30;
      for (const c of subtree(t.id)) {
        const at = host ? { x: 0, y } : absXY(c);
        if (!(await send({ type: 'move', id: c.id, ...at, parent }, join))) return;
        join = true;
        y += c.h + 10;
      }
    }
    await send({ type: 'update', id: t.id, patch: { free: false, under, fork: null, start: null, ...keep } }, join);
    setSel(t.id);
  }

  /** Ast aus dem Plus auf eine leere Stelle gezogen: dort eine neue Idee, die an from hängt */
  async function addAt(from: string, [x, y]: V) {
    const s0 = from === '__root' ? null : map.cards[from];
    const id = newId();
    const pos = { bx: Math.round(x), by: Math.round(y) };
    let card: Omit<MapCard, 'children'>;
    if (!s0) {
      const max = Math.max(0, ...Object.values(map.cards).filter((c) => !c.parent).map((c) => c.y + c.h));
      card = { id, kind: 'card', title: '', text: '', x: 0, y: max + 30, w: 180, h: 100, color: null, parent: null, owner: null, ...pos };
    } else if (s0.kind === 'cluster') {
      const y0 = s0.children.reduce((m, c) => Math.max(m, (map.cards[c]?.y ?? 0) + (map.cards[c]?.h ?? 0) + 10), 0);
      card = { id, kind: 'card', title: '', text: '', x: 0, y: y0, w: 180, h: 100, color: null, parent: s0.id, owner: null, ...pos };
    } else {
      const p = s0.parent ? map.cards[s0.parent] : null;
      const y0 = p ? p.children.reduce((m, c) => Math.max(m, (map.cards[c]?.y ?? 0) + (map.cards[c]?.h ?? 0) + 10), 0) : s0.y + s0.h + 20;
      card = { id, kind: 'card', title: '', text: '', x: p ? 0 : s0.x + s0.w + 30, y: y0, w: 180, h: 100, color: null, parent: s0.parent, owner: null, under: s0.id, ...inherit(s0), ...pos };
    }
    if (await send({ type: 'add', card })) {
      setSel(id);
      startEdit(id, '');
    }
  }

  /** Plus-Knopf: antippen legt eine Idee an, ziehen zieht einen Ast (auf einen Knoten: anbinden, ins Leere: neue Idee) */
  const plusProps = (from: string, click: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.stopPropagation();
      if (!canEdit || e.button > 0) return;
      e.preventDefault();
      const [x, y] = toStage(e);
      setWire({ from, sx: e.clientX, sy: e.clientY, x, y, moved: false, over: null });
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!wire) return;
      if (!wire.moved && Math.hypot(e.clientX - wire.sx, e.clientY - wire.sy) < 6) return;
      const [x, y] = toStage(e);
      setWire({ ...wire, x, y, moved: true, over: wireTarget(from, e.clientX, e.clientY) });
    },
    onPointerUp: (e: React.PointerEvent) => {
      e.stopPropagation();
      const w = wire;
      setWire(null);
      if (!w) return;
      if (!w.moved) return click();
      const to = wireTarget(from, e.clientX, e.clientY);
      if (to) void connect(from, to);
      else void addAt(from, toStage(e));
    },
    onPointerCancel: () => setWire(null),
    // Tastatur (Enter/Leertaste): wie antippen
    onClick: (e: React.MouseEvent) => (e.stopPropagation(), e.detail === 0 && click()),
  });

  /** Knoten unter dem Zeiger, an den ein aus from gezogener Ast anbinden kann */
  const wireTarget = (from: string, cx: number, cy: number): string | null => {
    const id = document
      .elementsFromPoint(cx, cy)
      .map((el) => (el as HTMLElement).closest?.<HTMLElement>('[data-node]')?.dataset.node)
      .find((x) => x && x !== from && x !== '__root');
    const t = id ? map.cards[id] : null;
    return t && t.kind === 'card' ? t.id : null;
  };

  /** Ast oder Karte aktiv in die Gliederung nehmen bzw. herausnehmen (ein Rückgängig-Schritt) */
  async function togglePick(c: MapCard, whole = false) {
    if (line) return line.toggle(c, whole);
    const ops = pickOps(map, c, whole);
    for (let i = 0; i < ops.length; i++) if (!(await send(ops[i], i > 0))) return;
  }


  const label = (n: Node) => {
    const c = n.card;
    const shape = c.shape ?? (n.idea ? 'none' : 'rect');
    const p = pos(n);
    const owner = c.owner != null ? people.find((p) => p.id === c.owner)?.name : null;
    const text = c.title || (n.depth === 1 && !n.idea ? 'Ohne Titel' : '…');
    const isSel = sel === c.id;
    // Text sitzt am Ende des Asts, nach außen ausgerichtet
    const style: React.CSSProperties = {
      left: p.x,
      top: p.y,
      ['--c' as string]: colorOf(c.id),
      transform: 'translate(-50%, -50%)',
      ...(fsOf(c) !== 1 ? { fontSize: `${(n.depth === 1 && !n.idea ? 16 : 14) * fsOf(c)}px`, maxWidth: 260 * Math.max(1, fsOf(c)) } : {}),
    };
    return (
      <div
        key={c.id}
        className={`${b.node} ${b['s_' + shape]} ${n.depth === 1 && !n.idea ? b.main : b.sub} ${n.idea ? b.idea : ''} ${isSel ? b.sel : ''} ${n.side === -1 ? b.left : ''} ${c.free ? b.free : ''} ${c.free && nodes.some((o) => o.parentId === c.id) ? b.hub : ''} ${isDimmed(map, c, dim) || line?.greyed.has(c.id) ? b.dim : ''} ${wire?.over === c.id ? b.wireOn : ''}`}
        title={line?.greyed.has(c.id) ? 'In der Gliederung ausgeblendet oder entfernt' : isPicked(map, c) ? 'In der Gliederung' : undefined}
        style={style}
        data-node={c.id}
        data-clip={`Idee „${c.title || 'Ohne Titel'}“`}
        onPointerDown={(e) => {
          e.stopPropagation();
          // Plus-Knopf im Knoten: nicht einfangen, sonst landet sein Klick beim Knoten statt beim Knopf
          if (!canEdit || edit === c.id || (e.target as HTMLElement).closest('button')) return;
          // kein Markieren von Text beim Ziehen oder langen Drücken
          if (e.pointerType === 'mouse') e.preventDefault();
          drag.current = { id: c.id, sx: e.clientX, sy: e.clientY, x: p.x, y: p.y, moved: false };
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          const at = toStage(e);
          if (press.current) clearTimeout(press.current);
          press.current = window.setTimeout(() => {
            press.current = null;
            const d = drag.current;
            if (!d || d.moved || d.id !== c.id) return;
            // gepackt: ab jetzt zieht der Zeiger den Ansatz (an Stopps anderer Äste: Abzweigung)
            drag.current = null;
            grab.current = c.id;
            setSel(c.id);
            const g0 = geo.find((x) => x.n.card.id === c.id);
            setHd({ id: c.id, kind: 'start', i: -1, x: g0 ? g0.a.p[0] : at[0], y: g0 ? g0.a.p[1] : at[1] });
            navigator.vibrate?.(15);
          }, 450);
        }}
        onPointerMove={(e) => {
          if (grab.current === c.id) {
            const [x, y] = toStage(e);
            line?.hover(e.clientX, e.clientY);
            return setHd((h) => (h ? { ...h, x, y, moved: true } : h));
          }
          const d = drag.current;
          if (!d || d.id !== c.id) return;
          const mx = (e.clientX - d.sx) / cam.k;
          const my = (e.clientY - d.sy) / cam.k;
          if (!d.moved && Math.hypot(mx, my) < 4) return;
          d.moved = true;
          if (press.current) (clearTimeout(press.current), (press.current = null));
          setDragPos({ id: c.id, x: d.x + mx, y: d.y + my });
          line?.hover(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (press.current) (clearTimeout(press.current), (press.current = null));
          if (grab.current === c.id) {
            grab.current = null;
            line?.hover(null);
            const g0 = geo.find((x) => x.n.card.id === c.id);
            // gepackten Ansatz auf die Gliederung gezogen: der Ast kommt dorthin
            if (hd?.moved && line?.drop(c.id, e.clientX, e.clientY)) return setHd(null);
            if (hd?.moved && g0) void release(g0, hd, e.clientX, e.clientY);
            else setHd(null);
            return;
          }
          const d = drag.current;
          drag.current = null;
          line?.hover(null);
          // auf der Gliederung losgelassen: Ast bzw. Idee kommt in die Linie, die Lage in der Mindmap bleibt
          if (d?.moved && line?.drop(c.id, e.clientX, e.clientY)) return setDragPos(null);
          if (d?.moved && dragPos) void send({ type: 'update', id: c.id, patch: { bx: Math.round(dragPos.x), by: Math.round(dragPos.y) } }).then(() => setDragPos(null));
          else setDragPos(null);
        }}
        onClick={() => (setSel(c.id), wrap.current?.focus({ preventScroll: true }))}
        onDoubleClick={() => startEdit(c.id, c.title)}
      >
        {edit === c.id ? (
          <input
            className={b.input}
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              if (e.key === 'Escape') setEdit(null);
              e.stopPropagation();
            }}
            placeholder={n.depth === 1 && !n.idea ? 'Abschnitt' : 'Idee'}
          />
        ) : (
          <span className={b.text}>
            {c.group != null && (
              <span className={b.groupMark} title="Steht für eine Gruppe: Wer sich in einem Unterast einträgt, kommt in diese Gruppe">
                <Icon name="users" size={12} />
              </span>
            )}
            {text}
          </span>
        )}
        {(line ? line.has(c.id) : isPicked(map, c)) && (
          <span className={b.mark} aria-label="in der Gliederung">
            <Icon name="check" size={12} />
          </span>
        )}
        {owner && <span className={b.owner}>{owner}</span>}
        {byName && c.author != null && <span className={b.by}>{byName(c.author)}</span>}
        {isSel && canEdit && edit !== c.id && (
          <button className={b.plus} title="Idee hier anhängen (Tab); ziehen: Ast zu einem freien Knoten ziehen und ihn anbinden" {...plusProps(c.id, () => void addUnder(c.id))}>
            +
          </button>
        )}
      </div>
    );
  };

  return (
    <div
      ref={wrap}
      className={b.wrap}
      tabIndex={0}
      onKeyDown={onKey}
      onContextMenu={(e) => {
        if ((e.target as HTMLElement).closest('input, textarea') || edit || editor) return;
        e.preventDefault();
        const id = (e.target as HTMLElement).closest<HTMLElement>('[data-node]')?.dataset.node;
        setSel(id && id !== '__root' ? id : null);
        setCtx({ x: e.clientX, y: e.clientY });
      }}
      // Der Browser scrollt die Fläche beim Fokussieren sonst still mit (overflow: hidden); dann säßen Griffe und
      // Zeiger versetzt. Die Fläche bewegt sich nur über die Kamera.
      onDragOver={(e) => {
        if (!canEdit || !isChatDrag(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={(e) => void dropChat(e)}
      onScroll={(e) => {
        e.currentTarget.scrollTop = 0;
        e.currentTarget.scrollLeft = 0;
      }}
      onPointerDown={(e) => {
        setSel(null);
        pan.current = { sx: e.clientX, sy: e.clientY, x: cam.x, y: cam.y };
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        const p = pan.current;
        if (p) setCam((c) => ({ ...c, x: p.x + e.clientX - p.sx, y: p.y + e.clientY - p.sy }));
      }}
      onPointerUp={() => (pan.current = null)}
      onWheel={(e) => {
        if ((e.target as HTMLElement).closest('[data-ui]')) return;
        const r = wrap.current!.getBoundingClientRect();
        const mx = e.clientX - r.left;
        const my = e.clientY - r.top;
        setCam((c) => {
          const k = Math.min(2.5, Math.max(0.25, c.k * Math.exp(-e.deltaY * 0.0015)));
          return { k, x: mx - ((mx - c.x) * k) / c.k, y: my - ((my - c.y) * k) / c.k };
        });
      }}
    >
      {ctx && <ContextMenu at={ctx} entries={ctxEntries()} onClose={() => setCtx(null)} />}
      <div ref={stage} className={b.stage} style={{ transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.k})` }}>
        {bg && <MapBackground hook={bg} view="aeste" k={cam.k} send={send} />}
        <svg className={b.svg} width="1" height="1" overflow="visible" aria-hidden="true">
          {[...geo.filter((g) => g.fork), ...geo.filter((g) => !g.fork && !g.n.card.free)].map((g) => (
            <g key={g.n.card.id} style={{ color: g.color }} className={isDimmed(map, g.n.card, dim) || line?.greyed.has(g.n.card.id) ? b.dimLine : undefined}>
              {/* Deckkraft für Linie und Spitze gemeinsam: keine dunklere Naht, wo sie sich überlappen */}
              <g opacity={g.loose ? 0.45 : 1}>
                {/* Abzweigung: runder Anfang, liegt ganz unter dem Hauptast */}
                {g.fork && <circle cx={g.a.p[0]} cy={g.a.p[1]} r={g.w / 2} fill="currentColor" />}
                <path d={g.d} fill="none" stroke="currentColor" strokeWidth={g.w} strokeLinecap="butt" strokeLinejoin="round" strokeDasharray={g.loose ? '14 10' : undefined} />
                <path d={arrow(g.tip[0], g.tip[1], [-g.z.dir[0], -g.z.dir[1]], g.w)} fill="currentColor" />
              </g>
              {sel === g.n.card.id && canEdit && g.hv.map((h, i) => (
                <line key={i} className={b.tangent} x1={g.via[i][0] - h[0]} y1={g.via[i][1] - h[1]} x2={g.via[i][0] + h[0]} y2={g.via[i][1] + h[1]} />
              ))}
              {/* breiter unsichtbarer Streifen: Ast anklicken wählt ihn, Doppelklick setzt einen Zwischenstopp */}
              <path
                className={b.hit}
                d={g.d}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => (setSel(g.n.card.id), setPick(null), wrap.current?.focus({ preventScroll: true }))}
                onDoubleClick={(e) => canEdit && void addVia(g, toStage(e))}
              >
                <title>{canEdit ? 'Doppelklick: Zwischenstopp setzen' : ''}</title>
              </path>
            </g>
          ))}
          {/* aus dem Plus gezogener Ast: gestrichelt zum Zeiger */}
          {wire?.moved && (
            <line className={b.grabLine} x1={wire.from === '__root' ? 0 : (byId.get(wire.from)?.x ?? 0)} y1={wire.from === '__root' ? 0 : (byId.get(wire.from)?.y ?? 0)} x2={wire.x} y2={wire.y} style={{ color: wire.from === '__root' ? 'var(--ui-text)' : colorOf(wire.from) }} />
          )}
          {/* gepackter Ansatz eines freien Knotens: gestrichelte Linie zum Zeiger */}
          {hd?.kind === 'start' && hd.moved && byId.get(hd.id)?.card.free && (
            <line className={b.grabLine} x1={byId.get(hd.id)!.x} y1={byId.get(hd.id)!.y} x2={hd.x} y2={hd.y} style={{ color: colorOf(hd.id) }} />
          )}
        </svg>
        <div
          className={`${b.root} ${b['r_' + (map.center?.shape ?? 'rect')]} ${sel === '__root' ? b.rootSel : ''}`}
          data-node="__root"
          style={{
            ...(map.center?.color ? { ['--rc' as string]: map.center.color } : {}),
            ...(centerFs() !== 1 ? { fontSize: `${18 * centerFs()}px`, maxWidth: 260 * Math.max(1, centerFs()) } : {}),
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            // Zentrum anklicken: rechts Form, Schrift und Farbe (Wunsch Jo)
            if (canEdit && !(e.target as HTMLElement).closest('button')) setSel('__root');
          }}
        >
          <span>{topic}</span>
          {canEdit && (
            <button className={b.plus} title="Neue Idee; ziehen: Ast zu einem freien Knoten ziehen und ihn an das Thema binden" {...plusProps('__root', () => void addIdea())}>
              +
            </button>
          )}
        </div>
        {nodes.map(label)}
        {selGeo && canEdit && (
          <>
            {/* Stopps der Geschwister-Äste: hierhin den Ansatz ziehen, um abzuzweigen */}
            {geo
              .filter((o) => o !== selGeo && o.n.parentId === selGeo.n.parentId && !forksFrom(o.n, selGeo.n.card.id))
              .flatMap((o) => o.via.map((v, i) => <div key={`t${o.n.card.id}${i}`} className={`${b.target} ${hd?.kind === 'start' && selGeo.fork?.from === o.n.card.id && selGeo.fork.i === i ? b.on : ''}`} style={{ left: v[0], top: v[1], ['--c' as string]: o.color }} />))}
            {!selGeo.n.card.free && <div
              className={`${b.handle} ${b.start} ${selGeo.fork ? b.forked : ''} ${pick?.kind === 'start' ? b.picked : ''}`}
              style={{ left: selGeo.a.p[0], top: selGeo.a.p[1], ['--c' as string]: selGeo.color }}
              title="Ansatz ziehen"
              {...handleDrag(selGeo, 'start', -1)}
              onDoubleClick={() => void send({ type: 'update', id: selGeo.n.card.id, patch: { start: null, fork: null } })}
            />}
            {selGeo.via.map((v, i) => (
              <div
                key={i}
                className={`${b.handle} ${b.stop} ${pick?.kind === 'via' && pick.i === i ? b.picked : ''}`}
                style={{ left: v[0], top: v[1], ['--c' as string]: selGeo.color }}
                title="Zwischenstopp: ziehen verschiebt, antippen legt eine Abzweigung an"
                {...handleDrag(selGeo, 'via', i)}
              />
            ))}
            {selGeo.hv.flatMap((h, i) =>
              [1, -1].map((sg) => (
                <div
                  key={`h${i}${sg}`}
                  className={`${b.handle} ${b.hand} ${pick?.kind === 'hand' && pick.i === i ? b.picked : ''}`}
                  style={{ left: selGeo.via[i][0] + sg * h[0], top: selGeo.via[i][1] + sg * h[1], ['--c' as string]: selGeo.color }}
                  title="Kurve formen"
                  {...handleDrag(selGeo, 'hand', i, sg)}
                  onDoubleClick={() => void send({ type: 'update', id: selGeo.n.card.id, patch: { via: selGeo.n.card.via!.map((v, j): MapVia => (j === i ? [v[0], v[1]] : v)) } })}
                />
              )),
            )}
          </>
        )}
      </div>

      {forkAt &&
        selGeo &&
        selGeo.n.card.id === forkAt.id &&
        selGeo.via[forkAt.i] &&
        (() => {
          const v = selGeo.via[forkAt.i];
          const close = () => setForkAt(null);
          const create = () => {
            const t = forkTitle.trim();
            close();
            void notTwice(null, t).then((ok) => void (ok && addFork(selGeo, forkAt.i, t)));
          };
          return (
            <>
              {/* Klick außerhalb bricht ab */}
              <div className={b.backdrop} onPointerDown={(e) => (e.stopPropagation(), close())} />
              <div className={b.forkDlg} style={{ left: cam.x + v[0] * cam.k + 14, top: cam.y + v[1] * cam.k + 14 }} role="dialog" aria-label="Abzweigung" onPointerDown={(e) => e.stopPropagation()}>
                <label className={b.forkLabel} htmlFor="cg-fork-title">
                  Abzweigung
                </label>
                <input
                  id="cg-fork-title"
                  autoFocus
                  value={forkTitle}
                  maxLength={200}
                  placeholder="Titel (Enter legt an)"
                  onChange={(e) => setForkTitle(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') create();
                    if (e.key === 'Escape') close();
                  }}
                />
                <div className={b.forkRow}>
                  <button
                    className="btn danger"
                    onClick={() => {
                      const id = selGeo.n.card.id;
                      const i = forkAt.i;
                      close();
                      void send({ type: 'update', id, patch: { via: (selGeo.n.card.via ?? []).filter((_, j) => j !== i) } }).then((ok) => void (ok && shiftForks(id, i, -1)));
                    }}
                  >
                    Zwischenstopp löschen
                  </button>
                  <button className="btn" onClick={close}>
                    Abbrechen
                  </button>
                </div>
              </div>
            </>
          );
        })()}
      {(canEdit || dock) && (
        <div className={b.adders} onPointerDown={(e) => e.stopPropagation()} data-up data-ui>
          {canEdit && (
          <>
          <button className="btn" onClick={addIdea} title="Lockere Idee am Thema (Tab)">
            + Idee
          </button>
          <button className="btn" onClick={addMain} title="Hauptast: wird ein Abschnitt der Gliederung">
            + Abschnitt
          </button>
          <button className="btn" onClick={addFree} title="Freier Knoten ohne Ast: frei hinstellen, später anbinden (Ast aus einem Plus darauf ziehen) oder eigene Ideen daran sammeln">
            + Frei
          </button>
          {groups && groups.total > 0 && <GroupAdder missing={groups.missing} total={groups.total} onAdd={(l) => void addGroups(l)} />}
          </>
          )}
          {dock}
        </div>
      )}
      {sel === '__root' && canEdit && (
        <aside className={b.side} onPointerDown={(e) => e.stopPropagation()} aria-label="Zentraler Knoten" data-ui>
          <div className={b.sideHead}>
            <span className={b.barTitle} title={topic}>
              {topic}
            </span>
            <button className="btn icon" onClick={() => setSel(null)} title="Auswahl aufheben (Esc)" aria-label="Auswahl aufheben">
              <Icon name="close" size={14} />
            </button>
          </div>
          <section className={b.sec}>
            <h4>Aussehen des Zentrums</h4>
            <label className={b.field}>
              Form
              <select value={map.center?.shape ?? 'rect'} onChange={(e) => void setCenter({ shape: e.target.value as MapShape })}>
                {SHAPES.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={b.field} title="Schriftgröße (Doppelklick: normal)">
              Schrift
              <span className={b.fsRow}>
                <input
                  type="range"
                  min={60}
                  max={300}
                  step={5}
                  defaultValue={Math.round((map.center?.fs ?? 1) * 100)}
                  key={'root' + (map.center?.fs ?? '')}
                  onInput={(e) => setFsPreview({ id: '__root', fs: Number(e.currentTarget.value) / 100 })}
                  onPointerUp={(e) => void commitFs('__root', Number(e.currentTarget.value) / 100)}
                  onKeyUp={(e) => void commitFs('__root', Number(e.currentTarget.value) / 100)}
                  onDoubleClick={() => void commitFs('__root', 1)}
                  aria-label="Schriftgröße"
                />
                <span className={b.fsVal}>{Math.round(centerFs() * 100)} %</span>
              </span>
            </label>
            <span className={b.colors} role="group" aria-label="Farbe">
              {COLUMN_COLORS.map((c) => (
                <button key={c} className={`${b.swatch} ${map.center?.color === c ? b.swatchOn : ''}`} style={{ background: c }} title="Farbe des Zentrums" onClick={() => void setCenter({ color: c })} />
              ))}
              {map.center?.color && (
                <button className={`${b.swatch} ${b.auto}`} title="Ohne Farbe" onClick={() => void setCenter({ color: null })}>
                  A
                </button>
              )}
            </span>
            {map.center && (
              <button className="btn" onClick={() => void send({ type: 'center', center: null })}>
                Zurücksetzen
              </button>
            )}
          </section>
          <p className={b.sideNote}>Der Name des Zentrums ist der Name des Projekts bzw. der Gruppe.</p>
        </aside>
      )}
      {selected && canEdit && (
        // Einstellungen des gewählten Knotens rechts, nach Themen geordnet (Wunsch Jo, 7. Dezember 2026)
        <aside className={b.side} onPointerDown={(e) => e.stopPropagation()} aria-label="Gewählter Knoten" data-ui>
          <div className={b.sideHead}>
            <span className={b.barTitle} title={selected.title}>
              {selected.title || 'Ohne Titel'}
            </span>
            <button className="btn icon" onClick={() => setSel(null)} title="Auswahl aufheben (Esc)" aria-label="Auswahl aufheben">
              <Icon name="close" size={14} />
            </button>
          </div>

          <section className={b.sec}>
            <h4>Inhalt</h4>
            <div className={b.row}>
              <button className="btn" onClick={() => startEdit(selected.id, selected.title)}>
                <Icon name="pen" size={14} /> Umbenennen
              </button>
              {selected.kind === 'card' && (
                <button className="btn" onClick={() => setEditor(selected.id)} title="Text der Karte bearbeiten">
                  Text{selected.text ? ' ✎' : ''}
                </button>
              )}
            </div>
            <button className="btn" onClick={() => void addUnder(selected.id)} title="Neue Idee an diesem Knoten (Tab)">
              + Unterast
            </button>
          </section>

          <section className={b.sec}>
            <h4>Aussehen</h4>
            <label className={b.field}>
              Form
              <select value={selected.shape ?? (selected.kind === 'card' && !selected.parent ? 'none' : 'rect')} onChange={(e) => void send({ type: 'update', id: selected.id, patch: { shape: e.target.value as MapShape } })}>
                {SHAPES.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={b.field} title="Schriftgröße des Knotens (Doppelklick: normal)">
              Schrift
              <span className={b.fsRow}>
                <input
                  type="range"
                  min={60}
                  max={300}
                  step={5}
                  defaultValue={Math.round((selected.fs ?? 1) * 100)}
                  key={selected.id + (selected.fs ?? '')}
                  onInput={(e) => setFsPreview({ id: selected.id, fs: Number(e.currentTarget.value) / 100 })}
                  onPointerUp={(e) => void commitFs(selected.id, Number(e.currentTarget.value) / 100)}
                  onKeyUp={(e) => void commitFs(selected.id, Number(e.currentTarget.value) / 100)}
                  onDoubleClick={() => void commitFs(selected.id, 1)}
                  aria-label="Schriftgröße"
                />
                <span className={b.fsVal}>{Math.round((fsPreview?.id === selected.id ? fsPreview.fs : (selected.fs ?? 1)) * 100)} %</span>
              </span>
            </label>
            <span className={b.colors} role="group" aria-label="Farbe">
              {COLUMN_COLORS.map((c) => (
                <button key={c} className={`${b.swatch} ${selected.color === c ? b.swatchOn : ''}`} style={{ background: c }} title="Farbe des Asts" onClick={() => void send({ type: 'update', id: selected.id, patch: { color: c } })} />
              ))}
              {selected.color && selected.kind === 'card' && (
                <button className={`${b.swatch} ${b.auto}`} title="Farbe automatisch" onClick={() => void send({ type: 'update', id: selected.id, patch: { color: null } })}>
                  A
                </button>
              )}
            </span>
          </section>

          <section className={b.sec}>
            <h4>Ast</h4>
            <label className={b.field}>
              Linie
              <select value={selected.route ?? (selected.kind === 'card' && !selected.parent ? 'curve' : 'metro')} onChange={(e) => void send({ type: 'update', id: selected.id, patch: { route: e.target.value as MapRoute } })}>
                {ROUTES.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            {(selected.route ?? 'metro') !== 'straight' && (
              <label className={b.field} title="Wo die Linie abknickt">
                Knick
                <input type="range" min={0} max={100} defaultValue={Math.round((selected.bend ?? 0.5) * 100)} key={selected.id + (selected.bend ?? '')} onPointerUp={(e) => void send({ type: 'update', id: selected.id, patch: { bend: Number(e.currentTarget.value) / 100 } })} onKeyUp={(e) => void send({ type: 'update', id: selected.id, patch: { bend: Number(e.currentTarget.value) / 100 } })} />
              </label>
            )}
            <div className={b.row}>
              {selGeo && (
                <button
                  className="btn"
                  disabled={(selected.via?.length ?? 0) >= 12}
                  title="Zwischenstopp setzen"
                  onClick={() => {
                    const pts: V[] = [selGeo.a.p, ...selGeo.via, selGeo.z.p];
                    const [p, q] = [pts[pts.length - 2], pts[pts.length - 1]];
                    void addVia(selGeo, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
                  }}
                >
                  + Stopp
                </button>
              )}
              {((selected.via?.length ?? 0) > 0 || selected.start || selected.fork) && (
                <button className="btn" onClick={() => void send({ type: 'update', id: selected.id, patch: { via: [], start: null, fork: null } }).then((ok) => void (ok && shiftForks(selected.id, null, -1)))} title="Ast zurücksetzen">
                  Linie zurücksetzen
                </button>
              )}
              {selected.bx != null && (
                <button className="btn" onClick={() => void send({ type: 'update', id: selected.id, patch: { bx: null, by: null } })} title="Wieder automatisch anordnen">
                  Lage automatisch
                </button>
              )}
            </div>
          </section>

          {selected.kind === 'card' && (
            <section className={b.sec}>
              <h4>Einordnen</h4>
              {!selected.parent ? (
                <>
                  {selected.free ? (
                    <button className="btn" onClick={() => void send({ type: 'update', id: selected.id, patch: { free: false } })} title="Mit einem Ast an das Thema anbinden; der Knoten bleibt, wo er steht (oder einen Ast aus einem Plus darauf ziehen)">
                      Anbinden
                    </button>
                  ) : (
                    <button className="btn" onClick={() => { const n = byId.get(selected.id); void send({ type: 'update', id: selected.id, patch: { free: true, under: null, fork: null, start: null, ...(n ? { bx: Math.round(n.x), by: Math.round(n.y) } : {}) } }); }} title="Ohne Ast frei auf die Fläche stellen (auch: Ansatz lange drücken und wegziehen)">
                      Frei stellen
                    </button>
                  )}
                  <button className="btn" onClick={() => void promote(selected.id)} title="Wird ein Abschnitt der Gliederung">
                    Als Abschnitt
                  </button>
                  {mains.length > 0 && (
                    <select value="" onChange={(e) => e.target.value && void attach(selected.id, e.target.value)} title="An einen Abschnitt hängen">
                      <option value="">Hängen an …</option>
                      {mains.map((m) => (
                        <option key={m.card.id} value={m.card.id}>
                          {m.card.title || 'Ohne Titel'}
                        </option>
                      ))}
                    </select>
                  )}
                </>
              ) : (
                <select value={selected.parent} onChange={(e) => void (e.target.value === '_' ? send({ type: 'move', id: selected.id, x: 0, y: 0, parent: null }) : attach(selected.id, e.target.value))} title="Verschieben">
                  {mains.map((m) => (
                    <option key={m.card.id} value={m.card.id}>
                      an {m.card.title || 'Ohne Titel'}
                    </option>
                  ))}
                  <option value="_">lösen (lockere Idee)</option>
                </select>
              )}
            </section>
          )}

          {(selected.kind === 'cluster' || selected.parent || line) && (
            <section className={b.sec}>
              <h4>Gliederung</h4>
              <button
                className={`btn ${(line ? line.has(selected.id) : isPicked(map, selected)) ? 'on' : ''}`}
                aria-pressed={(line ? line.has(selected.id) : isPicked(map, selected))}
                onClick={() => void togglePick(selected)}
                title={selected.kind === 'cluster' ? 'Dieser Ast wird ein Abschnitt der Gliederung (oder auf die Gliederung ziehen)' : 'Diese Idee wird ein Punkt der Gliederung (oder auf die Gliederung ziehen)'}
              >
                {(line ? line.has(selected.id) : isPicked(map, selected)) ? <><Icon name="check" size={13} /> In der Gliederung</> : 'In die Gliederung'}
              </button>
              {selected.kind === 'cluster' && selected.children.some((id) => (line ? !line.has(id) : !map.cards[id]?.pick)) && (
                <button className="btn" onClick={() => void togglePick(selected, true)} title="Ast übernehmen">
                  Ganzer Ast
                </button>
              )}
              {line?.preview && nodes.some((o) => o.parentId === selected.id) && (
                <button className="btn" onClick={() => line.preview!(selected.id)} title="Diesen Ast vorübergehend als Gliederung anzeigen">
                  <Icon name="outline" size={14} /> Als Gliederung
                </button>
              )}
            </section>
          )}

          {(selected.kind === 'card' || (onToGroup && selected.title.trim())) && (
            <section className={b.sec}>
              <h4>Personen</h4>
              {selected.kind === 'card' && (
                <select value={selected.owner ?? ''} onChange={(e) => void send({ type: 'update', id: selected.id, patch: { owner: e.target.value ? Number(e.target.value) : null } })} title="Wer schreibt dazu? In der Themen-Mindmap: wer sich im Unterast einer Gruppe einträgt, kommt in diese Gruppe">
                  <option value="">niemand zuständig</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
              {onToGroup && selected.title.trim() && selected.group == null && (
                <button className="btn" onClick={() => onToGroup(selected.title.trim(), selected.id)} title="Aus dieser Idee eine Gruppe machen">
                  <Icon name="users" size={14} /> Zur Gruppe machen
                </button>
              )}
            </section>
          )}

          <button className={`btn ${b.del}`} onClick={() => void remove(selected.id)} title="Löschen">
            <Icon name="close" size={14} /> Löschen
          </button>
        </aside>
      )}
      {editor && map.cards[editor] && <CardEditor card={map.cards[editor]} onClose={() => setEditor(null)} send={send} />}
      {dupDialog}
    </div>
  );
}
