/**
 * Auswählen und Ausschneiden im Layout-Editor (Wunsch Jo, 23. Dezember 2026: „Natürlich brauchen wir auch ein
 * markieren und ausschneide werkzeug.“). Eine Auswahl ist ein Polygon auf der Seite (Rechteck oder Lasso, in mm).
 * Gemalte Striche, Formen und Bilder darunter werden nicht zerschnitten, sondern maskiert (Frame.clip): Ausschneiden
 * stanzt ein Loch in das Original und legt eine Kopie an, die nur den ausgewählten Teil zeigt und sich verschieben lässt.
 */
import type { Frame } from './layout';

type Pt = [number, number];
/**
 * Auswahl auf Seite pi: Ringe nach der Gerade-ungerade-Regel (lib/layoutSelect.ts). fid: wirkt nur auf dieses Element,
 * layer: nur auf diese Ebene; fehlt beides, auf alle Ebenen.
 */
export type Region = { pi: number; rings: Pt[][]; fid?: string; layer?: string };

/** Rahmen, die von der Auswahl betroffen sind: Formen, Striche und Bilder, nicht gedreht, nicht gesperrt */
export function cuttable(f: Frame, rings: Pt[][] | Pt[]): boolean {
  if (f.type !== 'shape' && f.type !== 'image') return false;
  if (f.rot || f.locked || f.hidden) return false;
  const all = (Array.isArray(rings[0]?.[0]) ? (rings as Pt[][]).flat() : (rings as Pt[]));
  if (!all.length) return false;
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  return Math.max(...xs) > f.x && Math.min(...xs) < f.x + f.w && Math.max(...ys) > f.y && Math.min(...ys) < f.y + f.h;
}

const rel = (f: Frame, poly: Pt[]) => poly.flatMap(([x, y]) => [round((x - f.x) / f.w), round((y - f.y) / f.h)]);
const round = (v: number) => Math.round(v * 1e4) / 1e4;
const asRings = (r: Pt[][] | Pt[]): Pt[][] => (Array.isArray(r[0]?.[0]) ? (r as Pt[][]) : [r as Pt[]]);

/** Loch in den Rahmen stanzen (Löschen, Ausschneiden); mehrere Ringe stanzen gemeinsam (Löcher darin bleiben) */
export function punch(f: Frame, poly: Pt[][] | Pt[]): Frame {
  const rs = asRings(poly);
  if (rs.length === 1) return { ...f, clip: { ...f.clip, out: [...(f.clip?.out ?? []), rel(f, rs[0])] } };
  return { ...f, clip: { ...f.clip, outR: [...(f.clip?.outR ?? []), rs.map((r) => rel(f, r))] } };
}
/** nur den ausgewählten Teil zeigen (Kopie beim Ausschneiden und Kopieren, Zuschneiden) */
export function keepOnly(f: Frame, poly: Pt[][] | Pt[]): Frame {
  const rs = asRings(poly);
  const { in: _i, inR: _r, ...rest } = f.clip ?? {};
  return { ...f, clip: rs.length === 1 ? { ...rest, in: rel(f, rs[0]) } : { ...rest, inR: rs.map((r) => rel(f, r)) } };
}

/**
 * Maske für die Darstellung auf der Seite (SVG als Bild): weiß bleibt, schwarz ist ausgeschnitten. Anders als ein
 * clip-path mit evenodd heben sich überlappende Löcher (mehrere Radierstriche) nicht gegenseitig auf. Die Maske reicht
 * von -50 % bis 150 %, damit weiche Pinsel über den Rahmen hinaus sichtbar bleiben.
 */
export function clipStyle(f: Frame): Record<string, string> | undefined {
  const c = f.clip;
  if (!c || (!c.in && !c.inR && !c.out?.length && !c.outR?.length)) return undefined;
  const pts = (r: number[]) => Array.from({ length: r.length / 2 }, (_, k) => `${round(r[2 * k])},${round(r[2 * k + 1])}`).join(' ');
  const d = (rs: number[][]) => rs.filter((r) => r.length >= 6).map((r) => 'M' + pts(r).replace(/ /g, 'L') + 'Z').join('');
  const keep = c.inR ? `<path d="${d(c.inR)}" fill-rule="evenodd" fill="#fff"/>` : c.in ? `<polygon points="${pts(c.in)}" fill="#fff"/>` : '<rect x="-0.5" y="-0.5" width="2" height="2" fill="#fff"/>';
  const holes =
    (c.out ?? []).filter((h) => h.length >= 6).map((h) => `<polygon points="${pts(h)}" fill="#000"/>`).join('') +
    (c.outR ?? []).map((g) => `<path d="${d(g)}" fill-rule="evenodd" fill="#000"/>`).join('');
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

/** zeigt der Rahmen am Punkt p (mm auf der Seite) etwas, oder ist die Stelle weggeschnitten? */
export function clipShows(f: Frame, p: [number, number]): boolean {
  const c = f.clip;
  if (!c) return true;
  const u = (p[0] - f.x) / f.w, v = (p[1] - f.y) / f.h;
  const poly = (r: number[]) => Array.from({ length: r.length / 2 }, (_, k) => [r[2 * k], r[2 * k + 1]] as [number, number]);
  const odd = (rs: number[][]) => rs.reduce((n, r) => n + (inPoly(u, v, poly(r)) ? 1 : 0), 0) % 2 === 1;
  if (c.in && !inPoly(u, v, poly(c.in))) return false;
  if (c.inR && !odd(c.inR)) return false;
  if (c.out?.some((h) => inPoly(u, v, poly(h)))) return false;
  if (c.outR?.some((g) => odd(g))) return false;
  return true;
}
