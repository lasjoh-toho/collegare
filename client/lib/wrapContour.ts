/**
 * Umfluss nach Kontur (Wunsch Jo, 25. Dezember 2026: „beziehe ich mich da auf die äußere Form oder kann ich
 * beispielsweise auch auf Dunkelheit/Helligkeit oder Alpha in einem Bild reagieren?“).
 *
 * Ein Umfluss-Rahmen kann statt seines Rechtecks seinen Umriss ausweichen lassen:
 * - „Form“: Umriss einer Form (Bézier-Pfad samt Drehung),
 * - „Transparenz“: das freigestellte Motiv eines Bildes (Alpha),
 * - „Helligkeit“: dunkle (oder helle) Bildteile ab einem Schwellwert.
 * Für Bilder wird der Umriss einmal beim Einstellen berechnet und als Zeilen gespeichert (Frame.wrapRows: je Zeile
 * links und rechts 0–1, -1 = leer), so bleibt das Setzen des Textes schnell und ohne Bild-Laden.
 * „Kontur bearbeiten“ macht daraus eine eigene, unsichtbare Form (Frame.guide), die man mit „Punkte bearbeiten“ nachzieht.
 */
import type { Frame } from './layout';
import { bez, worldContours, type P, type PNode } from './layoutPath';
import { applyFx, fxActive } from './layoutFx';

type Rect = { x: number; y: number; w: number; h: number };
export type WrapBy = 'frame' | 'shape' | 'alpha' | 'luma';

/** Zeilenhöhe der Umriss-Streifen in mm (fein genug für Schrift, grob genug für wenige Floats) */
const STEP = 1.2;

function flatten(n: PNode[], closed: boolean): P[] {
  const pts: P[] = [];
  const m = closed ? n.length : n.length - 1;
  for (let s = 0; s < m; s++) for (let k = 0; k < 10; k++) pts.push(bez(n[s], n[(s + 1) % n.length], k / 10));
  if (!closed) pts.push(n[n.length - 1].p);
  return pts;
}

/** waagrechte Ausdehnung von Polygonen je Zeile (Seiten-mm): [links, rechts] oder null */
function polySpans(polys: P[][], y0: number, rows: number, step: number): ([number, number] | null)[] {
  const out: ([number, number] | null)[] = [];
  for (let r = 0; r < rows; r++) {
    const ya = y0 + r * step, yb = ya + step;
    let l = Infinity, rr = -Infinity;
    for (const poly of polys) {
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        // Kante im Streifen: Endpunkte darin und Schnitt mit Ober- und Unterkante
        for (const q of [a, b]) if (q[1] >= ya && q[1] <= yb) ((l = Math.min(l, q[0])), (rr = Math.max(rr, q[0])));
        for (const y of [ya, yb]) {
          if ((a[1] - y) * (b[1] - y) < 0) {
            const x = a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
            l = Math.min(l, x);
            rr = Math.max(rr, x);
          }
        }
      }
    }
    out.push(l <= rr ? [l, rr] : null);
  }
  return out;
}

/** Streifen um Abstand g vergrößern (auch nach oben und unten) und als Rechtecke ausgeben */
function dilate(spans: ([number, number] | null)[], y0: number, step: number, g: number): Rect[] {
  const k = Math.ceil(g / step);
  const out: Rect[] = [];
  for (let r = -k; r < spans.length + k; r++) {
    let l = Infinity, rr = -Infinity;
    for (let j = Math.max(0, r - k); j <= Math.min(spans.length - 1, r + k); j++) {
      const s = spans[j];
      if (s) ((l = Math.min(l, s[0])), (rr = Math.max(rr, s[1])));
    }
    if (l > rr) continue;
    const y = y0 + r * step;
    const last = out[out.length - 1];
    // gleiche Breite wie darüber: zusammenlegen (weniger Floats)
    if (last && Math.abs(last.y + last.h - y) < 1e-6 && Math.abs(last.x - (l - g)) < 0.05 && Math.abs(last.x + last.w - (rr + g)) < 0.05) last.h += step;
    else out.push({ x: l - g, y, w: rr - l + 2 * g, h: step });
  }
  return out;
}

/** Streifen, denen der Text ausweicht; null = Rahmen-Rechteck wie bisher */
export function wrapStrips(f: Frame, g: number): Rect[] | null {
  const by = f.wrapBy ?? 'frame';
  if (by === 'frame') return null;
  if (by === 'shape') {
    if (f.type !== 'shape' || f.brush) return null;
    const cs = worldContours(f);
    const polys = cs.map((n, k) => flatten(n, k === 0 ? f.shape !== 'path' || !!f.closed : true));
    const ys = polys.flat().map((q) => q[1]);
    if (!ys.length) return null;
    const y0 = Math.min(...ys), y1 = Math.max(...ys);
    const rows = Math.max(1, Math.ceil((y1 - y0) / STEP));
    // offene Linien: halbe Strichstärke mit ausweichen
    const half = f.shape === 'path' && !f.closed ? ((f.sw ?? 1) * 0.3528) / 2 : 0;
    return dilate(polySpans(polys, y0, rows, STEP), y0, STEP, g + half);
  }
  // Bilder: gespeicherte Zeilen
  const rows = f.wrapRows;
  if (!rows || rows.length < 2 || f.rot) return null;
  const n = rows.length / 2;
  const step = f.h / n;
  const spans: ([number, number] | null)[] = [];
  for (let r = 0; r < n; r++) {
    const l = rows[2 * r], rr = rows[2 * r + 1];
    spans.push(l < 0 ? null : [f.x + l * f.w, f.x + rr * f.w]);
  }
  return dilate(spans, f.y, step, g);
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('Bild lässt sich nicht lesen'));
    im.src = src;
  });
}

/**
 * Umriss eines Bildes so, wie es im Rahmen erscheint (Zuschnitt, Zoom, Ausschnitt, Spiegeln, Filter), als Zeilen.
 * by 'alpha': undurchsichtige Teile; 'luma': dunkle Teile (dark) oder helle, Schwellwert t in Prozent der Helligkeit.
 */
export async function imageRows(f: Frame, by: 'alpha' | 'luma', t: number, dark: boolean): Promise<number[]> {
  const src = f.src;
  if (!src) return [];
  const url = fxActive(f.fx) ? await applyFx(src, f.fx!).catch(() => src) : src;
  const im = await loadImg(url);
  const n = Math.max(8, Math.min(240, Math.round(f.h / STEP)));
  // Seitenverhältnis wie der Rahmen; schmale Bilder feiner abtasten (k Pixel je Zeile)
  const W0 = Math.max(1, Math.min(400, Math.round((n * f.w) / f.h)));
  const k = Math.max(1, Math.min(8, Math.ceil(60 / W0)));
  const W = W0 * k;
  const H = n * k;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d', { willReadFrequently: true })!;
  const iw = im.naturalWidth, ih = im.naturalHeight;
  const s = (f.fit ?? 'cover') === 'cover' ? Math.max(W / iw, H / ih) : Math.min(W / iw, H / ih);
  const z = (f.zoom ?? 100) / 100;
  const px = (f.px ?? 50) / 100, py = (f.py ?? 50) / 100;
  const dw = iw * s, dh = ih * s;
  const dx = (W - dw) * px, dy = (H - dh) * py;
  const ox = W * px, oy = H * py;
  c.save();
  if (f.flipX || f.flipY) {
    c.translate(f.flipX ? W : 0, f.flipY ? H : 0);
    c.scale(f.flipX ? -1 : 1, f.flipY ? -1 : 1);
  }
  c.drawImage(im, ox + (dx - ox) * z, oy + (dy - oy) * z, dw * z, dh * z);
  c.restore();
  const data = c.getImageData(0, 0, W, H).data;
  const thr = (t / 100) * 255;
  const on = (i: number) => {
    const a = data[i + 3];
    if (a < 40) return false;
    if (by === 'alpha') return true;
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    return dark ? lum < thr : lum > thr;
  };
  const rows: number[] = [];
  for (let row = 0; row < n; row++) {
    let l = W, r = -1;
    for (let y = row * k; y < (row + 1) * k; y++) {
      // kleine Krümel (unter 2 Pixel breit) zählen nicht
      for (let x = 0; x < W - 1; x++) if (on((y * W + x) * 4) && on((y * W + x + 1) * 4)) { l = Math.min(l, x); break; }
      for (let x = W - 1; x > 0; x--) if (on((y * W + x) * 4) && on((y * W + x - 1) * 4)) { r = Math.max(r, x + 1); break; }
    }
    if (r <= l) rows.push(-1, -1);
    else rows.push(Math.round((l / W) * 1000) / 1000, Math.round((r / W) * 1000) / 1000);
  }
  return rows;
}

/** gespeicherte Zeilen eines Bildes als Umriss-Polygone (Seiten-mm), je zusammenhängendem Stück eines; vereinfacht */
export function rowsToPolys(f: Frame): P[][] {
  const rows = f.wrapRows ?? [];
  const n = rows.length / 2;
  if (!n) return [];
  const step = f.h / n;
  const out: P[][] = [];
  let left: P[] = [], right: P[] = [];
  const flush = () => {
    if (left.length > 1) out.push(simplify([...left, ...right.reverse()], Math.max(0.3, step * 0.6)));
    left = [];
    right = [];
  };
  for (let r = 0; r < n; r++) {
    const l = rows[2 * r], rr = rows[2 * r + 1];
    if (l < 0) {
      flush();
      continue;
    }
    const x0 = f.x + l * f.w, x1 = f.x + rr * f.w;
    left.push([x0, f.y + r * step], [x0, f.y + (r + 1) * step]);
    right.push([x1, f.y + r * step], [x1, f.y + (r + 1) * step]);
  }
  flush();
  return out.filter((p) => p.length >= 3);
}

/** Ramer-Douglas-Peucker für geschlossene Polygone */
function simplify(pts: P[], tol: number): P[] {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let best = -1, bd = tol;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / len;
      if (d > bd) ((bd = d), (best = i));
    }
    if (best > 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}
