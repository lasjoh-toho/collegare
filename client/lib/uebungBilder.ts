/**
 * Bilder in Übungen automatisch verkleinern (Wunsch Jo, 26. Dezember 2026). Zwei Sorten mit eigenem Maß:
 * - Hintergrund: Bild über der Aufgabe und das Bild bei „Bild markieren“, groß und scharf genug zum Erkunden,
 * - Objekt: Bild auf einem Kärtchen, klein.
 * Ist das Ergebnis zu groß, sinkt erst die JPEG-Qualität, dann die Kantenlänge, bis es ins Maß passt. Durchsichtige
 * Bilder werden WebP (sonst PNG) mit Alphakanal, SVG bleibt SVG.
 * Grenzen gelten je Aufgabe (eine „Karte“), nicht für die ganze Übung.
 */
import type { Task, UebungDoc } from './uebung';

export type BildArt = 'hintergrund' | 'objekt';
export const BILD_MASS: Record<BildArt, { px: number; bytes: number }> = {
  hintergrund: { px: 1600, bytes: 450_000 },
  objekt: { px: 640, bytes: 110_000 },
};
/** Höchstens so groß darf eine Aufgabe samt Bildern und Tönen sein (Zeichen im gespeicherten Text) */
export const TASK_MAX = 2_500_000;
/** Und so groß die ganze Übung (Datenbank und Speichern im Hintergrund bleiben flink) */
export const UEBUNG_MAX = 12_000_000;

const loadImg = (src: string) =>
  new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = src;
  });

/** Hat das Bild durchsichtige Stellen? (PNG, WebP, GIF mit Alphakanal; Stichprobe auf kleiner Fläche) */
function transparent(img: HTMLImageElement): boolean {
  const k = Math.min(1, 160 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * k));
  c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, c.width, c.height);
  try {
    const d = g.getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  } catch {
    // fremdes Bild ohne Freigabe: lieber als undurchsichtig behandeln
  }
  return false;
}

function draw(img: HTMLImageElement, px: number, alpha = false): HTMLCanvasElement {
  const k = Math.min(1, px / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * k));
  c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const g = c.getContext('2d')!;
  if (!alpha) {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
  }
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

/** Bild (Datei oder data:-Adresse) passend verkleinern; Ergebnis als data:-Adresse (JPEG) */
export async function bildEinpassen(src: Blob | string, art: BildArt): Promise<string> {
  // SVG bleibt Vektorgrafik mit Transparenz (z. B. für wachsende Bilder am Zeitstrahl), solange es nicht zu groß ist
  const svgMax = 300_000;
  if (typeof src !== 'string' && src.type === 'image/svg+xml' && src.size <= svgMax) return blobToDataUrlText(src);
  if (typeof src === 'string' && src.startsWith('data:image/svg') && src.length * 0.75 <= svgMax) return src;
  const url = typeof src === 'string' ? src : URL.createObjectURL(src);
  try {
    const img = await loadImg(url);
    const { px, bytes } = BILD_MASS[art];
    // durchsichtige Bilder (z. B. freigestellte PNG) behalten ihren Alphakanal: WebP, sonst PNG (Jo, 27. Dezember 2026)
    const alpha = transparent(img);
    let side = px;
    let out = '';
    for (let round = 0; round < 6; round++) {
      const c = draw(img, side, alpha);
      if (alpha) {
        for (const q of [0.85, 0.72, 0.6]) {
          out = c.toDataURL('image/webp', q);
          if (!out.startsWith('data:image/webp')) out = c.toDataURL('image/png');
          if (out.length * 0.75 <= bytes) return out;
          if (out.startsWith('data:image/png')) break;
        }
        side = Math.round(Math.min(side, Math.max(c.width, c.height)) * 0.8);
        continue;
      }
      for (const q of [0.82, 0.7, 0.58]) {
        out = c.toDataURL('image/jpeg', q);
        if (out.length * 0.75 <= bytes) return out;
      }
      side = Math.round(Math.min(side, Math.max(c.width, c.height)) * 0.8);
    }
    return out;
  } finally {
    if (typeof src !== 'string') URL.revokeObjectURL(url);
  }
}

const blobToDataUrlText = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });

/** Ist dieses eingebettete Bild größer als sein Maß? */
const zuGross = (v: unknown, art: BildArt): v is string => typeof v === 'string' && v.startsWith('data:image/') && !v.startsWith('data:image/svg') && v.length * 0.75 > BILD_MASS[art].bytes * 1.15;

/** Alle zu großen Bilder einer Aufgabe nachträglich verkleinern (z. B. aus älteren Übungen oder Importen) */
export async function aufgabeVerkleinern(t: Task): Promise<Task> {
  const copy = JSON.parse(JSON.stringify(t)) as Task & Record<string, unknown>;
  const jobs: Promise<void>[] = [];
  const fix = (rec: Record<string, unknown>, key: string, art: BildArt) => {
    if (zuGross(rec[key], art)) jobs.push(bildEinpassen(rec[key] as string, art).then((s) => void (rec[key] = s), () => undefined));
  };
  fix(copy, 'img', 'hintergrund');
  fix(copy, 'image', 'hintergrund');
  if (copy.bg) fix(copy.bg as Record<string, unknown>, 'img', 'hintergrund');
  const visit = (o: unknown, top: boolean) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) return o.forEach((x) => visit(x, false));
    const rec = o as Record<string, unknown>;
    if (!top) fix(rec, 'img', 'objekt');
    for (const [k, v] of Object.entries(rec)) if (k !== 'img' && k !== 'image' && !(top && k === 'bg') && v && typeof v === 'object') visit(v, false);
  };
  visit(copy, true);
  await Promise.all(jobs);
  return copy;
}

export const taskSize = (t: Task) => JSON.stringify(t).length;

/** Übung ins Maß bringen: zu große Aufgaben verkleinern; meldet, welche (Nummern ab 1) trotzdem zu groß bleiben */
export async function uebungEinpassen(doc: UebungDoc): Promise<{ doc: UebungDoc; changed: boolean; tooBig: number[] }> {
  let changed = false;
  const tasks = await Promise.all(
    doc.tasks.map(async (t) => {
      if (taskSize(t) <= TASK_MAX && JSON.stringify(doc).length <= UEBUNG_MAX) return t;
      const n = await aufgabeVerkleinern(t);
      if (taskSize(n) < taskSize(t)) changed = true;
      return taskSize(n) < taskSize(t) ? n : t;
    }),
  );
  const next = changed ? { ...doc, tasks } : doc;
  return { doc: next, changed, tooBig: tasks.flatMap((t, i) => (taskSize(t) > TASK_MAX ? [i + 1] : [])) };
}
