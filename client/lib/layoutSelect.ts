/**
 * Auswahlwerkzeug des Layout-Editors (Wunsch Jo, 27. Dezember 2026: „Ich brauch noch eine Auswahltool, das in einem
 * einzelnen bild oder durch verschiedene Layer funktioniert … mit den üblichen funktionen Pfad rechteck elyse,
 * zauberstab farbe.“). Jede Auswahl ist eine Menge geschlossener Ringe in mm auf der Seite, gefüllt nach der
 * Gerade-ungerade-Regel (Löcher sind eigene Ringe). Rechteck, Ellipse, Lasso und Pfad bleiben exakt; Zauberstab und
 * Farbbereich tasten die Seite als Bild ab und zeichnen die gefundenen Bildpunkte als Ringe nach. Hinzufügen, Abziehen
 * und Schnittmenge rechnen über eine Maske in Bildpunkten.
 */
import type { Frame, LayoutDoc } from './layout';
import { bez, type PNode } from './layoutPath';

export type Pt = [number, number];
export type Ring = Pt[];
export type SelMode = 'rect' | 'ellipse' | 'lasso' | 'path' | 'wand' | 'color';
/** worauf die Auswahl wirkt: nur das Element unter dem Startpunkt, die aktive Ebene oder alle Ebenen */
export type SelScope = 'frame' | 'layer' | 'all';
export type SelOp = 'new' | 'add' | 'sub' | 'and';

export const SEL_MODES: { k: SelMode; label: string; hint: string }[] = [
  { k: 'rect', label: 'Rechteck', hint: 'Rechteck aufziehen; mit Umschalt quadratisch' },
  { k: 'ellipse', label: 'Ellipse', hint: 'Ellipse aufziehen; mit Umschalt ein Kreis' },
  { k: 'lasso', label: 'Lasso', hint: 'Frei um den Teil herumfahren' },
  { k: 'path', label: 'Pfad', hint: 'Punkte setzen: Klick für eine Ecke, Ziehen für eine Kurve; Klick auf den ersten Punkt oder Eingabe schließt' },
  { k: 'wand', label: 'Zauberstab', hint: 'Klick wählt die zusammenhängende Fläche ähnlicher Farbe' },
  { k: 'color', label: 'Farbbereich', hint: 'Klick wählt überall die ähnliche Farbe, auch in getrennten Flächen' },
];

/** Pfad (SVG) aus Ringen, für Anzeige und Masken */
export function ringsD(rings: Ring[], r = (v: number) => Math.round(v * 100) / 100): string {
  return rings.filter((q) => q.length > 2).map((q) => 'M' + q.map((p) => `${r(p[0])},${r(p[1])}`).join('L') + 'Z').join('');
}

export function rectRing(a: Pt, b: Pt): Ring {
  return [a, [b[0], a[1]], b, [a[0], b[1]]];
}

export function ellipseRing(a: Pt, b: Pt, n = 72): Ring {
  const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, rx = Math.abs(b[0] - a[0]) / 2, ry = Math.abs(b[1] - a[1]) / 2;
  return Array.from({ length: n }, (_, k) => [cx + rx * Math.cos((2 * Math.PI * k) / n), cy + ry * Math.sin((2 * Math.PI * k) / n)] as Pt);
}

/** Bézier-Knoten als Polygon */
export function flattenNodes(nodes: PNode[]): Ring {
  const out: Ring = [];
  for (let k = 0; k < nodes.length; k++) {
    const a = nodes[k], b = nodes[(k + 1) % nodes.length];
    const straight = a.o[0] === a.p[0] && a.o[1] === a.p[1] && b.i[0] === b.p[0] && b.i[1] === b.p[1];
    const n = straight ? 1 : 16;
    for (let t = 0; t < n; t++) out.push(bez(a, b, t / n));
  }
  return out;
}

export function ringsBox(rings: Ring[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rings) for (const [x, y] of r) (x0 = Math.min(x0, x)), (y0 = Math.min(y0, y)), (x1 = Math.max(x1, x)), (y1 = Math.max(y1, y));
  return { x0, y0, x1, y1 };
}

/** Bildpunkte je mm für Masken der Seite: fein genug, aber nicht mehr als etwa 2400 Punkte an der langen Seite */
export const maskScale = (w: number, h: number) => Math.min(8, 2400 / Math.max(w, h));

/** Ringe in eine Maske zeichnen (1 = gewählt) */
function ringMask(rings: Ring[], W: number, H: number, k: number): Uint8Array {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.scale(k, k);
  g.fillStyle = '#000';
  g.fill(new Path2D(ringsD(rings, (v) => v)), 'evenodd');
  const px = g.getImageData(0, 0, W, H).data;
  const m = new Uint8Array(W * H);
  for (let i = 0; i < m.length; i++) m[i] = px[i * 4 + 3] >= 128 ? 1 : 0;
  return m;
}

/** zwei Auswahlen verknüpfen */
export function combine(a: Ring[], b: Ring[], op: SelOp, w: number, h: number): Ring[] {
  if (op === 'new') return b;
  if (!a.length) return op === 'add' ? b : [];
  const k = maskScale(w, h);
  const W = Math.ceil(w * k), H = Math.ceil(h * k);
  const ma = ringMask(a, W, H, k), mb = ringMask(b, W, H, k);
  for (let i = 0; i < ma.length; i++) ma[i] = op === 'add' ? ma[i] | mb[i] : op === 'sub' ? ma[i] & (mb[i] ^ 1) : ma[i] & mb[i];
  return traceRings(ma, W, H, k);
}

/**
 * Umriss einer Maske als Ringe (in mm): jede Kante zwischen gewähltem und freiem Bildpunkt wird genau einmal benutzt,
 * deshalb ergibt jede Verkettung nach der Gerade-ungerade-Regel wieder dieselbe Fläche. Danach vereinfacht
 * (Douglas-Peucker), winzige Inseln fallen weg.
 */
export function traceRings(m: Uint8Array, W: number, H: number, k: number, ox = 0, oy = 0, minPx = 4): Ring[] {
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < W && y < H ? m[y * W + x] : 0);
  // Kanten von Gitterpunkt zu Gitterpunkt (W+1)×(H+1), gerichtet: gewählter Punkt liegt rechts
  const next = new Map<number, number[]>();
  const id = (x: number, y: number) => y * (W + 1) + x;
  const add = (a: number, b: number) => {
    const l = next.get(a);
    if (l) l.push(b);
    else next.set(a, [b]);
  };
  for (let y = 0; y <= H; y++)
    for (let x = 0; x <= W; x++) {
      const p = at(x, y), up = at(x, y - 1), left = at(x - 1, y);
      // waagerechte Kante oberhalb von (x, y)
      if (x < W && p !== up) p ? add(id(x, y), id(x + 1, y)) : add(id(x + 1, y), id(x, y));
      // senkrechte Kante links von (x, y)
      if (y < H && p !== left) p ? add(id(x, y + 1), id(x, y)) : add(id(x, y), id(x, y + 1));
    }
  const rings: Ring[] = [];
  for (const [start, list] of next) {
    while (list.length) {
      const pts: Pt[] = [];
      let a = start;
      let guard = 0;
      do {
        pts.push([a % (W + 1), Math.floor(a / (W + 1))]);
        const l = next.get(a)!;
        const b = l.pop()!;
        a = b;
        if (++guard > 4e6) break;
      } while (a !== start && next.get(a)?.length);
      if (pts.length < 4) continue;
      let area = 0;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length];
        area += p[0] * q[1] - q[0] * p[1];
      }
      if (Math.abs(area / 2) < minPx) continue;
      const s = simplify(pts, 0.7);
      if (s.length >= 3) rings.push(s.map(([x, y]) => [ox + x / k, oy + y / k] as Pt));
    }
  }
  return rings;
}

/** Douglas-Peucker für geschlossene Linien */
function simplify(p: Pt[], eps: number): Pt[] {
  if (p.length < 8) return p;
  // am weitesten entfernten Punkt vom Anfang teilen, damit der Ring zwei offene Hälften hat
  let far = 0, fd = -1;
  for (let i = 1; i < p.length; i++) {
    const d = (p[i][0] - p[0][0]) ** 2 + (p[i][1] - p[0][1]) ** 2;
    if (d > fd) (fd = d), (far = i);
  }
  const half = (a: Pt[]) => dp(a, eps);
  const A = half(p.slice(0, far + 1)), B = half([...p.slice(far), p[0]]);
  return [...A.slice(0, -1), ...B.slice(0, -1)];
}
function dp(p: Pt[], eps: number): Pt[] {
  if (p.length < 3) return p;
  const a = p[0], b = p[p.length - 1];
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
  let idx = 0, md = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const d = Math.abs(dy * p[i][0] - dx * p[i][1] + b[0] * a[1] - b[1] * a[0]) / len;
    if (d > md) (md = d), (idx = i);
  }
  if (md <= eps) return [a, b];
  return [...dp(p.slice(0, idx + 1), eps).slice(0, -1), ...dp(p.slice(idx), eps)];
}

// ---------------------------------------------------------------------------------------------------------------
// Seite als Bild abtasten (für Zauberstab und Farbbereich)

const imgCache = new Map<string, Promise<HTMLImageElement>>();
export function loadImg(src: string): Promise<HTMLImageElement> {
  let p = imgCache.get(src);
  if (!p) {
    p = new Promise((res, rej) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = src;
    });
    imgCache.set(src, p);
    if (imgCache.size > 24) imgCache.delete(imgCache.keys().next().value!);
  }
  return p;
}

/**
 * Lage eines Bildes im Rahmen (mm, relativ zur linken oberen Ecke des Rahmens, ohne Drehung): wie object-fit,
 * object-position und scale() im Editor. nw, nh = Bildpunkte des Bildes.
 */
export function imageRect(f: Frame, nw: number, nh: number): { x: number; y: number; w: number; h: number } {
  const s = (f.fit === 'contain' ? Math.min : Math.max)(f.w / nw, f.h / nh);
  const dw = nw * s, dh = nh * s;
  const px = (f.px ?? 50) / 100, py = (f.py ?? 50) / 100;
  const x = (f.w - dw) * px, y = (f.h - dh) * py;
  const z = (f.zoom ?? 100) / 100;
  const ox = f.w * px, oy = f.h * py;
  return { x: ox + (x - ox) * z, y: oy + (y - oy) * z, w: dw * z, h: dh * z };
}

/** Punkt der Seite (mm) in Rahmenkoordinaten (mm, ungedreht, ungespiegelt) */
export function toFrame(f: Frame, p: Pt): Pt {
  let u = p[0] - (f.x + f.w / 2), v = p[1] - (f.y + f.h / 2);
  if (f.rot) {
    const a = (-f.rot * Math.PI) / 180;
    [u, v] = [u * Math.cos(a) - v * Math.sin(a), u * Math.sin(a) + v * Math.cos(a)];
  }
  if (f.flipX) u = -u;
  if (f.flipY) v = -v;
  return [u + f.w / 2, v + f.h / 2];
}

/** Rahmen in einer Zeichenfläche (mm-Maßstab gesetzt) an seinen Platz bringen */
function place(g: CanvasRenderingContext2D, f: Frame) {
  g.translate(f.x + f.w / 2, f.y + f.h / 2);
  if (f.rot) g.rotate((f.rot * Math.PI) / 180);
  g.scale(f.flipX ? -1 : 1, f.flipY ? -1 : 1);
  g.translate(-f.w / 2, -f.h / 2);
}

/**
 * Rahmen so zeichnen, wie sie auf der Seite stehen: Bilder (mit Filter, wenn shown() eine Adresse liefert), Formen,
 * Striche und Diagramme über ihr SVG im Editor. Text bleibt weg. Ergebnis: Zeichenfläche k Bildpunkte je mm.
 */
export async function rasterPage(d: Pick<LayoutDoc, 'w' | 'h'>, frames: Frame[], pageEl: HTMLElement | null, shown: (f: Frame) => Promise<string> | string, paper?: string): Promise<{ c: HTMLCanvasElement; k: number }> {
  const k = maskScale(d.w, d.h);
  const c = document.createElement('canvas');
  c.width = Math.ceil(d.w * k);
  c.height = Math.ceil(d.h * k);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.scale(k, k);
  if (paper) {
    g.fillStyle = paper;
    g.fillRect(0, 0, d.w, d.h);
  }
  for (const f of frames) {
    if (f.hidden || f.guide || f.type === 'text') continue;
    g.save();
    g.globalAlpha = f.opacity ?? 1;
    place(g, f);
    g.beginPath();
    g.rect(0, 0, f.w, f.h);
    try {
      if (f.type === 'image' && f.src) {
        g.clip();
        const im = await loadImg(await shown(f));
        const r = imageRect(f, im.naturalWidth, im.naturalHeight);
        g.drawImage(im, r.x, r.y, r.w, r.h);
      } else {
        const el = pageEl?.querySelector(`.ly-frame[data-fid="${CSS.escape(f.id)}"] svg`) as SVGSVGElement | null;
        if (el) {
          const cl = el.cloneNode(true) as SVGSVGElement;
          cl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
          cl.setAttribute('width', String(Math.max(1, Math.round(f.w * k))));
          cl.setAttribute('height', String(Math.max(1, Math.round(f.h * k))));
          cl.removeAttribute('style');
          const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(cl)], { type: 'image/svg+xml' }));
          try {
            const im = await new Promise<HTMLImageElement>((res, rej) => {
              const x = new Image();
              x.onload = () => res(x);
              x.onerror = rej;
              x.src = url;
            });
            // Striche reichen über den Rahmen hinaus (overflow visible): etwas Rand mitnehmen geht hier nicht, das SVG
            // hat die Rahmengröße als Ansicht
            g.drawImage(im, 0, 0, f.w, f.h);
          } finally {
            URL.revokeObjectURL(url);
          }
        }
      }
    } catch {
      // Bild nicht ladbar: Rahmen bleibt leer
    }
    g.restore();
  }
  return { c, k };
}

/**
 * Zauberstab (zusammenhängend) oder Farbbereich (überall): Bildpunkte, deren Farbe höchstens tol (0–255 je Kanal)
 * von der Farbe am Punkt p abweicht. limit: nur innerhalb dieser Ringe suchen (das Element bei „Dieses Element“).
 */
export function pickColor(c: HTMLCanvasElement, k: number, p: Pt, tol: number, contiguous: boolean, limit?: Ring[]): Ring[] {
  const W = c.width, H = c.height;
  const px = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H).data;
  const allow = limit ? ringMask(limit, W, H, k) : null;
  const sx = Math.min(W - 1, Math.max(0, Math.floor(p[0] * k))), sy = Math.min(H - 1, Math.max(0, Math.floor(p[1] * k)));
  const s = (sy * W + sx) * 4;
  const r0 = px[s], g0 = px[s + 1], b0 = px[s + 2], a0 = px[s + 3];
  const like = (i: number) => {
    const j = i * 4;
    // durchsichtige Punkte gleichen sich alle, egal welche Farbe in ihnen steht
    if (a0 < 16 || px[j + 3] < 16) return Math.abs(px[j + 3] - a0) <= Math.max(tol, 15);
    return Math.abs(px[j] - r0) <= tol && Math.abs(px[j + 1] - g0) <= tol && Math.abs(px[j + 2] - b0) <= tol && Math.abs(px[j + 3] - a0) <= tol + 16;
  };
  const m = new Uint8Array(W * H);
  if (contiguous) {
    const stack = [sy * W + sx];
    m[sy * W + sx] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % W, y = (i - x) / W;
      const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
      for (const n of nb) if (n >= 0 && !m[n] && (!allow || allow[n]) && like(n)) (m[n] = 1), stack.push(n);
    }
  } else for (let i = 0; i < m.length; i++) m[i] = (!allow || allow[i]) && like(i) ? 1 : 0;
  return traceRings(m, W, H, k);
}

/** Umriss eines Rahmens auf der Seite (gedreht), um die Suche auf ein Element zu begrenzen */
export function frameRing(f: Frame): Ring {
  const a = ((f.rot ?? 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as Pt[]).map(([u, v]) => {
    const x = (u * f.w) / 2, y = (v * f.h) / 2;
    return [cx + x * c - y * s, cy + x * s + y * c] as Pt;
  });
}
