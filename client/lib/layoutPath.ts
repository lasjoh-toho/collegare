/**
 * Pfade mit Bézier-Griffen (Wunsch Jo, 23. Dezember 2026: „richtige Werkzeuge mit Punkte setzen, entfernen,
 * Bézier-Griffe bearbeiten“). Ein Pfad besteht aus Knoten: Punkt p, Griff i (hinein) und o (hinaus). Liegt ein Griff
 * auf dem Punkt, ist dort eine Ecke. Im Rahmen gespeichert relativ zur Rahmengröße: pts, hin, hout (je x, y).
 */
import { STAR_PTS, type Frame } from './layout';

export type P = [number, number];
export type PNode = { p: P; i: P; o: P };

const same = (a: P, b: P) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
export const isCorner = (n: PNode) => same(n.i, n.p) && same(n.o, n.p);

/** Knoten eines Rahmens in mm auf der Seite (auch Rechteck, Ellipse, Dreieck, Stern, geglättete Pfade) */
export function nodesOf(f: Frame): PNode[] {
  const X = (u: number) => f.x + u * f.w;
  const Y = (v: number) => f.y + v * f.h;
  const corner = (p: P): PNode => ({ p, i: p, o: p });
  if (f.shape === 'path' && f.pts) {
    const pts: P[] = [];
    for (let k = 0; k + 1 < f.pts.length; k += 2) pts.push([X(f.pts[k]), Y(f.pts[k + 1])]);
    if (f.hin && f.hout && f.hin.length === f.pts.length && f.hout.length === f.pts.length)
      return pts.map((p, k) => ({ p, i: [X(f.hin![2 * k]), Y(f.hin![2 * k + 1])], o: [X(f.hout![2 * k]), Y(f.hout![2 * k + 1])] }));
    if (f.smooth && pts.length > 2) return catmull(pts, !!f.closed);
    return pts.map(corner);
  }
  if (f.shape === 'ellipse') {
    const k = 0.5523;
    const cx = f.x + f.w / 2, cy = f.y + f.h / 2, rx = f.w / 2, ry = f.h / 2;
    return [
      { p: [cx, cy - ry], i: [cx - k * rx, cy - ry], o: [cx + k * rx, cy - ry] },
      { p: [cx + rx, cy], i: [cx + rx, cy - k * ry], o: [cx + rx, cy + k * ry] },
      { p: [cx, cy + ry], i: [cx + k * rx, cy + ry], o: [cx - k * rx, cy + ry] },
      { p: [cx - rx, cy], i: [cx - rx, cy + k * ry], o: [cx - rx, cy - k * ry] },
    ];
  }
  if (f.shape === 'triangle') return [corner([X(0.5), Y(0)]), corner([X(1), Y(1)]), corner([X(0), Y(1)])];
  if (f.shape === 'star') return STAR_PTS.map(([u, v]) => corner([X(u), Y(v)]));
  return [corner([X(0), Y(0)]), corner([X(1), Y(0)]), corner([X(1), Y(1)]), corner([X(0), Y(1)])];
}

/** geglättete Punkte (wie bisher gezeichnet) als Bézier-Knoten */
function catmull(p: P[], closed: boolean): PNode[] {
  const n = p.length;
  return p.map((q, k) => {
    const prev = closed ? p[(k - 1 + n) % n] : p[Math.max(0, k - 1)];
    const next = closed ? p[(k + 1) % n] : p[Math.min(n - 1, k + 1)];
    const tx = (next[0] - prev[0]) / 6, ty = (next[1] - prev[1]) / 6;
    return { p: q, i: [q[0] - tx, q[1] - ty], o: [q[0] + tx, q[1] + ty] };
  });
}

/** Punkt auf einem Segment (kubisch) */
export function bez(a: PNode, b: PNode, t: number): P {
  const u = 1 - t;
  const c = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [c[0] * a.p[0] + c[1] * a.o[0] + c[2] * b.i[0] + c[3] * b.p[0], c[0] * a.p[1] + c[1] * a.o[1] + c[2] * b.i[1] + c[3] * b.p[1]];
}

/** Rahmenfelder aus Knoten: Rahmen umschließt die Kurve */
export function nodesToFrame(nodes: PNode[], closed: boolean): Partial<Frame> {
  const pts: P[] = [];
  const segs = closed ? nodes.length : nodes.length - 1;
  for (let s = 0; s < segs; s++) for (let k = 0; k <= 16; k++) pts.push(bez(nodes[s], nodes[(s + 1) % nodes.length], k / 16));
  if (!pts.length) nodes.forEach((n) => pts.push(n.p));
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  const w = Math.max(0.5, Math.max(...xs) - x), h = Math.max(0.5, Math.max(...ys) - y);
  const rel = (q: P) => [(q[0] - x) / w, (q[1] - y) / h];
  const r = (v: number) => Math.round(v * 1e5) / 1e5;
  const corners = nodes.every(isCorner);
  return {
    shape: 'path',
    x,
    y,
    w,
    h,
    closed: closed || undefined,
    smooth: undefined,
    rot: undefined,
    pts: nodes.flatMap((n) => rel(n.p).map(r)),
    hin: corners ? undefined : nodes.flatMap((n) => rel(n.i).map(r)),
    hout: corners ? undefined : nodes.flatMap((n) => rel(n.o).map(r)),
  };
}

/** SVG-Pfad aus Knoten */
export function nodesD(nodes: PNode[], closed: boolean): string {
  if (nodes.length < 2) return '';
  const f = (v: number) => Math.round(v * 1000) / 1000;
  let d = `M${f(nodes[0].p[0])} ${f(nodes[0].p[1])}`;
  const segs = closed ? nodes.length : nodes.length - 1;
  for (let s = 0; s < segs; s++) {
    const a = nodes[s], b = nodes[(s + 1) % nodes.length];
    if (isCorner(a) && isCorner(b)) d += ` L${f(b.p[0])} ${f(b.p[1])}`;
    else d += ` C${f(a.o[0])} ${f(a.o[1])} ${f(b.i[0])} ${f(b.i[1])} ${f(b.p[0])} ${f(b.p[1])}`;
  }
  return d + (closed ? ' Z' : '');
}

/** Bézier-Pfad eines Rahmens in Rahmenkoordinaten (mm ab der linken oberen Ecke), sonst null */
export function bezierD(f: Frame): string | null {
  if (!(f.shape === 'path' && f.pts && f.hin && f.hout)) return null;
  const g = { ...f, x: 0, y: 0 };
  return nodesD(nodesOf(g), !!f.closed) + holesD(g);
}

/** Löcher als Knoten in Seitenkoordinaten */
export function holesOf(f: Frame): PNode[][] {
  const X = (u: number) => f.x + u * f.w;
  const Y = (v: number) => f.y + v * f.h;
  return (f.holes ?? []).map((h) => {
    const n: PNode[] = [];
    for (let k = 0; k + 5 < h.length; k += 6) n.push({ p: [X(h[k]), Y(h[k + 1])], i: [X(h[k + 2]), Y(h[k + 3])], o: [X(h[k + 4]), Y(h[k + 5])] });
    return n;
  });
}
/** Löcher als weitere Teilpfade (gerade-ungerade gefüllt) */
export function holesD(f: Frame): string {
  return holesOf(f)
    .map((n) => ' ' + nodesD(n, true))
    .join('');
}
/** Löcher (Seitenkoordinaten) relativ zu einem Rahmen speichern */
export function holesRel(holes: PNode[][], f: Pick<Frame, 'x' | 'y' | 'w' | 'h'>): number[][] | undefined {
  if (!holes.length) return undefined;
  const r = (v: number) => Math.round(v * 1e5) / 1e5;
  const u = (q: P) => [r((q[0] - f.x) / f.w), r((q[1] - f.y) / f.h)];
  return holes.map((h) => h.flatMap((n) => [...u(n.p), ...u(n.i), ...u(n.o)]));
}

/** nächster Punkt auf dem Pfad: Segment, t, Abstand */
export function nearest(nodes: PNode[], closed: boolean, q: P): { seg: number; t: number; dist: number } {
  let best = { seg: -1, t: 0, dist: Infinity };
  const segs = closed ? nodes.length : nodes.length - 1;
  for (let s = 0; s < segs; s++) {
    const a = nodes[s], b = nodes[(s + 1) % nodes.length];
    for (let k = 0; k <= 40; k++) {
      const t = k / 40;
      const p = bez(a, b, t);
      const dd = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (dd < best.dist) best = { seg: s, t, dist: dd };
    }
  }
  return best;
}

/** Segment bei t teilen (de Casteljau): neuer Knoten, Form bleibt gleich */
export function splitAt(nodes: PNode[], seg: number, t: number): PNode[] {
  const out = nodes.map((n) => ({ p: [...n.p] as P, i: [...n.i] as P, o: [...n.o] as P }));
  const a = out[seg], b = out[(seg + 1) % out.length];
  const L = (u: P, v: P): P => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
  const p01 = L(a.p, a.o), p12 = L(a.o, b.i), p23 = L(b.i, b.p);
  const p012 = L(p01, p12), p123 = L(p12, p23);
  const m = L(p012, p123);
  a.o = p01;
  b.i = p23;
  out.splice(seg + 1, 0, { p: m, i: p012, o: p123 });
  return out;
}

/** Knoten zur Ecke oder zur weichen Kurve machen */
export function toggleNode(nodes: PNode[], k: number, closed: boolean): PNode[] {
  const out = nodes.map((n) => ({ ...n }));
  const n = out[k];
  if (!isCorner(n)) out[k] = { p: n.p, i: n.p, o: n.p };
  else {
    const len = out.length;
    const prev = closed ? out[(k - 1 + len) % len].p : out[Math.max(0, k - 1)].p;
    const next = closed ? out[(k + 1) % len].p : out[Math.min(len - 1, k + 1)].p;
    const tx = (next[0] - prev[0]) / 4, ty = (next[1] - prev[1]) / 4;
    out[k] = { p: n.p, i: [n.p[0] - tx, n.p[1] - ty], o: [n.p[0] + tx, n.p[1] + ty] };
  }
  return out;
}

/** Knoten so, wie der Rahmen auf der Seite erscheint: Spiegelung und Drehung eingerechnet */
export function worldNodes(f: Frame): PNode[] {
  const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
  const a = ((f.rot ?? 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const t = (q: P): P => {
    let dx = q[0] - cx, dy = q[1] - cy;
    if (f.flipX) dx = -dx;
    if (f.flipY) dy = -dy;
    return [cx + dx * c - dy * s, cy + dx * s + dy * c];
  };
  return nodesOf(f).map((n) => ({ p: t(n.p), i: t(n.i), o: t(n.o) }));
}

/** lässt sich der Rahmen als Pfad bearbeiten? (keine Zeichenstriche, keine Seitenzahl) */
export const editable = (f: Frame) => f.type === 'shape' && f.shape !== 'folio' && !f.brush;

// ---------- Mehrere Konturen (Wunsch Jo, 25. Dezember 2026: Punkte an Löchern, Verbinden, boolesche Operationen) ----------
/** Alle Konturen eines Rahmens in Seitenkoordinaten (ohne Drehung): 0 = Hauptkontur, danach Löcher und weitere Teile */
export function contoursOf(f: Frame): PNode[][] {
  return [nodesOf(f), ...holesOf(f)];
}
/** wie contoursOf, aber so, wie der Rahmen auf der Seite erscheint (Drehung und Spiegelung eingerechnet) */
export function worldContours(f: Frame): PNode[][] {
  const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
  const a = ((f.rot ?? 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const t = (q: P): P => {
    let dx = q[0] - cx, dy = q[1] - cy;
    if (f.flipX) dx = -dx;
    if (f.flipY) dy = -dy;
    return [cx + dx * c - dy * s, cy + dx * s + dy * c];
  };
  const tn = (n: PNode): PNode => ({ p: t(n.p), i: t(n.i), o: t(n.o) });
  return [worldNodes(f), ...holesOf(f).map((h) => h.map(tn))];
}
/** Rahmenfelder aus mehreren Konturen: der Rahmen umschließt alle; die erste Kontur ist der Pfad, die übrigen Löcher */
export function contoursToFrame(cs: PNode[][], closed: boolean): Partial<Frame> {
  const all = cs.filter((n) => n.length > 0);
  if (!all.length) return {};
  const boxes = all.map((n, k) => nodesToFrame(n, k === 0 ? closed : true));
  const x = Math.min(...boxes.map((b) => b.x!)), y = Math.min(...boxes.map((b) => b.y!));
  const w = Math.max(0.5, Math.max(...boxes.map((b) => b.x! + b.w!)) - x), h = Math.max(0.5, Math.max(...boxes.map((b) => b.y! + b.h!)) - y);
  const r = (v: number) => Math.round(v * 1e5) / 1e5;
  const rel = (q: P) => [r((q[0] - x) / w), r((q[1] - y) / h)];
  const main = all[0];
  const corners = main.every(isCorner);
  return {
    shape: 'path',
    x,
    y,
    w,
    h,
    closed: closed || undefined,
    smooth: undefined,
    rot: undefined,
    flipX: undefined,
    flipY: undefined,
    pts: main.flatMap((n) => rel(n.p)),
    hin: corners ? undefined : main.flatMap((n) => rel(n.i)),
    hout: corners ? undefined : main.flatMap((n) => rel(n.o)),
    holes: closed && all.length > 1 ? holesRel(all.slice(1), { x, y, w, h }) : undefined,
  };
}
/** Schlüssel eines Punkts im Punktmodus: Kontur und Nummer */
export const nodeKey = (c: number, k: number) => `${c}:${k}`;
export const parseKey = (s: string): [number, number] => s.split(':').map(Number) as [number, number];
