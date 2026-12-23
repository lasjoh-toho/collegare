/**
 * Folien aus Bento übernehmen (Wunsch Jo, 23. Dezember 2026: Einfügen → Import → „slides from Bento“). Liest die
 * Präsentationen des Projekts (dieselbe Liste wie die Seite „Folien“) und macht aus einer Folie entweder Rahmen für den
 * Layout-Editor (Text bleibt Text, Bilder bleiben Bilder) oder ein SVG-Bild der ganzen Folie (Vorschau, Arbeitsblatt).
 * Der Kern liest nur das JSON der Präsentation; kein Code aus Bento.
 */
import { get } from './api';
import { baseSize, gridLines, uid, type Frame, type LayoutDoc, type Story } from './layout';

type J = Record<string, any>;
export type BentoDeckRef = { docId: number; title: string; owner: string };
export type BentoDeck = { size: { width: number; height: number }; slides: J[]; assets: Record<string, string>; theme?: J; title?: string };

export async function bentoDecks(projectId: number): Promise<BentoDeckRef[]> {
  const r = await get<{ decks: { docId: number; title: string; owner: string }[] }>(`/api/projects/${projectId}/folien`);
  return (r.decks ?? []).map((d) => ({ docId: d.docId, title: d.title, owner: d.owner }));
}

export async function bentoDeck(docId: number): Promise<BentoDeck> {
  const d = await get<J>(`/api/documents/${docId}/bento.json`);
  return { size: { width: Number(d.size?.width) || 1280, height: Number(d.size?.height) || 720 }, slides: (d.slides ?? []).filter((s: J) => !s.stateOf && !s.hidden), assets: d.assets ?? {}, theme: d.theme, title: d.title };
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const num = (v: unknown, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const color = (v: unknown): string | undefined => (typeof v === 'string' && v && v !== 'none' && v !== 'transparent' ? v : undefined);

/** Bildquelle eines Elements: Asset, data-URL oder rohes SVG */
function imageSrc(deck: BentoDeck, e: J): string | null {
  let src = e.type === 'svg' ? (typeof e.markup === 'string' ? e.markup : '') : String(e.src ?? '');
  const key = e.type === 'svg' ? e.asset : src.startsWith('asset:') ? src.slice(6) : null;
  if (key && deck.assets[key]) src = String(deck.assets[key]);
  if (/^\s*<svg[\s>]/i.test(src)) return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(src);
  return /^(data:|https?:|\/)/.test(src) ? src : null;
}

/** Text ohne Bento-Felder ({{page}} usw.) und ohne Stile, die im Layout stören */
function cleanHtml(html: string): string {
  return html
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/\s(class|contenteditable|data-[\w-]+)="[^"]*"/g, '')
    .trim();
}

/**
 * Folie als Rahmen für Seite pi, in den Satzspiegel eingepasst (Seitenverhältnis bleibt). Der Folienhintergrund wird
 * ein Rechteck dahinter. Tabellen und Videos zählen als übersprungen.
 */
export function slideToFrames(d: LayoutDoc, pi: number, deck: BentoDeck, slide: J): { frames: Frame[]; stories: Story[]; skipped: number } {
  const g = gridLines(d, pi);
  const W = deck.size.width, H = deck.size.height;
  const k = Math.min((g.r - g.l) / W, (g.b - g.t) / H);
  const ox = g.l + (g.r - g.l - W * k) / 2;
  const oy = g.t;
  const frames: Frame[] = [];
  const stories: Story[] = [];
  let skipped = 0;
  const bg = color(slide.background) ?? color(deck.theme?.background);
  if (bg && bg.toLowerCase() !== '#fff' && bg.toLowerCase() !== '#ffffff') frames.push({ id: uid(), type: 'shape', shape: 'rect', x: ox, y: oy, w: W * k, h: H * k, fill: bg });
  const base = baseSize(d);
  for (const e of (slide.elements ?? []) as J[]) {
    if (e.hidden) continue;
    const box = { x: ox + num(e.x) * k, y: oy + num(e.y) * k, w: Math.max(1, num(e.w, 100) * k), h: Math.max(1, num(e.h, 40) * k) };
    const rot = num(e.rotation) ? Math.round(num(e.rotation) * 10) / 10 : undefined;
    const opacity = e.opacity !== undefined && num(e.opacity, 1) < 1 ? Math.round(num(e.opacity, 1) * 100) : undefined;
    if (e.type === 'text') {
      if (!e.html || (e.placeholder && !String(e.html).replace(/<[^>]+>/g, '').trim())) continue;
      const size = Math.max(4, Math.round(num(e.fontSize, 24) * k * 2.835 * 2) / 2);
      const sid = uid();
      const f: Frame = { id: uid(), type: 'text', ...box, rot, opacity, story: sid, cols: 1, gap: d.grid.gutter };
      const fam = typeof e.fontFamily === 'string' ? e.fontFamily.split(',')[0].replace(/["']/g, '').trim() : '';
      stories.push({ id: sid, html: cleanHtml(String(e.html)) || '<p></p>', frames: [f.id], font: fam || 'inter', size: size || base, lead: num(e.lineHeight, 1.25) || 1.25, align: (['left', 'center', 'right', 'justify'].includes(e.align) ? e.align : 'left') as Story['align'], color: color(e.color) } as Story);
      if (color(e.fill)) f.fill = e.fill;
      frames.push(f);
    } else if (e.type === 'image' || e.type === 'svg') {
      const src = imageSrc(deck, e);
      if (!src) {
        skipped++;
        continue;
      }
      frames.push({ id: uid(), type: 'image', ...box, rot, opacity, src, fit: e.fit === 'cover' ? 'cover' : 'contain', alt: typeof e.alt === 'string' ? e.alt : undefined });
    } else if (e.type === 'shape') {
      const sh = String(e.shape);
      const sw = num(e.strokeWidth) ? Math.round(num(e.strokeWidth) * k * 2.835 * 100) / 100 : undefined;
      if (sh === 'line') {
        frames.push({ id: uid(), type: 'shape', shape: 'path', x: box.x, y: box.y + box.h / 2, w: box.w, h: 0.01, pts: [0, 0, 1, 0], stroke: color(e.stroke) ?? color(e.fill) ?? 'ink', sw: sw ?? 1, rot, opacity, arrow: e.lineEnd === 'arrow' || e.lineEnd === 'triangle' || undefined } as Frame);
      } else if (sh === 'rect' || sh === 'ellipse' || sh === 'circle' || sh === 'triangle' || sh === 'star') {
        frames.push({ id: uid(), type: 'shape', shape: sh === 'circle' ? 'ellipse' : (sh as Frame['shape']), ...box, rot, opacity, fill: color(e.fill), stroke: color(e.stroke), sw, radius: sh === 'rect' && num(e.radius) ? num(e.radius) * k : undefined });
      } else skipped++;
    } else skipped++;
  }
  return { frames, stories, skipped };
}

/** ganze Folie als SVG-Bild (Vorschau, Arbeitsblatt); Text über foreignObject */
export function slideSvg(deck: BentoDeck, slide: J): string {
  const W = deck.size.width, H = deck.size.height;
  const bg = color(slide.background) ?? color(deck.theme?.background) ?? '#fff';
  const parts: string[] = [`<rect width="${W}" height="${H}" fill="${esc(bg)}"/>`];
  for (const e of (slide.elements ?? []) as J[]) {
    if (e.hidden) continue;
    const x = num(e.x), y = num(e.y), w = num(e.w, 100), h = num(e.h, 40);
    const tr = num(e.rotation) ? ` transform="rotate(${num(e.rotation)} ${x + w / 2} ${y + h / 2})"` : '';
    const op = e.opacity !== undefined ? ` opacity="${num(e.opacity, 1)}"` : '';
    if (e.type === 'text') {
      if (!e.html || e.placeholder) continue;
      const style = `font-size:${num(e.fontSize, 24)}px;font-family:${esc(String(e.fontFamily ?? 'Inter, sans-serif'))};color:${esc(color(e.color) ?? '#111')};text-align:${esc(String(e.align ?? 'left'))};line-height:${num(e.lineHeight, 1.25)};${color(e.fill) ? `background:${esc(e.fill)};` : ''}width:100%;height:100%;overflow:hidden;margin:0`;
      const html = cleanHtml(String(e.html)).replace(/<br>/g, '<br/>');
      parts.push(`<foreignObject x="${x}" y="${y}" width="${w}" height="${h}"${tr}${op}><div xmlns="http://www.w3.org/1999/xhtml" style="${style}">${html}</div></foreignObject>`);
    } else if (e.type === 'image' || e.type === 'svg') {
      const src = imageSrc(deck, e);
      if (src) parts.push(`<image href="${esc(src)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="${e.fit === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet'}"${tr}${op}/>`);
    } else if (e.type === 'shape') {
      const fill = color(e.fill) ?? 'none', stroke = color(e.stroke) ?? 'none', sw = num(e.strokeWidth);
      const a = `fill="${esc(fill)}" stroke="${esc(stroke)}" stroke-width="${sw}"${tr}${op}`;
      if (e.shape === 'ellipse' || e.shape === 'circle') parts.push(`<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" ${a}/>`);
      else if (e.shape === 'line') parts.push(`<line x1="${x}" y1="${y + h / 2}" x2="${x + w}" y2="${y + h / 2}" stroke="${esc(color(e.stroke) ?? color(e.fill) ?? '#111')}" stroke-width="${sw || 2}"${tr}${op}/>`);
      else if (e.shape === 'path' && typeof e.d === 'string') {
        const pb = e.pathBox ?? { x: 0, y: 0, w, h };
        parts.push(`<g transform="translate(${x} ${y}) scale(${w / (num(pb.w, w) || 1)} ${h / (num(pb.h, h) || 1)}) translate(${-num(pb.x)} ${-num(pb.y)})"><path d="${esc(e.d)}" ${a} vector-effect="non-scaling-stroke"/></g>`);
      } else parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${num(e.radius)}" ${a}/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${parts.join('')}</svg>`;
}

export const slideTitle = (s: J, i: number): string => {
  if (typeof s.name === 'string' && s.name.trim()) return s.name.trim();
  const t = ((s.elements ?? []) as J[]).find((e) => e.type === 'text' && e.html && !e.placeholder);
  const txt = t ? String(t.html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
  return txt ? (txt.length > 40 ? txt.slice(0, 40) + ' …' : txt) : `Folie ${i + 1}`;
};
