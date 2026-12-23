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

/** CSS clip-path für die Darstellung auf der Seite; Rand großzügig, damit weiche Pinsel nicht abgeschnitten werden */
export function clipCss(f: Frame): string | undefined {
  const c = f.clip;
  if (!c || (!c.in && !c.out?.length)) return undefined;
  const pt = (x: number, y: number) => `${round(x * 100)}% ${round(y * 100)}%`;
  const ring = (r: number[]) => Array.from({ length: r.length / 2 }, (_, k) => pt(r[2 * k], r[2 * k + 1]));
  const outer = c.in ? ring(c.in) : [pt(-0.5, -0.5), pt(1.5, -0.5), pt(1.5, 1.5), pt(-0.5, 1.5)];
  // Löcher über eine Brücke an den ersten Punkt hängen; mit evenodd bleiben sie frei
  const parts = [...outer, outer[0]];
  for (const h of c.out ?? []) {
    const r = ring(h);
    if (r.length < 3) continue;
    parts.push(...r, r[0], outer[0]);
  }
  return `polygon(evenodd, ${parts.join(', ')})`;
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
