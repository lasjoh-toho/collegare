/**
 * SVG in bearbeitbare Formen (Wunsch Jo, 24. Dezember 2026): Pfade, Rechtecke, Kreise, Linien und Polygone werden
 * Formen mit Bézier-Punkten, Text wird über die Schriftdatei zu Buchstabenformen (lib/textOutline.ts), Bilder werden
 * Bildrahmen. Das SVG wird dafür unsichtbar ins Dokument gehängt, damit der Browser Stile, Verschiebungen und
 * Textlage ausrechnet; Skripte, Ereignisse und fremde Inhalte werden vorher entfernt.
 */
import type { P, PNode } from './layoutPath';
import { cssColor, glyphShapes, gradColor, svgGlyphs } from './textOutline';

export type SvgItem =
  | { kind: 'shape'; nodes: PNode[]; holes: PNode[][]; closed: boolean; fill?: string; stroke?: string; sw?: number; opacity?: number }
  | { kind: 'image'; x: number; y: number; w: number; h: number; rot: number; href: string }
  | { kind: 'text'; x: number; y: number; w: number; h: number; text: string; size: number; color: string; family: string };

/** Unsichtbar ins Dokument gehängtes, bereinigtes SVG; `done()` räumt auf */
export function mountSvg(text: string, pxW: number): { svg: SVGSVGElement; vb: [number, number, number, number]; done: () => void } | null {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const src = doc.documentElement;
  if (!src || src.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) return null;
  for (const el of Array.from(src.querySelectorAll('script, foreignObject, iframe, object, embed'))) el.remove();
  for (const el of Array.from(src.querySelectorAll('*')).concat(src)) {
    for (const a of Array.from(el.attributes)) {
      if (/^on/i.test(a.name)) el.removeAttribute(a.name);
      else if (/href$/i.test(a.name) && /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name);
    }
  }
  const svg = document.importNode(src, true) as unknown as SVGSVGElement;
  let vb = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  if (vb.length !== 4 || vb.some((n) => !Number.isFinite(n)) || vb[2] <= 0 || vb[3] <= 0) {
    const w = parseFloat(svg.getAttribute('width') ?? '') || 300;
    const h = parseFloat(svg.getAttribute('height') ?? '') || 150;
    vb = [0, 0, w, h];
    svg.setAttribute('viewBox', vb.join(' '));
  }
  svg.setAttribute('width', String(pxW));
  svg.setAttribute('height', String((pxW * vb[3]) / vb[2]));
  svg.setAttribute('preserveAspectRatio', 'none');
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;opacity:0;pointer-events:none;';
  host.appendChild(svg);
  document.body.appendChild(host);
  return { svg, vb: vb as [number, number, number, number], done: () => host.remove() };
}

// ---------- Pfaddaten → kubische Konturen ----------
type Seg = { p: P; c1?: P; c2?: P };
type Sub = { segs: Seg[]; closed: boolean };

function arcToCubic(p0: P, rx: number, ry: number, phi: number, large: boolean, sweep: boolean, p: P): Seg[] {
  if (rx === 0 || ry === 0) return [{ p }];
  const rad = (phi * Math.PI) / 180, cp = Math.cos(rad), sp = Math.sin(rad);
  const dx = (p0[0] - p[0]) / 2, dy = (p0[1] - p[1]) / 2;
  const x1 = cp * dx + sp * dy, y1 = -sp * dx + cp * dy;
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  const l = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (l > 1) ((rx *= Math.sqrt(l)), (ry *= Math.sqrt(l)));
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const co = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cx1 = (co * rx * y1) / ry, cy1 = (-co * ry * x1) / rx;
  const cx = cp * cx1 - sp * cy1 + (p0[0] + p[0]) / 2, cy = sp * cx1 + cp * cy1 + (p0[1] + p[1]) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  let t1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.ceil(Math.abs(dt) / (Math.PI / 2));
  const d = dt / n;
  const k = (4 / 3) * Math.tan(d / 4);
  const out: Seg[] = [];
  const pt = (t: number): P => [cx + rx * Math.cos(t) * cp - ry * Math.sin(t) * sp, cy + rx * Math.cos(t) * sp + ry * Math.sin(t) * cp];
  const dv = (t: number): P => [-rx * Math.sin(t) * cp - ry * Math.cos(t) * sp, -rx * Math.sin(t) * sp + ry * Math.cos(t) * cp];
  for (let i = 0; i < n; i++) {
    const a = t1, b = t1 + d;
    const pa = pt(a), pb = pt(b), da = dv(a), db = dv(b);
    out.push({ c1: [pa[0] + k * da[0], pa[1] + k * da[1]], c2: [pb[0] - k * db[0], pb[1] - k * db[1]], p: i === n - 1 ? p : pb });
    t1 = b;
  }
  return out;
}

export function parsePath(d: string): Sub[] {
  const toks = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? [];
  const subs: Sub[] = [];
  let sub: Sub | null = null;
  let cur: P = [0, 0], start: P = [0, 0], lastC: P | null = null, lastQ: P | null = null;
  let cmd = '';
  let i = 0;
  const num = () => Number(toks[i++]);
  const flag = () => {
    // Bogen-Flags dürfen ohne Trenner stehen („a1 1 0 01 1 1“): Zahl zerlegen
    const t = toks[i];
    if (t && t.length > 1 && /^[01]/.test(t)) {
      toks[i] = t.slice(1);
      return t[0] === '1';
    }
    i++;
    return t === '1';
  };
  const begin = (p: P) => {
    sub = { segs: [{ p }], closed: false };
    subs.push(sub);
    start = p;
  };
  while (i < toks.length) {
    if (/[a-zA-Z]/.test(toks[i])) cmd = toks[i++];
    else if (!cmd) break;
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const ab = (x: number, y: number): P => (rel ? [cur[0] + x, cur[1] + y] : [x, y]);
    if (C === 'Z') {
      if (sub) ((sub as Sub).closed = true);
      cur = start;
      sub = null;
      lastC = lastQ = null;
      continue;
    }
    if (C === 'M') {
      const p = ab(num(), num());
      begin(p);
      cur = p;
      cmd = rel ? 'l' : 'L';
      lastC = lastQ = null;
      continue;
    }
    if (!sub) begin(cur);
    const s = sub as unknown as Sub;
    if (C === 'L') {
      cur = ab(num(), num());
      s.segs.push({ p: cur });
      lastC = lastQ = null;
    } else if (C === 'H') {
      const x = num();
      cur = [rel ? cur[0] + x : x, cur[1]];
      s.segs.push({ p: cur });
      lastC = lastQ = null;
    } else if (C === 'V') {
      const y = num();
      cur = [cur[0], rel ? cur[1] + y : y];
      s.segs.push({ p: cur });
      lastC = lastQ = null;
    } else if (C === 'C' || C === 'S') {
      const c1: P = C === 'C' ? ab(num(), num()) : lastC ? [2 * cur[0] - lastC[0], 2 * cur[1] - lastC[1]] : cur;
      const c2 = ab(num(), num());
      const p = ab(num(), num());
      s.segs.push({ c1, c2, p });
      lastC = c2;
      lastQ = null;
      cur = p;
    } else if (C === 'Q' || C === 'T') {
      const q: P = C === 'Q' ? ab(num(), num()) : lastQ ? [2 * cur[0] - lastQ[0], 2 * cur[1] - lastQ[1]] : cur;
      const p = ab(num(), num());
      s.segs.push({ c1: [cur[0] + (2 / 3) * (q[0] - cur[0]), cur[1] + (2 / 3) * (q[1] - cur[1])], c2: [p[0] + (2 / 3) * (q[0] - p[0]), p[1] + (2 / 3) * (q[1] - p[1])], p });
      lastQ = q;
      lastC = null;
      cur = p;
    } else if (C === 'A') {
      const rx = num(), ry = num(), phi = num(), large = flag(), sweep = flag();
      const p = ab(num(), num());
      s.segs.push(...arcToCubic(cur, rx, ry, phi, large, sweep, p));
      cur = p;
      lastC = lastQ = null;
    } else i++;
  }
  return subs;
}

function subNodes(s: Sub, tf: (q: P) => P): PNode[] {
  const nodes: PNode[] = [];
  for (const g of s.segs) {
    const p = tf(g.p);
    if (g.c1 && nodes.length) nodes[nodes.length - 1].o = tf(g.c1);
    nodes.push({ p, i: g.c2 ? tf(g.c2) : p, o: p });
  }
  if (s.closed && nodes.length > 1) {
    const a = nodes[0], b = nodes[nodes.length - 1];
    if (Math.abs(a.p[0] - b.p[0]) < 1e-6 && Math.abs(a.p[1] - b.p[1]) < 1e-6) {
      a.i = b.i;
      nodes.pop();
    }
  }
  return nodes;
}

const K = 0.5522847498;
function ellipseD(cx: number, cy: number, rx: number, ry: number) {
  return `M${cx + rx} ${cy}C${cx + rx} ${cy + ry * K} ${cx + rx * K} ${cy + ry} ${cx} ${cy + ry}C${cx - rx * K} ${cy + ry} ${cx - rx} ${cy + ry * K} ${cx - rx} ${cy}C${cx - rx} ${cy - ry * K} ${cx - rx * K} ${cy - ry} ${cx} ${cy - ry}C${cx + rx * K} ${cy - ry} ${cx + rx} ${cy - ry * K} ${cx + rx} ${cy}Z`;
}
function rectD(x: number, y: number, w: number, h: number, rx: number, ry: number) {
  if (!rx && !ry) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
  rx = Math.min(rx || ry, w / 2);
  ry = Math.min(ry || rx, h / 2);
  return `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`;
}
const num = (el: Element, a: string) => parseFloat(el.getAttribute(a) ?? '') || 0;

function geometry(el: Element): string | null {
  switch (el.nodeName.toLowerCase()) {
    case 'path':
      return el.getAttribute('d');
    case 'rect':
      return rectD(num(el, 'x'), num(el, 'y'), num(el, 'width'), num(el, 'height'), num(el, 'rx'), num(el, 'ry'));
    case 'circle':
      return ellipseD(num(el, 'cx'), num(el, 'cy'), num(el, 'r'), num(el, 'r'));
    case 'ellipse':
      return ellipseD(num(el, 'cx'), num(el, 'cy'), num(el, 'rx'), num(el, 'ry'));
    case 'line':
      return `M${num(el, 'x1')} ${num(el, 'y1')}L${num(el, 'x2')} ${num(el, 'y2')}`;
    case 'polyline':
    case 'polygon': {
      const p = (el.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number);
      if (p.length < 4) return null;
      let d = `M${p[0]} ${p[1]}`;
      for (let i = 2; i + 1 < p.length; i += 2) d += `L${p[i]} ${p[i + 1]}`;
      return el.nodeName.toLowerCase() === 'polygon' ? d + 'Z' : d;
    }
  }
  return null;
}

const area = (n: PNode[]) => {
  const xs = n.map((q) => q.p[0]), ys = n.map((q) => q.p[1]);
  return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
};

/** Farbe aus einem berechneten Füll- oder Konturwert (Verläufe: erste Farbe) */
function paint(svg: SVGSVGElement, v: string): string | undefined {
  if (!v || v === 'none' || v === 'transparent') return undefined;
  if (v.startsWith('url')) return gradColor(svg, v) || undefined;
  return v;
}

/**
 * Inhalt eines eingehängten SVG in Zielkoordinaten (mm): `box` ist die Fläche, auf die die viewBox abgebildet wird.
 * Text ohne lesbare Schriftdatei kommt als Text (kind 'text') zurück.
 */
export async function svgItems(m: { svg: SVGSVGElement; vb: [number, number, number, number] }, box: { x: number; y: number; w: number; h: number }): Promise<{ items: SvgItem[]; missing: string[] }> {
  const { svg, vb } = m;
  const kx = box.w / vb[2], ky = box.h / vb[3];
  const map = (x: number, y: number): P => [box.x + (x - vb[0]) * kx, box.y + (y - vb[1]) * ky];
  const rootInv = svg.getScreenCTM()?.inverse();
  const items: SvgItem[] = [];
  if (!rootInv) return { items, missing: [] };
  const skip = (el: Element) => !!el.closest('defs, clipPath, mask, symbol, pattern, marker, linearGradient, radialGradient, filter, title, desc, style');
  for (const el of Array.from(svg.querySelectorAll('path, rect, circle, ellipse, line, polyline, polygon, image'))) {
    if (skip(el)) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const ctm = (el as SVGGraphicsElement).getScreenCTM();
    if (!ctm) continue;
    const t = rootInv.multiply(ctm);
    const tf = (q: P): P => {
      const r = new DOMPoint(q[0], q[1]).matrixTransform(t);
      return map(r.x, r.y);
    };
    const op = (Number(cs.opacity) || 1) * groupOpacity(el, svg);
    if (el.nodeName.toLowerCase() === 'image') {
      const href = el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? '';
      if (!/^data:image\//i.test(href) && !/^https?:/i.test(href)) continue;
      const x = num(el, 'x'), y = num(el, 'y'), w = num(el, 'width'), h = num(el, 'height');
      const a = tf([x, y]), b = tf([x + w, y]), c = tf([x, y + h]);
      items.push({ kind: 'image', x: a[0], y: a[1], w: Math.hypot(b[0] - a[0], b[1] - a[1]), h: Math.hypot(c[0] - a[0], c[1] - a[1]), rot: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI, href });
      continue;
    }
    const d = geometry(el);
    if (!d) continue;
    const subs = parsePath(d);
    const fillV = paint(svg, cs.fill);
    const strokeV = paint(svg, cs.stroke);
    const fillC = fillV ? cssColor(fillV) : null;
    const strokeC = strokeV ? cssColor(strokeV) : null;
    const scale = Math.hypot(t.a, t.b) * kx;
    const sw = strokeC ? (parseFloat(cs.strokeWidth) || 1) * scale * (72 / 25.4) : 0; // mm → pt
    const fop = (fillC?.opacity ?? 1) * (Number(cs.fillOpacity) || 1);
    const opacity = op * (fillC ? fop : (strokeC?.opacity ?? 1) * (Number(cs.strokeOpacity) || 1));
    const closedSubs = subs.filter((s) => s.closed || (fillC && s.segs.length > 2));
    const openSubs = subs.filter((s) => !closedSubs.includes(s));
    if (closedSubs.length) {
      const cs2 = closedSubs.map((s) => subNodes({ ...s, closed: true }, tf)).filter((n) => n.length > 2);
      cs2.sort((a, b) => area(b) - area(a));
      if (cs2.length) items.push({ kind: 'shape', nodes: cs2[0], holes: cs2.slice(1), closed: true, fill: fillC?.color, stroke: strokeC?.color, sw, opacity: opacity < 1 ? opacity : undefined });
    }
    if (strokeC)
      for (const s of openSubs) {
        const n = subNodes(s, tf);
        if (n.length > 1) items.push({ kind: 'shape', nodes: n, holes: [], closed: false, stroke: strokeC.color, sw, opacity: op < 1 ? op : undefined });
      }
  }
  // Text: Buchstaben aus der Schriftdatei; ohne Datei als Text übernehmen
  const glyphs = svgGlyphs(svg, map, kx);
  const { shapes, missing } = await glyphShapes(glyphs);
  for (const g of shapes) items.push({ kind: 'shape', nodes: g.nodes, holes: g.holes, closed: true, fill: g.color, opacity: g.opacity, stroke: g.stroke, sw: g.sw });
  if (missing.length) {
    for (const t of Array.from(svg.querySelectorAll('text'))) {
      const fam = getComputedStyle(t).fontFamily.split(',')[0].replace(/["']/g, '').trim();
      if (!missing.includes(fam)) continue;
      const bb = (t as SVGGraphicsElement).getBBox();
      const ctm = (t as SVGGraphicsElement).getScreenCTM();
      if (!ctm) continue;
      const tt = rootInv.multiply(ctm);
      const a = new DOMPoint(bb.x, bb.y).matrixTransform(tt), b = new DOMPoint(bb.x + bb.width, bb.y + bb.height).matrixTransform(tt);
      const [x1, y1] = map(a.x, a.y), [x2, y2] = map(b.x, b.y);
      const ccs = getComputedStyle(t);
      items.push({ kind: 'text', x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1) * 1.15 + 2, h: Math.abs(y2 - y1) * 1.3 + 2, text: t.textContent ?? '', size: parseFloat(ccs.fontSize) * Math.hypot(tt.a, tt.b) * kx * (72 / 25.4), color: cssColor(paint(svg, ccs.fill) ?? '#000').color, family: fam });
    }
  }
  return { items, missing };
}

function groupOpacity(el: Element, root: Element): number {
  let o = 1;
  for (let p = el.parentElement; p && p !== root; p = p.parentElement) o *= Number(getComputedStyle(p).opacity) || 1;
  return o;
}
