'use client';
/** Infografik als SVG in mm (Rahmengröße), Farben und Schrift aus dem Dokument */
import { chartData } from '@/lib/blatt';
import type { Palette } from '@/lib/blatt';
import { CHART_GROUPS, chartLabel, fmt, formOf, isEcKind, isGeoKind, isSample, mix, newChart, niceStep, parseTable, seriesColors, type ChartKind, type ChartSpec } from '@/lib/infographic';
import { useEffect, useState } from 'react';
import { BASE_PATH } from '@/lib/api';
import { ecSvg, useEcharts } from './ecRender';
import { THUMB_FONT, THUMB_PAL, thumbKey, thumbSize, thumbSpec } from './thumbSpec';
import st from './infografik.module.css';

const PERSON = 'M0.5 0.05a0.16 0.16 0 1 1 0 0.32a0.16 0.16 0 1 1 0-0.32zM0.22 0.45h0.56q0.1 0 0.1 0.1v0.2h-0.14v0.45h-0.48v-0.45h-0.14v-0.2q0-0.1 0.1-0.1z';

export function ChartSvg({ c, w, h, pal, font, res, cls = 'ly-shape' }: { c: ChartSpec; w: number; h: number; pal: Palette; font: string; res: (x: string) => string | undefined; /** Klasse am SVG (Layout: ly-shape füllt den Rahmen) */ cls?: string }) {
  const ec = isEcKind(c.kind);
  useEcharts(ec);
  const { cats, series } = chartData(c.rows);
  const fs = Math.max(1.6, Math.min(w, h) / 22);
  const ink = pal.ink;
  const soft = mix(pal.ink, pal.paper, 0.55);
  const line = mix(pal.ink, pal.paper, 0.85);
  const pie = c.kind === 'pie' || c.kind === 'donut';
  const nCol = pie || c.kind === 'icons' || c.kind === 'number' ? cats.length : series.length;
  const cols = seriesColors(pal, Math.max(1, nCol), c.colors, res);
  const unit = c.unit;
  const els: React.ReactNode[] = [];
  let top = 0;
  if (c.title) {
    els.push(
      <text key="t" x={0} y={fs * 1.35} fontSize={fs * 1.35} fontWeight={700} fill={ink}>
        {c.title}
      </text>,
    );
    top = fs * 2.2;
  }
  // weitere Darstellungsformen: ECharts zeichnet unter dem Titel
  if (ec) {
    const inner = ecSvg(c, w, Math.max(10, h - top), pal, font, res);
    return (
      <svg className={cls} viewBox={`0 0 ${w} ${h}`} style={{ fontFamily: font, overflow: 'visible' }}>
        {els}
        {inner ? (
          <g transform={`translate(0 ${top})`} dangerouslySetInnerHTML={{ __html: inner }} />
        ) : (
          <text x={w / 2} y={top + (h - top) / 2} fontSize={fs} fill={soft} textAnchor="middle">
            {chartLabel(c.kind)} wird geladen …
          </text>
        )}
      </svg>
    );
  }
  // Legende unten (Reihen; bei Kreis und Ring die Kategorien)
  const legendItems = pie ? cats : c.kind === 'icons' || c.kind === 'number' ? [] : series.length > 1 ? series.map((s) => s.name) : [];
  let bottom = h;
  if (c.legend !== false && legendItems.length) {
    const rowH = fs * 1.6;
    let x = 0, y = h - rowH * 0.4;
    const pos: [number, number][] = [];
    const widths = legendItems.map((t) => fs * 1.6 + t.length * fs * 0.55 + fs);
    let rows = 1;
    widths.forEach((wd) => {
      if (x + wd > w && x > 0) (x = 0), rows++;
      pos.push([x, rows]);
      x += wd;
    });
    bottom = h - rows * rowH - fs * 0.3;
    legendItems.forEach((t, k) => {
      const [lx, r] = pos[k];
      y = bottom + r * rowH;
      els.push(
        <g key={'l' + k}>
          <rect x={lx} y={y - fs * 0.85} width={fs * 0.9} height={fs * 0.9} rx={fs * 0.2} fill={cols[k]} />
          <text x={lx + fs * 1.3} y={y} fontSize={fs} fill={soft}>
            {t}
          </text>
        </g>,
      );
    });
  }
  const H = bottom - top;
  if (!cats.length || !series.length) {
    els.push(
      <text key="e" x={w / 2} y={top + H / 2} fontSize={fs} fill={soft} textAnchor="middle">
        Noch keine Zahlen in der Tabelle
      </text>,
    );
  } else if (c.kind === 'col' || c.kind === 'stack' || c.kind === 'bar' || c.kind === 'line' || c.kind === 'area') {
    const stack = c.kind === 'stack';
    const vals = series.flatMap((s) => s.vals.map((v) => v ?? 0));
    const sums = cats.map((_, i) => series.reduce((a, s) => a + Math.max(0, s.vals[i] ?? 0), 0));
    const max = Math.max(0, ...(stack ? sums : vals));
    const min = stack ? 0 : Math.min(0, ...vals);
    const step = niceStep(max - min || 1);
    const hi = Math.ceil(max / step) * step || step, lo = Math.floor(min / step) * step;
    const horiz = c.kind === 'bar';
    const labW = horiz ? Math.min(w * 0.35, Math.max(...cats.map((t) => t.length)) * fs * 0.55 + fs) : Math.max(String(fmt(hi)).length, String(fmt(lo)).length) * fs * 0.55 + fs * 0.6;
    const X0 = labW, X1 = w - (horiz ? fs * 3 : fs * 0.5);
    const Y0 = top + fs * (c.values ? 1.4 : 0.6), Y1 = bottom - (horiz ? fs * 0.6 : fs * 1.7);
    const sc = (v: number) => (horiz ? X0 + ((v - lo) / (hi - lo)) * (X1 - X0) : Y1 - ((v - lo) / (hi - lo)) * (Y1 - Y0));
    // Hilfslinien
    if (c.grid !== false)
      for (let v = lo; v <= hi + step / 2; v += step) {
        const p = sc(v);
        els.push(horiz ? <line key={'g' + v} x1={p} x2={p} y1={Y0} y2={Y1} stroke={line} strokeWidth={fs * 0.06} /> : <line key={'g' + v} x1={X0} x2={X1} y1={p} y2={p} stroke={line} strokeWidth={fs * 0.06} />);
        if (!horiz)
          els.push(
            <text key={'gl' + v} x={X0 - fs * 0.4} y={p + fs * 0.35} fontSize={fs * 0.85} fill={soft} textAnchor="end">
              {fmt(v)}
            </text>,
          );
      }
    const n = cats.length;
    const band = ((horiz ? Y1 - Y0 : X1 - X0) / n);
    const z = sc(0);
    cats.forEach((cat, i) => {
      const b0 = (horiz ? Y0 : X0) + band * i;
      if (horiz)
        els.push(
          <text key={'c' + i} x={X0 - fs * 0.5} y={b0 + band / 2 + fs * 0.35} fontSize={fs} fill={ink} textAnchor="end">
            {cat}
          </text>,
        );
      else
        els.push(
          <text key={'c' + i} x={b0 + band / 2} y={Y1 + fs * 1.3} fontSize={fs} fill={ink} textAnchor="middle">
            {cat}
          </text>,
        );
      if (c.kind === 'line' || c.kind === 'area') return;
      const inner = band * 0.72;
      const m = stack ? 1 : series.length;
      const bw = inner / m;
      let acc = 0;
      series.forEach((s, j) => {
        const v = s.vals[i] ?? 0;
        const a = stack ? sc(acc) : z;
        const bpos = stack ? sc(acc + Math.max(0, v)) : sc(v);
        acc += Math.max(0, v);
        const off = b0 + (band - inner) / 2 + (stack ? 0 : j * bw);
        const r = c.round !== false ? Math.min(bw * 0.25, fs * 0.45) : 0;
        const len = Math.abs(bpos - a);
        const [x, y, ww, hh] = horiz ? [Math.min(a, bpos), off + bw * 0.06, len, bw * 0.88] : [off + bw * 0.06, Math.min(a, bpos), bw * 0.88, len];
        els.push(<rect key={`b${i}-${j}`} x={x} y={y} width={Math.max(0, ww)} height={Math.max(0, hh)} rx={stack ? 0 : r} fill={cols[j]} />);
        if (c.values !== false && v)
          els.push(
            stack ? (
              len > fs * 1.2 && (
                <text key={`v${i}-${j}`} x={x + ww / 2} y={y + hh / 2 + fs * 0.35} fontSize={fs * 0.85} fill={pal.paper} textAnchor="middle" fontWeight={700}>
                  {fmt(v)}
                </text>
              )
            ) : horiz ? (
              <text key={`v${i}-${j}`} x={bpos + fs * 0.35} y={y + hh / 2 + fs * 0.33} fontSize={fs * 0.85} fill={ink}>
                {fmt(v, unit)}
              </text>
            ) : (
              <text key={`v${i}-${j}`} x={x + ww / 2} y={bpos - fs * 0.35} fontSize={fs * 0.85} fill={ink} textAnchor="middle">
                {fmt(v, unit)}
              </text>
            ),
          );
      });
    });
    if (c.kind === 'line' || c.kind === 'area')
      series.forEach((s, j) => {
        const pts = s.vals.map((v, i) => [X0 + band * (i + 0.5), sc(v ?? 0)] as [number, number]);
        const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join(' ');
        if (c.kind === 'area') els.push(<path key={'a' + j} d={`${d} L${pts[pts.length - 1][0]} ${z} L${pts[0][0]} ${z} Z`} fill={cols[j]} fillOpacity={0.28} />);
        els.push(<path key={'p' + j} d={d} fill="none" stroke={cols[j]} strokeWidth={fs * 0.22} strokeLinejoin="round" strokeLinecap="round" />);
        pts.forEach((p, i) => {
          els.push(<circle key={`d${j}-${i}`} cx={p[0]} cy={p[1]} r={fs * 0.32} fill={pal.paper} stroke={cols[j]} strokeWidth={fs * 0.18} />);
          if (c.values !== false && s.vals[i] !== null)
            els.push(
              <text key={`dv${j}-${i}`} x={p[0]} y={p[1] - fs * 0.7} fontSize={fs * 0.8} fill={ink} textAnchor="middle">
                {fmt(s.vals[i]!, unit)}
              </text>,
            );
        });
      });
    els.push(horiz ? <line key="ax" x1={z} x2={z} y1={Y0} y2={Y1} stroke={soft} strokeWidth={fs * 0.08} /> : <line key="ax" x1={X0} x2={X1} y1={z} y2={z} stroke={soft} strokeWidth={fs * 0.08} />);
  } else if (pie) {
    const vals = series[0].vals.map((v) => Math.max(0, v ?? 0));
    const sum = vals.reduce((a, b) => a + b, 0) || 1;
    const R = Math.min(w / 2, H / 2) * 0.78;
    const cx = w / 2, cy = top + H / 2;
    const ri = c.kind === 'donut' ? R * 0.58 : 0;
    let a0 = -Math.PI / 2;
    vals.forEach((v, i) => {
      const a1 = a0 + (v / sum) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const P = (a: number, r: number) => `${cx + Math.cos(a) * r} ${cy + Math.sin(a) * r}`;
      const d = ri
        ? `M${P(a0, R)} A${R} ${R} 0 ${large} 1 ${P(a1, R)} L${P(a1, ri)} A${ri} ${ri} 0 ${large} 0 ${P(a0, ri)} Z`
        : `M${cx} ${cy} L${P(a0, R)} A${R} ${R} 0 ${large} 1 ${P(a1, R)} Z`;
      if (v) els.push(<path key={'s' + i} d={vals.filter(Boolean).length === 1 ? (ri ? `M${cx - R} ${cy}a${R} ${R} 0 1 0 ${2 * R} 0a${R} ${R} 0 1 0 ${-2 * R} 0M${cx - ri} ${cy}a${ri} ${ri} 0 1 1 ${2 * ri} 0a${ri} ${ri} 0 1 1 ${-2 * ri} 0` : `M${cx - R} ${cy}a${R} ${R} 0 1 0 ${2 * R} 0a${R} ${R} 0 1 0 ${-2 * R} 0`) : d} fill={cols[i]} stroke={pal.paper} strokeWidth={fs * 0.12} fillRule="evenodd" />);
      if (c.values !== false && v / sum > 0.035) {
        const am = (a0 + a1) / 2, rr = ri ? (R + ri) / 2 : R * 0.64;
        els.push(
          <text key={'sv' + i} x={cx + Math.cos(am) * rr} y={cy + Math.sin(am) * rr + fs * 0.35} fontSize={fs * 0.9} fill={pal.paper} textAnchor="middle" fontWeight={700}>
            {unit === '%' ? fmt(v, unit) : `${Math.round((v / sum) * 100)} %`}
          </text>,
        );
      }
      a0 = a1;
    });
    if (ri) {
      // Mitte: bei Anteilen das größte Stück, sonst die Summe
      const big = vals.indexOf(Math.max(...vals));
      const pct = unit === '%';
      els.push(
        <g key="sum">
          <text x={cx} y={cy + (pct ? fs * 0.2 : fs * 0.6)} fontSize={fs * 1.8} fill={pct ? cols[big] : ink} textAnchor="middle" fontWeight={700}>
            {pct ? fmt(vals[big], unit) : fmt(vals.some(Boolean) ? sum : 0, unit)}
          </text>
          <text x={cx} y={cy + fs * (pct ? 1.5 : 1.9)} fontSize={fs * 0.85} fill={soft} textAnchor="middle">
            {pct ? cats[big] : 'gesamt'}
          </text>
        </g>,
      );
    }
  } else if (c.kind === 'icons') {
    // Piktogramm: je Kategorie eine Zeile Figuren, eine Figur = per (automatisch: höchstens 12 Figuren je Zeile)
    const vals = series[0].vals.map((v) => Math.max(0, v ?? 0));
    const max = Math.max(...vals, 1);
    const per = c.per && c.per > 0 ? c.per : niceStep(max, 10);
    const labW = Math.min(w * 0.3, Math.max(...cats.map((t) => t.length)) * fs * 0.55 + fs);
    const rowH = H / cats.length;
    const cells = Math.ceil(max / per);
    const sz = Math.min(rowH * 0.8, (w - labW - fs * 4) / Math.max(1, cells) / 1.12);
    cats.forEach((cat, i) => {
      const y = top + rowH * i + (rowH - sz) / 2;
      els.push(
        <text key={'ic' + i} x={labW - fs * 0.5} y={y + sz / 2 + fs * 0.35} fontSize={fs} fill={ink} textAnchor="end">
          {cat}
        </text>,
      );
      const n = vals[i] / per;
      for (let k = 0; k < Math.ceil(n); k++) {
        const frac = Math.min(1, n - k);
        const x = labW + k * sz * 1.12;
        const id = `ic${i}-${k}`;
        const shape =
          c.icon === 'dot' ? <circle cx={0.5} cy={0.5} r={0.45} /> : c.icon === 'square' ? <rect x={0.06} y={0.06} width={0.88} height={0.88} rx={0.12} /> : <path d={PERSON} />;
        els.push(
          <g key={id} transform={`translate(${x} ${y}) scale(${c.icon === 'dot' || c.icon === 'square' ? sz : sz / 1.12})`}>
            {frac < 1 && (
              <defs>
                <clipPath id={'cp' + id + c.rows.length}>
                  <rect x={0} y={0} width={frac} height={1} />
                </clipPath>
              </defs>
            )}
            <g fill={line}>{shape}</g>
            <g fill={cols[i]} clipPath={frac < 1 ? `url(#cp${id}${c.rows.length})` : undefined}>
              {shape}
            </g>
          </g>,
        );
      }
      els.push(
        <text key={'iv' + i} x={labW + Math.ceil(n) * sz * 1.12 + fs * 0.3} y={y + sz / 2 + fs * 0.35} fontSize={fs * 0.9} fill={soft}>
          {fmt(vals[i], unit)}
        </text>,
      );
    });
    els.push(
      <text key="per" x={w} y={bottom - fs * 0.2} fontSize={fs * 0.75} fill={soft} textAnchor="end">
        {`1 Figur = ${fmt(per, unit)}`}
      </text>,
    );
  } else if (c.kind === 'number') {
    // Kennzahlen: große Zahlen mit Beschriftung in Kacheln
    const n = cats.length;
    // Aufteilung mit den größten Kacheln (Kachel etwa 1,4 : 1)
    let perRow = 1, best = 0;
    for (let k = 1; k <= n; k++) {
      const q = Math.min(w / k, (H / Math.ceil(n / k)) * 1.4);
      if (q > best + 1e-6) (best = q), (perRow = k);
    }
    const rowsN = Math.ceil(n / perRow);
    const cw = w / perRow, ch = H / rowsN;
    cats.forEach((cat, i) => {
      const x = (i % perRow) * cw, y = top + Math.floor(i / perRow) * ch;
      const v = series[0].vals[i];
      const big = Math.min(ch * 0.45, cw / Math.max(3, fmt(v ?? 0, unit).length * 0.6));
      els.push(
        <g key={'n' + i}>
          <rect x={x + fs * 0.3} y={y + fs * 0.3} width={cw - fs * 0.6} height={ch - fs * 0.6} rx={fs * 0.6} fill={mix(cols[i], pal.paper, 0.85)} />
          <text x={x + cw / 2} y={y + ch * 0.52} fontSize={big} fontWeight={800} fill={cols[i]} textAnchor="middle">
            {v === null ? '–' : fmt(v, unit)}
          </text>
          <text x={x + cw / 2} y={y + ch * 0.52 + fs * 1.6} fontSize={fs} fill={ink} textAnchor="middle">
            {cat}
          </text>
        </g>,
      );
    });
  }
  return (
    <svg className={cls} viewBox={`0 0 ${w} ${h}`} style={{ fontFamily: font, overflow: 'visible' }}>
      {els}
    </svg>
  );
}

/** Seitenleiste: Titel und Tabelle der gewählten Infografik. Einfügen aus einer Tabellenkalkulation ersetzt die Tabelle. */
export function ChartPanel({ c, set }: { c: ChartSpec; set: (p: Partial<ChartSpec>) => void }) {
  const rows = c.rows.length ? c.rows : [['']];
  const nc = Math.max(...rows.map((r) => r.length));
  const cell = (i: number, j: number, v: string) => set({ rows: rows.map((r, a) => (a === i ? Array.from({ length: nc }, (_, b) => (b === j ? v : (r[b] ?? ''))) : r)) });
  const paste = (e: React.ClipboardEvent) => {
    const t = e.clipboardData.getData('text/plain');
    if (!/[\t\n]/.test(t.trim())) return;
    e.preventDefault();
    const tab = parseTable(t);
    if (tab.length) set({ rows: tab });
  };
  const form = formOf(c.kind);
  return (
    <div className={st.chartPanel}>
      <div className={st.layersHead}>
        <b>Infografik</b>
      </div>
      <ChartGallery c={c} set={set} />
      <label className={st.chartTitle}>
        Titel
        <input value={c.title ?? ''} onChange={(e) => set({ title: e.target.value || undefined })} placeholder="ohne Titel" />
      </label>
      <div className={st.chartTable} onPaste={paste}>
        <table>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {Array.from({ length: nc }, (_, j) => (
                  <td key={j} className={i === 0 || j === 0 ? st.chartHead : ''}>
                    <input value={r[j] ?? ''} onChange={(e) => cell(i, j, e.target.value)} placeholder={i === 0 && j === 0 ? '' : i === 0 ? 'Reihe' : j === 0 ? 'Kategorie' : '0'} aria-label={`Zeile ${i + 1}, Spalte ${j + 1}`} />
                  </td>
                ))}
                <td className={st.chartX}>
                  {i > 0 && (
                    <button type="button" title="Zeile löschen" onClick={() => set({ rows: rows.filter((_, a) => a !== i) })}>
                      ×
                    </button>
                  )}
                </td>
              </tr>
            ))}
            <tr>
              {Array.from({ length: nc }, (_, j) => (
                <td key={j} className={st.chartX}>
                  {j > 0 && nc > 2 && (
                    <button type="button" title="Spalte löschen" onClick={() => set({ rows: rows.map((r) => r.filter((_, b) => b !== j)) })}>
                      ×
                    </button>
                  )}
                </td>
              ))}
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      {isGeoKind(c.kind) && (
        <label className={st.chartTitle}>
          Karte
          <select value={c.map ?? 'europa'} onChange={(e) => set({ map: e.target.value })}>
            {[['welt', 'Welt'], ['europa', 'Europa'], ['deutschland', 'Deutschland'], ['oesterreich', 'Österreich'], ['schweiz', 'Schweiz']].map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
      )}
      {form && <p className={st.galleryHint}>Tabelle: {form.table}</p>}
      <div className={st.brushBtns}>
        {form?.sample && JSON.stringify(form.sample) !== JSON.stringify(c.rows) && (
          <button type="button" onClick={() => set({ rows: form.sample!.map((r) => [...r]), unit: form.unit, ...(c.title !== undefined ? { title: form.sampleTitle } : {}) })} title="Die Tabelle durch ein passendes Beispiel ersetzen">
            Beispiel
          </button>
        )}
        <button type="button" onClick={() => set({ rows: [...rows, Array.from({ length: nc }, () => '')] })}>
          + Zeile
        </button>
        <button type="button" onClick={() => set({ rows: rows.map((r, i) => [...r, i === 0 ? `Reihe ${nc}` : '']) })}>
          + Spalte
        </button>
      </div>
    </div>
  );
}

/** Index der vorab gezeichneten Vorschauen (client/scripts/diagramm-vorschau.mts): einmal geladen, wenige KB */
let thumbIndex: Record<string, string> | null = null;
let thumbLoading: Promise<void> | null = null;
function useThumbIndex() {
  const [, tick] = useState(0);
  useEffect(() => {
    if (thumbIndex) return;
    thumbLoading ??= fetch(`${BASE_PATH}/diagramme/vorschau.json?v=${process.env.NEXT_PUBLIC_DATA_V ?? ''}`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((d: Record<string, string>) => void (thumbIndex = d))
      .catch(() => void (thumbIndex = {}));
    let live = true;
    void thumbLoading.then(() => live && tick((n) => n + 1));
    return () => void (live = false);
  }, []);
  return thumbIndex;
}
const thumbHtml = new Map<string, { __html: string }>();

/** Vorschau einer Darstellungsform mit Beispieldaten; ECharts-Formen als fertiges Bild aus dem Index */
function Thumb({ kind, w, h, index }: { kind: ChartKind; w: number; h: number; index: Record<string, string> | null }) {
  if (isEcKind(kind)) {
    const key = thumbKey(kind, w, h);
    const svg = index?.[key];
    // ohne Index (noch nicht geladen) leer; fehlt nur dieses Bild, wird es doch live gezeichnet
    if (svg === undefined && index) return <span className={st.thumb} aria-hidden><ChartSvg c={thumbSpec(kind)} w={w} h={h} pal={THUMB_PAL} font={THUMB_FONT} res={(x) => x} cls={st.thumbSvg} /></span>;
    let html = thumbHtml.get(key);
    if (svg !== undefined && html?.__html !== svg) thumbHtml.set(key, (html = { __html: svg }));
    return <span className={st.thumb} aria-hidden>{html && <svg className={st.thumbSvg} viewBox={`0 0 ${w * 4} ${h * 4}`} dangerouslySetInnerHTML={html} />}</span>;
  }
  return (
    <span className={st.thumb} aria-hidden>
      <ChartSvg c={thumbSpec(kind)} w={w} h={h} pal={THUMB_PAL} font={THUMB_FONT} res={(x) => x} cls={st.thumbSvg} />
    </span>
  );
}

/**
 * Überblick über die Darstellungsformen, geordnet nach der Frage, die ein Diagramm beantwortet (Vergleich, Entwicklung,
 * Anteile, Verteilung, Zusammenhang, Flüsse, einzelne Zahlen). Die Schwergewichte stehen groß und mit Satz vorn.
 */
export function ChartGallery({ c, set }: { c: ChartSpec; set: (p: Partial<ChartSpec>) => void }) {
  const index = useThumbIndex();
  const pick = (k: ChartKind) => {
    const f = formOf(k);
    // eigene Zahlen bleiben; nur eine Beispieltabelle wird durch das passende Beispiel ersetzt
    if (!isSample(c.rows)) return set({ kind: k });
    const own = newChart('col');
    // Titel nur, wo das Diagramm einen eigenen hat (in der Infografik steht er als Überschrift am Baustein)
    set({ kind: k, rows: (f?.sample ?? own.rows).map((r) => [...r]), unit: f?.sample ? f.unit : own.unit, ...(c.title !== undefined ? { title: f?.sample ? f.sampleTitle : own.title } : {}) });
  };
  return (
    <div className={st.gallery} data-chart-gallery>
      {CHART_GROUPS.map((g) => {
        const heavy = g.forms.filter((f) => f.heavy);
        const light = g.forms.filter((f) => !f.heavy);
        return (
          <section key={g.id} className={st.galleryGroup}>
            <h4>
              {g.label} <span>{g.question}</span>
            </h4>
            {heavy.length > 0 && (
              <div className={st.galleryHeavy}>
                {heavy.map((f) => (
                  <button key={f.kind} type="button" className={`${st.galleryTile} ${c.kind === f.kind ? st.galleryOn : ''}`} onClick={() => pick(f.kind)} title={`${f.hint} Tabelle: ${f.table}`}>
                    <Thumb kind={f.kind} w={thumbSize(true)[0]} h={thumbSize(true)[1]} index={index} />
                    <b>{f.label}</b>
                    <small>{f.hint}</small>
                  </button>
                ))}
              </div>
            )}
            {light.length > 0 && (
              <div className={st.galleryLight}>
                {light.map((f) => (
                  <button key={f.kind} type="button" className={`${st.galleryTile} ${c.kind === f.kind ? st.galleryOn : ''}`} onClick={() => pick(f.kind)} title={`${f.hint} Tabelle: ${f.table}`}>
                    <Thumb kind={f.kind} w={thumbSize()[0]} h={thumbSize()[1]} index={index} />
                    <b>{f.label}</b>
                  </button>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
