/**
 * Farbverläufe als Farbwert: `grad:linear:90:paper@0,accent@100` oder `grad:radial:0:#fff@0,#000@100`.
 * Stopps sind Farben des Schemas (ink, accent …) oder Hex-Farben. So bleibt jede Füllung ein einfacher Text.
 */
export type Grad = { type: 'linear' | 'radial'; angle: number; stops: { c: string; at: number }[] };

export function parseGrad(v: string | undefined): Grad | null {
  if (!v?.startsWith('grad:')) return null;
  const [, type, angle, list] = v.split(':');
  const stops = (list ?? '')
    .split(',')
    .map((s) => {
      const [c, at] = s.split('@');
      return { c, at: Math.max(0, Math.min(100, Number(at) || 0)) };
    })
    .filter((s) => s.c);
  if (stops.length < 2) return null;
  return { type: type === 'radial' ? 'radial' : 'linear', angle: Number(angle) || 0, stops: stops.sort((a, b) => a.at - b.at) };
}

export const formatGrad = (g: Grad) => `grad:${g.type}:${Math.round(g.angle)}:${[...g.stops].sort((a, b) => a.at - b.at).map((s) => `${s.c}@${Math.round(s.at)}`).join(',')}`;

/** CSS-Hintergrund; res löst Farben des Schemas auf */
export function gradCss(g: Grad, res: (c: string) => string | undefined): string {
  const st = g.stops.map((s) => `${res(s.c) ?? s.c} ${s.at}%`).join(', ');
  return g.type === 'radial' ? `radial-gradient(circle closest-side, ${st})` : `linear-gradient(${g.angle}deg, ${st})`;
}

/** SVG-Verlauf (in objectBoundingBox) mit gleicher Richtung wie CSS */
export function gradSvg(id: string, g: Grad, res: (c: string) => string | undefined) {
  const stops = g.stops.map((s) => ({ offset: `${s.at}%`, color: res(s.c) ?? s.c }));
  if (g.type === 'radial') return { kind: 'radial' as const, id, stops };
  // CSS: 0deg = nach oben, 90deg = nach rechts
  const a = ((g.angle - 90) * Math.PI) / 180;
  const dx = Math.cos(a) / 2, dy = Math.sin(a) / 2;
  return { kind: 'linear' as const, id, stops, x1: 0.5 - dx, y1: 0.5 - dy, x2: 0.5 + dx, y2: 0.5 + dy };
}
