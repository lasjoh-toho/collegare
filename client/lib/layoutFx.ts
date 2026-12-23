/**
 * Bildfilter für Fanzines (Wunsch Jo, 22. Dezember 2026): Graustufen, Tontrennung, Schwellwert, Dithering
 * (Floyd-Steinberg, Atkinson, Bayer), Rastern (Punkte, Linien), Xerox (Kopierer-Look) und Vektorisieren
 * (imagetracerjs, gemeinfrei/Unlicense). Gerechnet wird im Browser auf einer Arbeitskopie; das Ergebnis wird nur
 * im Speicher gehalten (Original und Einstellungen stehen im Dokument).
 */
import type { ImgFx } from './layout';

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

export const fxActive = (fx?: ImgFx) => !!fx && (fx.mode !== 'none' || !!fx.invert || !!fx.bright || !!fx.contrast);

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

async function run(src: string, fx: ImgFx): Promise<string> {
  const img = await load(src);
  const traceMax = fx.mode === 'trace' ? 700 : MAX;
  const k = Math.min(1, traceMax / Math.max(img.naturalWidth, img.naturalHeight));
  const W = Math.max(1, Math.round(img.naturalWidth * k));
  const H = Math.max(1, Math.round(img.naturalHeight * k));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.filter = `brightness(${100 + (fx.bright ?? 0)}%) contrast(${100 + (fx.contrast ?? 0)}%)`;
  g.drawImage(img, 0, 0, W, H);
  g.filter = 'none';
  const im = g.getImageData(0, 0, W, H);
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
      const e = Float32Array.from(L);
      const t = fx.thresh ?? 128;
      const dark = new Uint8Array(N);
      const kern: [number, number, number][] = fx.mode === 'fs' ? [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]] : [[1, 0, 1 / 8], [2, 0, 1 / 8], [-1, 1, 1 / 8], [0, 1, 1 / 8], [1, 1, 1 / 8], [0, 2, 1 / 8]];
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          const o = e[i] < t ? 0 : 255;
          dark[i] = o ? 0 : 1;
          const err = e[i] - o;
          for (const [dx, dy, w] of kern) {
            const xx = x + dx, yy = y + dy;
            if (xx >= 0 && xx < W && yy < H) e[yy * W + xx] += err * w;
          }
        }
      return mono(dark);
    }
    case 'bayer': {
      const B = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];
      const s = Math.max(1, Math.round((fx.cell ?? 2) / 2));
      const dark = new Uint8Array(N);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          const tt = ((B[(Math.floor(y / s) % 8) * 8 + (Math.floor(x / s) % 8)] + 0.5) / 64) * 255;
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
      const { default: IT } = (await import('imagetracerjs')) as unknown as { default: { imagedataToSVG: (d: ImageData, o: Record<string, unknown>) => string } };
      const n = Math.max(2, Math.min(16, fx.levels ?? 2));
      let data = im;
      const monoTrace = n === 2;
      if (monoTrace) {
        const t = fx.thresh ?? 128;
        data = g.createImageData(W, H);
        for (let i = 0; i < N; i++) {
          const v = L[i] < t ? 0 : 255;
          data.data[i * 4] = data.data[i * 4 + 1] = data.data[i * 4 + 2] = v;
          data.data[i * 4 + 3] = 255;
        }
      }
      let svg = IT.imagedataToSVG(data, { numberofcolors: n, colorsampling: monoTrace ? 0 : 2, pal: monoTrace ? [{ r: 0, g: 0, b: 0, a: 255 }, { r: 255, g: 255, b: 255, a: 255 }] : undefined, ltres: 1, qtres: 1, pathomit: 8, rightangleenhance: false, blurradius: monoTrace ? 0 : 2, strokewidth: 0, linefilter: true, roundcoords: 1, viewbox: true });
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
