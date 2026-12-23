/**
 * Fläche füllen im Layout-Editor (Wunsch Jo, 23. Dezember 2026: „fläche füllen.“). Wie der Farbeimer in einem
 * Malprogramm, aber das Ergebnis bleibt Vektor: Striche und Konturen der Seite werden unsichtbar gerastert, vom
 * angeklickten Punkt aus wird die umschlossene Fläche gesucht, etwas unter die Striche erweitert (keine Lücken am
 * Rand) und als Form mit Löchern nachgezeichnet. Die neue Fläche liegt unter den Strichen.
 */
import { brushPath, paramsOf } from './brush';
import type { Frame } from './layout';
import { traceMask } from './layoutFx';
import type { PNode } from './layoutPath';

const PT = 25.4 / 72;

/** Rand der Fläche: was beim Füllen als Grenze zählt */
function drawFrame(g: CanvasRenderingContext2D, f: Frame) {
  g.save();
  g.translate(f.x + f.w / 2, f.y + f.h / 2);
  if (f.rot) g.rotate((f.rot * Math.PI) / 180);
  g.scale(f.flipX ? -1 : 1, f.flipY ? -1 : 1);
  g.translate(-f.w / 2, -f.h / 2);
  const sw = Math.max(0.15, (f.sw ?? 1) * PT);
  g.lineWidth = sw;
  g.lineCap = g.lineJoin = 'round';
  if (f.type === 'shape' && f.shape === 'path' && f.dots) {
    for (let k = 0; k + 2 < f.dots.length; k += 3) {
      g.beginPath();
      g.arc(f.dots[k] * f.w, f.dots[k + 1] * f.h, f.dots[k + 2], 0, Math.PI * 2);
      g.fill();
    }
  } else if (f.type === 'shape' && f.shape === 'path' && f.pts && f.brush) {
    const pts: [number, number][] = [];
    for (let k = 0; k + 1 < f.pts.length; k += 2) pts.push([f.pts[k] * f.w, f.pts[k + 1] * f.h]);
    g.fill(new Path2D(brushPath(paramsOf(f.brush, f.bp), f.sw ?? 1, pts, f.pr)));
  } else if (f.type === 'shape' && f.shape === 'path' && f.pts && f.stroke !== undefined) {
    g.beginPath();
    for (let k = 0; k + 1 < f.pts.length; k += 2) (k ? g.lineTo : g.moveTo).call(g, f.pts[k] * f.w, f.pts[k + 1] * f.h);
    if (f.closed) g.closePath();
    g.stroke();
  } else if (f.type === 'shape' && f.stroke !== undefined && (f.shape === 'rect' || !f.shape)) {
    g.strokeRect(0, 0, f.w, f.h);
  } else if (f.type === 'shape' && f.stroke !== undefined && f.shape === 'ellipse') {
    g.beginPath();
    g.ellipse(f.w / 2, f.h / 2, f.w / 2, f.h / 2, 0, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();
}

export type FillResult = { nodes: PNode[]; holes: PNode[][] } | 'open' | 'none';

/** umschlossene Fläche am Punkt p (mm) der Seite w × h; frames = sichtbare Rahmen der Seite */
/** gapMm: so große Lücken im Umriss gelten als geschlossen (der Editor nimmt etwa 8 Bildpunkte auf dem Bildschirm) */
export async function fillRegion(frames: Frame[], w: number, h: number, p: [number, number], gapMm = 1.5): Promise<FillResult> {
  const k = Math.min(6, 2400 / Math.max(w, h)); // Bildpunkte je mm
  const W = Math.ceil(w * k), H = Math.ceil(h * k);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.scale(k, k);
  g.fillStyle = g.strokeStyle = '#000';
  for (const f of frames) if (!f.hidden && f.type === 'shape') drawFrame(g, f);
  const src = g.getImageData(0, 0, W, H).data;
  const wall = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) wall[i] = src[i * 4 + 3] > 100 ? 1 : 0;
  // kleine Lücken im Umriss schließen: Ränder fürs Suchen etwas verdicken, danach wieder hineinwachsen
  const dilate = (m: Uint8Array, n: number, into?: Uint8Array) => {
    let cur = m;
    for (let s = 0; s < n; s++) {
      const nx = cur.slice();
      for (let i = 0; i < W * H; i++) {
        if (cur[i] || (into && !into[i])) continue;
        const x = i % W;
        if ((x > 0 && cur[i - 1]) || (x < W - 1 && cur[i + 1]) || (i >= W && cur[i - W]) || (i < W * (H - 1) && cur[i + W])) nx[i] = 1;
      }
      cur = nx;
    }
    return cur;
  };
  const gap = Math.max(1, Math.round((gapMm / 2) * k));
  const block = dilate(wall, gap);
  const sx = Math.floor(p[0] * k), sy = Math.floor(p[1] * k);
  if (sx < 0 || sy < 0 || sx >= W || sy >= H || wall[sy * W + sx]) return 'none';
  if (block[sy * W + sx]) block.set(wall); // dicht am Strich geklickt: ohne Verdicken suchen
  // Füllen (4 Nachbarn), mit Stapel statt Rekursion
  const fill = new Uint8Array(W * H);
  const stack = [sy * W + sx];
  fill[sy * W + sx] = 1;
  let touches = 0;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % W, y = (i - x) / W;
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) touches++;
    if (x > 0 && !fill[i - 1] && !block[i - 1]) (fill[i - 1] = 1), stack.push(i - 1);
    if (x < W - 1 && !fill[i + 1] && !block[i + 1]) (fill[i + 1] = 1), stack.push(i + 1);
    if (y > 0 && !fill[i - W] && !block[i - W]) (fill[i - W] = 1), stack.push(i - W);
    if (y < H - 1 && !fill[i + W] && !block[i + W]) (fill[i + W] = 1), stack.push(i + W);
  }
  // reicht die Fläche über einen großen Teil des Seitenrands, ist sie nicht geschlossen
  if (touches > (W + H) * 0.5) return 'open';
  // zurück bis an die Striche wachsen (nur durch freie Fläche), dann etwas unter die Striche (höchstens 0,6 mm)
  const free = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) free[i] = wall[i] ? 0 : 1;
  let cur = dilate(fill, gap, free);
  cur = dilate(cur, Math.max(1, Math.round(0.6 * k)), wall);
  const im = new ImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    const v = cur[i] ? 0 : 255;
    im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v;
    im.data[i * 4 + 3] = 255;
  }
  const shapes = await traceMask(im);
  if (!shapes.length) return 'none';
  // die größte Fläche (andere sind Krümel am Rand)
  const size = (n: PNode[]) => {
    const xs = n.map((q) => q.p[0]), ys = n.map((q) => q.p[1]);
    return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
  };
  const best = shapes.reduce((a, b) => (size(b.nodes) > size(a.nodes) ? b : a));
  const T = (q: [number, number]): [number, number] => [q[0] / k, q[1] / k];
  const TN = (n: PNode): PNode => ({ p: T(n.p), i: T(n.i), o: T(n.o) });
  return { nodes: best.nodes.map(TN), holes: best.holes.map((hh) => hh.map(TN)) };
}
