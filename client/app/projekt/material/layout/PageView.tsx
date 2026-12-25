'use client';
/** Darstellung einer Seite des Layouts (Bildschirm und Druck): Rahmen, Raster, Hilfslinien */
import { memo, useEffect, useState } from 'react';
import { col, fontCss, gridLines, pathD, stackFrames, STAR_PTS, type Frame, type LayoutDoc } from '@/lib/layout';
import { boxesOf, storyStyle, type FlowOut } from '@/lib/layoutFlow';
import { brushPath, paramsOf, softness } from '@/lib/brush';
import { clipStyle } from '@/lib/layoutCut';
import { ChartSvg } from '@/components/infografik/Chart';
import { InfoSvg } from '@/components/infografik/InfoSvg';
import { bezierD, holesD, nodesD, nodesOf } from '@/lib/layoutPath';
import { gradSvg, parseGrad } from '@/lib/gradient';
import { applyFx, fxActive } from '@/lib/layoutFx';

const PT = 0.3528;

/** Bild mit Filter (asynchron gerechnet, bis dahin das Original) */
function FxImg({ f }: { f: Frame }) {
  const [url, setUrl] = useState<string | null>(null);
  const fx = f.fx;
  const src = f.src!;
  useEffect(() => {
    if (!fxActive(fx)) return setUrl(null);
    let off = false;
    applyFx(src, fx!).then(
      (u) => !off && setUrl(u),
      () => !off && setUrl(null),
    );
    return () => {
      off = true;
    };
  }, [src, fx]);
  const z = (f.zoom ?? 100) / 100;
  const pos = `${f.px ?? 50}% ${f.py ?? 50}%`;
  return (
    <img src={url ?? src} alt={f.alt ?? ''} draggable={false} style={{ objectFit: f.fit ?? 'cover', objectPosition: pos, transform: z !== 1 ? `scale(${z})` : undefined, transformOrigin: pos }} />
  );
}

/** Verlauf als SVG-Definition; fill ist dann url(#id) */
function svgFill(f: Frame, d: LayoutDoc, id: string): { fill: string | undefined; def: React.ReactNode } {
  const g = parseGrad(f.fill);
  if (!g) return { fill: col(f.fill, d.palette), def: null };
  const v = gradSvg(id, g, (c) => col(c, d.palette));
  const stops = v.stops.map((s, k) => <stop key={k} offset={s.offset} stopColor={s.color} />);
  const def =
    v.kind === 'radial' ? (
      <radialGradient id={id} cx="0.5" cy="0.5" r="0.5">
        {stops}
      </radialGradient>
    ) : (
      <linearGradient id={id} x1={v.x1} y1={v.y1} x2={v.x2} y2={v.y2}>
        {stops}
      </linearGradient>
    );
  return { fill: `url(#${id})`, def: <defs>{def}</defs> };
}

function ShapeSvg({ f, d, page }: { f: Frame; d: LayoutDoc; page: number }) {
  const stroke = col(f.stroke, d.palette);
  const { fill, def } = svgFill(f, d, `gr${f.id}`);
  const sw = stroke ? (f.sw ?? 1) * PT : 0;
  const dash = f.dash === 'dash' ? `${sw * 4} ${sw * 2.5}` : f.dash === 'dot' ? `0 ${sw * 2}` : undefined;
  const common = {
    fill: fill ?? 'none',
    stroke: stroke ?? 'none',
    strokeWidth: sw,
    strokeDasharray: dash,
    strokeLinecap: (f.dash === 'dot' ? 'round' : 'round') as 'round',
    strokeLinejoin: 'round' as const,
    vectorEffect: undefined,
  };
  const { w, h } = f;
  if (f.shape === 'folio')
    return (
      <div className="ly-folio" style={{ fontFamily: fontCss(f.font), fontSize: `${f.size ?? 9}pt`, color: col(f.stroke, d.palette) ?? d.palette.ink, background: fill }}>
        {(f.label ?? '') + (page + 1)}
      </div>
    );
  let el: React.ReactNode;
  if (f.shape === 'ellipse') el = <ellipse cx={w / 2} cy={h / 2} rx={Math.max(0, w / 2 - sw / 2)} ry={Math.max(0, h / 2 - sw / 2)} {...common} />;
  else if (f.shape === 'triangle') el = <path d={`M${w / 2} ${sw / 2} L${w - sw / 2} ${h - sw / 2} L${sw / 2} ${h - sw / 2} Z`} {...common} />;
  else if (f.shape === 'star')
    el = (
      <path
        d={pathD(
          STAR_PTS.map(([x, y]) => [x * w, y * h]),
          true,
          false,
        )}
        {...common}
      />
    );
  else if (f.shape === 'path' && f.dots) {
    const dots = f.dots;
    el = (
      <g fill={stroke ?? '#000'} filter={soft(f)?.url}>
        {soft(f)?.def}
        {Array.from({ length: Math.floor(dots.length / 3) }, (_, k) => (
          <ellipse key={k} cx={dots[3 * k] * w} cy={dots[3 * k + 1] * h} rx={dots[3 * k + 2]} ry={dots[3 * k + 2]} />
        ))}
      </g>
    );
  } else if (f.shape === 'path' && f.pts && f.brush) {
    const pts: [number, number][] = [];
    for (let i = 0; i + 1 < f.pts.length; i += 2) pts.push([f.pts[i] * w, f.pts[i + 1] * h]);
    const sf = soft(f);
    el = (
      <>
        {sf?.def}
        <path d={brushPath(paramsOf(f.brush, f.bp), f.sw ?? 1, pts, f.pr)} fill={stroke ?? '#000'} filter={sf?.url} />
      </>
    );
  } else if (f.shape === 'path' && f.pts) {
    const pts: [number, number][] = [];
    for (let i = 0; i + 1 < f.pts.length; i += 2) pts.push([f.pts[i] * w, f.pts[i + 1] * h]);
    const id = `ah${f.id}`;
    el = (
      <>
        {f.arrow && (
          <defs>
            <marker id={id} viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse" markerUnits="strokeWidth">
              <path d="M0 0 L10 5 L0 10 z" fill={stroke ?? '#000'} />
            </marker>
          </defs>
        )}
        <path
          d={bezierD(f) ?? pathD(pts, !!f.closed, !!f.smooth) + holesD({ ...f, x: 0, y: 0 })}
          {...common}
          fill={f.closed ? (fill ?? 'none') : 'none'}
          fillRule={f.holes ? 'evenodd' : undefined}
          markerEnd={f.arrow ? `url(#${id})` : undefined}
          markerStart={f.arrow === 'both' ? `url(#${id})` : undefined}
        />
      </>
    );
  } else el = <rect x={sw / 2} y={sw / 2} width={Math.max(0, w - sw)} height={Math.max(0, h - sw)} rx={f.radius ?? 0} {...common} />;
  return (
    <svg className="ly-shape" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      {def}
      {el}
    </svg>
  );
}

export type FrameEdit = {
  fid: string;
  col: number;
  /** gleichbleibendes Objekt: React 19 setzt innerHTML bei jedem neuen Objekt neu */ html: { __html: string };
  onInput: (el: HTMLDivElement) => void;
  ref: (el: HTMLDivElement | null) => void;
};

export const FrameView = memo(function FrameView({ f, d, flow, page, edit, plain }: { f: Frame; d: LayoutDoc; flow: FlowOut | null; page: number; edit: FrameEdit | null; /** Druck, Vorschau: ohne Umfluss-Konturen */ plain?: boolean }) {
  if (f.guide && plain) return null;
  const flip = f.flipX || f.flipY ? `scale(${f.flipX ? -1 : 1}, ${f.flipY ? -1 : 1})` : '';
  const isText = f.type === 'text';
  const style: React.CSSProperties = {
    left: `${f.x}mm`,
    top: `${f.y}mm`,
    width: `${f.w}mm`,
    height: `${f.h}mm`,
    transform: f.rot ? `rotate(${f.rot}deg)` : undefined,
    opacity: f.opacity !== undefined ? f.opacity / 100 : undefined,
    mixBlendMode: f.blend,
    filter: f.shadow ? 'drop-shadow(0.8mm 1.2mm 1.2mm rgba(0,0,0,0.35))' : undefined,
    background: f.type !== 'shape' ? col(f.fill, d.palette) : undefined,
    border: f.type !== 'shape' && f.stroke ? `${(f.sw ?? 1) * PT}mm ${f.dash === 'dash' ? 'dashed' : f.dash === 'dot' ? 'dotted' : 'solid'} ${col(f.stroke, d.palette)}` : undefined,
    borderRadius: f.type !== 'shape' && f.radius ? `${f.radius}mm` : undefined,
    ...clipStyle(f),
  };
  let inner: React.ReactNode = null;
  if (isText && f.story && d.stories[f.story]) {
    const s = d.stories[f.story];
    const { cls, style: st } = storyStyle(s, d);
    const frags = flow?.frags[f.id] ?? [];
    const shift = flow?.shift[f.id] ?? [];
    const boxes = boxesOf(f);
    // Rand des Rahmens: Felder liegen innerhalb des Rahmens (Kontur zählt nicht mit)
    inner = (
      <>
        {boxes.map((b, k) => {
          const editing = edit && edit.col === k;
          return (
            <div
              key={k}
              lang="de"
              className={`${cls} ly-box`}
              data-fid={f.id}
              data-col={k}
              ref={editing ? edit.ref : undefined}
              contentEditable={editing ? true : undefined}
              suppressContentEditableWarning
              onInput={editing ? (e) => edit.onInput(e.currentTarget) : undefined}
              style={{ ...(st as React.CSSProperties), left: `${b.x}mm`, top: `${b.y + (shift[k] ?? 0)}mm`, width: `${b.w}mm`, height: `${b.h - (shift[k] ?? 0)}mm` }}
              dangerouslySetInnerHTML={editing ? edit.html : { __html: frags[k] ?? '' }}
            />
          );
        })}
        {(flow?.asides?.[f.id] ?? []).map((a) => (
          <div key={'a' + a.id} className={`${cls} ly-aside`} data-aside={a.id} style={{ ...(st as React.CSSProperties), left: `${a.x}mm`, top: `${a.y}mm`, width: `${a.w}mm` }} dangerouslySetInnerHTML={{ __html: a.html }} />
        ))}
        {(flow?.foots?.[f.id] ?? []).map((a, k) => (
          <div key={'f' + a.id} className={`${cls} ly-aside ly-foot ${k === 0 ? 'ly-foot1' : ''}`} data-aside={a.id} style={{ ...(st as React.CSSProperties), left: `${a.x}mm`, top: `${a.y}mm`, width: `${a.w}mm` }} dangerouslySetInnerHTML={{ __html: a.html }} />
        ))}
        {f.rule &&
          boxes
            .slice(1)
            .map((b, k) => (
              <div key={'r' + k} className="ly-rule" style={{ left: `${b.x - (f.gap ?? 4) / 2}mm`, top: `${b.y}mm`, height: `${b.h}mm`, color: col(s.color, d.palette) ?? d.palette.ink }} />
            ))}
      </>
    );
  } else if (f.type === 'image') {
    inner = f.src ? (
      <div className="ly-img" style={{ transform: flip || undefined, borderRadius: f.radius ? `${f.radius}mm` : undefined }}>
        <FxImg f={f} />
      </div>
    ) : (
      <div className="ly-img-empty">Bildrahmen{'\n'}Doppelklick: Bild wählen</div>
    );
  } else if (f.type === 'chart' && f.info) {
    inner = (
      <div style={{ position: 'absolute', inset: 0, transform: flip || undefined, background: col(f.fill, d.palette), lineHeight: 0 }}>
        <InfoSvg d={{ ...f.info, w: f.w }} uid={'ig' + f.id} fit className="ly-info" />
      </div>
    );
  } else if (f.type === 'chart' && f.chart) {
    inner = (
      <div style={{ position: 'absolute', inset: 0, transform: flip || undefined, background: col(f.fill, d.palette) }}>
        <ChartSvg c={f.chart} w={f.w} h={f.h} pal={d.palette} font={fontCss(d.stories[Object.keys(d.stories)[0]]?.font ?? 'Inter')} res={(x) => col(x, d.palette)} />
      </div>
    );
  } else if (f.type === 'shape') {
    // Umfluss-Kontur: nur gestrichelt im Editor, ohne Füllung
    const g = f.guide ? { ...f, fill: undefined, stroke: '#0891b2', sw: Math.max(0.5, Math.max(d.w, d.h) / 500), dash: 'dash' as const, opacity: 0.8 } : f;
    inner = (
      <div style={{ position: 'absolute', inset: 0, transform: flip || undefined }}>
        <ShapeSvg f={g} d={d} page={page} />
      </div>
    );
  }
  return (
    <div className={`ly-frame ${f.hidden ? 'ly-hidden' : ''}${f.guide ? ' ly-guide' : ''}`} data-fid={f.id} style={style}>
      {inner}
    </div>
  );
});

/** Raster, Grundlinien und Hilfslinien als SVG über der Seite */
export function GridOverlay({ d, i }: { d: LayoutDoc; i: number }) {
  const g = gridLines(d, i);
  const lw = Math.max(0.15, Math.max(d.w, d.h) / 1400);
  const base: number[] = [];
  if (d.grid.base > 0) for (let y = g.t + d.grid.base; y <= g.b + 0.01; y += d.grid.base) base.push(y);
  return (
    <svg className="ly-grid" viewBox={`0 0 ${d.w} ${d.h}`} preserveAspectRatio="none" style={{ width: `${d.w}mm`, height: `${d.h}mm` }}>
      {base.map((y, k) => (
        <line key={'b' + k} x1={g.l} x2={g.r} y1={y} y2={y} stroke="#38bdf8" strokeOpacity={0.45} strokeWidth={lw * 0.7} />
      ))}
      {g.cols.map(([a, b], k) => (
        <rect key={'c' + k} x={a} y={g.t} width={b - a} height={g.b - g.t} fill="#e0245e" fillOpacity={0.035} stroke="#e0245e" strokeOpacity={0.45} strokeWidth={lw} />
      ))}
      {d.grid.rows > 1 &&
        g.rows.map(([a, b], k) => (
          <rect key={'r' + k} x={g.l} y={a} width={g.r - g.l} height={b - a} fill="none" stroke="#7c3aed" strokeOpacity={0.35} strokeWidth={lw} strokeDasharray={`${lw * 6} ${lw * 4}`} />
        ))}
      <rect x={g.l} y={g.t} width={g.r - g.l} height={g.b - g.t} fill="none" stroke="#e0245e" strokeOpacity={0.7} strokeWidth={lw * 1.2} />
    </svg>
  );
}

export function GuidesOverlay({ d, snaps }: { d: LayoutDoc; snaps?: { v: number[]; h: number[] } | null }) {
  const lw = Math.max(0.15, Math.max(d.w, d.h) / 1200);
  return (
    <svg className="ly-grid" viewBox={`0 0 ${d.w} ${d.h}`} preserveAspectRatio="none" style={{ width: `${d.w}mm`, height: `${d.h}mm`, zIndex: 950 }}>
      {d.guides.v.map((x, k) => (
        <line key={'v' + k} x1={x} x2={x} y1={0} y2={d.h} stroke="#06b6d4" strokeWidth={lw} />
      ))}
      {d.guides.h.map((y, k) => (
        <line key={'h' + k} y1={y} y2={y} x1={0} x2={d.w} stroke="#06b6d4" strokeWidth={lw} />
      ))}
      {snaps?.v.map((x, k) => (
        <line key={'sv' + k} x1={x} x2={x} y1={0} y2={d.h} stroke="#ff00c8" strokeWidth={lw} />
      ))}
      {snaps?.h.map((y, k) => (
        <line key={'sh' + k} y1={y} y2={y} x1={0} x2={d.w} stroke="#ff00c8" strokeWidth={lw} />
      ))}
    </svg>
  );
}

/** reine Seite (ohne Bedienelemente), z. B. für den Druck */
export function PlainPage({ d, i, flow }: { d: LayoutDoc; i: number; flow: FlowOut | null }) {
  const p = d.pages[i];
  // Doppelseiten: Rahmen der Nachbarseite, die über den Bund ragen (z. B. eine Überschrift über zwei Seiten)
  const over = spreadOverhang(d, i);
  return (
    <div className="ly-page" style={{ width: `${d.w}mm`, height: `${d.h}mm`, ['--ly-paper' as string]: col(p.bg, d.palette) ?? d.palette.paper }}>
      {stackFrames(d, p.frames).map((f) => (
        <FrameView key={f.id} f={f} d={d} flow={flow} page={i} edit={null} plain />
      ))}
      {over.map((f) => (
        <FrameView key={'o' + f.id} f={f} d={d} flow={flow} page={i} edit={null} plain />
      ))}
    </div>
  );
}

/** Rahmen der Partnerseite einer Doppelseite, die auf diese Seite ragen, in deren Koordinaten */
export function spreadOverhang(d: LayoutDoc, i: number): Frame[] {
  if (!d.facing || i === 0) return [];
  const left = i % 2 === 1;
  const partner = d.pages[left ? i + 1 : i - 1];
  if (!partner) return [];
  return partner.frames
    .filter((f) => {
      // grob über das umgebende Rechteck (auch gedreht)
      const r = Math.abs(((f.rot ?? 0) * Math.PI) / 180);
      const hw = (Math.abs(f.w * Math.cos(r)) + Math.abs(f.h * Math.sin(r))) / 2;
      const cx = f.x + f.w / 2;
      return left ? cx - hw < 0 : cx + hw > d.w;
    })
    .map((f) => ({ ...f, x: f.x + (left ? d.w : -d.w) }));
}

/** kleine Vorschau einer Seite (Seitenleiste, Navigator) */
export function MiniPage({ d, i, width }: { d: LayoutDoc; i: number; width: number }) {
  const p = d.pages[i];
  const h = (width * d.h) / d.w;
  return (
    <svg viewBox={`0 0 ${d.w} ${d.h}`} width={width} height={h} style={{ background: col(p.bg, d.palette) ?? d.palette.paper }}>
      {stackFrames(d, p.frames).map((f) => {
        if (f.hidden || f.guide) return null;
        const tr = f.rot ? `rotate(${f.rot} ${f.x + f.w / 2} ${f.y + f.h / 2})` : undefined;
        if (f.type === 'image')
          return f.src ? (
            <image key={f.id} href={f.src} x={f.x} y={f.y} width={f.w} height={f.h} preserveAspectRatio={f.fit === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice'} transform={tr} />
          ) : (
            <rect key={f.id} x={f.x} y={f.y} width={f.w} height={f.h} fill="#e5e5e5" transform={tr} />
          );
        if (f.type === 'chart' && f.info)
          return (
            <g key={f.id} transform={tr}>
              <svg x={f.x} y={f.y} width={f.w} height={f.h} overflow="visible">
                <InfoSvg d={{ ...f.info, w: f.w }} uid={'mi' + f.id} fit />
              </svg>
            </g>
          );
        if (f.type === 'chart' && f.chart)
          return (
            <g key={f.id} transform={tr}>
              <svg x={f.x} y={f.y} width={f.w} height={f.h} viewBox={`0 0 ${f.w} ${f.h}`} overflow="visible">
                <ChartSvg c={f.chart} w={f.w} h={f.h} pal={d.palette} font="Inter, sans-serif" res={(x) => col(x, d.palette)} />
              </svg>
            </g>
          );
        if (f.type === 'text') {
          const s = f.story ? d.stories[f.story] : null;
          const lines = Math.max(1, Math.min(40, Math.floor(f.h / Math.max(2, (s?.size ?? 10) * 0.3528 * (s?.lead ?? 1.3) * 1.6))));
          const c = col(s?.color, d.palette) ?? d.palette.ink;
          return (
            <g key={f.id} transform={tr}>
              {f.fill &&
                (() => {
                  const g = svgFill(f, d, `pg${f.id}`);
                  return (
                    <>
                      {g.def}
                      <rect x={f.x} y={f.y} width={f.w} height={f.h} fill={g.fill} />
                    </>
                  );
                })()}
              {Array.from({ length: lines }, (_, k) => (
                <rect
                  key={k}
                  x={f.x + (f.pad ?? 0)}
                  y={f.y + (f.pad ?? 0) + (k + 0.3) * (f.h / lines)}
                  width={(f.w - 2 * (f.pad ?? 0)) * (k === lines - 1 ? 0.6 : 1)}
                  height={(f.h / lines) * 0.35}
                  fill={c}
                  fillOpacity={0.35}
                />
              ))}
            </g>
          );
        }
        const { fill, def } = svgFill(f, d, `pg${f.id}`);
        const stroke = col(f.stroke, d.palette);
        if (def)
          return (
            <g key={f.id}>
              {def}
              {shapeEl(f, fill, stroke, tr, d)}
            </g>
          );
        return shapeEl(f, fill, stroke, tr, d);
      })}
    </svg>
  );
}

/** weiche Kante eines Pinselstrichs (Härte unter 1): Weichzeichner als SVG-Filter, Maße in mm */
function soft(f: Frame): { def: React.ReactNode; url: string } | null {
  if (!f.brush) return null;
  const b = softness(paramsOf(f.brush, f.bp), f.sw ?? 1);
  if (!b) return null;
  const id = `soft-${f.id}`;
  return {
    def: (
      <defs>
        <filter id={id} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation={b} />
        </filter>
      </defs>
    ),
    url: `url(#${id})`,
  };
}

function shapeEl(f: Frame, fill: string | undefined, stroke: string | undefined, tr: string | undefined, d: LayoutDoc) {
  if (f.shape === 'ellipse')
    return <ellipse key={f.id} cx={f.x + f.w / 2} cy={f.y + f.h / 2} rx={f.w / 2} ry={f.h / 2} fill={fill ?? 'none'} stroke={stroke ?? 'none'} strokeWidth={(f.sw ?? 1) * PT} transform={tr} />;
  if (f.shape === 'path' && f.dots) {
    const dots = f.dots;
    return (
      <g key={f.id} fill={stroke ?? '#000'} opacity={f.opacity !== undefined ? f.opacity / 100 : undefined} transform={tr} filter={soft(f)?.url}>
        {soft(f)?.def}
        {Array.from({ length: Math.floor(dots.length / 3) }, (_, k) => (
          <circle key={k} cx={f.x + dots[3 * k] * f.w} cy={f.y + dots[3 * k + 1] * f.h} r={dots[3 * k + 2]} />
        ))}
      </g>
    );
  }
  if (f.shape === 'path' && f.pts && f.brush) {
    const pts: [number, number][] = [];
    for (let k = 0; k + 1 < f.pts.length; k += 2) pts.push([f.x + f.pts[k] * f.w, f.y + f.pts[k + 1] * f.h]);
    const sf = soft(f);
    return (
      <g key={f.id} transform={tr}>
        {sf?.def}
        <path d={brushPath(paramsOf(f.brush, f.bp), f.sw ?? 1, pts, f.pr)} fill={stroke ?? '#000'} opacity={f.opacity !== undefined ? f.opacity / 100 : undefined} filter={sf?.url} />
      </g>
    );
  }
  if (f.shape === 'path' && f.pts) {
    const pts: [number, number][] = [];
    for (let k = 0; k + 1 < f.pts.length; k += 2) pts.push([f.x + f.pts[k] * f.w, f.y + f.pts[k + 1] * f.h]);
    return (
      <path
        key={f.id}
        d={((f.hin && nodesD(nodesOf(f), !!f.closed)) || pathD(pts, !!f.closed, !!f.smooth)) + holesD(f)}
        fill={f.closed ? (fill ?? 'none') : 'none'}
        fillRule={f.holes ? 'evenodd' : undefined}
        stroke={f.stroke || !f.closed ? (stroke ?? '#000') : 'none'}
        strokeWidth={Math.max((f.sw ?? 1) * PT, d.w / 300)}
        transform={tr}
      />
    );
  }
  return <rect key={f.id} x={f.x} y={f.y} width={f.w} height={f.h} fill={fill ?? 'none'} stroke={stroke ?? 'none'} strokeWidth={(f.sw ?? 1) * PT} transform={tr} />;
}
