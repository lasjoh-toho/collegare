'use client';
/**
 * Zeichnet eine Infografik (lib/infoDoc.ts) als SVG in mm. Jeder Baustein misst seinen Text (Canvas) und gibt
 * seine Höhe zurück; die Bausteine stehen untereinander. Ohne Hintergrund ist ein einzelner Baustein ein
 * freies Element (z. B. nur eine Zeitachse).
 */
import { useEffect, useState } from 'react';
import { ChartSvg } from './Chart';
import { BASE_PATH } from '@/lib/api';
import { mix } from '@/lib/infographic';
import { themeOf, type InfoBlock, type InfoDoc, type InfoItem, type InfoTheme } from '@/lib/infoDoc';

const FS = 3.5; // Grundschrift in mm (etwa 10 pt)
let ctx: CanvasRenderingContext2D | null = null;
function measure(t: string, size: number, font: string, bold = false): number {
  if (typeof document === 'undefined') return t.length * size * 0.52;
  ctx ??= document.createElement('canvas').getContext('2d');
  if (!ctx) return t.length * size * 0.52;
  ctx.font = `${bold ? 700 : 400} ${size * 10}px "${font}", sans-serif`;
  return ctx.measureText(t).width / 10;
}
/** Zeilen umbrechen (auch an \n) */
function wrap(t: string | undefined, size: number, maxW: number, font: string, bold = false): string[] {
  if (!t) return [];
  const out: string[] = [];
  for (const para of t.split('\n')) {
    let line = '';
    for (const w of para.split(/\s+/).filter(Boolean)) {
      const tryL = line ? line + ' ' + w : w;
      if (line && measure(tryL, size, font, bold) > maxW) out.push(line), (line = w);
      else line = tryL;
    }
    out.push(line);
  }
  return out;
}
/** Schriftgröße, bei der das längste Wort in maxW passt */
function fit(t: string | undefined, size: number, maxW: number, font: string, bold = true): number {
  const longest = Math.max(0, ...(t ?? '').split(/\s+/).map((w) => measure(w, size, font, bold)));
  return longest > maxW ? Math.max(size * 0.55, (size * maxW) / longest) : size;
}
type Txt = { lines: string[]; size: number; lh: number; h: number };
function txt(t: string | undefined, size: number, maxW: number, font: string, bold = false, lh = 1.3): Txt {
  const lines = wrap(t, size, Math.max(size * 2, maxW), font, bold);
  return { lines, size, lh, h: lines.length ? (lines.length - 1) * size * lh + size * 1.05 : 0 };
}
function T({ t, x, y, fill, font, bold, anchor, upper, spacing }: { t: Txt; x: number; y: number; fill: string; font: string; bold?: boolean; anchor?: 'start' | 'middle' | 'end'; upper?: boolean; spacing?: number }) {
  if (!t.lines.length) return null;
  return (
    <text x={x} y={y + t.size * 0.85} fontSize={t.size} fill={fill} fontFamily={`"${font}", sans-serif`} fontWeight={bold ? 700 : 400} textAnchor={anchor} letterSpacing={spacing}>
      {t.lines.map((l, i) => (
        <tspan key={i} x={x} dy={i ? t.size * t.lh : 0}>
          {upper ? l.toUpperCase() : l}
        </tspan>
      ))}
    </text>
  );
}

type Out = { h: number; el: React.ReactNode };
type Ctx = { th: InfoTheme; w: number; id: string };

const tone = (th: InfoTheme, k: number) => [th.accent, th.accent2, th.accent3][((k % 3) + 3) % 3];

/** Überschrift eines Bausteins */
function heading(b: InfoBlock, c: Ctx, align: 'start' | 'middle' = 'start'): Out {
  if (!b.title) return { h: 0, el: null };
  const t = txt(c.th.upper ? b.title.toUpperCase() : b.title, FS * 1.7, c.w, c.th.head, true, 1.15);
  return { h: t.h + FS * 1.2, el: <T t={t} x={align === 'middle' ? c.w / 2 : 0} y={0} fill={c.th.ink} font={c.th.head} bold anchor={align} /> };
}

function head(b: InfoBlock, c: Ctx): Out {
  const { th, w } = c;
  const v = b.variant ?? 'center';
  const tt = (b.title ?? '').trim();
  if (v === 'band') {
    const t = txt(th.upper ? tt.toUpperCase() : tt, FS * 3, w - FS * 6, th.head, true, 1.1);
    const s = txt(b.sub, FS * 1.1, w - FS * 6, th.body);
    const h = FS * 2.5 + t.h + (s.h ? FS + s.h : 0) + FS * 2.5;
    return {
      h,
      el: (
        <g>
          <rect width={w} height={h} rx={th.radius} fill={th.accent} />
          <T t={t} x={w / 2} y={FS * 2.5} fill={th.bg} font={th.head} bold anchor="middle" />
          <T t={s} x={w / 2} y={FS * 2.5 + t.h + FS} fill={th.bg} font={th.body} anchor="middle" />
        </g>
      ),
    };
  }
  if (v === 'left') {
    const iw = b.img ? w * 0.36 : w * 0.24;
    const t = txt(th.upper ? tt.toUpperCase() : tt, FS * 3, w - iw - FS * 2, th.head, true, 1.05);
    const s = txt(b.sub, FS * 1.1, w - iw - FS * 2, th.body);
    const h = Math.max(t.h + (s.h ? FS * 1.2 + s.h : 0), iw * 0.8);
    return {
      h,
      el: (
        <g>
          <T t={t} x={0} y={0} fill={th.ink} font={th.head} bold />
          <T t={s} x={0} y={t.h + FS * 1.2} fill={th.soft} font={th.body} />
          {b.img ? (
            <image href={b.img} x={w - iw} y={0} width={iw} height={h} preserveAspectRatio="xMidYMid meet" />
          ) : (
            <g>
              <circle cx={w - iw / 2} cy={h / 2} r={Math.min(iw, h) * 0.42} fill={th.accent3} opacity={0.55} />
              <circle cx={w - iw * 0.3} cy={h * 0.32} r={Math.min(iw, h) * 0.18} fill={th.accent} opacity={0.7} />
            </g>
          )}
        </g>
      ),
    };
  }
  const t = txt(th.upper ? tt.toUpperCase() : tt, FS * 3.2, w * 0.92, th.head, true, 1.05);
  const s = txt(b.sub, FS * 1.1, w * 0.8, th.body);
  const img = b.img ? w * 0.3 : 0;
  return {
    h: (img ? img + FS : 0) + t.h + (s.h ? FS * 1.4 + s.h : 0),
    el: (
      <g>
        {b.img && <image href={b.img} x={(w - img) / 2} y={0} width={img} height={img} preserveAspectRatio="xMidYMid meet" />}
        <T t={t} x={w / 2} y={img ? img + FS : 0} fill={th.ink} font={th.head} bold anchor="middle" />
        <T t={s} x={w / 2} y={(img ? img + FS : 0) + t.h + FS * 1.4} fill={th.soft} font={th.body} anchor="middle" />
      </g>
    ),
  };
}

function steps(b: InfoBlock, c: Ctx): Out {
  const { th, w, id } = c;
  const it = b.items ?? [];
  const v = b.variant ?? 'pills';
  const hd = heading(b, c, v === 'row' || v === 'cycle' || v === 'pyramid' || v === 'funnel' ? 'middle' : 'start');
  const els: React.ReactNode[] = [hd.el];
  let y = hd.h;
  const gap = FS * 1.2;
  const r = th.radius;
  if (v === 'pills' || v === 'bands') {
    it.forEach((s, k) => {
      if (v === 'pills') {
        const cr = Math.min(FS * 2.6, w * 0.075);
        const right = !!b.alt && k % 2 === 1;
        const iw = s.img ? FS * 7 : 0;
        const tw = w - cr * 2 - FS * 4 - (iw ? iw + FS : 0);
        const tt = txt(s.t, fit(s.t, FS * 1.15, tw, th.head), tw, th.head, true, 1.15);
        const dd = txt(s.d, FS, tw, th.body);
        const h = Math.max(cr * 2 + FS * 1.2, iw + FS * 1.2, FS * 1.6 + tt.h + (dd.h ? FS * 0.5 + dd.h : 0) + FS * 1.2);
        const cx = right ? w - FS - cr : FS + cr;
        const tx = right ? w - cr * 2 - FS * 2.4 : cr * 2 + FS * 2.4;
        const an = right ? 'end' : 'start';
        const ty = (h - tt.h - (dd.h ? FS * 0.5 + dd.h : 0)) / 2;
        els.push(
          <g key={k} transform={`translate(0 ${y})`}>
            {!b.plain && <rect width={w} height={h} rx={Math.min(h / 2, FS * 4)} fill={th.card} />}
            <circle cx={cx} cy={h / 2} r={cr} fill={b.plain ? tone(th, k) : th.bg} stroke={tone(th, k)} strokeWidth={0.6} />
            <text x={cx} y={h / 2 + cr * 0.29} fontSize={cr * 0.8} textAnchor="middle" fill={b.plain ? th.bg : tone(th, k)} fontFamily={`"${th.head}"`} fontWeight={700}>
              {k + 1}
            </text>
            <T t={tt} x={tx} y={ty} fill={th.ink} font={th.head} bold upper={th.upper} anchor={an} />
            <T t={dd} x={tx} y={ty + tt.h + FS * 0.5} fill={th.soft} font={th.body} anchor={an} />
            {s.img && <image href={s.img} x={right ? FS * 1.5 : w - FS * 1.5 - iw} y={(h - iw) / 2} width={iw} height={iw} preserveAspectRatio="xMidYMid meet" />}
          </g>,
        );
        y += h + gap;
      } else {
        const right = b.alt !== false && k % 2 === 1;
        const nw = FS * 5;
        const tw = w - nw - FS * 4;
        const tt = txt(th.upper ? s.t.toUpperCase() : s.t, FS * 1.1, tw, th.head, true, 1.15);
        const dd = txt(s.d, FS * 0.95, tw, th.body);
        const h = FS * 2 + tt.h + (dd.h ? FS * 0.5 + dd.h : 0) + FS * 2;
        const fill = b.plain ? 'none' : k % 2 ? th.bg : th.card;
        const ink = b.plain || k % 2 ? th.ink : luminance(th.card) < 0.45 ? th.bg : th.ink;
        els.push(
          <g key={k} transform={`translate(0 ${y})`}>
            <rect width={w} height={h} rx={r} fill={fill} />
            <T t={tt} x={right ? w - FS * 2 : FS * 2} y={FS * 2} fill={ink} font={th.head} bold anchor={right ? 'end' : 'start'} />
            <T t={dd} x={right ? w - FS * 2 : FS * 2} y={FS * 2 + tt.h + FS * 0.5} fill={ink} font={th.body} anchor={right ? 'end' : 'start'} />
            <text x={right ? FS * 2 + nw / 2 : w - FS * 2 - nw / 2} y={h / 2 + FS * 1.3} fontSize={FS * 3.6} fill={ink} textAnchor="middle" fontFamily={`"${th.head}"`} fontWeight={800}>
              {k + 1}
            </text>
          </g>,
        );
        y += h;
      }
    });
    return { h: y - (v === 'pills' && it.length ? gap : 0), el: <g>{els}</g> };
  }
  if (v === 'snake') {
    // Roter Faden (nach Jos Vorlage): eine Linie schlängelt sich abwechselnd links und rechts um die Schritte,
    // die Nummer sitzt als Kreis auf der Linie
    const cr = Math.min(FS * 3.4, w * 0.075), lw = Math.max(0.5, cr * 0.09), R = cr * 0.9;
    const col = b.tone ? tone(th, b.tone - 1) : th.accent;
    const ys: number[] = [y];
    const parts = it.map((s, k) => {
      const right = k % 2 === 1;
      const iw = s.img ? Math.min(FS * 9, w * 0.22) : 0;
      const tw = w - cr * 3 - FS * 3.2 - (iw ? iw + FS : 0);
      const tt = txt(s.t, fit(s.t, FS * 1.4, tw, th.head), tw, th.head, true, 1.1);
      const dd = txt(s.d, FS * 0.95, tw, th.body);
      const h = Math.max(cr * 2 + FS * 3, iw + FS * 3, FS * 2.2 + tt.h + (dd.h ? FS * 0.6 + dd.h : 0) + FS * 2.2);
      return { s, k, right, tt, dd, h, iw };
    });
    parts.forEach((p) => ys.push(ys[ys.length - 1] + p.h));
    const xl = cr, xr = w - cr;
    let d = `M${xl} ${ys[0]}`;
    parts.forEach((p, k) => {
      const yb = ys[k + 1];
      const last = k === parts.length - 1;
      if (!p.right) {
        d += last ? `V${yb}` : `V${yb - R}A${R} ${R} 0 0 0 ${xl + R} ${yb}H${xr - R}A${R} ${R} 0 0 1 ${xr} ${yb + R}`;
      } else d += last ? `V${yb}` : `V${yb - R}A${R} ${R} 0 0 1 ${xr - R} ${yb}H${xl + R}A${R} ${R} 0 0 0 ${xl} ${yb + R}`;
    });
    els.push(<path key="line" d={d} fill="none" stroke={col} strokeWidth={lw} strokeLinecap="round" />);
    parts.forEach((p, k) => {
      const y0 = ys[k];
      const cx = p.right ? xr : xl, cy = y0 + (k ? R + cr * 0.6 : cr + FS * 0.6);
      const tx = p.right ? xr - cr - FS * 1.6 : xl + cr + FS * 1.6;
      const an = p.right ? 'end' : 'start';
      const bh = p.tt.h + (p.dd.h ? FS * 0.6 + p.dd.h : 0);
      const ty = y0 + (p.h - bh) / 2;
      els.push(
        <g key={k}>
          <circle cx={cx} cy={cy} r={cr} fill={col} />
          <text x={cx} y={cy + cr * 0.25} fontSize={cr * 0.7} textAnchor="middle" fill={luminance(col) < 0.55 ? th.bg : th.ink} fontFamily={`"${th.head}"`} fontWeight={800}>
            {k + 1}
          </text>
          <T t={p.tt} x={tx} y={ty} fill={col} font={th.head} bold anchor={an} />
          <T t={p.dd} x={tx} y={ty + p.tt.h + FS * 0.6} fill={th.ink} font={th.body} anchor={an} />
          {p.s.img && <image href={p.s.img} x={p.right ? xl + FS : xr - FS - p.iw} y={y0 + (p.h - p.iw) / 2} width={p.iw} height={p.iw} preserveAspectRatio="xMidYMid meet" />}
        </g>,
      );
    });
    return { h: ys[ys.length - 1], el: <g>{els}</g> };
  }
  if (v === 'arrows') {
    const notch = FS * 2.2;
    it.forEach((s, k) => {
      const tw = w * 0.62;
      const tt = txt(th.upper ? s.t.toUpperCase() : s.t, FS * 1.3, tw, th.head, true, 1.1);
      const dd = txt(s.d, FS * 0.95, tw, th.body);
      const h = FS * 2 + tt.h + (dd.h ? FS * 0.6 + dd.h : 0) + FS * 2;
      const col = mix(tone(th, k), th.bg, 0.35);
      const last = k === it.length - 1;
      const d = last ? `M0 0H${w}V${h}H0Z` : `M0 0H${w}V${h}H${w / 2 + notch * 1.4}L${w / 2} ${h + notch}L${w / 2 - notch * 1.4} ${h}H0Z`;
      els.push(
        <g key={k} transform={`translate(0 ${y})`}>
          <path d={d} fill={b.plain ? 'none' : col} stroke={b.plain ? tone(th, k) : 'none'} strokeWidth={0.6} />
          <T t={tt} x={FS * 2} y={FS * 2} fill={th.ink} font={th.head} bold />
          <T t={dd} x={FS * 2} y={FS * 2 + tt.h + FS * 0.6} fill={th.ink} font={th.body} />
          <circle cx={w - FS * 6} cy={h / 2} r={FS * 3} fill={th.bg} opacity={0.7} />
          <text x={w - FS * 6} y={h / 2 + FS * 1.05} fontSize={FS * 3} textAnchor="middle" fill={mix(tone(th, k), th.ink, 0.3)} fontFamily={`"${th.head}"`} fontWeight={800}>
            {k + 1}
          </text>
        </g>,
      );
      y += h + notch + FS * 0.8;
    });
    return { h: y - notch - FS * 0.8, el: <g>{els}</g> };
  }
  if (v === 'path') {
    // Zickzack-Weg: Blasen abwechselnd links und rechts, verbunden durch eine gestrichelte Linie
    const bw = w * 0.62;
    const pts: [number, number][] = [];
    it.forEach((s, k) => {
      const left = k % 2 === 0;
      const tt = txt(s.t, FS * 1.6, bw - FS * 4, th.head, true, 1.1);
      const dd = txt(s.d, FS * 0.95, bw - FS * 4, th.body);
      const h = FS * 1.6 + tt.h + (dd.h ? FS * 0.6 + dd.h : 0) + FS * 1.6;
      const x = left ? 0 : w - bw;
      pts.push([left ? bw * 0.85 : w - bw * 0.85, y + h]);
      if (k) pts.push([left ? bw * 0.15 : w - bw * 0.15, y]);
      els.push(
        <g key={k} transform={`translate(${x} ${y})`}>
          <rect width={bw} height={h} rx={Math.min(h / 2, FS * 4)} fill={mix(tone(th, k), th.bg, 0.15)} />
          <T t={tt} x={FS * 2} y={FS * 1.6} fill={luminance(tone(th, k)) < 0.5 ? th.bg : th.ink} font={th.head} bold />
          <T t={dd} x={FS * 2} y={FS * 1.6 + tt.h + FS * 0.6} fill={luminance(tone(th, k)) < 0.5 ? th.bg : th.ink} font={th.body} />
        </g>,
      );
      y += h + FS * 3.5;
    });
    const paths: React.ReactNode[] = [];
    for (let k = 0; k + 2 < pts.length; k += 2) {
      const [a, b2] = [pts[k], pts[k + 1]];
      paths.push(<path key={'p' + k} d={`M${a[0]} ${a[1]} C${a[0]} ${a[1] + FS * 2}, ${b2[0]} ${b2[1] - FS * 2}, ${b2[0]} ${b2[1]}`} fill="none" stroke={th.soft} strokeWidth={0.35} strokeDasharray="1.2 1.2" markerEnd={`url(#${id}ar)`} />);
    }
    return {
      h: y - FS * 3.5,
      el: (
        <g>
          <defs>
            <marker id={`${id}ar`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
              <path d="M0 0L10 5L0 10z" fill={th.soft} />
            </marker>
          </defs>
          {paths}
          {els}
        </g>
      ),
    };
  }
  if (v === 'row') {
    const n = Math.max(1, it.length);
    const aw = w / n;
    const ah = FS * 7;
    const tip = FS * 2.2;
    let dmax = 0;
    const descs = it.map((s) => {
      const d = txt(s.d, FS * 0.9, aw - FS, th.body);
      dmax = Math.max(dmax, d.h);
      return d;
    });
    it.forEach((s, k) => {
      const x = k * aw;
      const d = `M${x} ${y}H${x + aw - tip}L${x + aw} ${y + ah / 2}L${x + aw - tip} ${y + ah}H${x}${k ? `L${x + tip} ${y + ah / 2}` : ''}Z`;
      const tt = txt(s.t, fit(s.t, FS * 1.05, aw - tip * 2 - FS * 0.3, th.head), aw - tip * 2 - FS * 0.3, th.head, true, 1.1);
      els.push(
        <g key={k}>
          <path d={d} fill={tone(th, k)} stroke={th.bg} strokeWidth={0.5} />
          <T t={tt} x={x + aw / 2 + (k ? tip / 4 : -tip / 4)} y={y + (ah - tt.h) / 2} fill={luminance(tone(th, k)) < 0.55 ? th.bg : th.ink} font={th.head} bold anchor="middle" />
          <T t={descs[k]} x={x + aw / 2} y={y + ah + FS} fill={th.soft} font={th.body} anchor="middle" />
        </g>,
      );
    });
    return { h: y + ah + (dmax ? FS + dmax : 0), el: <g>{els}</g> };
  }
  if (v === 'cycle') {
    const n = Math.max(1, it.length);
    const R = Math.min(w * 0.3, FS * 16);
    const nr = Math.min(R * 0.5, (Math.PI * R) / n * 0.62);
    const cx = w / 2, cy = y + R + nr + FS;
    it.forEach((s, k) => {
      const a = -Math.PI / 2 + (k / n) * Math.PI * 2;
      const x = cx + Math.cos(a) * R, yy = cy + Math.sin(a) * R;
      const tt = txt(s.t, fit(s.t, FS * 1.05, nr * 1.7, th.head), nr * 1.7, th.head, true, 1.1);
      const a2 = a + (Math.PI * 2) / n;
      const ga = (nr / R) * 1.25;
      const p1 = [cx + Math.cos(a + ga) * R, cy + Math.sin(a + ga) * R], p2 = [cx + Math.cos(a2 - ga) * R, cy + Math.sin(a2 - ga) * R];
      if (n > 1)
        els.push(<path key={'a' + k} d={`M${p1[0]} ${p1[1]} A${R} ${R} 0 0 1 ${p2[0]} ${p2[1]}`} fill="none" stroke={th.soft} strokeWidth={0.6} markerEnd={`url(#${id}ar)`} />);
      els.push(
        <g key={k}>
          <circle cx={x} cy={yy} r={nr} fill={tone(th, k)} />
          <T t={tt} x={x} y={yy - tt.h / 2} fill={luminance(tone(th, k)) < 0.55 ? th.bg : th.ink} font={th.head} bold anchor="middle" />
        </g>,
      );
    });
    // Erläuterungen als Legende darunter
    let ly = cy + R + nr + FS * 1.5;
    it.forEach((s, k) => {
      if (!s.d) return;
      const d = txt(`${k + 1}. ${s.t}: ${s.d}`, FS * 0.9, w, th.body);
      els.push(<T key={'d' + k} t={d} x={0} y={ly} fill={th.soft} font={th.body} />);
      ly += d.h + FS * 0.5;
    });
    return {
      h: ly - FS * 0.5,
      el: (
        <g>
          <defs>
            <marker id={`${id}ar`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
              <path d="M0 0L10 5L0 10z" fill={th.soft} />
            </marker>
          </defs>
          {els}
        </g>
      ),
    };
  }
  // Pyramide und Trichter: Schichten, Erläuterung rechts
  const n = Math.max(1, it.length);
  const hasD = it.some((s) => s.d);
  const pw = hasD ? w * 0.52 : w;
  const lh = FS * 5.2;
  const funnel = v === 'funnel';
  it.forEach((s, k) => {
    const t0 = funnel ? 1 - k / n : (k / n) * 0.9 + 0.1;
    const t1 = funnel ? 1 - (k + 1) / n * 0.85 : ((k + 1) / n) * 0.9 + 0.1;
    const top = y + k * (lh + FS * 0.4);
    const w0 = pw * (funnel ? t0 : k === 0 ? 0.04 : t0), w1 = pw * t1;
    const cxp = pw / 2;
    const d = `M${cxp - w0 / 2} ${top}H${cxp + w0 / 2}L${cxp + w1 / 2} ${top + lh}H${cxp - w1 / 2}Z`;
    const lw = funnel ? Math.min(w0, w1) * 0.85 : k === 0 ? w1 * 0.55 : (w0 + w1) * 0.42;
    const tt = txt(s.t, fit(s.t, FS * 1.05, lw, th.head), lw, th.head, true, 1.05);
    els.push(
      <g key={k}>
        <path d={d} fill={tone(th, k)} />
        <T t={tt} x={cxp} y={top + (lh - tt.h) / 2 + (funnel || k ? 0 : lh * 0.22)} fill={luminance(tone(th, k)) < 0.55 ? th.bg : th.ink} font={th.head} bold anchor="middle" />
      </g>,
    );
    if (hasD && s.d) {
      const dd = txt(s.d, FS * 0.9, w - pw - FS * 3, th.body);
      els.push(<line key={'l' + k} x1={cxp + Math.max(w0, w1) / 2 + FS * 0.5} x2={pw + FS} y1={top + lh / 2} y2={top + lh / 2} stroke={th.soft} strokeWidth={0.25} strokeDasharray="0.8 0.8" />);
      els.push(<T key={'d' + k} t={dd} x={pw + FS * 2} y={top + lh / 2 - dd.h / 2} fill={th.ink} font={th.body} />);
    }
  });
  return { h: y + n * (lh + FS * 0.4) - FS * 0.4, el: <g>{els}</g> };
}

function luminance(c: string): number {
  const m = /^#?([0-9a-f]{6})/i.exec(c);
  if (!m) return 1;
  const v = parseInt(m[1], 16);
  return (0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) / 255;
}
const pctOf = (v?: string) => {
  const m = /-?\d+([.,]\d+)?/.exec(v ?? '');
  return m ? Math.max(0, Math.min(100, parseFloat(m[0].replace(',', '.')))) : 0;
};

function facts(b: InfoBlock, c: Ctx): Out {
  const { th, w } = c;
  const it = b.items ?? [];
  const v = b.variant ?? 'tiles';
  const hd = heading(b, c, v === 'tiles' ? 'start' : 'middle');
  const els: React.ReactNode[] = [hd.el];
  let y = hd.h;
  if (v === 'bars') {
    it.forEach((s, k) => {
      const p = pctOf(s.v);
      const tt = txt(s.t, FS, w * 0.75, th.body, true);
      els.push(
        <g key={k} transform={`translate(0 ${y})`}>
          <T t={tt} x={0} y={0} fill={th.ink} font={th.body} bold />
          <text x={w} y={FS * 0.9} fontSize={FS * 1.1} textAnchor="end" fill={tone(th, k)} fontFamily={`"${th.head}"`} fontWeight={700}>
            {s.v}
          </text>
          <rect x={0} y={tt.h + FS * 0.5} width={w} height={FS * 1.3} rx={FS * 0.65} fill={th.card} />
          <rect x={0} y={tt.h + FS * 0.5} width={(w * p) / 100} height={FS * 1.3} rx={FS * 0.65} fill={tone(th, k)} />
        </g>,
      );
      y += tt.h + FS * 3.2;
    });
    return { h: y - FS * 1.4, el: <g>{els}</g> };
  }
  const n = Math.max(1, it.length);
  const cols = v === 'tiles' ? Math.min(3, n) : Math.min(4, n);
  const cw = w / cols;
  const rowsN = Math.ceil(n / cols);
  for (let r = 0; r < rowsN; r++) {
    const row = it.slice(r * cols, r * cols + cols);
    const parts = row.map((s, j) => {
      const inner = cw - FS * (v === 'tiles' ? 3 : 1.5);
      const vs = Math.min(FS * (v === 'big' ? 4.2 : 3), (inner / Math.max(2, (s.v ?? '').length)) * 1.6);
      const tt = txt(s.t, FS * 1.05, inner, th.head, true, 1.1);
      const dd = txt(s.d, FS * 0.85, inner, th.body);
      const ring = v === 'rings' ? Math.min(inner * 0.75, FS * 11) : 0;
      return { s, j, vs, tt, dd, ring, h: (ring ? ring + FS : vs * 1.1) + FS * 0.6 + tt.h + (dd.h ? FS * 0.3 + dd.h : 0) };
    });
    const rh = Math.max(...parts.map((p) => p.h)) + (v === 'tiles' ? FS * 3 : FS);
    parts.forEach(({ s, j, vs, tt, dd, ring }) => {
      const k = r * cols + j;
      const x = j * cw;
      const cxp = x + cw / 2;
      const top = y + (v === 'tiles' ? FS * 1.5 : FS * 0.5);
      els.push(
        <g key={k}>
          {v === 'tiles' && <rect x={x + FS * 0.4} y={y} width={cw - FS * 0.8} height={rh - FS * 0.8} rx={th.radius} fill={th.card} />}
          {v === 'big' && j > 0 && <line x1={x} x2={x} y1={y + FS} y2={y + rh - FS} stroke={mix(th.ink, th.bg, 0.8)} strokeWidth={0.3} />}
          {ring ? (
            <g>
              <circle cx={cxp} cy={top + ring / 2} r={ring / 2 - FS * 0.6} fill="none" stroke={th.card} strokeWidth={FS * 1.1} />
              <circle
                cx={cxp}
                cy={top + ring / 2}
                r={ring / 2 - FS * 0.6}
                fill="none"
                stroke={tone(th, k)}
                strokeWidth={FS * 1.1}
                strokeDasharray={`${(Math.PI * (ring - FS * 1.2) * pctOf(s.v)) / 100} 999`}
                transform={`rotate(-90 ${cxp} ${top + ring / 2})`}
                strokeLinecap="round"
              />
              <text x={cxp} y={top + ring / 2 + FS * 0.6} fontSize={FS * 1.7} textAnchor="middle" fill={th.ink} fontFamily={`"${th.head}"`} fontWeight={700}>
                {s.v}
              </text>
            </g>
          ) : (
            <text x={cxp} y={top + vs * 0.9} fontSize={vs} textAnchor="middle" fill={tone(th, k)} fontFamily={`"${th.head}"`} fontWeight={800}>
              {s.v}
            </text>
          )}
          <T t={tt} x={cxp} y={top + (ring ? ring + FS : vs * 1.1) + FS * 0.6} fill={th.ink} font={th.head} bold anchor="middle" upper={th.upper} />
          <T t={dd} x={cxp} y={top + (ring ? ring + FS : vs * 1.1) + FS * 0.6 + tt.h + FS * 0.3} fill={th.soft} font={th.body} anchor="middle" />
        </g>,
      );
    });
    y += rh;
  }
  return { h: y, el: <g>{els}</g> };
}

function timeline(b: InfoBlock, c: Ctx): Out {
  const { th, w } = c;
  const it = b.items ?? [];
  const v = b.variant ?? 'axis';
  const hd = heading(b, c, v === 'axis' ? 'start' : 'middle');
  const els: React.ReactNode[] = [hd.el];
  let y = hd.h;
  if (v === 'axis') {
    const n = Math.max(1, it.length);
    const cw = w / n;
    const blocks = it.map((s) => ({ tt: txt(s.t, FS * 1.05, cw - FS * 0.8, th.head, true, 1.1), dd: txt(s.d, FS * 0.85, cw - FS * 0.8, th.body) }));
    const up = Math.max(0, ...blocks.filter((_, k) => k % 2 === 0).map((q) => q.tt.h + (q.dd.h ? FS * 0.3 + q.dd.h : 0)));
    const dn = Math.max(0, ...blocks.filter((_, k) => k % 2 === 1).map((q) => q.tt.h + (q.dd.h ? FS * 0.3 + q.dd.h : 0)));
    const ay = y + up + FS * 4.5;
    els.push(<line key="ax" x1={0} x2={w} y1={ay} y2={ay} stroke={th.ink} strokeWidth={0.5} />);
    it.forEach((s, k) => {
      const cx = cw * (k + 0.5);
      const above = k % 2 === 0;
      const { tt, dd } = blocks[k];
      const bh = tt.h + (dd.h ? FS * 0.3 + dd.h : 0);
      const ty = above ? ay - FS * 4.5 - bh + FS * 0.6 : ay + FS * 4;
      els.push(
        <g key={k}>
          <line x1={cx} x2={cx} y1={ay} y2={above ? ay - FS * 1.6 : ay + FS * 1.6} stroke={th.soft} strokeWidth={0.25} />
          <circle cx={cx} cy={ay} r={FS * 0.9} fill={tone(th, k)} stroke={th.bg} strokeWidth={0.5} />
          <text x={cx} y={above ? ay + FS * 2.6 : ay - FS * 1.6} fontSize={FS * 1.2} textAnchor="middle" fill={tone(th, k)} fontFamily={`"${th.head}"`} fontWeight={800}>
            {s.v}
          </text>
          <T t={tt} x={cx} y={ty} fill={th.ink} font={th.head} bold anchor="middle" />
          <T t={dd} x={cx} y={ty + tt.h + FS * 0.3} fill={th.soft} font={th.body} anchor="middle" />
        </g>,
      );
    });
    return { h: ay + FS * 4 + dn, el: <g>{els}</g> };
  }
  const zig = v === 'zigzag';
  const lx = zig ? w / 2 : w * 0.24;
  const top = y;
  it.forEach((s, k) => {
    const right = !zig || k % 2 === 0;
    const tw = zig ? w / 2 - FS * 3 : w - lx - FS * 3;
    const tt = txt(s.t, FS * 1.15, tw, th.head, true, 1.1);
    const dd = txt(s.d, FS * 0.9, tw, th.body);
    const bh = tt.h + (dd.h ? FS * 0.3 + dd.h : 0);
    const h = Math.max(bh, FS * 2) + FS * 2.2;
    const tx = right ? lx + FS * 2.4 : lx - FS * 2.4;
    const an = right ? 'start' : 'end';
    els.push(
      <g key={k}>
        <circle cx={lx} cy={y + FS * 0.7} r={FS * 0.9} fill={tone(th, k)} stroke={th.bg} strokeWidth={0.5} />
        <text x={right ? lx - FS * 2.4 : lx + FS * 2.4} y={y + FS * 1.2} fontSize={FS * 1.3} textAnchor={right ? 'end' : 'start'} fill={tone(th, k)} fontFamily={`"${th.head}"`} fontWeight={800}>
          {s.v}
        </text>
        <T t={tt} x={tx} y={y} fill={th.ink} font={th.head} bold anchor={an} />
        <T t={dd} x={tx} y={y + tt.h + FS * 0.3} fill={th.soft} font={th.body} anchor={an} />
      </g>,
    );
    y += h;
  });
  els.splice(1, 0, <line key="ax" x1={lx} x2={lx} y1={top} y2={Math.max(top, y - FS * 2)} stroke={th.ink} strokeWidth={0.4} />);
  return { h: y - FS * 2.2, el: <g>{els}</g> };
}

const PERSON = 'M0.5 0.05a0.16 0.16 0 1 1 0 0.32a0.16 0.16 0 1 1 0-0.32zM0.22 0.45h0.56q0.1 0 0.1 0.1v0.2h-0.14v0.45h-0.48v-0.45h-0.14v-0.2q0-0.1 0.1-0.1z';
function icons(b: InfoBlock, c: Ctx): Out {
  const { th, w } = c;
  const hd = heading(b, c, 'middle');
  const els: React.ReactNode[] = [hd.el];
  let y = hd.h;
  (b.items ?? []).forEach((s, k) => {
    const p = Math.round(pctOf(s.v));
    const per = 20, rowsN = 5;
    const gw = w * 0.62;
    const sz = gw / per;
    const tt = txt(s.t, FS * 1.05, w - gw - FS * 3, th.body);
    for (let i = 0; i < per * rowsN; i++) {
      const x = (i % per) * sz, yy = y + Math.floor(i / per) * sz * 1.25;
      const on = i < p;
      els.push(
        b.variant === 'dot' ? (
          <circle key={`${k}-${i}`} cx={x + sz / 2} cy={yy + sz / 2} r={sz * 0.4} fill={on ? tone(th, k) : th.card} />
        ) : (
          <path key={`${k}-${i}`} d={PERSON} transform={`translate(${x} ${yy}) scale(${sz} ${sz * 1.2})`} fill={on ? tone(th, k) : th.card} />
        ),
      );
    }
    const gh = rowsN * sz * 1.25;
    els.push(
      <g key={'t' + k}>
        <text x={gw + FS * 2} y={y + FS * 3.2} fontSize={FS * 3.2} fill={tone(th, k)} fontFamily={`"${th.head}"`} fontWeight={800}>
          {s.v}
          {/^\d+$/.test(s.v ?? '') ? ' %' : ''}
        </text>
        <T t={tt} x={gw + FS * 2} y={y + FS * 4.5} fill={th.ink} font={th.body} />
      </g>,
    );
    y += Math.max(gh, FS * 4.5 + tt.h) + FS * 1.5;
  });
  return { h: y - FS * 1.5, el: <g>{els}</g> };
}

function compare(b: InfoBlock, c: Ctx): Out {
  const { th, w, id } = c;
  const it = b.items ?? [];
  const hd = heading(b, c, 'middle');
  const els: React.ReactNode[] = [hd.el];
  const y = hd.h;
  if (b.variant === 'venn') {
    const R = Math.min(w * 0.27, FS * 14);
    const cy = y + R;
    const dx = R * 0.62;
    [0, 1].forEach((k) => {
      const s = it[k];
      if (!s) return;
      const cx = w / 2 + (k ? dx : -dx);
      const tt = txt(s.t, FS * 1.2, R * 0.9, th.head, true);
      const dd = txt(s.d, FS * 0.85, R * 0.8, th.body);
      const tx = w / 2 + (k ? dx + R * 0.35 : -dx - R * 0.35);
      els.push(
        <g key={k}>
          <circle cx={cx} cy={cy} r={R} fill={tone(th, k)} opacity={0.55} style={{ mixBlendMode: 'multiply' }} />
          <T t={tt} x={tx} y={cy - (tt.h + dd.h) / 2 - FS * 0.3} fill={th.ink} font={th.head} bold anchor="middle" />
          <T t={dd} x={tx} y={cy - (tt.h + dd.h) / 2 + tt.h + FS * 0.3} fill={th.ink} font={th.body} anchor="middle" />
        </g>,
      );
    });
    if (it[2]) {
      const tt = txt(it[2].t, FS, R * 0.6, th.head, true);
      const dd = txt(it[2].d, FS * 0.8, R * 0.6, th.body);
      els.push(
        <g key="m">
          <T t={tt} x={w / 2} y={cy - (tt.h + dd.h) / 2} fill={th.ink} font={th.head} bold anchor="middle" />
          <T t={dd} x={w / 2} y={cy - (tt.h + dd.h) / 2 + tt.h + FS * 0.2} fill={th.ink} font={th.body} anchor="middle" />
        </g>,
      );
    }
    void id;
    return { h: y + 2 * R, el: <g>{els}</g> };
  }
  const cw = (w - FS * 1.5) / 2;
  const cols = [0, 1].map((k) => {
    const s: InfoItem = it[k] ?? { t: '' };
    const tt = txt(th.upper ? s.t.toUpperCase() : s.t, FS * 1.4, cw - FS * 3, th.head, true, 1.1);
    const lines = (s.d ?? '').split('\n').filter(Boolean).map((l) => txt(l, FS * 0.95, cw - FS * 5, th.body));
    return { tt, lines, h: FS * 1.6 + tt.h + FS * 1.6 + lines.reduce((a, l) => a + l.h + FS * 0.7, 0) + FS };
  });
  const h = Math.max(...cols.map((q) => q.h));
  cols.forEach((q, k) => {
    const x = k * (cw + FS * 1.5);
    let ly = y + FS * 1.6 + q.tt.h + FS * 1.6;
    els.push(
      <g key={k}>
        <rect x={x} y={y} width={cw} height={h} rx={th.radius} fill={th.card} />
        <rect x={x} y={y} width={cw} height={FS * 3.2 + q.tt.h} rx={th.radius} fill={tone(th, k)} />
        <T t={q.tt} x={x + cw / 2} y={y + FS * 1.6} fill={luminance(tone(th, k)) < 0.55 ? th.bg : th.ink} font={th.head} bold anchor="middle" />
        {q.lines.map((l, i) => {
          const yy = ly;
          ly += l.h + FS * 0.7;
          return (
            <g key={i}>
              <circle cx={x + FS * 2} cy={yy + FS * 0.5} r={FS * 0.35} fill={tone(th, k)} />
              <T t={l} x={x + FS * 3.2} y={yy} fill={th.ink} font={th.body} />
            </g>
          );
        })}
      </g>,
    );
  });
  return { h: y + h, el: <g>{els}</g> };
}

function text(b: InfoBlock, c: Ctx): Out {
  const { th, w } = c;
  const box = b.variant === 'box';
  const pad = box ? FS * 2 : 0;
  const inner = { ...c, w: w - 2 * pad };
  const hd = heading(b, inner);
  const els: React.ReactNode[] = [];
  let y = pad + hd.h;
  if (b.variant === 'list') {
    (b.sub ?? '').split('\n').filter(Boolean).forEach((l, k) => {
      const t = txt(l, FS, inner.w - FS * 2, th.body);
      els.push(
        <g key={k}>
          <circle cx={pad + FS * 0.5} cy={y + FS * 0.55} r={FS * 0.35} fill={th.accent} />
          <T t={t} x={pad + FS * 1.6} y={y} fill={th.ink} font={th.body} />
        </g>,
      );
      y += t.h + FS * 0.6;
    });
  } else {
    const t = txt(b.sub, FS, inner.w, th.body, false, 1.4);
    els.push(<T key="p" t={t} x={pad} y={y} fill={th.ink} font={th.body} />);
    y += t.h;
  }
  const h = y + pad;
  return {
    h,
    el: (
      <g>
        {box && <rect width={w} height={h} rx={th.radius} fill={th.card} />}
        <g transform={`translate(${pad} ${pad})`}>{hd.el}</g>
        {els}
      </g>
    ),
  };
}

function chart(b: InfoBlock, c: Ctx): Out {
  const { th, w } = c;
  const hd = heading(b, c);
  if (!b.chart) return hd;
  const h = Math.max(FS * 12, w * (b.chart.kind === 'number' ? 0.32 : 0.55));
  return {
    h: hd.h + h,
    el: (
      <g>
        {hd.el}
        <svg x={0} y={hd.h} width={w} height={h} viewBox={`0 0 ${w} ${h}`} overflow="visible">
          <ChartSvg c={b.chart} w={w} h={h} pal={{ ink: th.ink, paper: th.bg, accent: th.accent, accent2: th.accent2 }} font={`"${th.body}", sans-serif`} res={(x) => x} />
        </svg>
      </g>
    ),
  };
}

// ---------- Karten (Natural Earth, gemeinfrei; scripts/karten.py) ----------
export type MapData = { w: number; h: number; areas: { id: string; name: string; d: string; x: number; y: number }[] };
const maps = new Map<string, MapData>();
const loading = new Map<string, Promise<MapData | null>>();
export function loadMap(name: string): Promise<MapData | null> {
  if (maps.has(name)) return Promise.resolve(maps.get(name)!);
  let p = loading.get(name);
  if (!p) {
    p = fetch(`${BASE_PATH}/karten/${name}.json`)
      .then((r) => (r.ok ? (r.json() as Promise<MapData>) : null))
      .then((d) => (d && maps.set(name, d), d))
      .catch(() => null);
    loading.set(name, p);
  }
  return p;
}
/** alle Karten einer Infografik laden (vor dem Umwandeln in ein Bild) */
export const loadMaps = (d: InfoDoc) => Promise.all(d.blocks.filter((b) => b.kind === 'map').map((b) => loadMap(b.variant ?? 'deutschland')));
const ALIAS: Record<string, string> = { grossbritannien: 'vereinigtes königreich', 'großbritannien': 'vereinigtes königreich', england: 'vereinigtes königreich', uk: 'vereinigtes königreich', usa: 'vereinigte staaten', zypern: 'republik zypern', moldau: 'republik moldau', moldawien: 'republik moldau', bremen: 'bremen', 'tschechische republik': 'tschechien', holland: 'niederlande' };
const norm = (s: string) => s.trim().toLowerCase();
export const areaNames = (name: string) => maps.get(name)?.areas.map((a) => a.name) ?? [];

function map(b: InfoBlock, c: Ctx): Out {
  const { th, w } = c;
  const hd = heading(b, c, 'middle');
  const m = maps.get(b.variant ?? 'deutschland');
  if (!m) return { h: hd.h + w * 0.6, el: <g>{hd.el}<rect y={hd.h} width={w} height={w * 0.6} rx={th.radius} fill={th.card} /><text x={w / 2} y={hd.h + w * 0.3} fontSize={FS} textAnchor="middle" fill={th.soft}>Karte wird geladen …</text></g> };
  const it = b.items ?? [];
  const find = (t: string) => {
    const n = ALIAS[norm(t)] ?? norm(t);
    return m.areas.find((a) => norm(a.name) === n || norm(a.id) === n) ?? m.areas.find((a) => norm(a.name).startsWith(n));
  };
  const hits = it.map((x) => ({ x, a: find(x.t) })).filter((q) => q.a);
  const nums = hits.map((q) => pctNum(q.x.v)).filter((v): v is number => v !== null);
  const lo = Math.min(...nums), hi = Math.max(...nums);
  const scale = nums.length >= 2 && hi > lo;
  const colorOf = (v: string | undefined, k: number) => {
    const n = pctNum(v);
    if (n === null) return tone(th, k);
    if (!scale) return th.accent;
    return mix(mix(th.accent, th.bg, 0.8), th.accent, (n - lo) / (hi - lo));
  };
  const fill = new Map(hits.map((q, k) => [q.a!.id, colorOf(q.x.v, k)]));
  // Ausschnitt: auf die genannten Gebiete
  let vx = 0, vy = 0, vw = m.w, vh = m.h;
  if (b.zoom && hits.length) {
    const xs: number[] = [], ys: number[] = [];
    hits.forEach((q) => {
      const n = (q.a!.d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
      for (let i = 0; i + 1 < n.length; i += 2) xs.push(n[i]), ys.push(n[i + 1]);
    });
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const pad = Math.max(x1 - x0, y1 - y0) * 0.08;
    vx = x0 - pad;
    vy = y0 - pad;
    vw = x1 - x0 + 2 * pad;
    vh = y1 - y0 + 2 * pad;
  }
  const mh = (w * vh) / vw;
  const k = w / vw;
  const base = mix(th.ink, th.bg, 0.88);
  const els = m.areas.map((a) => <path key={a.id + a.name} d={a.d} fill={fill.get(a.id) ?? base} stroke={th.bg} strokeWidth={0.6 / k} strokeLinejoin="round" />);
  const labels =
    b.labels !== false &&
    hits.map((q, i) => {
      const lx = q.a!.x, ly = q.a!.y;
      const fs = FS * 0.8 / k;
      const dark = luminance(fill.get(q.a!.id) ?? base) < 0.5;
      return (
        <g key={'l' + i} fontFamily={`"${th.body}", sans-serif`} textAnchor="middle" fill={dark ? th.bg : th.ink}>
          <text x={lx} y={ly} fontSize={fs} fontWeight={700}>
            {q.x.d || q.a!.name}
          </text>
          {q.x.v && (
            <text x={lx} y={ly + fs * 1.15} fontSize={fs}>
              {q.x.v}
            </text>
          )}
        </g>
      );
    });
  // Legende: Verlauf von niedrig bis hoch
  const legH = scale ? FS * 3 : 0;
  return {
    h: hd.h + mh + legH,
    el: (
      <g>
        {hd.el}
        <svg x={0} y={hd.h} width={w} height={mh} viewBox={`${vx} ${vy} ${vw} ${vh}`}>
          {els}
          {labels}
        </svg>
        {scale && (
          <g transform={`translate(${w / 2 - FS * 12} ${hd.h + mh + FS * 0.8})`}>
            <defs>
              <linearGradient id={c.id + 'lg'}>
                <stop offset="0" stopColor={mix(th.accent, th.bg, 0.8)} />
                <stop offset="1" stopColor={th.accent} />
              </linearGradient>
            </defs>
            <text x={-FS * 0.6} y={FS * 0.85} fontSize={FS * 0.85} textAnchor="end" fill={th.soft}>
              {lo.toLocaleString('de-DE')}
            </text>
            <rect width={FS * 24} height={FS} rx={FS / 2} fill={`url(#${c.id}lg)`} />
            <text x={FS * 24.6} y={FS * 0.85} fontSize={FS * 0.85} fill={th.soft}>
              {hi.toLocaleString('de-DE')}
            </text>
          </g>
        )}
      </g>
    ),
  };
}
const pctNum = (v?: string) => {
  const m = /-?\d+([.,]\d+)?/.exec((v ?? '').replace(/\.(?=\d{3})/g, ''));
  return m ? parseFloat(m[0].replace(',', '.')) : null;
};

/** Mindmap: Thema in b.sub, Äste (lv 1) mit ihren Zweigen (lv 2) */
function mindGroups(b: InfoBlock): { t: string; d?: string; kids: string[] }[] {
  const g: { t: string; d?: string; kids: string[] }[] = [];
  for (const it of b.items ?? []) {
    if (!it.t.trim()) continue;
    if ((it.lv ?? 1) >= 2 && g.length) g[g.length - 1].kids.push(it.t);
    else g.push({ t: it.t, d: it.d, kids: [] });
  }
  return g;
}
function mindmap(b: InfoBlock, c: Ctx): Out {
  const { th, w } = c;
  const hd = heading(b, c);
  const v = b.variant ?? 'branches';
  if (v === 'real' || v === 'realcards') {
    const sn = b.snap;
    if (!sn) {
      const t = txt('Mindmap aus dem Projekt übernehmen (rechts)', FS, w - FS * 4, th.body);
      const h = t.h + FS * 6;
      return { h: hd.h + h, el: <g>{hd.el}<rect y={hd.h} width={w} height={h} rx={th.radius} fill="none" stroke={th.soft} strokeWidth={0.3} strokeDasharray="1.5 1" /><T t={t} x={w / 2} y={hd.h + FS * 3} fill={th.soft} font={th.body} anchor="middle" /></g> };
    }
    const h = (w * sn.h) / sn.w;
    return { h: hd.h + h, el: <g>{hd.el}<svg x={0} y={hd.h} width={w} height={h} viewBox={`0 0 ${sn.w} ${sn.h}`} dangerouslySetInnerHTML={{ __html: sn.svg }} /></g> };
  }
  const gs = mindGroups(b);
  const topic = (b.sub ?? '').trim();
  let y = hd.h;
  const els: React.ReactNode[] = [];
  if (v === 'cards' || v === 'tree') {
    // Thema als Band, darunter die Äste als Karten (bzw. als eingerückte Gliederung)
    if (topic) {
      const t = txt(th.upper ? topic.toUpperCase() : topic, fit(topic, FS * 1.8, w - FS * 4, th.head), w - FS * 4, th.head, true, 1.1);
      const h = t.h + FS * 2.4;
      els.push(
        <g key="topic" transform={`translate(0 ${y})`}>
          <rect width={w} height={h} rx={th.radius} fill={th.accent} />
          <T t={t} x={w / 2} y={FS * 1.2} fill={th.bg} font={th.head} bold anchor="middle" />
        </g>,
      );
      y += h + FS * 1.5;
    }
    if (v === 'tree') {
      gs.forEach((g, k) => {
        const col = tone(th, k);
        const tt = txt(g.t, FS * 1.25, w - FS * 4, th.head, true, 1.15);
        const kids = g.kids.map((x) => txt(x, FS, w - FS * 7, th.body));
        const kh = kids.reduce((a, x) => a + x.h + FS * 0.6, 0);
        const y0 = y;
        els.push(<circle key={'c' + k} cx={FS * 0.9} cy={y + tt.size * 0.6} r={FS * 0.7} fill={col} />);
        els.push(<T key={'t' + k} t={tt} x={FS * 2.6} y={y} fill={th.ink} font={th.head} bold />);
        y += tt.h + FS * 0.6;
        if (kids.length) els.push(<path key={'l' + k} d={`M${FS * 0.9} ${y0 + tt.size}V${y + kh - FS * 0.9}`} stroke={col} strokeWidth={FS * 0.25} fill="none" strokeLinecap="round" />);
        kids.forEach((x, i) => {
          els.push(<path key={`k${k}-${i}`} d={`M${FS * 0.9} ${y + x.size * 0.5}H${FS * 3.6}`} stroke={col} strokeWidth={FS * 0.18} />);
          els.push(<T key={`kt${k}-${i}`} t={x} x={FS * 4.4} y={y} fill={th.soft} font={th.body} />);
          y += x.h + FS * 0.6;
        });
        y += FS * 0.8;
      });
      return { h: y, el: <g>{hd.el}{els}</g> };
    }
    const cols = w > 130 ? 3 : w > 75 ? 2 : 1;
    const gap = FS * 1.2;
    const cw = (w - gap * (cols - 1)) / cols;
    for (let r = 0; r < gs.length; r += cols) {
      const row = gs.slice(r, r + cols).map((g) => {
        const tt = txt(g.t, fit(g.t, FS * 1.25, cw - FS * 2, th.head), cw - FS * 2, th.head, true, 1.15);
        const dd = txt(g.d, FS * 0.9, cw - FS * 2, th.body);
        const kids = g.kids.map((x) => txt(x, FS, cw - FS * 3.4, th.body));
        const h = FS * 1.6 + tt.h + (dd.h ? FS * 0.4 + dd.h : 0) + (kids.length ? FS * 0.8 + kids.reduce((a, x) => a + x.h + FS * 0.45, 0) : 0) + FS;
        return { tt, dd, kids, h };
      });
      const rh = Math.max(...row.map((x) => x.h));
      row.forEach((o, i) => {
        const k = r + i, col = tone(th, k), x0 = i * (cw + gap);
        let yy = FS * 1.6;
        const kids: React.ReactNode[] = [];
        const ty = yy;
        yy += o.tt.h + (o.dd.h ? FS * 0.4 + o.dd.h : 0) + (o.kids.length ? FS * 0.8 : 0);
        o.kids.forEach((x, j) => {
          kids.push(<circle key={'d' + j} cx={FS * 1.4} cy={yy + x.size * 0.45} r={FS * 0.3} fill={col} />);
          kids.push(<T key={'t' + j} t={x} x={FS * 2.4} y={yy} fill={th.ink} font={th.body} />);
          yy += x.h + FS * 0.45;
        });
        els.push(
          <g key={'g' + k} transform={`translate(${x0} ${y})`}>
            <rect width={cw} height={rh} rx={th.radius} fill={th.card} />
            <rect width={cw} height={FS * 0.7} rx={Math.min(th.radius, FS * 0.35)} fill={col} />
            <T t={o.tt} x={FS} y={ty} fill={col} font={th.head} bold />
            <T t={o.dd} x={FS} y={ty + o.tt.h + FS * 0.4} fill={th.soft} font={th.body} />
            {kids}
          </g>,
        );
      });
      y += rh + gap;
    }
    return { h: Math.max(hd.h, y - gap), el: <g>{hd.el}{els}</g> };
  }
  // Äste: Thema in der Mitte, Äste links und rechts als Pillen mit gleich dicken, geschwungenen Linien (wie die Ast-Ansicht)
  const narrow = w < FS * 34;
  const cwid = narrow ? Math.min(w * 0.7, FS * 22) : Math.min(w * 0.26, FS * 24);
  const ct = txt(th.upper ? topic.toUpperCase() : topic, fit(topic, FS * 1.5, cwid - FS * 2, th.head), cwid - FS * 2, th.head, true, 1.1);
  const ch = Math.max(FS * 4, ct.h + FS * 2.4);
  const sideW = narrow ? w - FS * 3 - gs.length * FS * 0.77 : (w - cwid) / 2 - FS * 3.5;
  const lw = FS * 0.55;
  type Br = { k: number; tt: Txt; kids: Txt[]; pw: number; ph: number; h: number };
  const brs: Br[] = gs.map((g, k) => {
    const tt = txt(g.t, fit(g.t, FS * 1.1, sideW - FS * 2, th.head), sideW - FS * 2, th.head, true, 1.1);
    const pw = Math.min(sideW, Math.max(...tt.lines.map((l) => measure(l, tt.size, th.head, true))) + FS * 2);
    const ph = tt.h + FS * 1.2;
    const kids = g.kids.map((x) => txt(x, FS * 0.95, sideW - FS * 2.6, th.body));
    return { k, tt, kids, pw, ph, h: ph + kids.reduce((a, x) => a + x.h + FS * 0.45, kids.length ? FS * 0.5 : 0) };
  });
  const half = narrow ? brs.length : Math.ceil(brs.length / 2);
  const sides = narrow ? [brs] : [brs.slice(half), brs.slice(0, half)]; // links, rechts (rechts beginnt oben)
  const bgap = FS * 1.4;
  const sh = sides.map((l) => l.reduce((a, x) => a + x.h, 0) + bgap * Math.max(0, l.length - 1));
  const H = narrow ? ch + FS * 2.5 + sh[0] : Math.max(ch, ...sh);
  const cx = narrow ? w / 2 : w / 2, cy = narrow ? ch / 2 : H / 2;
  sides.forEach((list, si) => {
    const right = narrow || si === 1;
    let yy = narrow ? ch + FS * 2.5 : (H - sh[si]) / 2;
    list.forEach((o) => {
      const col = tone(th, o.k);
      const gapL = lw * 1.4; // schmal: Äste laufen wie U-Bahn-Linien nebeneinander am linken Rand hinunter
      const rk = brs.length - 1 - o.k; // der oberste Ast läuft innen
      const tx = FS * 0.8 + rk * gapL;
      const px = narrow ? FS * 0.8 + brs.length * gapL + FS : right ? w - sideW : sideW - o.pw;
      const py = yy + o.ph / 2;
      // Linie vom Thema zur Pille
      const sx = narrow ? cx : right ? cx + cwid / 2 - FS : cx - cwid / 2 + FS;
      const sy = narrow ? ch - FS * 0.5 : cy;
      const ex = narrow ? px : right ? px + FS * 0.5 : px + o.pw - FS * 0.5;
      const d = narrow ? `M${sx + ((brs.length - 1) / 2 - o.k) * gapL} ${sy}V${sy + FS * 0.8 + rk * gapL}H${tx + FS}Q${tx} ${sy + FS * 0.8 + rk * gapL},${tx} ${sy + FS * 1.8 + rk * gapL}V${py - FS}Q${tx} ${py},${tx + FS} ${py}H${ex}` : `M${sx} ${sy}C${(sx + ex) / 2} ${sy},${(sx + ex) / 2} ${py},${ex} ${py}`;
      els.push(<path key={'l' + o.k} d={d} stroke={col} strokeWidth={lw} fill="none" strokeLinecap="round" />);
      const kids: React.ReactNode[] = [];
      let ky = yy + o.ph + FS * 0.5;
      const kx = right ? px + FS * 1.2 : px + o.pw - FS * 1.2;
      o.kids.forEach((x, j) => {
        const my = ky + x.size * 0.5;
        kids.push(<path key={'p' + j} d={`M${kx} ${yy + o.ph - FS * 0.2}V${my - FS * 0.6}Q${kx} ${my},${kx + (right ? FS * 0.6 : -FS * 0.6)} ${my}H${kx + (right ? FS * 1.1 : -FS * 1.1)}`} stroke={col} strokeWidth={lw * 0.45} fill="none" strokeLinecap="round" />);
        kids.push(<T key={'t' + j} t={x} x={kx + (right ? FS * 1.5 : -FS * 1.5)} y={ky} fill={th.ink} font={th.body} anchor={right ? 'start' : 'end'} />);
        ky += x.h + FS * 0.45;
      });
      els.push(
        <g key={'b' + o.k}>
          {kids}
          <rect x={px} y={yy} width={o.pw} height={o.ph} rx={Math.min(o.ph / 2, th.radius + FS * 0.6)} fill={col} />
          <T t={o.tt} x={px + o.pw / 2} y={yy + FS * 0.6} fill={th.bg} font={th.head} bold anchor="middle" />
        </g>,
      );
      yy += o.h + bgap;
    });
  });
  els.push(
    <g key="topic">
      <rect x={cx - cwid / 2} y={cy - ch / 2} width={cwid} height={ch} rx={Math.min(ch / 2, th.radius + FS)} fill={th.card} stroke={th.ink} strokeWidth={lw * 0.5} />
      <T t={ct} x={cx} y={cy - ct.h / 2} fill={th.ink} font={th.head} bold anchor="middle" />
    </g>,
  );
  return { h: hd.h + H, el: <g>{hd.el}<g transform={`translate(0 ${hd.h})`}>{els}</g></g> };
}

export function renderBlock(b: InfoBlock, th: InfoTheme, w: number, id: string): Out {
  const c = { th, w, id };
  switch (b.kind) {
    case 'head':
      return head(b, c);
    case 'steps':
      return steps(b, c);
    case 'facts':
      return facts(b, c);
    case 'timeline':
      return timeline(b, c);
    case 'icons':
      return icons(b, c);
    case 'compare':
      return compare(b, c);
    case 'text':
      return text(b, c);
    case 'chart':
      return chart(b, c);
    case 'map':
      return map(b, c);
    case 'mindmap':
      return mindmap(b, c);
  }
}

/** ganze Infografik: Breite d.w, Höhe aus dem Inhalt */
export function layoutInfo(d: InfoDoc, uid = 'ig'): { w: number; h: number; parts: { b: InfoBlock; y: number; h: number; el: React.ReactNode }[]; th: InfoTheme; pad: number; k: number; ox: number } {
  const th = themeOf(d);
  const pad = d.bg || d.ratio ? Math.max(6, d.w * 0.06) : 0;
  const inner = d.w - 2 * pad;
  const gap = FS * 4;
  const os = d.blocks.map((b, k) => ({ b, o: renderBlock(b, th, inner, `${uid}${k}`) }));
  const nat = os.reduce((a, x) => a + x.o.h, 0) + gap * Math.max(0, os.length - 1);
  let H = nat + 2 * pad, k = 1, extra = 0, top = pad;
  if (d.ratio) {
    // festes Seitenverhältnis: Inhalt verteilt sich, zu viel Inhalt wird kleiner
    H = d.w * d.ratio;
    const avail = H - 2 * pad;
    if (nat > avail) k = avail / nat;
    else if (os.length > 1) extra = Math.min(gap * 3, (avail - nat) / (os.length - 1));
    top = pad + Math.max(0, (avail - nat * k - extra * Math.max(0, os.length - 1)) / 2);
  }
  let y = top;
  const parts = os.map(({ b, o }) => {
    const p = { b, y, h: o.h, el: o.el };
    y += (o.h + gap) * k + extra;
    return p;
  });
  return { w: d.w, h: Math.max(10, H), parts, th, pad, k, ox: pad + (inner - inner * k) / 2 };
}

export function InfoSvg({ d, uid = 'ig', sel, onPick, className, fit }: { d: InfoDoc; uid?: string; sel?: string | null; onPick?: (id: string) => void; className?: string; fit?: boolean }) {
  // Karten laden, dann neu zeichnen
  const [, tick] = useState(0);
  const need = d.blocks.filter((b) => b.kind === 'map' && !maps.has(b.variant ?? 'deutschland')).map((b) => b.variant ?? 'deutschland').join(',');
  useEffect(() => {
    if (!need) return;
    let off = false;
    void Promise.all(need.split(',').map(loadMap)).then(() => !off && tick((x) => x + 1));
    return () => {
      off = true;
    };
  }, [need]);
  const L = layoutInfo(d, uid);
  return (
    <svg xmlns="http://www.w3.org/2000/svg" className={className} viewBox={`0 0 ${L.w} ${L.h}`} width={fit ? undefined : `${L.w}mm`} height={fit ? undefined : `${L.h}mm`} preserveAspectRatio="xMidYMin meet" style={{ overflow: 'visible' }}>
      {d.bg && <rect width={L.w} height={L.h} fill={L.th.bg} />}
      {L.parts.map((p) => (
        <g key={p.b.id} transform={`translate(${L.ox} ${p.y})${L.k !== 1 ? ` scale(${L.k})` : ''}`} data-block={p.b.id} onPointerDown={onPick ? () => onPick(p.b.id) : undefined} style={onPick ? { cursor: 'pointer' } : undefined}>
          {onPick && <rect x={-2} y={-2} width={L.w - 2 * L.pad + 4} height={p.h + 4} fill="transparent" stroke={sel === p.b.id ? '#077568' : 'none'} strokeWidth={0.5} strokeDasharray="1.5 1" rx={1.5} />}
          {p.el}
        </g>
      ))}
    </svg>
  );
}
