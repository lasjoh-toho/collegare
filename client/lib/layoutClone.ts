/**
 * Klonstempel im Layout-Editor (Wunsch Jo, 27. Dezember 2026: „Außerdem brauche ich ein klonen werkzeug.“). Mit
 * Alt+Klick wird die Quelle gesetzt, dann malt man: jede Pinselspitze kopiert die Bildpunkte an der Quelle, die im
 * gleichen Abstand mitwandert, weich oder hart in das Bild. Anders als „Im Bild malen“ ändert der Stempel die
 * Bildpunkte selbst; Filter des Bildrahmens wirken danach weiter auf das neue Bild. Die Quelle darf auch in einem
 * anderen Bild liegen.
 */
import type { Frame } from './layout';
import { imageRect, loadImg, toFrame, type Pt } from './layoutSelect';

/** größte Kantenlänge, mit der gestempelt wird (größere Bilder werden dafür verkleinert) */
const MAX_SIDE = 4096;

type Surface = { f: Frame; c: HTMLCanvasElement; nw: number; nh: number };

async function surface(f: Frame): Promise<Surface> {
  const im = await loadImg(f.src!);
  const nw = im.naturalWidth, nh = im.naturalHeight;
  const s = Math.min(1, MAX_SIDE / Math.max(nw, nh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(nw * s));
  c.height = Math.max(1, Math.round(nh * s));
  c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height);
  return { f, c, nw, nh };
}

/** Punkt der Seite (mm) als Bildpunkt der Zeichenfläche; mm je Bildpunkt dazu */
function toPx(s: Surface, p: Pt): { x: number; y: number; mmPerPx: number } {
  const q = toFrame(s.f, p);
  const r = imageRect(s.f, s.nw, s.nh);
  return { x: ((q[0] - r.x) / r.w) * s.c.width, y: ((q[1] - r.y) / r.h) * s.c.height, mmPerPx: r.w / s.c.width };
}

export type CloneOpts = { size: number; hard: number };

export class CloneStroke {
  private dst!: Surface;
  private src!: HTMLCanvasElement;
  private srcS!: Surface;
  private tmp = document.createElement('canvas');
  private last: Pt | null = null;
  private dirty = false;
  private timer = 0;
  private url = '';
  private constructor(
    private opts: CloneOpts,
    private off: Pt,
    private preview: (url: string) => void,
  ) {}

  /** dst: Bild, in das gestempelt wird; from: Bild der Quelle (auch dasselbe); off: Abstand Quelle − Ziel in mm */
  static async start(dst: Frame, from: Frame, off: Pt, opts: CloneOpts, preview: (url: string) => void): Promise<CloneStroke> {
    const s = new CloneStroke(opts, off, preview);
    s.dst = await surface(dst);
    s.srcS = from.id === dst.id ? { ...s.dst, c: copy(s.dst.c) } : await surface(from);
    // aus dem Stand vor dem Strich kopieren, sonst verschmiert der Stempel seine eigene Spur
    s.src = s.srcS.c;
    return s;
  }

  /** Strich bis zum Punkt p (mm auf der Seite) weiterführen */
  to(p: Pt) {
    const a = this.last ?? p;
    const d = toPx(this.dst, p);
    const r = Math.max(1, this.opts.size / 2 / d.mmPerPx);
    const step = Math.max(1, r * 0.2) * d.mmPerPx;
    const len = Math.hypot(p[0] - a[0], p[1] - a[1]);
    const n = this.last ? Math.max(1, Math.ceil(len / step)) : 1;
    for (let k = 1; k <= n; k++) {
      const t = this.last ? k / n : 1;
      this.dab([a[0] + (p[0] - a[0]) * t, a[1] + (p[1] - a[1]) * t]);
    }
    this.last = p;
    this.dirty = true;
    if (!this.timer) this.timer = window.setTimeout(() => this.flush(), 90);
  }

  private dab(p: Pt) {
    const d = toPx(this.dst, p);
    const s = toPx(this.srcS, [p[0] + this.off[0], p[1] + this.off[1]]);
    const R = Math.max(1, this.opts.size / 2 / d.mmPerPx);
    const Rs = Math.max(1, this.opts.size / 2 / s.mmPerPx);
    const size = Math.ceil(R * 2);
    if (this.tmp.width !== size) this.tmp.width = this.tmp.height = size;
    const g = this.tmp.getContext('2d')!;
    g.globalCompositeOperation = 'copy';
    g.clearRect(0, 0, size, size);
    g.drawImage(this.src, s.x - Rs, s.y - Rs, Rs * 2, Rs * 2, 0, 0, size, size);
    g.globalCompositeOperation = 'destination-in';
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    const h = Math.min(0.99, Math.max(0, this.opts.hard));
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(h, 'rgba(0,0,0,1)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    this.dst.c.getContext('2d')!.drawImage(this.tmp, d.x - size / 2, d.y - size / 2);
  }

  private flush() {
    this.timer = 0;
    if (!this.dirty) return;
    this.dirty = false;
    this.dst.c.toBlob((b) => {
      if (!b) return;
      if (this.url) URL.revokeObjectURL(this.url);
      this.url = URL.createObjectURL(b);
      this.preview(this.url);
    }, 'image/jpeg', 0.8);
  }

  /** fertiges Bild als data-URL: JPEG, außer das Bild hat durchsichtige Stellen */
  finish(): string {
    window.clearTimeout(this.timer);
    if (this.url) URL.revokeObjectURL(this.url);
    const c = this.dst.c;
    const px = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
    let alpha = false;
    for (let i = 3; i < px.length; i += 4 * 7) if (px[i] < 250) {
      alpha = true;
      break;
    }
    return alpha ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.92);
  }
}

function copy(c: HTMLCanvasElement): HTMLCanvasElement {
  const x = document.createElement('canvas');
  x.width = c.width;
  x.height = c.height;
  x.getContext('2d')!.drawImage(c, 0, 0);
  return x;
}
