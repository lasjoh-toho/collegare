/**
 * Schrift in Formen umwandeln (Wunsch Jo, 24. Dezember 2026: „Fotos und Schriften in bearbeitbare SVG verwandeln“).
 *
 * Der Browser hat den Text schon gesetzt: von ihm kommen Lage, Größe und Drehung jedes Buchstabens (bei HTML über
 * Range-Rechtecke, bei SVG-Text über getStartPositionOfChar). Die Umrisse kommen aus der Schriftdatei selbst, gelesen
 * mit opentype.js (MIT, erst bei Bedarf geladen). Die Datei steht in den @font-face-Regeln der Seite (auch den in eine
 * WordArt eingebetteten); WOFF2 entpackt vorher woff2-encoder/decompress (MIT, WebAssembly, ebenfalls erst bei Bedarf).
 */
import type { Font, PathCommand } from 'opentype.js';
import type { P, PNode } from './layoutPath';

export type FontKey = { family: string; weight: number; italic: boolean };
/** Ein Buchstabe: Ursprung auf der Grundlinie (Zielkoordinaten, z. B. mm), Drehung in Grad, Größe in Zieleinheiten */
export type GlyphPos = { ch: string; x: number; y: number; rot: number; size: number; font: FontKey; color: string; opacity?: number; stroke?: string; sw?: number };
export type GlyphShape = { nodes: PNode[]; holes: PNode[][]; color: string; opacity?: number; stroke?: string; sw?: number };

let otLib: Promise<typeof import('opentype.js')> | null = null;
const lib = () => (otLib ??= import('opentype.js'));
const fontCache = new Map<string, Promise<Font | null>>();

const unq = (s: string) => s.trim().replace(/^["']|["']$/g, '');
export const firstFamily = (css: string) => unq(css.split(',')[0] ?? '');

/** Adresse der Schriftdatei aus den @font-face-Regeln der Seite (WOFF, TTF, OTF; WOFF2 nur als Notlösung gemeldet) */
function fontUrl(k: FontKey): { url: string | null; woff2: boolean } {
  let best: { url: string; score: number } | null = null;
  let woff2 = false;
  const visit = (rules: CSSRuleList, base: string) => {
    for (const r of Array.from(rules)) {
      if (r instanceof CSSImportRule && r.styleSheet) {
        try {
          visit(r.styleSheet.cssRules, r.styleSheet.href ?? base);
        } catch {
          /* fremde Herkunft */
        }
        continue;
      }
      if ((r as CSSGroupingRule).cssRules && !(r instanceof CSSFontFaceRule)) {
        visit((r as CSSGroupingRule).cssRules, base);
        continue;
      }
      if (!(r instanceof CSSFontFaceRule)) continue;
      const st = r.style;
      if (unq(st.getPropertyValue('font-family')).toLowerCase() !== k.family.toLowerCase()) continue;
      const src = st.getPropertyValue('src');
      const urls = [...src.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)\s*(?:format\(\s*["']?([\w-]+)["']?\s*\))?/g)].map((m) => ({ u: m[2], f: (m[3] ?? '').toLowerCase() }));
      // lieber WOFF, TTF, OTF; sonst WOFF2 (wird entpackt)
      const isW2 = (x: { u: string; f: string }) => x.f === 'woff2' || /\.woff2(\?|#|$)/i.test(x.u) || /^data:(font\/woff2|application\/font-woff2)/i.test(x.u);
      const ok = urls.find((x) => !isW2(x)) ?? urls.find(isW2);
      if (!ok) continue;
      if (isW2(ok)) woff2 = true;
      const ws = st.getPropertyValue('font-weight').split(/\s+/).map(Number).filter((n) => !Number.isNaN(n));
      const w = ws.length ? (ws.length > 1 && k.weight >= ws[0] && k.weight <= ws[1] ? k.weight : ws[0]) : 400;
      const it = /italic|oblique/.test(st.getPropertyValue('font-style'));
      // Unicode-Bereich: lateinische Teilschrift bevorzugen
      const range = st.getPropertyValue('unicode-range');
      const latin = !range || /U\+0000|U\+0-|U\+00/i.test(range);
      const score = Math.abs(w - k.weight) + (it === k.italic ? 0 : 1000) + (latin ? 0 : 500);
      if (!best || score < best.score) {
        let url = ok.u;
        try {
          url = new URL(ok.u, base).href;
        } catch {
          /* data: bleibt */
        }
        best = { url, score };
      }
    }
  };
  for (const sh of Array.from(document.styleSheets)) {
    try {
      visit(sh.cssRules, sh.href ?? location.href);
    } catch {
      /* fremde Herkunft */
    }
  }
  const found = best as { url: string; score: number } | null;
  return { url: found?.url ?? null, woff2 };
}

async function loadFont(k: FontKey): Promise<Font | null> {
  const { url } = fontUrl(k);
  if (!url) return null;
  let p = fontCache.get(url);
  if (!p) {
    p = (async () => {
      try {
        const [ot, raw] = await Promise.all([lib(), fetch(url).then((r) => r.arrayBuffer())]);
        let buf = raw;
        if (new TextDecoder().decode(new Uint8Array(raw, 0, 4)) === 'wOF2') {
          const { default: decompress } = await import('woff2-encoder/decompress');
          const out = await decompress(raw);
          buf = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
        }
        return ot.parse(buf);
      } catch {
        return null;
      }
    })();
    fontCache.set(url, p);
  }
  return p;
}

const keyOf = (k: FontKey) => `${k.family}|${k.weight}|${k.italic ? 1 : 0}`;

/** Umrisse eines Pfads als Konturen (Punkte mit Griffen); `tf` bildet Schriftkoordinaten auf das Ziel ab */
function contours(cmds: PathCommand[], tf: (q: P) => P): PNode[][] {
  const out: PNode[][] = [];
  let cur: PNode[] = [];
  let raw: P = [0, 0];
  const close = () => {
    if (cur.length > 1) {
      const a = cur[0], b = cur[cur.length - 1];
      if (Math.abs(a.p[0] - b.p[0]) < 1e-6 && Math.abs(a.p[1] - b.p[1]) < 1e-6) {
        a.i = b.i;
        cur.pop();
      }
    }
    if (cur.length > 2) out.push(cur);
    cur = [];
  };
  for (const c of cmds) {
    if (c.type === 'M' || c.type === 'L') {
      if (c.type === 'M') close();
      raw = [c.x, c.y];
      const p = tf(raw);
      cur.push({ p, i: p, o: p });
    } else if (c.type === 'C' || c.type === 'Q') {
      const last = cur[cur.length - 1];
      if (!last) continue;
      const e: P = [c.x, c.y];
      // quadratisch → kubisch
      const c1: P = c.type === 'C' ? [c.x1, c.y1] : [raw[0] + (2 / 3) * (c.x1 - raw[0]), raw[1] + (2 / 3) * (c.y1 - raw[1])];
      const c2: P = c.type === 'C' ? [c.x2, c.y2] : [e[0] + (2 / 3) * (c.x1 - e[0]), e[1] + (2 / 3) * (c.y1 - e[1])];
      last.o = tf(c1);
      const p = tf(e);
      cur.push({ p, i: tf(c2), o: p });
      raw = e;
    } else if (c.type === 'Z') close();
  }
  close();
  return out;
}

const area = (n: PNode[]) => {
  const xs = n.map((q) => q.p[0]), ys = n.map((q) => q.p[1]);
  return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
};

/**
 * Buchstaben in Formen: je Buchstabe eine Form, die größte Kontur außen, die übrigen als Löcher (gerade-ungerade, so
 * bleiben „o“, „i“ und „ä“ richtig). `missing`: Schriften ohne lesbare Datei.
 */
export async function glyphShapes(items: GlyphPos[]): Promise<{ shapes: GlyphShape[]; missing: string[]; skipped: string[] }> {
  const fonts = new Map<string, Font | null>();
  for (const it of items) if (!fonts.has(keyOf(it.font))) fonts.set(keyOf(it.font), await loadFont(it.font));
  const missing = new Set<string>();
  const shapes: GlyphShape[] = [];
  const skipped = new Set<string>();
  for (const it of items) {
    const font = fonts.get(keyOf(it.font));
    if (!font) {
      missing.add(it.font.family);
      continue;
    }
    if (!it.ch.trim()) continue;
    // Zeichen, die die Schriftdatei nicht hat (z. B. Pfeile in einer lateinischen Teilschrift), fallen weg
    if (!font.hasChar(it.ch)) {
      skipped.add(it.ch);
      continue;
    }
    const path = font.charToGlyph(it.ch).getPath(0, 0, it.size);
    const a = (it.rot * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    const tf = (q: P): P => [it.x + q[0] * ca - q[1] * sa, it.y + q[0] * sa + q[1] * ca];
    const cs = contours(path.commands, tf);
    if (!cs.length) continue;
    cs.sort((x, y) => area(y) - area(x));
    shapes.push({ nodes: cs[0], holes: cs.slice(1), color: it.color, opacity: it.opacity, stroke: it.stroke, sw: it.sw });
  }
  return { shapes, missing: [...missing], skipped: [...skipped] };
}


export function cssColor(c: string): { color: string; opacity?: number } {
  const m = /rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/.exec(c);
  if (!m) return { color: c || '#000000' };
  const hex = '#' + [m[1], m[2], m[3]].map((v) => Math.round(Number(v)).toString(16).padStart(2, '0')).join('');
  const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
  return a < 1 ? { color: hex, opacity: a } : { color: hex };
}

const fontOf = (cs: CSSStyleDeclaration): FontKey => ({ family: firstFamily(cs.fontFamily), weight: Number(cs.fontWeight) || 400, italic: /italic|oblique/.test(cs.fontStyle) });

/** Abstand Oberkante → Grundlinie als Anteil der Zeilenbox (je Schrift und Größe gemessen) */
const baseCache = new Map<string, number>();
function baselineRatio(cs: CSSStyleDeclaration): number {
  const k = `${cs.fontFamily}|${cs.fontWeight}|${cs.fontStyle}|${cs.fontSize}`;
  const hit = baseCache.get(k);
  if (hit !== undefined) return hit;
  const probe = document.createElement('span');
  probe.style.cssText = `position:absolute;left:-9999px;top:0;white-space:nowrap;line-height:normal;font-family:${cs.fontFamily};font-weight:${cs.fontWeight};font-style:${cs.fontStyle};font-size:${cs.fontSize}`;
  probe.textContent = 'Hxg';
  const mark = document.createElement('span');
  mark.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
  probe.appendChild(mark);
  document.body.appendChild(probe);
  const r = probe.getBoundingClientRect();
  const m = mark.getBoundingClientRect();
  probe.remove();
  const v = r.height > 0 ? (m.bottom - r.top) / r.height : 0.8;
  baseCache.set(k, v);
  return v;
}

/**
 * Buchstaben eines gesetzten HTML-Bereichs (Textrahmen). `map` rechnet Bildschirmpunkte in Zielkoordinaten,
 * `unit` ist die Größe eines CSS-Pixels in Zielkoordinaten (ohne Zoom).
 */
export function htmlGlyphs(roots: Element[], map: (x: number, y: number) => P, unit: number): GlyphPos[] {
  const out: GlyphPos[] = [];
  const range = document.createRange();
  for (const root of roots) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      const el = n.parentElement;
      if (!el) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      const font = fontOf(cs);
      const size = parseFloat(cs.fontSize) * unit;
      const { color, opacity } = cssColor(cs.color);
      const ratio = baselineRatio(cs);
      const up = cs.textTransform === 'uppercase';
      const low = cs.textTransform === 'lowercase';
      const text = n.data;
      for (let i = 0; i < text.length; ) {
        const cp = text.codePointAt(i)!;
        const len = cp > 0xffff ? 2 : 1;
        let ch = text.slice(i, i + len);
        if (ch.trim() && ch !== '\u00ad') {
          range.setStart(n, i);
          range.setEnd(n, i + len);
          const r = Array.from(range.getClientRects()).find((x) => x.width > 0 || x.height > 0);
          if (r) {
            if (up) ch = ch.toUpperCase();
            if (low) ch = ch.toLowerCase();
            const [x, y] = map(r.left, r.top + r.height * ratio);
            out.push({ ch, x, y, rot: 0, size, font, color, opacity });
          }
        }
        i += len;
      }
    }
  }
  range.detach?.();
  return out;
}

/**
 * Buchstaben der <text>-Elemente eines SVG, das im Dokument hängt (auch auf Pfaden, gedreht, verschoben).
 * `map` rechnet SVG-Wurzelkoordinaten (viewBox) in Zielkoordinaten, `k` ist eine viewBox-Einheit in Zieleinheiten.
 */
export function svgGlyphs(svg: SVGSVGElement, map: (x: number, y: number) => P, k: number): GlyphPos[] {
  const out: GlyphPos[] = [];
  const rootInv = svg.getScreenCTM()?.inverse();
  for (const t of Array.from(svg.querySelectorAll('text'))) {
    // nur innerste Textträger: text, tspan und textPath erben, gezählt wird am <text>
    const cs = getComputedStyle(t);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const m = t.getScreenCTM();
    if (!m || !rootInv) continue;
    const toRoot = rootInv.multiply(m);
    const scale = Math.hypot(toRoot.a, toRoot.b);
    const baseRot = (Math.atan2(toRoot.b, toRoot.a) * 180) / Math.PI;
    const n = t.getNumberOfChars();
    const content = t.textContent ?? '';
    // Zeichen ↔ Stelle im Text: SVG zählt UTF-16-Einheiten wie JavaScript
    for (let i = 0; i < n; i++) {
      const ch = content[i];
      if (!ch || !ch.trim()) continue;
      let pos: DOMPoint, rot: number;
      try {
        pos = t.getStartPositionOfChar(i);
        rot = t.getRotationOfChar(i);
      } catch {
        continue;
      }
      // Stil des Elements, in dem das Zeichen steht (tspan können Farbe und Schrift wechseln)
      const owner = charOwner(t, i) ?? t;
      const ocs = getComputedStyle(owner);
      const fill = ocs.fill && ocs.fill !== 'none' && !ocs.fill.startsWith('url') ? ocs.fill : ocs.fill.startsWith('url') ? gradColor(svg, ocs.fill) : '';
      if (!fill) continue;
      const { color, opacity } = cssColor(fill);
      const p = new DOMPoint(pos.x, pos.y).matrixTransform(toRoot);
      const [x, y] = map(p.x, p.y);
      const op = (opacity ?? 1) * (Number(ocs.fillOpacity) || 1) * (Number(ocs.opacity) || 1);
      // Kontur der Schrift (WordArt): Stärke in pt
      const st = ocs.stroke && ocs.stroke !== 'none' ? (ocs.stroke.startsWith('url') ? gradColor(svg, ocs.stroke) : ocs.stroke) : '';
      const stroke = st ? cssColor(st).color : undefined;
      const sw = stroke ? (parseFloat(ocs.strokeWidth) || 1) * scale * k * (72 / 25.4) : undefined;
      out.push({ ch, x, y, rot: rot + baseRot, size: parseFloat(ocs.fontSize) * scale * k, font: fontOf(ocs), color, opacity: op < 1 ? op : undefined, stroke, sw });
    }
  }
  return out;
}

/** Element (tspan/textPath), das das i-te Zeichen eines <text> trägt */
function charOwner(t: SVGTextElement, i: number): Element | null {
  let k = 0;
  const walker = document.createTreeWalker(t, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    if (i < k + n.data.length) return n.parentElement;
    k += n.data.length;
  }
  return null;
}

/** Verlauf: erste Farbe (Formen bekommen eine Füllfarbe) */
export function gradColor(svg: SVGSVGElement, fill: string): string {
  const id = /url\(\s*["']?#([^"')]+)["']?\s*\)/.exec(fill)?.[1];
  if (!id) return '';
  const g = svg.querySelector(`[id="${CSS.escape(id)}"]`);
  const stop = g?.querySelector('stop');
  if (!stop) return '';
  return getComputedStyle(stop).stopColor || stop.getAttribute('stop-color') || '';
}
