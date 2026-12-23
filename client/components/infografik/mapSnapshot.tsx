'use client';
/**
 * Die Mindmap des Projekts so, wie sie in Collegare aussieht, als Bild für die Infografik (Wunsch Jo, 23. Dezember
 * 2026: „ich möchte unsere Mindmaps hier haben“). Die echte Ansicht (Äste oder Karten) wird unsichtbar und nur zum
 * Lesen gezeichnet; danach werden ihre Linien (SVG) übernommen und Knoten und Karten als Flächen und Text in ein SVG
 * übertragen. So bleibt das Aussehen gleich, ohne dass die Infografik den Code der Mindmap nachbauen muss.
 */
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { BranchMap } from '@/components/BranchMap';
import { MindMap } from '@/components/MindMap';
import type { MindMap as MapData } from '@/lib/types';

export type MapSnap = { svg: string; w: number; h: number };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clear = (c: string) => !c || c === 'none' || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c);
const r1 = (n: number) => Math.round(n * 10) / 10;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Ansicht unsichtbar zeichnen und abnehmen */
export async function snapshotMap(map: MapData, topic: string, view: 'aeste' | 'karten'): Promise<MapSnap> {
  const html = document.documentElement;
  const theme = html.getAttribute('data-theme');
  // hell zeichnen, auch wenn die Oberfläche gerade im Nachtmodus ist (für den Druck)
  html.setAttribute('data-theme', 'light');
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-30000px;top:0;width:1800px;height:1200px;display:flex;pointer-events:none;';
  document.body.appendChild(host);
  const root = createRoot(host);
  const nav: { current: { k: number } | null } = { current: null };
  try {
    const send = async () => false;
    flushSync(() =>
      root.render(
        view === 'aeste' ? (
          <BranchMap map={map} topic={topic} people={[]} canEdit={false} send={send} nav={nav as never} />
        ) : (
          <MindMap map={map} people={[]} canEdit={false} send={send} nav={nav as never} />
        ),
      ),
    );
    await document.fonts?.ready;
    await wait(700);
    return grab(host, nav.current?.k ?? 1);
  } finally {
    root.unmount();
    host.remove();
    if (theme === null) html.removeAttribute('data-theme');
    else html.setAttribute('data-theme', theme);
  }
}

function grab(host: HTMLElement, k: number): MapSnap {
  const stage = Array.from(host.querySelectorAll<HTMLElement>('div')).find((d) => /scale\(/.test(d.style.transform));
  if (!stage) throw new Error('Die Mindmap ließ sich nicht zeichnen.');
  const o = stage.getBoundingClientRect();
  const P = (x: number, y: number): [number, number] => [(x - o.left) / k, (y - o.top) / k];
  const out: string[] = [];
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  const grow = (r: DOMRect) => {
    if (!r.width && !r.height) return;
    const [a, b] = P(r.left, r.top);
    const [c, d] = P(r.right, r.bottom);
    x0 = Math.min(x0, a);
    y0 = Math.min(y0, b);
    x1 = Math.max(x1, c);
    y1 = Math.max(y1, d);
  };
  const alpha = (el: Element) => {
    let a = 1;
    for (let e: Element | null = el; e && e !== stage.parentElement; e = e.parentElement) a *= Number(getComputedStyle(e).opacity) || 0;
    return a;
  };

  // Linien: SVG übernehmen, Farben und Striche aus dem berechneten Stil
  for (const svg of Array.from(stage.querySelectorAll<SVGSVGElement>(':scope svg'))) {
    if (svg.closest('[data-ui], button')) continue;
    const sr = svg.getBoundingClientRect();
    const [sx, sy] = P(sr.left, sr.top);
    const parts: string[] = [];
    for (const el of Array.from(svg.querySelectorAll<SVGGraphicsElement>('path, circle, rect, line, polygon, polyline, ellipse'))) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const fill = cs.fill, stroke = cs.stroke;
      if (clear(fill) && clear(stroke)) continue;
      const a = alpha(el);
      if (a <= 0.01) continue;
      grow(el.getBoundingClientRect());
      const keep = Array.from(el.attributes)
        .filter((x) => /^(d|cx|cy|r|rx|ry|x|y|width|height|x1|y1|x2|y2|points|transform)$/.test(x.name))
        .map((x) => `${x.name}="${esc(x.value)}"`)
        .join(' ');
      const dash = cs.strokeDasharray && cs.strokeDasharray !== 'none' ? ` stroke-dasharray="${esc(cs.strokeDasharray)}"` : '';
      parts.push(
        `<${el.tagName} ${keep} fill="${clear(fill) ? 'none' : fill}" stroke="${clear(stroke) ? 'none' : stroke}" stroke-width="${esc(cs.strokeWidth)}" stroke-linecap="${cs.strokeLinecap}" stroke-linejoin="${cs.strokeLinejoin}"${dash}${a < 1 ? ` opacity="${r1(a)}"` : ''}/>`,
      );
    }
    if (parts.length) out.push(`<g transform="translate(${r1(sx)} ${r1(sy)})">${parts.join('')}</g>`);
  }

  // Knoten und Karten: Flächen, Rahmen und Schatten, dann der Text Zeile für Zeile
  const boxes: string[] = [];
  const texts: string[] = [];
  const walk = (el: HTMLElement) => {
    if (el.matches('svg, button, input, textarea, [data-ui]')) return;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    const r = el.getBoundingClientRect();
    if (el !== stage && r.width && r.height) {
      const bg = cs.backgroundColor;
      const bw = parseFloat(cs.borderTopWidth) || 0;
      const bc = cs.borderTopColor;
      if (!clear(bg) || (bw > 0 && !clear(bc))) {
        const [x, y] = P(r.left, r.top);
        const w = r.width / k, h = r.height / k;
        const rad = cs.borderTopLeftRadius.endsWith('%') ? (parseFloat(cs.borderTopLeftRadius) / 100) * Math.min(w, h) : parseFloat(cs.borderTopLeftRadius) || 0;
        const a = alpha(el);
        const op = a < 1 ? ` opacity="${r1(a)}"` : '';
        // harter Schatten (Karten-Ansicht): rgb(…) 4px 4px 0px 0px
        const sh = /^(rgba?\([^)]*\))\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px/.exec(cs.boxShadow);
        if (sh && Number(sh[4]) < 1 && !clear(sh[1])) boxes.push(`<rect x="${r1(x + Number(sh[2]))}" y="${r1(y + Number(sh[3]))}" width="${r1(w)}" height="${r1(h)}" rx="${r1(rad)}" fill="${sh[1]}"${op}/>`);
        boxes.push(`<rect x="${r1(x + bw / 2)}" y="${r1(y + bw / 2)}" width="${r1(Math.max(0, w - bw))}" height="${r1(Math.max(0, h - bw))}" rx="${r1(Math.max(0, rad - bw / 2))}" fill="${clear(bg) ? 'none' : bg}" stroke="${bw > 0 && !clear(bc) ? bc : 'none'}" stroke-width="${bw}"${op}/>`);
        grow(r);
      }
    }
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType === Node.TEXT_NODE) textOf(n as Text, el, cs);
      else if (n instanceof HTMLElement) walk(n);
    }
  };
  const textOf = (n: Text, el: HTMLElement, cs: CSSStyleDeclaration) => {
    const s = n.data;
    if (!s.trim()) return;
    const a = alpha(el);
    if (a <= 0.01) return;
    const lines: { top: number; left: number; bottom: number; right: number; words: string[] }[] = [];
    const range = document.createRange();
    for (const m of s.matchAll(/\S+/g)) {
      range.setStart(n, m.index!);
      range.setEnd(n, m.index! + m[0].length);
      const rr = range.getBoundingClientRect();
      if (!rr.width) continue;
      // Text, der im Knoten abgeschnitten ist (…), bleibt weg
      const clip = el.getBoundingClientRect();
      if (rr.left > clip.right + 1 || rr.right < clip.left - 1) continue;
      const ln = lines.find((l) => Math.abs(l.top - rr.top) < 2);
      if (ln) (ln.words.push(m[0]), (ln.right = Math.max(ln.right, rr.right)), (ln.left = Math.min(ln.left, rr.left)));
      else lines.push({ top: rr.top, left: rr.left, bottom: rr.bottom, right: rr.right, words: [m[0]] });
    }
    const fs = parseFloat(cs.fontSize) || 14;
    const up = cs.textTransform === 'uppercase';
    for (const l of lines) {
      const [x, y] = P(l.left, l.top);
      const lh = (l.bottom - l.top) / k;
      const base = y + lh / 2 + fs * 0.35;
      const t = l.words.join(' ');
      texts.push(
        `<text x="${r1(x)}" y="${r1(base)}" font-family="${esc(cs.fontFamily)}" font-size="${r1(fs)}" font-weight="${cs.fontWeight}"${cs.fontStyle === 'italic' ? ' font-style="italic"' : ''} fill="${cs.color}"${a < 1 ? ` opacity="${r1(a)}"` : ''} textLength="${r1((l.right - l.left) / k)}" lengthAdjust="spacingAndGlyphs">${esc(up ? t.toUpperCase() : t)}</text>`,
      );
      grow(new DOMRect(l.left, l.top, l.right - l.left, l.bottom - l.top));
    }
  };
  walk(stage);
  if (!Number.isFinite(x0)) throw new Error('Die Mindmap ist noch leer.');
  const pad = 12;
  const w = x1 - x0 + 2 * pad, h = y1 - y0 + 2 * pad;
  const svg = `<g transform="translate(${r1(pad - x0)} ${r1(pad - y0)})">${out.join('')}${boxes.join('')}${texts.join('')}</g>`;
  return { svg, w: r1(w), h: r1(h) };
}
