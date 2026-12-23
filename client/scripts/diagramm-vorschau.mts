/**
 * Erzeugt die Vorschaubilder der ECharts-Formen für die Übersicht der Darstellungsformen als Index
 * (client/public/diagramme/vorschau.json). So muss die Übersicht ECharts und die Karten nicht laden;
 * das geschieht erst, wenn eine Form gewählt wird. Nach Änderungen an Beispielen oder Zeichnung neu erzeugen:
 *
 *   cd client && npx tsx scripts/diagramm-vorschau.mts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOMParser } from '@xmldom/xmldom';
import { ALL_FORMS, isEcKind } from '@/lib/infographic';
import { ecSvg, loadFor } from '@/components/infografik/ecRender';
import { THUMB_FONT, THUMB_PAL, thumbKey, thumbSize, thumbSpec } from '@/components/infografik/thumbSpec';

const pub = join(process.cwd(), 'public');
// ECharts liest Karten aus SVG mit DOMParser; die Karten kommen aus public/karten statt über das Netz
(globalThis as Record<string, unknown>).DOMParser = DOMParser;
globalThis.fetch = (async (u: string) => {
  const file = join(pub, String(u).replace(/^.*?\/karten\//, 'karten/').replace(/\?.*$/, ''));
  return new Response(readFileSync(file), { headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

/**
 * Kleiner machen: Vorschauen sind nur 160–240 Bildpunkte breit, ganze Zahlen genügen. In Pfaden fallen Punkte weg,
 * die auf denselben Bildpunkt fallen (Karten), dazu Leerraum.
 */
function shrink(svg: string, W: number, H: number) {
  // Karten: ECharts lässt die Pfade in Kartenkoordinaten und setzt eine Matrix; hier umrechnen, damit Runden passt
  svg = svg.replace(/ d="([^"]*)" transform="matrix\(([^)]*)\)"/g, (all, d: string, m: string) => {
    const [a, b, c, e, f, g] = m.split(/[ ,]+/).map(Number);
    if (!/^[MLZ\d\s.,-]*$/i.test(d)) return all;
    // je Ring: Punkte näher als 2 Bildpunkte am vorigen entfallen; Ringe ganz außerhalb des Bilds auch
    const rings = d.split(/Z/i).map((r) => [...r.matchAll(/(-?\d*\.?\d+)[ ,]+(-?\d*\.?\d+)/g)].map((q) => [a * +q[1] + c * +q[2] + f, b * +q[1] + e * +q[2] + g]));
    const parts: string[] = [];
    for (const r of rings) {
      if (r.length < 3 || r.every(([x, y]) => x < 0 || y < 0 || x > W || y > H)) continue;
      const k: number[][] = [r[0]];
      for (const p of r.slice(1)) if (Math.hypot(p[0] - k[k.length - 1][0], p[1] - k[k.length - 1][1]) >= 2) k.push(p);
      if (k.length >= 3) parts.push('M' + k.map(([x, y]) => `${Math.round(x)} ${Math.round(y)}`).join('L') + 'Z');
    }
    return ` d="${parts.join('')}"`;
  });
  svg = svg.replace(/ ecmeta_[a-z_]+="[^"]*"/g, '');
  const round = (t: string) => t.replace(/-?\d*\.\d+(e-?\d+)?/g, (n) => String(Math.round(Number(n))));
  svg = svg.replace(/ d="([^"]*)"/g, (_, d: string) => {
    const segs = round(d).match(/[A-Za-z][^A-Za-z]*/g) ?? [];
    const keep: string[] = [];
    let last = '';
    for (const g of segs) {
      const p = g.slice(1).trim().replace(/\s*,\s*|\s+/g, ' ');
      if (g[0] === 'L' && p === last) continue;
      keep.push(g[0] + p);
      if (g[0] === 'L' || g[0] === 'M') last = p;
    }
    // Flächen, die zu einem Punkt geworden sind, entfallen
    if (keep.length <= 3 && keep.every((k) => k[0] !== 'C' && k[0] !== 'A' && k[0] !== 'Q')) return ' d=""';
    return ` d="${keep.join('')}"`;
  });
  // eigene Kennungen, damit sie nicht mit live gezeichneten Diagrammen (zr0, zr1 …) zusammenfallen
  svg = svg.replace(/\bzr(\d+)-/g, 'cgv$1-');
  return round(svg).replace(/<path d=""[^>]*\/?>(<\/path>)?/g, '').replace(/\s+/g, ' ').replace(/> </g, '><');
}

const out: Record<string, string> = {};
for (const f of ALL_FORMS) {
  if (!isEcKind(f.kind)) continue;
  const c = thumbSpec(f.kind);
  await loadFor(c);
  const [w, h] = thumbSize(f.heavy);
  const svg = ecSvg(c, w, h, THUMB_PAL, THUMB_FONT, (x) => x);
  if (!svg) throw new Error('keine Vorschau für ' + f.kind);
  // nur der Inhalt: das Fenster setzt ihn in ein eigenes <svg>
  out[thumbKey(f.kind, w, h)] = shrink(svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, ''), w * 4, h * 4);
}
writeFileSync(join(pub, 'diagramme', 'vorschau.json'), JSON.stringify(out));
console.log(Object.keys(out).length, 'Vorschaubilder,', JSON.stringify(out).length, 'Zeichen');
