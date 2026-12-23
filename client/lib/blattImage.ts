/**
 * Bilder im Arbeitsblatt bearbeiten (Wunsch Jo, 24. November 2026): zuschneiden, freistellen, verkleinern.
 * Alles geschieht im Browser auf einer Leinwand; das Ergebnis ist ein neues Bild (data-URL). Das Original bleibt im
 * Baustein (orig), damit „Original wiederherstellen“ alles zurücknimmt.
 */

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('Das Bild ließ sich nicht lesen.'));
    i.src = src;
  });
}

/** Bild mit seiner Drehung (0, 90, 180, 270) auf eine Leinwand zeichnen */
export async function rotated(src: string, rot: number): Promise<HTMLCanvasElement> {
  const img = await loadImage(src);
  const r = (((rot || 0) % 360) + 360) % 360;
  const side = r % 180 !== 0;
  const c = document.createElement('canvas');
  c.width = side ? img.naturalHeight : img.naturalWidth;
  c.height = side ? img.naturalWidth : img.naturalHeight;
  const g = c.getContext('2d')!;
  g.translate(c.width / 2, c.height / 2);
  g.rotate((r * Math.PI) / 180);
  g.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  return c;
}

/** hat die Leinwand durchsichtige Stellen? */
function hasAlpha(c: HTMLCanvasElement): boolean {
  const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < d.length; i += 16) if (d[i] < 250) return true;
  return false;
}

function out(c: HTMLCanvasElement, quality = 0.85): { src: string; ar: number } {
  const src = hasAlpha(c) ? c.toDataURL('image/png') : jpeg(c, quality);
  return { src, ar: c.height / Math.max(1, c.width) };
}
function jpeg(c: HTMLCanvasElement, quality: number) {
  const w = document.createElement('canvas');
  w.width = c.width;
  w.height = c.height;
  const g = w.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w.width, w.height);
  g.drawImage(c, 0, 0);
  return w.toDataURL('image/jpeg', quality);
}

/** Zuschnitt als Anteile (0–1) vom Rand: links, oben, rechts, unten. Die Drehung wird dabei ins Bild übernommen. */
export type Crop = [number, number, number, number];
export async function cropImage(src: string, rot: number, crop: Crop): Promise<{ src: string; ar: number }> {
  const c = await rotated(src, rot);
  const [l, t, r, b] = crop;
  const x = Math.round(c.width * l);
  const y = Math.round(c.height * t);
  const w = Math.max(1, Math.round(c.width * (1 - l - r)));
  const h = Math.max(1, Math.round(c.height * (1 - t - b)));
  const o = document.createElement('canvas');
  o.width = w;
  o.height = h;
  o.getContext('2d')!.drawImage(c, x, y, w, h, 0, 0, w, h);
  return out(o);
}

/**
 * Freistellen: der Hintergrund, der vom Rand her zusammenhängt und der Randfarbe ähnelt, wird durchsichtig (Flutfüllung
 * von allen Randpunkten aus). Weiße Stellen im Inneren des Motivs bleiben so erhalten. tol: 10 (eng) bis 80 (weit).
 */
export async function removeBackground(src: string, rot: number, tol = 36): Promise<{ src: string; ar: number }> {
  const c = await rotated(src, rot);
  const g = c.getContext('2d')!;
  const im = g.getImageData(0, 0, c.width, c.height);
  const d = im.data;
  const W = c.width;
  const H = c.height;
  // Farbe des Hintergrunds: Mittel der Randpunkte, die der häufigsten Randhelligkeit nahe sind
  const edge: number[] = [];
  for (let x = 0; x < W; x++) edge.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) edge.push(y * W, y * W + W - 1);
  let sr = 0, sg = 0, sb = 0, n = 0;
  for (const p of edge) {
    sr += d[p * 4];
    sg += d[p * 4 + 1];
    sb += d[p * 4 + 2];
    n++;
  }
  const bg = [sr / n, sg / n, sb / n];
  const t2 = tol * tol * 3;
  const near = (p: number) => {
    const dr = d[p * 4] - bg[0];
    const dg = d[p * 4 + 1] - bg[1];
    const db = d[p * 4 + 2] - bg[2];
    return dr * dr + dg * dg + db * db <= t2;
  };
  const seen = new Uint8Array(W * H);
  const stack: number[] = [];
  for (const p of edge) if (!seen[p] && near(p)) (seen[p] = 1), stack.push(p);
  while (stack.length) {
    const p = stack.pop()!;
    d[p * 4 + 3] = 0;
    const x = p % W;
    const y = (p - x) / W;
    const nb = [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1];
    for (const q of nb) if (q >= 0 && !seen[q] && ((seen[q] = 1), near(q))) stack.push(q);
  }
  // weicher Rand: Punkte neben entfernten halb durchsichtig
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const p = y * W + x;
      if (d[p * 4 + 3] === 0) continue;
      if (d[(p - 1) * 4 + 3] === 0 || d[(p + 1) * 4 + 3] === 0 || d[(p - W) * 4 + 3] === 0 || d[(p + W) * 4 + 3] === 0) d[p * 4 + 3] = 160;
    }
  g.putImageData(im, 0, 0);
  return { src: c.toDataURL('image/png'), ar: H / Math.max(1, W) };
}

/** Datei verkleinern: längste Seite auf maxPx, JPEG (oder PNG, wenn freigestellt) */
export async function shrinkImage(src: string, rot: number, maxPx: number, quality = 0.8): Promise<{ src: string; ar: number }> {
  const c = await rotated(src, rot);
  const k = Math.min(1, maxPx / Math.max(c.width, c.height));
  const o = document.createElement('canvas');
  o.width = Math.max(1, Math.round(c.width * k));
  o.height = Math.max(1, Math.round(c.height * k));
  const g = o.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(c, 0, 0, o.width, o.height);
  return out(o, quality);
}

/** Größe einer data-URL in Bytes (ungefähr) */
export function srcBytes(src?: string): number {
  if (!src) return 0;
  const i = src.indexOf(',');
  if (!src.startsWith('data:') || i < 0) return 0;
  return src.slice(0, i).includes(';base64') ? Math.round(((src.length - i - 1) * 3) / 4) : src.length - i - 1;
}
export function kb(n: number): string {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** CSS-Filter für Helligkeit, Kontrast und Graustufen */
export function imageFilter(b: { bright?: number; contrast?: number; gray?: boolean; invert?: boolean }): string {
  const f: string[] = [];
  if (b.bright) f.push(`brightness(${1 + b.bright / 100})`);
  if (b.contrast) f.push(`contrast(${1 + b.contrast / 100})`);
  if (b.gray) f.push('grayscale(1)');
  if (b.invert) f.push('invert(1)');
  return f.join(' ');
}

// ---------- Tontrennung und Dithering (Wunsch Jo, 25. November 2026) ----------
/** poster: Stufen je Farbkanal (2–8); dither: Fehlerstreuung (Floyd-Steinberg) oder Raster (Bayer); ohne poster schwarz-weiß */
export type Fx = { filter?: string; poster?: number; dither?: 'fs' | 'bayer' };
export const hasFx = (b: { poster?: number; dither?: string }) => !!(b.poster || b.dither);

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Filter, Tontrennung und Dithering auf einer Leinwand anwenden; Ergebnis als PNG (data-URL) */
export async function effectImage(src: string, fx: Fx, maxPx = 1400): Promise<string> {
  const img = await loadImage(src);
  const k = Math.min(1, maxPx / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * k));
  c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const g = c.getContext('2d', { willReadFrequently: true })!;
  if (fx.filter) g.filter = fx.filter;
  g.drawImage(img, 0, 0, c.width, c.height);
  g.filter = 'none';
  const id = g.getImageData(0, 0, c.width, c.height);
  const d = id.data;
  const W = c.width;
  const H = c.height;
  const bw = !!fx.dither && !fx.poster;
  const n = Math.max(2, Math.min(16, fx.poster || 2));
  const q = (v: number) => Math.round((Math.max(0, Math.min(255, v)) / 255) * (n - 1)) * (255 / (n - 1));
  if (bw) for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  const chans = bw ? [0] : [0, 1, 2];
  if (fx.dither === 'fs') {
    const err = chans.map(() => new Float32Array(W * H));
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        for (const [ci, ch] of chans.entries()) {
          const e = err[ci];
          const old = d[p * 4 + ch] + e[p];
          const nv = q(old);
          d[p * 4 + ch] = nv;
          const r = old - nv;
          if (x + 1 < W) e[p + 1] += (r * 7) / 16;
          if (y + 1 < H) {
            if (x > 0) e[p + W - 1] += (r * 3) / 16;
            e[p + W] += (r * 5) / 16;
            if (x + 1 < W) e[p + W + 1] += r / 16;
          }
        }
        if (bw) d[p * 4 + 1] = d[p * 4 + 2] = d[p * 4];
      }
  } else if (fx.dither === 'bayer') {
    const step = 255 / (n - 1);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const p = (y * W + x) * 4;
        const t = (BAYER[(y % 4) * 4 + (x % 4)] / 16 - 0.5) * step;
        for (const ch of chans) d[p + ch] = q(d[p + ch] + t);
        if (bw) d[p + 1] = d[p + 2] = d[p];
      }
  } else for (let i = 0; i < d.length; i += 4) for (const ch of chans) d[i + ch] = q(d[i + ch]);
  g.putImageData(id, 0, 0);
  return c.toDataURL('image/png');
}

const fxCache = new Map<string, string>();
const fxRunning = new Map<string, Promise<string>>();
/** fertiges Ergebnis sofort, sonst null und onReady, sobald es gerechnet ist (Ergebnisse bleiben im Speicher) */
export function effectCached(src: string, fx: Fx, onReady: (url: string) => void): string | null {
  const key = `${fx.filter ?? ''}|${fx.poster ?? 0}|${fx.dither ?? ''}|${src.length}|${src.slice(0, 64)}|${src.slice(-64)}`;
  const hit = fxCache.get(key);
  if (hit) return hit;
  let run = fxRunning.get(key);
  if (!run) {
    run = effectImage(src, fx).then((u) => {
      fxCache.set(key, u);
      if (fxCache.size > 40) fxCache.delete(fxCache.keys().next().value as string);
      fxRunning.delete(key);
      return u;
    });
    fxRunning.set(key, run);
  }
  run.then(onReady).catch(() => {});
  return null;
}

// ---------- Pinsel: aufhellen, abdunkeln, verpixeln (Wunsch Jo, 25. November 2026) ----------
export type BrushMode = 'light' | 'dark' | 'pixel';

/** Leinwand zum Malen: das Bild mit seiner Drehung, höchstens 2400 Bildpunkte lang */
export async function brushCanvas(src: string, rot: number): Promise<HTMLCanvasElement> {
  const c = await rotated(src, rot);
  const k = Math.min(1, 2400 / Math.max(c.width, c.height));
  if (k >= 1) return c;
  const s = document.createElement('canvas');
  s.width = Math.round(c.width * k);
  s.height = Math.round(c.height * k);
  s.getContext('2d')!.drawImage(c, 0, 0, s.width, s.height);
  return s;
}

/** einen Tupfer an (x, y) mit Radius r (Bildpunkte); strength 0–1; block: Kantenlänge der Pixel beim Verpixeln */
export function brushDab(c: HTMLCanvasElement, x: number, y: number, r: number, mode: BrushMode, strength: number, block = 12) {
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const x0 = Math.max(0, Math.floor(x - r));
  const y0 = Math.max(0, Math.floor(y - r));
  const x1 = Math.min(c.width, Math.ceil(x + r));
  const y1 = Math.min(c.height, Math.ceil(y + r));
  if (x1 <= x0 || y1 <= y0) return;
  if (mode === 'pixel') {
    // feste Kacheln über das ganze Bild, damit sich Tupfer nahtlos fügen
    const bx0 = Math.floor(x0 / block) * block;
    const by0 = Math.floor(y0 / block) * block;
    for (let by = by0; by < y1; by += block)
      for (let bx = bx0; bx < x1; bx += block) {
        const cx = bx + block / 2;
        const cy = by + block / 2;
        if ((cx - x) ** 2 + (cy - y) ** 2 > r * r) continue;
        const w = Math.min(block, c.width - bx);
        const h = Math.min(block, c.height - by);
        if (w <= 0 || h <= 0) continue;
        const d = g.getImageData(bx, by, w, h);
        let rr = 0, gg = 0, bb = 0, aa = 0;
        const n = w * h;
        for (let i = 0; i < d.data.length; i += 4) (rr += d.data[i]), (gg += d.data[i + 1]), (bb += d.data[i + 2]), (aa += d.data[i + 3]);
        g.fillStyle = `rgba(${Math.round(rr / n)},${Math.round(gg / n)},${Math.round(bb / n)},${aa / n / 255})`;
        g.clearRect(bx, by, w, h);
        g.fillRect(bx, by, w, h);
      }
    return;
  }
  const d = g.getImageData(x0, y0, x1 - x0, y1 - y0);
  const p = d.data;
  const W = x1 - x0;
  for (let j = 0; j < y1 - y0; j++)
    for (let i = 0; i < W; i++) {
      const dist = Math.hypot(x0 + i - x, y0 + j - y) / r;
      if (dist >= 1) continue;
      const w = strength * (1 - dist * dist);
      const k = (j * W + i) * 4;
      for (let ch = 0; ch < 3; ch++) p[k + ch] = mode === 'light' ? p[k + ch] + (255 - p[k + ch]) * w : p[k + ch] * (1 - w);
    }
  g.putImageData(d, x0, y0);
}

export function canvasImage(c: HTMLCanvasElement): { src: string; ar: number } {
  return out(c, 0.9);
}

/** Bild gedreht als data:-Adresse (für das Freistellen mit Werkzeugen) */
export async function rotatedSrc(src: string, rot: number): Promise<string> {
  if (!rot) return src;
  return (await rotated(src, rot)).toDataURL('image/png');
}
