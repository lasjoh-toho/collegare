/**
 * Dieselben Filter gibt es ohne React für Bento und Pinnwand im Bildfilter-Kern (public/bildfilter/bildfilter.js,
 * MIT, gleiche Einstellungen). Wer hier die Rechnung ändert, ändert sie dort mit und verteilt sie
 * (scripts/bildfilter-verteilen.sh).
 *
 * Bildfilter für Fanzines (Wunsch Jo, 22. Dezember 2026): Graustufen, Tontrennung, Schwellwert, Dithering
 * (Floyd-Steinberg, Atkinson, Bayer), Rastern (Punkte, Linien), Xerox (Kopierer-Look) und Vektorisieren
 * (imagetracerjs, gemeinfrei/Unlicense). Gerechnet wird im Browser auf einer Arbeitskopie; das Ergebnis wird nur
 * im Speicher gehalten (Original und Einstellungen stehen im Dokument).
 */
import type { ImgFx } from './layout';
import type { PNode } from './layoutPath';

const MAX = 1600;
const cache = new Map<string, Promise<string>>();

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('Bild nicht lesbar'));
    i.src = src;
  });
}
function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += Math.max(1, Math.floor(s.length / 4000))) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `${s.length}:${h >>> 0}`;
}
function hex(c: string | undefined, fb: [number, number, number]): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(c ?? '');
  if (!m) return fb;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const prepActive = (fx?: ImgFx) => !!fx && !!(fx.grad || fx.flat || fx.ramp || fx.dabs?.length || fx.blur || fx.sharp);
export const fxActive = (fx?: ImgFx) => !!fx && (fx.mode !== 'none' || !!fx.invert || !!fx.bright || !!fx.contrast || prepActive(fx));

/** gefiltertes Bild als data:-Adresse (zwischengespeichert) */
export function applyFx(src: string, fx: ImgFx): Promise<string> {
  const key = hash(src) + JSON.stringify(fx);
  let p = cache.get(key);
  if (!p) {
    p = run(src, fx);
    cache.set(key, p);
    if (cache.size > 60) cache.delete(cache.keys().next().value!);
  }
  return p;
}

/** Arbeitskopie mit Vorbereitung (Tonwerte, Verläufe, Abwedeln, Schärfe) */
async function work(src: string, fx: ImgFx, max: number) {
  const img = await load(src);
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const W = Math.max(1, Math.round(img.naturalWidth * k));
  const H = Math.max(1, Math.round(img.naturalHeight * k));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const blur = fx.blur ? `blur(${((fx.blur * Math.max(W, H)) / 1000).toFixed(2)}px)` : '';
  g.filter = `brightness(${100 + (fx.bright ?? 0)}%) contrast(${100 + (fx.contrast ?? 0)}%) ${blur}`.trim();
  g.drawImage(img, 0, 0, W, H);
  g.filter = 'none';
  const im = g.getImageData(0, 0, W, H);
  prepare(im, c, fx);
  return { c, g, im, W, H };
}

/** weichgezeichnete Kopie (verkleinert gerechnet, wieder auf volle Größe gezogen) */
function blurred(c: HTMLCanvasElement, r: number, shrink: number): Uint8ClampedArray {
  const W = c.width, H = c.height;
  const w = Math.max(1, Math.round(W / shrink)), h = Math.max(1, Math.round(H / shrink));
  const s = document.createElement('canvas');
  s.width = w;
  s.height = h;
  const sg = s.getContext('2d')!;
  sg.filter = `blur(${Math.max(0.5, r / shrink).toFixed(2)}px)`;
  // Rand mitziehen, damit die Kanten nicht dunkler werden
  const pad = Math.ceil((r / shrink) * 2);
  sg.drawImage(c, -pad, -pad, w + 2 * pad, h + 2 * pad);
  sg.filter = 'none';
  const o = document.createElement('canvas');
  o.width = W;
  o.height = H;
  const og = o.getContext('2d', { willReadFrequently: true })!;
  og.imageSmoothingQuality = 'high';
  og.drawImage(s, 0, 0, W, H);
  return og.getImageData(0, 0, W, H).data;
}

function prepare(im: ImageData, c: HTMLCanvasElement, fx: ImgFx) {
  if (!prepActive(fx)) return;
  const { width: W, height: H, data: d } = im;
  const N = W * H;
  const put = () => c.getContext('2d')!.putImageData(im, 0, 0);
  // Schärfen: unscharf maskieren
  if (fx.sharp) {
    put();
    const b = blurred(c, Math.max(1, Math.max(W, H) / 500), 1);
    const a = fx.sharp / 100;
    for (let i = 0; i < N * 4; i++) if ((i & 3) !== 3) d[i] = d[i] + (d[i] - b[i]) * a;
  }
  // Schatten ausgleichen: durch die weichgezeichnete Helligkeit teilen (Papier wird gleichmäßig hell)
  if (fx.flat) {
    put();
    const b = blurred(c, Math.max(W, H) / 14, 8);
    const s = fx.flat / 100;
    for (let i = 0; i < N; i++) {
      const bl = Math.max(16, 0.299 * b[i * 4] + 0.587 * b[i * 4 + 1] + 0.114 * b[i * 4 + 2]);
      const gain = 1 + (Math.min(4, 245 / bl) - 1) * s;
      d[i * 4] *= gain;
      d[i * 4 + 1] *= gain;
      d[i * 4 + 2] *= gain;
    }
  }
  // Helligkeitsverlauf: zur gewählten Richtung heller (negativ: dunkler)
  if (fx.ramp) {
    const a = ((fx.rampA ?? 0) * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    const ext = (Math.abs(ca) * W + Math.abs(sa) * H) / 2 || 1;
    const k = (fx.ramp / 100) * 160;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const t = ((x - W / 2) * ca + (y - H / 2) * sa) / ext;
        const i = (y * W + x) * 4, v = t * k;
        d[i] += v;
        d[i + 1] += v;
        d[i + 2] += v;
      }
  }
  // Abwedeln und Nachbelichten: weiche Tupfer, rot = heller, grün = dunkler
  if (fx.dabs?.length) {
    const m = document.createElement('canvas');
    m.width = W;
    m.height = H;
    const mg = m.getContext('2d', { willReadFrequently: true })!;
    mg.globalCompositeOperation = 'lighter';
    const D = fx.dabs, S = Math.max(W, H);
    for (let k = 0; k + 3 < D.length; k += 4) {
      const x = D[k] * W, y = D[k + 1] * H, r = Math.max(1, D[k + 2] * S), s = D[k + 3];
      const gr = mg.createRadialGradient(x, y, 0, x, y, r);
      const col = s > 0 ? `rgba(255,0,0,${Math.min(1, s)})` : `rgba(0,255,0,${Math.min(1, -s)})`;
      gr.addColorStop(0, col);
      gr.addColorStop(1, s > 0 ? 'rgba(255,0,0,0)' : 'rgba(0,255,0,0)');
      mg.fillStyle = gr;
      mg.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    const md = mg.getImageData(0, 0, W, H).data;
    for (let i = 0; i < N; i++) {
      const al = md[i * 4 + 3] / 255;
      if (!al) continue;
      const up = ((md[i * 4] / 255) * al) * 0.85, dn = ((md[i * 4 + 1] / 255) * al) * 0.85;
      for (let j = 0; j < 3; j++) {
        let v = d[i * 4 + j];
        v = v + (255 - v) * up;
        d[i * 4 + j] = v * (1 - dn);
      }
    }
  }
  // Gradation: Mitteltöne heller oder dunkler
  if (fx.grad) {
    const gm = Math.pow(2, -fx.grad / 50);
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) lut[v] = 255 * Math.pow(v / 255, gm);
    for (let i = 0; i < N * 4; i++) if ((i & 3) !== 3) d[i] = lut[d[i]];
  }
  put();
}

/** Einstellungen für imagetracerjs */
function traceOpts(fx: ImgFx, mono: boolean): Record<string, unknown> {
  const sm = [0.5, 1, 2, 4, 8][Math.max(0, Math.min(4, Math.round(fx.smooth ?? 1)))];
  return {
    numberofcolors: Math.max(2, Math.min(16, fx.levels ?? 2)),
    colorsampling: mono ? 0 : 2,
    pal: mono ? [{ r: 0, g: 0, b: 0, a: 255 }, { r: 255, g: 255, b: 255, a: 255 }] : undefined,
    ltres: sm,
    qtres: sm,
    pathomit: fx.omit ?? 8,
    rightangleenhance: !!fx.corners,
    blurradius: fx.tblur ?? (mono ? 0 : 2),
    blurdelta: 20,
    strokewidth: 0,
    linefilter: true,
    roundcoords: 1,
    viewbox: true,
  };
}

/** Schwarz-Weiß-Vorlage für das einfarbige Vektorisieren */
function monoData(g: CanvasRenderingContext2D, im: ImageData, fx: ImgFx): ImageData {
  const { width: W, height: H, data: d } = im;
  const t = fx.thresh ?? 128;
  const o = g.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    const a = d[i * 4 + 3] / 255;
    let y = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) * a + 255 * (1 - a);
    if (fx.invert) y = 255 - y;
    const v = y < t ? 0 : 255;
    o.data[i * 4] = o.data[i * 4 + 1] = o.data[i * 4 + 2] = v;
    o.data[i * 4 + 3] = 255;
  }
  return o;
}

type Seg = { type: 'L' | 'Q'; x1: number; y1: number; x2: number; y2: number; x3?: number; y3?: number };
type TPath = { segments: Seg[]; isholepath: boolean; holechildren: number[] };
type Tracer = {
  imagedataToSVG: (d: ImageData, o: Record<string, unknown>) => string;
  imagedataToTracedata: (d: ImageData, o: Record<string, unknown>) => { layers: TPath[][]; palette: { r: number; g: number; b: number; a: number }[] };
};
const tracer = async () => ((await import('imagetracerjs')) as unknown as { default: Tracer }).default;

export type TraceShape = { color: string | null; nodes: PNode[]; holes: PNode[][]; area: number };

function toNodes(p: TPath): PNode[] {
  const n: PNode[] = [];
  for (const s of p.segments) {
    const a: [number, number] = [s.x1, s.y1];
    if (s.type === 'Q') {
      const c: [number, number] = [s.x2, s.y2], b: [number, number] = [s.x3!, s.y3!];
      n.push({ p: a, i: a, o: [a[0] + ((c[0] - a[0]) * 2) / 3, a[1] + ((c[1] - a[1]) * 2) / 3] });
      n.push({ p: b, i: [b[0] + ((c[0] - b[0]) * 2) / 3, b[1] + ((c[1] - b[1]) * 2) / 3], o: b });
    } else n.push({ p: a, i: a, o: a });
  }
  // gleiche Nachbarpunkte zusammenlegen (Ende eines Stücks = Anfang des nächsten)
  const out: PNode[] = [];
  for (const q of n) {
    const l = out[out.length - 1];
    if (l && Math.abs(l.p[0] - q.p[0]) < 1e-6 && Math.abs(l.p[1] - q.p[1]) < 1e-6) l.o = q.o;
    else out.push({ ...q });
  }
  const f = out[0], l = out[out.length - 1];
  if (out.length > 1 && Math.abs(f.p[0] - l.p[0]) < 1e-6 && Math.abs(f.p[1] - l.p[1]) < 1e-6) {
    f.i = l.i;
    out.pop();
  }
  return out;
}

/** Vektorisieren als Formen: je Fläche Knoten (Bildpunkte der Arbeitskopie), Löcher, Farbe (null = Papier) */
export async function traceShapes(src: string, fx: ImgFx): Promise<{ W: number; H: number; shapes: TraceShape[] }> {
  const { g, im, W, H } = await work(src, fx, 700);
  const IT = await tracer();
  const mono = (fx.levels ?? 2) === 2;
  const td = IT.imagedataToTracedata(mono ? monoData(g, im, fx) : im, traceOpts(fx, mono));
  const ink = fx.ink ?? '#111111';
  const shapes: TraceShape[] = [];
  td.layers.forEach((paths, li) => {
    const pc = td.palette[li];
    if (!pc || pc.a < 128) return;
    let color: string | null = '#' + [pc.r, pc.g, pc.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
    if (mono) color = pc.r < 128 ? ink : (fx.paper ?? null);
    if (!color) return;
    paths.forEach((p) => {
      if (p.isholepath) return;
      const nodes = toNodes(p);
      if (nodes.length < 3) return;
      const xs = nodes.map((q) => q.p[0]), ys = nodes.map((q) => q.p[1]);
      const area = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
      shapes.push({ color, nodes, holes: p.holechildren.map((h) => toNodes(paths[h])).filter((h) => h.length > 2), area });
    });
  });
  // große Flächen zuerst, damit kleine obenauf liegen
  shapes.sort((a, b) => b.area - a.area);
  return { W, H, shapes };
}

async function run(src: string, fx: ImgFx): Promise<string> {
  const { c, g, im, W, H } = await work(src, fx, fx.mode === 'trace' ? 700 : MAX);
  const d = im.data;
  const N = W * H;
  const ink = hex(fx.ink, [0, 0, 0]);
  const paper = fx.paper ? hex(fx.paper, [255, 255, 255]) : null;
  const alpha0 = new Uint8ClampedArray(N);
  for (let i = 0; i < N; i++) alpha0[i] = d[i * 4 + 3];
  // Helligkeit 0–255 (0 = schwarz); durchsichtige Stellen zählen als Papier
  const L = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = d[i * 4 + 3] / 255;
    const y = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    L[i] = y * a + 255 * (1 - a);
  }
  if (fx.invert) for (let i = 0; i < N; i++) L[i] = 255 - L[i];

  /** einfarbig ausgeben: dark 0–1 je Punkt (1 = volle Druckfarbe) */
  const mono = (dark: Float32Array | Uint8Array, scale = 1) => {
    for (let i = 0; i < N; i++) {
      const v = Math.min(1, dark[i] / scale);
      if (paper) {
        d[i * 4] = paper[0] + (ink[0] - paper[0]) * v;
        d[i * 4 + 1] = paper[1] + (ink[1] - paper[1]) * v;
        d[i * 4 + 2] = paper[2] + (ink[2] - paper[2]) * v;
        d[i * 4 + 3] = 255;
      } else {
        d[i * 4] = ink[0];
        d[i * 4 + 1] = ink[1];
        d[i * 4 + 2] = ink[2];
        d[i * 4 + 3] = Math.min(255 * v, alpha0[i] || 255 * v);
      }
    }
    g.putImageData(im, 0, 0);
    return c.toDataURL('image/png');
  };

  switch (fx.mode) {
    case 'none': {
      if (fx.invert) for (let i = 0; i < N; i++) (d[i * 4] = 255 - d[i * 4]), (d[i * 4 + 1] = 255 - d[i * 4 + 1]), (d[i * 4 + 2] = 255 - d[i * 4 + 2]);
      g.putImageData(im, 0, 0);
      return c.toDataURL('image/png');
    }
    case 'gray': {
      const dark = new Float32Array(N);
      for (let i = 0; i < N; i++) dark[i] = (255 - L[i]) / 255;
      if (!fx.ink) {
        for (let i = 0; i < N; i++) d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = L[i];
        g.putImageData(im, 0, 0);
        return c.toDataURL('image/png');
      }
      return mono(dark);
    }
    case 'poster': {
      const n = Math.max(2, Math.min(12, fx.levels ?? 4));
      const q = (v: number) => Math.round((v / 255) * (n - 1)) * (255 / (n - 1));
      if (fx.color) {
        for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) d[i * 4 + k] = q(fx.invert ? 255 - d[i * 4 + k] : d[i * 4 + k]);
        g.putImageData(im, 0, 0);
        return c.toDataURL('image/png');
      }
      const dark = new Float32Array(N);
      for (let i = 0; i < N; i++) dark[i] = (255 - q(L[i])) / 255;
      return mono(dark);
    }
    case 'threshold': {
      const t = fx.thresh ?? 128;
      const dark = new Uint8Array(N);
      for (let i = 0; i < N; i++) dark[i] = L[i] < t ? 1 : 0;
      return mono(dark);
    }
    case 'fs':
    case 'atkinson': {
      // Rastergröße (Jo, 26. Dezember 2026): Punkte aus s × s Bildpunkten; gerechnet wird auf dem verkleinerten Raster
      const s = Math.max(1, Math.round(fx.cell ?? 1));
      const w = Math.ceil(W / s), h = Math.ceil(H / s);
      const e = new Float32Array(w * h);
      if (s === 1) e.set(L);
      else {
        const cnt = new Float32Array(w * h);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const k = Math.floor(y / s) * w + Math.floor(x / s);
          e[k] += L[y * W + x];
          cnt[k]++;
        }
        for (let k = 0; k < e.length; k++) e[k] /= cnt[k] || 1;
      }
      const t = fx.thresh ?? 128;
      const small = new Uint8Array(w * h);
      const kern: [number, number, number][] = fx.mode === 'fs' ? [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]] : [[1, 0, 1 / 8], [2, 0, 1 / 8], [-1, 1, 1 / 8], [0, 1, 1 / 8], [1, 1, 1 / 8], [0, 2, 1 / 8]];
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          const o = e[i] < t ? 0 : 255;
          small[i] = o ? 0 : 1;
          const err = e[i] - o;
          for (const [dx, dy, wt] of kern) {
            const xx = x + dx, yy = y + dy;
            if (xx >= 0 && xx < w && yy < h) e[yy * w + xx] += err * wt;
          }
        }
      const dark = new Uint8Array(N);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) dark[y * W + x] = small[Math.floor(y / s) * w + Math.floor(x / s)];
      return mono(dark);
    }
    case 'bayer': {
      const B = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];
      const s = Math.max(1, Math.round((fx.cell ?? 2) / 2));
      // Schwelle verschiebt das Muster heller oder dunkler
      const bias = (fx.thresh ?? 128) - 128;
      const dark = new Uint8Array(N);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          const tt = ((B[(Math.floor(y / s) % 8) * 8 + (Math.floor(x / s) % 8)] + 0.5) / 64) * 255 + bias;
          dark[i] = L[i] < tt ? 1 : 0;
        }
      return mono(dark);
    }
    case 'halftone':
    case 'lines': {
      // Raster: Punkte (oder Linien) je Zelle, Größe nach Dunkelheit, gedrehtes Raster
      const cell = Math.max(3, fx.cell ?? 10);
      const a = ((fx.angle ?? 45) * Math.PI) / 180;
      const o = document.createElement('canvas');
      o.width = W;
      o.height = H;
      const h = o.getContext('2d')!;
      if (paper) (h.fillStyle = `rgb(${paper.join(',')})`), h.fillRect(0, 0, W, H);
      h.fillStyle = `rgb(${ink.join(',')})`;
      const cos = Math.cos(a), sin = Math.sin(a);
      const R = Math.hypot(W, H);
      for (let v = -R; v < R; v += cell)
        for (let u = -R; u < R; u += cell) {
          const cx = W / 2 + u * cos - v * sin;
          const cy = H / 2 + u * sin + v * cos;
          if (cx < -cell || cy < -cell || cx > W + cell || cy > H + cell) continue;
          const sx = Math.min(W - 1, Math.max(0, Math.round(cx))), sy = Math.min(H - 1, Math.max(0, Math.round(cy)));
          const dk = (255 - L[sy * W + sx]) / 255;
          if (dk < 0.03) continue;
          if (fx.mode === 'halftone') {
            h.beginPath();
            h.arc(cx, cy, (cell / 2) * Math.sqrt(dk) * 1.25, 0, Math.PI * 2);
            h.fill();
          } else {
            h.save();
            h.translate(cx, cy);
            h.rotate(a);
            h.fillRect(-cell / 2 - 0.5, (-cell / 2) * dk, cell + 1, cell * dk);
            h.restore();
          }
        }
      return o.toDataURL('image/png');
    }
    case 'xerox': {
      // Kopierer: hart, körnig, Flecken, leichte Streifen
      const noise = (fx.noise ?? 35) / 100;
      const t = fx.thresh ?? 120;
      let seed = 7;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const blur = document.createElement('canvas');
      blur.width = W;
      blur.height = H;
      const bg = blur.getContext('2d', { willReadFrequently: true })!;
      const tmp = g.createImageData(W, H);
      for (let i = 0; i < N; i++) (tmp.data[i * 4] = tmp.data[i * 4 + 1] = tmp.data[i * 4 + 2] = L[i]), (tmp.data[i * 4 + 3] = 255);
      const t2 = document.createElement('canvas');
      t2.width = W;
      t2.height = H;
      t2.getContext('2d')!.putImageData(tmp, 0, 0);
      bg.filter = `blur(${Math.max(0.6, W / 900)}px)`;
      bg.drawImage(t2, 0, 0);
      const Lb = bg.getImageData(0, 0, W, H).data;
      const streak = new Float32Array(W);
      for (let x = 0; x < W; x++) streak[x] = rnd() < 0.004 ? 40 + rnd() * 50 : 0;
      for (let x = 1; x < W; x++) if (!streak[x] && streak[x - 1] && rnd() < 0.7) streak[x] = streak[x - 1] * 0.8;
      const dark = new Uint8Array(N);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          const v = Lb[i * 4] + (rnd() - 0.5) * 140 * noise - streak[x] * noise;
          dark[i] = v < t ? 1 : 0;
        }
      // Flecken
      const specks = Math.round((N / 9000) * noise);
      for (let s = 0; s < specks; s++) {
        const x = Math.floor(rnd() * W), y = Math.floor(rnd() * H), r = 1 + Math.floor(rnd() * 2.5);
        for (let yy = y - r; yy <= y + r; yy++) for (let xx = x - r; xx <= x + r; xx++) if (xx >= 0 && yy >= 0 && xx < W && yy < H && (xx - x) ** 2 + (yy - y) ** 2 <= r * r) dark[yy * W + xx] = 1;
      }
      return mono(dark);
    }
    case 'trace': {
      const IT = await tracer();
      const monoTrace = (fx.levels ?? 2) === 2;
      let svg = IT.imagedataToSVG(monoTrace ? monoData(g, im, { ...fx, invert: fx.invert }) : im, traceOpts(fx, monoTrace));
      if (monoTrace) {
        const ic = `rgb(${ink.join(',')})`;
        svg = svg.replace(/fill="rgb\(255,255,255\)"/g, paper ? `fill="rgb(${paper.join(',')})"` : 'fill="none"').replace(/fill="rgb\(0,0,0\)"/g, `fill="${ic}"`).replace(/stroke="rgb\(0,0,0\)"/g, `stroke="${ic}"`).replace(/stroke="rgb\(255,255,255\)"/g, 'stroke="none"');
        svg = svg.replace(/opacity="0"/g, 'opacity="1"');
      }
      return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
    }
  }
  g.putImageData(im, 0, 0);
  return c.toDataURL('image/png');
}

export const FX_LABEL: Record<ImgFx['mode'], [string, string]> = {
  none: ['Original', 'ohne Filter'],
  gray: ['Graustufen', 'mit Druckfarbe: einfarbig getönt'],
  poster: ['Tontrennung', 'wenige Tonstufen, flächig'],
  threshold: ['Schwellwert', 'nur Druckfarbe oder Papier'],
  fs: ['Dither: Streuung', 'Floyd-Steinberg, feine Körnung'],
  atkinson: ['Dither: Atkinson', 'kontrastreich, früher Mac-Look'],
  bayer: ['Dither: Raster', 'Bayer-Muster, gleichmäßige Punkte'],
  halftone: ['Rastern: Punkte', 'Zeitungsraster, Weite und Winkel wählbar'],
  lines: ['Rastern: Linien', 'Linienraster wie im Kupferstich'],
  xerox: ['Xerox', 'Kopierer: hart, körnig, Flecken, Streifen'],
  trace: ['Vektorisieren', 'Flächen als Vektoren, scharf in jeder Größe'],
};

/** Filter nach Art geordnet (Jo, 26. Dezember 2026), mit kurzem Namen innerhalb der Art */
export const FX_GROUPS: { label: string; modes: [ImgFx['mode'], string][] }[] = [
  { label: 'Tonwerte', modes: [['gray', 'Graustufen'], ['poster', 'Tontrennung'], ['threshold', 'Schwellwert']] },
  { label: 'Dither', modes: [['fs', 'Streuung'], ['atkinson', 'Atkinson'], ['bayer', 'Muster']] },
  { label: 'Rastern', modes: [['halftone', 'Punkte'], ['lines', 'Linien']] },
  { label: 'Kopierer', modes: [['xerox', 'Xerox']] },
  { label: 'Vektor', modes: [['trace', 'Vektorisieren']] },
];
export const fxGroupOf = (m: ImgFx['mode']) => FX_GROUPS.find((g) => g.modes.some(([k]) => k === m)) ?? null;

/** Schwarze Fläche einer Maske (Fläche füllen) als Formen mit Löchern; Koordinaten in Bildpunkten der Maske */
export async function traceMask(im: ImageData): Promise<TraceShape[]> {
  const IT = await tracer();
  const td = IT.imagedataToTracedata(im, { ...traceOpts({ mode: 'trace', levels: 2, smooth: 1, omit: 4 }, true), blurradius: 0 });
  const out: TraceShape[] = [];
  td.layers.forEach((paths, li) => {
    const pc = td.palette[li];
    if (!pc || pc.r >= 128) return;
    paths.forEach((p) => {
      if (p.isholepath) return;
      const nodes = toNodes(p);
      if (nodes.length < 3) return;
      out.push({ color: '#000000', nodes, holes: p.holechildren.map((h) => toNodes(paths[h])).filter((h) => h.length > 2), area: 0 });
    });
  });
  return out;
}
