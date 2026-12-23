/**
 * Auswählen und Ausschneiden im Layout-Editor (Wunsch Jo, 23. Dezember 2026: „Natürlich brauchen wir auch ein
 * markieren und ausschneide werkzeug.“). Eine Auswahl ist ein Polygon auf der Seite (Rechteck oder Lasso, in mm).
 * Gemalte Striche, Formen und Bilder darunter werden nicht zerschnitten, sondern maskiert (Frame.clip): Ausschneiden
 * stanzt ein Loch in das Original und legt eine Kopie an, die nur den ausgewählten Teil zeigt und sich verschieben lässt.
 */
import type { Frame } from './layout';

export type Region = { pi: number; poly: [number, number][] };

/** Rahmen, die von der Auswahl betroffen sind: Formen, Striche und Bilder, nicht gedreht, nicht gesperrt */
export function cuttable(f: Frame, poly: [number, number][]): boolean {
  if (f.type !== 'shape' && f.type !== 'image') return false;
  if (f.rot || f.locked || f.hidden) return false;
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  return Math.max(...xs) > f.x && Math.min(...xs) < f.x + f.w && Math.max(...ys) > f.y && Math.min(...ys) < f.y + f.h;
}

const rel = (f: Frame, poly: [number, number][]) => poly.flatMap(([x, y]) => [round((x - f.x) / f.w), round((y - f.y) / f.h)]);
const round = (v: number) => Math.round(v * 1e4) / 1e4;

/** Loch in den Rahmen stanzen (Löschen, Ausschneiden) */
export function punch(f: Frame, poly: [number, number][]): Frame {
  return { ...f, clip: { ...f.clip, out: [...(f.clip?.out ?? []), rel(f, poly)] } };
}
/** nur den ausgewählten Teil zeigen (Kopie beim Ausschneiden und Kopieren, Zuschneiden) */
export function keepOnly(f: Frame, poly: [number, number][]): Frame {
  return { ...f, clip: { ...f.clip, in: rel(f, poly) } };
}

/**
 * Maske für die Darstellung auf der Seite (SVG als Bild): weiß bleibt, schwarz ist ausgeschnitten. Anders als ein
 * clip-path mit evenodd heben sich überlappende Löcher (mehrere Radierstriche) nicht gegenseitig auf. Die Maske reicht
 * von -50 % bis 150 %, damit weiche Pinsel über den Rahmen hinaus sichtbar bleiben.
 */
export function clipStyle(f: Frame): Record<string, string> | undefined {
  const c = f.clip;
  if (!c || (!c.in && !c.out?.length)) return undefined;
  const pts = (r: number[]) => Array.from({ length: r.length / 2 }, (_, k) => `${round(r[2 * k])},${round(r[2 * k + 1])}`).join(' ');
  const keep = c.in ? `<polygon points="${pts(c.in)}" fill="#fff"/>` : '<rect x="-0.5" y="-0.5" width="2" height="2" fill="#fff"/>';
  const holes = (c.out ?? []).filter((h) => h.length >= 6).map((h) => `<polygon points="${pts(h)}" fill="#000"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-0.5 -0.5 2 2" preserveAspectRatio="none">${keep}${holes}</svg>`;
  const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  const m = { image: url, size: '200% 200%', position: 'center', repeat: 'no-repeat', clip: 'no-clip', mode: 'luminance' };
  return {
    maskImage: m.image, maskSize: m.size, maskPosition: m.position, maskRepeat: m.repeat, maskClip: m.clip, maskMode: m.mode,
    WebkitMaskImage: m.image, WebkitMaskSize: m.size, WebkitMaskPosition: m.position, WebkitMaskRepeat: m.repeat, WebkitMaskClip: m.clip,
  };
}

/** Punkt im Polygon (Füllen, Treffer) */
export function inPoly(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
