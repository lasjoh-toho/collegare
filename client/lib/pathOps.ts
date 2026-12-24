/**
 * Pfade verknüpfen (Wunsch Jo, 25. Dezember 2026: „kann ich Pfade verbinden und andere boole Operationen durchführen?“).
 *
 * Vereinigen, Abziehen, Schnittmenge, Aussparen und „Strich in Fläche“ rechnet paper.js (MIT) mit echten
 * Bézier-Kurven, „Strich in Fläche“ mit paperjs-offset (MIT); beide werden erst bei Bedarf geladen. Kombinieren,
 * Trennen, Verbinden, Schließen und Auftrennen sind eigene, kleine Rechnungen auf den Punkten.
 * Konturen sind Listen von Knoten (Punkt p, Griffe i und o) in mm auf der Seite; mehrere Konturen werden gerade-ungerade
 * gefüllt (erste = Hauptkontur, weitere = Löcher oder weitere Teile).
 */
import type { P, PNode } from './layoutPath';
import { bez, isCorner } from './layoutPath';

type Paper = typeof import('paper');
let scopeP: Promise<paper.PaperScope> | null = null;
async function scope(): Promise<paper.PaperScope> {
  return (scopeP ??= (async () => {
    const mod = (await import('paper')) as unknown as { default?: Paper } & Paper;
    const paper = (mod.default ?? mod) as unknown as paper.PaperScope;
    const s = new paper.PaperScope();
    s.setup(new s.Size(10, 10));
    return s;
  })());
}

function toItem(s: paper.PaperScope, cs: PNode[][], closed: boolean): paper.PathItem {
  const paths = cs
    .filter((n) => n.length > 1)
    .map(
      (n, k) =>
        new s.Path({
          segments: n.map((q) => new s.Segment(new s.Point(q.p[0], q.p[1]), new s.Point(q.i[0] - q.p[0], q.i[1] - q.p[1]), new s.Point(q.o[0] - q.p[0], q.o[1] - q.p[1]))),
          closed: k === 0 ? closed : true,
          insert: false,
        }),
    );
  if (paths.length === 1) {
    paths[0].fillRule = 'evenodd';
    return paths[0];
  }
  const c = new s.CompoundPath({ children: paths, insert: false });
  c.fillRule = 'evenodd';
  return c;
}

const areaOf = (n: PNode[]) => {
  const xs = n.map((q) => q.p[0]), ys = n.map((q) => q.p[1]);
  return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
};

function fromItem(item: paper.Item | null): PNode[][] {
  if (!item) return [];
  const paths: paper.Path[] = item.className === 'CompoundPath' ? ((item as paper.CompoundPath).children as paper.Path[]) : [item as paper.Path];
  const out = paths
    .filter((p) => p.segments && p.segments.length > 1)
    .map((p) =>
      p.segments.map((sg) => {
        const q: P = [sg.point.x, sg.point.y];
        return { p: q, i: [q[0] + sg.handleIn.x, q[1] + sg.handleIn.y] as P, o: [q[0] + sg.handleOut.x, q[1] + sg.handleOut.y] as P };
      }),
    )
    .filter((n) => n.length > 1);
  out.sort((a, b) => areaOf(b) - areaOf(a));
  return out;
}

export type BoolOp = 'union' | 'subtract' | 'intersect' | 'exclude';
/** Boolesche Verknüpfung; `shapes` in Stapelreihenfolge (unten zuerst). Abziehen: die unterste minus alle anderen */
export async function boolean(op: BoolOp, shapes: PNode[][][]): Promise<PNode[][]> {
  const s = await scope();
  const items = shapes.map((cs) => toItem(s, cs, true));
  let acc = items[0];
  for (const it of items.slice(1)) {
    const opts = { insert: false } as unknown as { insert: boolean };
    acc = op === 'union' ? acc.unite(it, opts) : op === 'subtract' ? acc.subtract(it, opts) : op === 'intersect' ? acc.intersect(it, opts) : acc.exclude(it, opts);
  }
  return fromItem(acc);
}

/** Kontur eines Strichs als Fläche (Breite in mm); runde Enden und Ecken, wie gezeichnet */
export async function strokeToFill(cs: PNode[][], closed: boolean, width: number, round: boolean): Promise<PNode[][]> {
  const s = await scope();
  const { PaperOffset } = await import('paperjs-offset');
  const parts: paper.PathItem[] = [];
  cs.forEach((n, k) => {
    const it = toItem(s, [n], k === 0 ? closed : true) as paper.Path;
    parts.push(PaperOffset.offsetStroke(it, width / 2, { cap: round ? 'round' : 'butt', join: round ? 'round' : 'miter', insert: false }) as unknown as paper.PathItem);
  });
  let acc = parts[0];
  for (const p of parts.slice(1)) acc = acc.unite(p, { insert: false } as unknown as { insert: boolean });
  return fromItem(acc);
}

// ---------- ohne paper.js ----------
function flat(n: PNode[]): P[] {
  const pts: P[] = [];
  for (let s = 0; s < n.length; s++) for (let k = 0; k < 8; k++) pts.push(bez(n[s], n[(s + 1) % n.length], k / 8));
  return pts;
}
function inside(q: P, poly: P[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a[1] > q[1] !== b[1] > q[1] && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
/**
 * Trennen: jede eigenständige Fläche wird eine eigene Form; Löcher bleiben bei der Fläche, in der sie liegen
 * (so bleibt ein „o“ ein „o“). Ergebnis: je Form die Konturen.
 */
export function breakApart(cs: PNode[][]): PNode[][][] {
  const polys = cs.map(flat);
  const parent = cs.map((_, i) => {
    let best = -1, bestA = Infinity;
    cs.forEach((_, j) => {
      if (i === j) return;
      if (inside(cs[i][0].p, polys[j]) && areaOf(cs[j]) < bestA && areaOf(cs[j]) > areaOf(cs[i])) {
        best = j;
        bestA = areaOf(cs[j]);
      }
    });
    return best;
  });
  const depth = (i: number): number => (parent[i] < 0 ? 0 : 1 + depth(parent[i]));
  const out: PNode[][][] = [];
  const idx = new Map<number, number>();
  cs.forEach((n, i) => {
    if (depth(i) % 2 === 0) {
      idx.set(i, out.length);
      out.push([n]);
    }
  });
  cs.forEach((n, i) => {
    if (depth(i) % 2 === 1) out[idx.get(parent[i])!]?.push(n);
  });
  return out;
}

const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const rev = (n: PNode[]): PNode[] => n.slice().reverse().map((q) => ({ p: q.p, i: q.o, o: q.i }));

/**
 * Offene Pfade verbinden: der Reihe nach immer das nächstgelegene Ende anhängen (Pfade werden dafür umgedreht).
 * Fallen zwei Enden zusammen (unter `snap` mm), werden sie ein Punkt; schließt sich die Kette, wird der Pfad geschlossen.
 */
export function joinOpen(paths: PNode[][], snap = 0.6): { nodes: PNode[]; closed: boolean } {
  const rest = paths.map((n) => n.slice());
  let chain = rest.shift()!;
  while (rest.length) {
    const end = chain[chain.length - 1].p, start = chain[0].p;
    let best = { i: 0, d: Infinity, atEnd: true, flip: false };
    rest.forEach((n, i) => {
      const a = n[0].p, b = n[n.length - 1].p;
      const c = [
        { d: dist(end, a), atEnd: true, flip: false },
        { d: dist(end, b), atEnd: true, flip: true },
        { d: dist(start, b), atEnd: false, flip: false },
        { d: dist(start, a), atEnd: false, flip: true },
      ];
      for (const x of c) if (x.d < best.d) best = { i, ...x };
    });
    let n = rest.splice(best.i, 1)[0];
    if (best.flip) n = rev(n);
    if (best.atEnd) {
      if (best.d < snap) {
        chain[chain.length - 1] = { ...chain[chain.length - 1], o: n[0].o };
        n = n.slice(1);
      }
      chain = [...chain, ...n];
    } else {
      if (best.d < snap) {
        chain[0] = { ...chain[0], i: n[n.length - 1].i };
        n = n.slice(0, -1);
      }
      chain = [...n, ...chain];
    }
  }
  if (chain.length > 2 && dist(chain[0].p, chain[chain.length - 1].p) < snap) {
    const last = chain.pop()!;
    chain[0] = { ...chain[0], i: last.i };
    return { nodes: chain, closed: true };
  }
  return { nodes: chain, closed: false };
}

/** Geschlossenen Pfad an Punkt k öffnen: k wird Anfang und (doppelt) Ende */
export function openAt(n: PNode[], k: number): PNode[] {
  const r = [...n.slice(k), ...n.slice(0, k)];
  const a = r[0];
  return [{ ...a, i: a.p }, ...r.slice(1), { ...a, o: a.p }];
}
/** Offenen Pfad an Punkt k in zwei Teile trennen (der Punkt gehört zu beiden) */
export function splitOpenAt(n: PNode[], k: number): [PNode[], PNode[]] {
  const a = n[k];
  return [
    [...n.slice(0, k), { ...a, o: a.p }],
    [{ ...a, i: a.p }, ...n.slice(k + 1)],
  ];
}

/**
 * Gewählte Punkte als neue Pfade: zusammenhängende Folgen gewählter Punkte einer Kontur samt den Linien dazwischen.
 * Ist eine ganze Kontur gewählt, bleibt sie geschlossen.
 */
export function extractRuns(cs: PNode[][], closedMain: boolean, sel: Set<string>): { nodes: PNode[]; closed: boolean }[] {
  const out: { nodes: PNode[]; closed: boolean }[] = [];
  cs.forEach((n, ci) => {
    const closed = ci === 0 ? closedMain : true;
    const on = n.map((_, k) => sel.has(`${ci}:${k}`));
    if (!on.some(Boolean)) return;
    if (on.every(Boolean)) return void out.push({ nodes: n.map((q) => ({ ...q })), closed });
    // Folgen sammeln; bei geschlossenen Konturen über das Ende hinweg
    const start = closed ? on.findIndex((v, k) => v && !on[(k - 1 + n.length) % n.length]) : 0;
    let run: PNode[] = [];
    for (let j = 0; j < n.length; j++) {
      const k = (start + j) % n.length;
      if (on[k]) run.push({ ...n[k] });
      else if (run.length) (out.push({ nodes: run, closed: false }), (run = []));
    }
    if (run.length) out.push({ nodes: run, closed: false });
  });
  // einzelne Punkte ergeben keinen Pfad
  return out
    .filter((r) => r.nodes.length > 1)
    .map((r) => (r.closed ? r : { ...r, nodes: r.nodes.map((q, k, a) => (k === 0 ? { ...q, i: q.p } : k === a.length - 1 ? { ...q, o: q.p } : q)) }));
}

export const allCorners = (n: PNode[]) => n.every(isCorner);
