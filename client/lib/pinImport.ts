/**
 * „Aus Pinnwand übernehmen“ (Wunsch Jo, 23. Dezember 2026): Die Gruppe sammelt auf der Pinnwand und setzt danach im
 * Layout-Editor. Zettel werden Textrahmen (Text bleibt bearbeitbar), Bilder, WordArt und Folien werden Bildrahmen.
 * Lage, Größenverhältnisse, Drehung und Ebene bleiben; das Ganze wird in den Satzspiegel der Seite eingepasst.
 * Gelesen wird über dieselben Aufrufe wie die Pinnwand-Seite (get_photos, get_board_names), nur lesend.
 */
import { API_URL, get, post } from './api';
import { baseSize, gridLines, uid, type Frame, type LayoutDoc, type Story } from './layout';

export type PinScope = { scope: string; title: string };
export type PinPhoto = {
  id: number;
  url: string;
  fullurl?: string;
  canvasx: number;
  canvasy: number;
  canvasw: number;
  canvasrot: number;
  canvasz: number;
  boardid: number;
  boardplaced: boolean;
  hiddenfromboard: boolean;
  wordfielddata: string;
  blendmode: string;
  sourcetitle: string;
  sourceauthor: string;
};
export type PinBoard = { id: number; name: string; photos: PinPhoto[] };

type Call<T> = { ok: boolean; data?: T; error?: string };

async function call<T>(projectId: number, scope: string, methodname: string): Promise<T> {
  const r = await post<Call<T>>(`/api/projects/${projectId}/pinnwand/${encodeURIComponent(scope)}/call`, { methodname, args: {} });
  if (!r.ok || r.data === undefined) throw new Error(r.error || 'Die Pinnwand ließ sich nicht lesen.');
  return r.data;
}

export async function pinScopes(projectId: number): Promise<PinScope[]> {
  const r = await get<{ scopes: PinScope[] }>(`/api/projects/${projectId}/pinnwand`);
  return r.scopes ?? [];
}

/** Boards eines Bereichs mit den Objekten, die auf ihnen liegen */
export async function pinBoards(projectId: number, scope: string): Promise<PinBoard[]> {
  const [ph, nm] = await Promise.all([call<{ photos: PinPhoto[] }>(projectId, scope, 'get_photos'), call<{ names: { boardid: number; name: string }[] }>(projectId, scope, 'get_board_names').catch(() => ({ names: [] }))]);
  const by = new Map<number, PinPhoto[]>();
  for (const p of ph.photos ?? []) {
    if (!p.boardplaced || p.hiddenfromboard) continue;
    by.set(p.boardid, [...(by.get(p.boardid) ?? []), p]);
  }
  const name = (id: number) => nm.names.find((n) => n.boardid === id)?.name || (id === 0 ? 'Pinnwand' : `Board ${id}`);
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([id, photos]) => ({ id, name: name(id), photos }));
}

type Tf = { w?: number; h?: number; isWordArt?: boolean; isSlide?: boolean; texts?: { text?: string; size?: number; fontWeight?: number; wordartStyle?: string }[] };
const parse = (s: string): Tf | null => {
  try {
    const v = JSON.parse(s);
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
};
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Bild holen und verkleinert als data-URL (durchsichtige Bilder als PNG) */
async function fetchImage(url: string): Promise<{ src: string; ar: number; svg?: string }> {
  const res = await fetch(API_URL + url, { credentials: 'include' });
  if (!res.ok) throw new Error('Ein Bild der Pinnwand fehlt.');
  const blob = await res.blob();
  const svg = blob.type === 'image/svg+xml' ? await blob.text() : undefined;
  const obj = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => bad(new Error('Ein Bild der Pinnwand ließ sich nicht lesen.'));
      i.src = obj;
    });
    const nw = img.naturalWidth || 800;
    const nh = img.naturalHeight || 600;
    const k = Math.min(svg ? 3 : 1, 2000 / Math.max(nw, nh));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(nw * k));
    c.height = Math.max(1, Math.round(nh * k));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const png = !!svg || blob.type === 'image/png' || blob.type === 'image/webp' || blob.type === 'image/gif';
    return { src: png ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.85), ar: nh / nw, svg };
  } finally {
    URL.revokeObjectURL(obj);
  }
}

const BLENDS = new Set(['multiply', 'screen', 'overlay', 'darken', 'difference']);

/**
 * Objekte eines Boards als Rahmen für Seite pi: zuerst in Board-Pixeln mit Höhe ermitteln, dann gemeinsam in den
 * Satzspiegel einpassen (Seitenverhältnis bleibt). Gibt Rahmen und neue Geschichten zurück.
 */
export async function boardToFrames(d: LayoutDoc, pi: number, board: PinBoard, onProgress?: (n: number, of: number) => void): Promise<{ frames: Frame[]; stories: Story[]; skipped: number }> {
  type Item = { p: PinPhoto; x: number; y: number; w: number; h: number; text?: { paras: { t: string; px: number; b: boolean }[] }; src?: string };
  const items: Item[] = [];
  let skipped = 0;
  const list = [...board.photos].sort((a, b) => a.canvasz - b.canvasz);
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    onProgress?.(i, list.length);
    const tf = p.wordfielddata ? parse(p.wordfielddata) : null;
    const wordart = !!tf && (!!tf.isWordArt || (tf.texts ?? []).some((t) => t.wordartStyle && t.wordartStyle !== 'none'));
    try {
      if (tf && tf.w && tf.h && !wordart && !tf.isSlide) {
        // Zettel: bleibt Text
        const k = p.canvasw / tf.w;
        // erste Zeile eines mehrzeiligen Zettels (wie „Titel\nText“ aus der Mindmap) wird fett
        const paras = (tf.texts ?? []).flatMap((t) => {
          const lines = String(t.text ?? '').split('\n').filter((l) => l.trim());
          return lines.map((line, i) => ({ t: line, px: (t.size ?? 20) * k, b: lines.length > 1 && i === 0 }));
        });
        items.push({ p, x: p.canvasx, y: p.canvasy, w: p.canvasw, h: tf.h * k, text: { paras } });
        continue;
      }
      const img = await fetchImage(p.url);
      if (tf && tf.w && tf.h && img.svg) {
        // WordArt/Folie: das Bild ragt laut viewBox über die Karte hinaus
        const k = p.canvasw / tf.w;
        const m = /<svg\b[^>]*\sviewBox="([^"]+)"/i.exec(img.svg);
        const vb = m ? m[1].trim().split(/[\s,]+/).map(Number) : null;
        if (vb && vb.length === 4 && vb[2] > 0 && vb[3] > 0) items.push({ p, x: p.canvasx + vb[0] * k, y: p.canvasy + vb[1] * k, w: vb[2] * k, h: vb[3] * k, src: img.src });
        else items.push({ p, x: p.canvasx, y: p.canvasy, w: p.canvasw, h: tf.h * k, src: img.src });
      } else items.push({ p, x: p.canvasx, y: p.canvasy, w: p.canvasw, h: p.canvasw * img.ar, src: img.src });
    } catch {
      skipped++;
    }
  }
  onProgress?.(list.length, list.length);
  if (!items.length) return { frames: [], stories: [], skipped };
  const x0 = Math.min(...items.map((t) => t.x));
  const y0 = Math.min(...items.map((t) => t.y));
  const x1 = Math.max(...items.map((t) => t.x + t.w));
  const y1 = Math.max(...items.map((t) => t.y + t.h));
  const g = gridLines(d, pi);
  const k = Math.min((g.r - g.l) / Math.max(1, x1 - x0), (g.b - g.t) / Math.max(1, y1 - y0));
  const frames: Frame[] = [];
  const stories: Story[] = [];
  const base = baseSize(d);
  for (const it of items) {
    const f: Frame = { id: uid(), type: it.text ? 'text' : 'image', x: g.l + (it.x - x0) * k, y: g.t + (it.y - y0) * k, w: Math.max(2, it.w * k), h: Math.max(2, it.h * k) };
    if (it.p.canvasrot) f.rot = Math.round(it.p.canvasrot * 10) / 10;
    if (BLENDS.has(it.p.blendmode)) f.blend = it.p.blendmode as Frame['blend'];
    if (it.text) {
      // Schriftgrad aus der Größe auf der Pinnwand (Board-Pixel → mm → pt); der kleinste Text wird Grundtext
      const pts = it.text.paras.filter((q) => q.t.trim()).map((q) => q.px * k * 2.835);
      const size = Math.max(5, Math.round(Math.min(...(pts.length ? pts : [base])) * 2) / 2);
      const html = it.text.paras
        .filter((q) => q.t.trim())
        .map((q) => {
          const pt = q.px * k * 2.835;
          return pt > size * 1.25 ? `<h3>${esc(q.t)}</h3>` : q.b ? `<p><b>${esc(q.t)}</b></p>` : `<p>${esc(q.t)}</p>`;
        })
        .join('') || '<p></p>';
      const sid = uid();
      stories.push({ id: sid, html, frames: [f.id], font: 'Inter', size, lead: 1.25, align: 'left' });
      Object.assign(f, { story: sid, cols: 1, gap: d.grid.gutter, pad: Math.round(Math.min(2, f.w * 0.05) * 10) / 10, fill: 'paper', stroke: 'ink', sw: 0.5 });
    } else Object.assign(f, { src: it.src, fit: 'contain' as const });
    frames.push(f);
  }
  return { frames, stories, skipped };
}

/**
 * Board als Liste für das Arbeitsblatt (Wunsch Jo, 23. Dezember 2026: Import in beiden Editoren): Zettel als Text,
 * alles andere als Bild, von oben nach unten und links nach rechts.
 */
export async function boardToList(board: PinBoard): Promise<{ items: ({ text: string[] } | { src: string; ar: number })[]; skipped: number }> {
  const list = [...board.photos].sort((a, b) => a.canvasy - b.canvasy || a.canvasx - b.canvasx);
  const items: ({ text: string[] } | { src: string; ar: number })[] = [];
  let skipped = 0;
  for (const p of list) {
    const tf = p.wordfielddata ? parse(p.wordfielddata) : null;
    const wordart = !!tf && (!!tf.isWordArt || (tf.texts ?? []).some((t) => t.wordartStyle && t.wordartStyle !== 'none'));
    try {
      if (tf && tf.w && tf.h && !wordart && !tf.isSlide) {
        const lines = (tf.texts ?? []).flatMap((t) => String(t.text ?? '').split('\n')).filter((l) => l.trim());
        if (lines.length) items.push({ text: lines });
        continue;
      }
      const img = await fetchImage(p.url);
      items.push({ src: img.src, ar: img.ar });
    } catch {
      skipped++;
    }
  }
  return { items, skipped };
}
