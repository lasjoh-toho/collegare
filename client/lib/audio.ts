/**
 * Ton bearbeiten im Browser (Audioeditor, Wunsch Jo, 7. Dezember 2026): Kanäle als Float32Array, Schnitt, Stille,
 * Blenden, Lautstärke, Normalisieren, Umrechnen der Abtastrate und WAV schreiben. Ohne Abhängigkeiten; das
 * Entschlüsseln von MP3, M4A, OGG und WebM übernimmt der Browser (decodeAudioData).
 */

export interface Clip {
  rate: number;
  /** ein oder zwei Kanäle, gleich lang */
  ch: Float32Array[];
}

export const clipLength = (c: Clip) => c.ch[0]?.length ?? 0;
export const clipSeconds = (c: Clip) => clipLength(c) / c.rate;
export const emptyClip = (rate = 44100, channels = 1): Clip => ({ rate, ch: Array.from({ length: channels }, () => new Float32Array(0)) });

let ctx: AudioContext | null = null;
export function audioContext(): AudioContext {
  if (!ctx) ctx = new AudioContext();
  return ctx;
}

export async function decode(data: ArrayBuffer): Promise<Clip> {
  const buf = await audioContext().decodeAudioData(data.slice(0));
  const ch = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, i) => new Float32Array(buf.getChannelData(i)));
  return { rate: buf.sampleRate, ch };
}

export function toAudioBuffer(c: Clip): AudioBuffer {
  const n = Math.max(1, clipLength(c));
  const buf = audioContext().createBuffer(c.ch.length, n, c.rate);
  c.ch.forEach((d, i) => buf.copyToChannel(d as Float32Array<ArrayBuffer>, i));
  return buf;
}

const clampRange = (c: Clip, a: number, b: number): [number, number] => {
  const n = clipLength(c);
  const s = Math.max(0, Math.min(n, Math.round(Math.min(a, b))));
  const e = Math.max(0, Math.min(n, Math.round(Math.max(a, b))));
  return [s, e];
};

export function slice(c: Clip, a: number, b: number): Clip {
  const [s, e] = clampRange(c, a, b);
  return { rate: c.rate, ch: c.ch.map((d) => d.slice(s, e)) };
}

export function remove(c: Clip, a: number, b: number): Clip {
  const [s, e] = clampRange(c, a, b);
  return {
    rate: c.rate,
    ch: c.ch.map((d) => {
      const out = new Float32Array(d.length - (e - s));
      out.set(d.subarray(0, s), 0);
      out.set(d.subarray(e), s);
      return out;
    }),
  };
}

/** Kanäle und Abtastrate eines eingefügten Stücks an das Ziel anpassen */
export function conform(piece: Clip, like: Clip): Clip {
  let p = piece.rate === like.rate ? piece : resample(piece, like.rate);
  if (p.ch.length !== like.ch.length) p = { rate: p.rate, ch: like.ch.map((_, i) => p.ch[Math.min(i, p.ch.length - 1)]) };
  return p;
}

export function insert(c: Clip, at: number, piece0: Clip): Clip {
  const piece = conform(piece0, c);
  const [s] = clampRange(c, at, at);
  return {
    rate: c.rate,
    ch: c.ch.map((d, i) => {
      const out = new Float32Array(d.length + piece.ch[i].length);
      out.set(d.subarray(0, s), 0);
      out.set(piece.ch[i], s);
      out.set(d.subarray(s), s + piece.ch[i].length);
      return out;
    }),
  };
}

/** Bereich durch neues Stück ersetzen (z. B. Aufnahme über eine Markierung) */
export function replace(c: Clip, a: number, b: number, piece: Clip): Clip {
  const [s] = clampRange(c, a, b);
  return insert(remove(c, a, b), s, piece);
}

export function silenceClip(seconds: number, like: Clip): Clip {
  const n = Math.max(0, Math.round(seconds * like.rate));
  return { rate: like.rate, ch: like.ch.map(() => new Float32Array(n)) };
}

/** Werte im Bereich mit einer Funktion der relativen Lage (0…1) verändern */
function shape(c: Clip, a: number, b: number, f: (v: number, t: number) => number): Clip {
  const [s, e] = clampRange(c, a, b);
  const len = Math.max(1, e - s - 1);
  return {
    rate: c.rate,
    ch: c.ch.map((d) => {
      const out = new Float32Array(d);
      for (let i = s; i < e; i++) out[i] = Math.max(-1, Math.min(1, f(d[i], (i - s) / len)));
      return out;
    }),
  };
}

export const gain = (c: Clip, a: number, b: number, factor: number) => shape(c, a, b, (v) => v * factor);
export const mute = (c: Clip, a: number, b: number) => shape(c, a, b, () => 0);
export const fadeIn = (c: Clip, a: number, b: number) => shape(c, a, b, (v, t) => v * t * t);
export const fadeOut = (c: Clip, a: number, b: number) => shape(c, a, b, (v, t) => v * (1 - t) * (1 - t));

export function peak(c: Clip, a = 0, b = clipLength(c)): number {
  const [s, e] = clampRange(c, a, b);
  let p = 0;
  for (const d of c.ch) for (let i = s; i < e; i++) p = Math.max(p, Math.abs(d[i]));
  return p;
}

/** Lautstärke so anheben, dass die lauteste Stelle bei 95 % liegt */
export function normalize(c: Clip, a: number, b: number): Clip {
  const p = peak(c, a, b);
  return p > 0.0001 ? gain(c, a, b, 0.95 / p) : c;
}

/** Stille am Anfang und Ende abschneiden (unter etwa −40 dB) */
export function trimSilence(c: Clip, threshold = 0.01): Clip {
  const n = clipLength(c);
  const loud = (i: number) => c.ch.some((d) => Math.abs(d[i]) > threshold);
  let s = 0;
  while (s < n && !loud(s)) s++;
  let e = n;
  while (e > s && !loud(e - 1)) e--;
  const pad = Math.round(c.rate * 0.05);
  return slice(c, Math.max(0, s - pad), Math.min(n, e + pad));
}

/** Rückwärts (für Hörrätsel) */
export function reverse(c: Clip, a: number, b: number): Clip {
  const [s, e] = clampRange(c, a, b);
  return {
    rate: c.rate,
    ch: c.ch.map((d) => {
      const out = new Float32Array(d);
      out.subarray(s, e).reverse();
      return out;
    }),
  };
}

/** Abtastrate umrechnen (lineare Interpolation, vorher einfacher Tiefpass beim Verkleinern) */
export function resample(c: Clip, rate: number): Clip {
  if (rate === c.rate) return c;
  const k = c.rate / rate;
  const n = Math.max(0, Math.floor(clipLength(c) / k));
  return {
    rate,
    ch: c.ch.map((d0) => {
      let d = d0;
      if (k > 1) {
        // gleitender Mittelwert über k Werte gegen Aliasing
        const w = Math.max(1, Math.round(k));
        d = new Float32Array(d0.length);
        let sum = 0;
        for (let i = 0; i < d0.length; i++) {
          sum += d0[i];
          if (i >= w) sum -= d0[i - w];
          d[i] = sum / Math.min(i + 1, w);
        }
      }
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const x = i * k;
        const j = Math.floor(x);
        const f = x - j;
        out[i] = (d[j] ?? 0) * (1 - f) + (d[j + 1] ?? d[j] ?? 0) * f;
      }
      return out;
    }),
  };
}

export const toMono = (c: Clip): Clip => (c.ch.length < 2 ? c : { rate: c.rate, ch: [c.ch[0].map((v, i) => (v + c.ch[1][i]) / 2)] });

/** WAV (PCM, 16 Bit) schreiben */
export function encodeWav(c: Clip): Blob {
  const n = clipLength(c);
  const chs = c.ch.length;
  const bytes = n * chs * 2;
  const buf = new ArrayBuffer(44 + bytes);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + bytes, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, chs, true);
  v.setUint32(24, c.rate, true);
  v.setUint32(28, c.rate * chs * 2, true);
  v.setUint16(32, chs * 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, bytes, true);
  let o = 44;
  for (let i = 0; i < n; i++)
    for (let k = 0; k < chs; k++) {
      const s = Math.max(-1, Math.min(1, c.ch[k][i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  return new Blob([buf], { type: 'audio/wav' });
}

/** Ausgabe für Übungen und Material: Sprache klein (Mono, 22,05 kHz), Musik in CD-Qualität */
export function forExport(c: Clip, quality: 'speech' | 'music'): Clip {
  return quality === 'speech' ? resample(toMono(c), 22050) : resample(c, 44100);
}

export const wavBytes = (c: Clip) => 44 + clipLength(c) * c.ch.length * 2;

export function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
}

/** Spitzenwerte je Bildpunkt für die Wellenform: [min, max] im Bereich ab start, je Spalte spp Werte */
export function peaks(c: Clip, start: number, spp: number, cols: number): Float32Array {
  const out = new Float32Array(cols * 2);
  const n = clipLength(c);
  for (let x = 0; x < cols; x++) {
    const s = Math.floor(start + x * spp);
    const e = Math.min(n, Math.floor(start + (x + 1) * spp));
    let lo = 0;
    let hi = 0;
    const step = Math.max(1, Math.floor((e - s) / 400));
    for (const d of c.ch)
      for (let i = s; i < e; i += step) {
        const v = d[i];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    out[x * 2] = lo;
    out[x * 2 + 1] = hi;
  }
  return out;
}

export function fmtTime(sec: number, fine = true): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${fine ? r.toFixed(1).padStart(4, '0') : String(Math.floor(r)).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Mehrere Spuren (Wunsch Jo, 8. Dezember 2026): jede Spur hat ihren Ton, einen Versatz auf der Zeitleiste,
// Lautstärke, stumm und solo. Abgespielt und gespeichert wird die Mischung.

export const PROJECT_RATE = 44100;

export interface Track {
  id: string;
  name: string;
  clip: Clip;
  /** Beginn auf der Zeitleiste in Proben (PROJECT_RATE) */
  offset: number;
  /** 0 … 2 */
  vol: number;
  mute: boolean;
  solo: boolean;
}

export const trackEnd = (t: Track) => t.offset + clipLength(t.clip);
export const projectLength = (tracks: Track[]) => tracks.reduce((m, t) => Math.max(m, trackEnd(t)), 0);

/** Spuren zusammenmischen (Stereo, sobald eine Spur Stereo ist); begrenzt weich gegen Übersteuern */
export function mix(tracks: Track[], from = 0, to = projectLength(tracks)): Clip {
  const anySolo = tracks.some((t) => t.solo);
  const live = tracks.filter((t) => !t.mute && (!anySolo || t.solo) && clipLength(t.clip));
  const chs = live.some((t) => t.clip.ch.length > 1) ? 2 : 1;
  const n = Math.max(0, to - from);
  const out = Array.from({ length: chs }, () => new Float32Array(n));
  for (const t of live) {
    const c = t.clip.rate === PROJECT_RATE ? t.clip : resample(t.clip, PROJECT_RATE);
    const len = clipLength(c);
    const s = Math.max(from, t.offset);
    const e = Math.min(to, t.offset + len);
    for (let k = 0; k < chs; k++) {
      const src = c.ch[Math.min(k, c.ch.length - 1)];
      const dst = out[k];
      for (let i = s; i < e; i++) dst[i - from] += src[i - t.offset] * t.vol;
    }
  }
  for (const d of out) for (let i = 0; i < d.length; i++) if (d[i] > 1 || d[i] < -1) d[i] = Math.tanh(d[i]);
  return { rate: PROJECT_RATE, ch: out };
}

// ---------------------------------------------------------------------------------------------------------------
// Einzelspuren speichern (8. Dezember 2026): „CGSP“ + Länge der Beschreibung (uint32 LE) + JSON + je Spur 16-Bit-PCM,
// Kanäle hintereinander. Die Mischung liegt daneben als WAV im Material, damit Lernende sie wie jede Datei hören.

interface TrackHead {
  id: string;
  name: string;
  offset: number;
  vol: number;
  mute: boolean;
  solo: boolean;
  rate: number;
  channels: number;
  samples: number;
}

export function packTracks(tracks: Track[]): Blob {
  const heads: TrackHead[] = tracks.map((t) => ({ id: t.id, name: t.name, offset: t.offset, vol: t.vol, mute: t.mute, solo: t.solo, rate: t.clip.rate, channels: t.clip.ch.length, samples: clipLength(t.clip) }));
  const json = new TextEncoder().encode(JSON.stringify({ version: 1, tracks: heads }));
  const head = new Uint8Array(8);
  head.set([0x43, 0x47, 0x53, 0x50]);
  new DataView(head.buffer).setUint32(4, json.length, true);
  const parts: BlobPart[] = [head, json];
  for (const t of tracks)
    for (const ch of t.clip.ch) {
      const pcm = new Int16Array(ch.length);
      for (let i = 0; i < ch.length; i++) {
        const v = Math.max(-1, Math.min(1, ch[i]));
        pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
      }
      parts.push(pcm.buffer);
    }
  return new Blob(parts, { type: 'application/octet-stream' });
}

export function unpackTracks(buf: ArrayBuffer): Track[] | null {
  const b = new Uint8Array(buf);
  if (b.length < 8 || String.fromCharCode(b[0], b[1], b[2], b[3]) !== 'CGSP') return null;
  const len = new DataView(buf).getUint32(4, true);
  let meta: { tracks?: TrackHead[] };
  try {
    meta = JSON.parse(new TextDecoder().decode(b.subarray(8, 8 + len)));
  } catch {
    return null;
  }
  if (!Array.isArray(meta.tracks)) return null;
  let pos = 8 + len;
  const out: Track[] = [];
  for (const h of meta.tracks) {
    const ch: Float32Array[] = [];
    for (let k = 0; k < Math.max(1, Math.min(2, h.channels | 0)); k++) {
      const n = Math.max(0, h.samples | 0);
      if (pos + n * 2 > b.length) return null;
      // Kopie, weil Int16Array eine gerade Startposition verlangt
      const pcm = new Int16Array(b.slice(pos, pos + n * 2).buffer);
      const f = new Float32Array(n);
      for (let i = 0; i < n; i++) f[i] = pcm[i] / (pcm[i] < 0 ? 0x8000 : 0x7fff);
      ch.push(f);
      pos += n * 2;
    }
    out.push({ id: String(h.id), name: String(h.name ?? ''), offset: Math.max(0, h.offset | 0), vol: Number.isFinite(h.vol) ? h.vol : 1, mute: !!h.mute, solo: !!h.solo, clip: { rate: h.rate || PROJECT_RATE, ch } });
  }
  return out;
}
