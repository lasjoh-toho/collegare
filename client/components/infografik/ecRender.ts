'use client';
/**
 * Weitere Darstellungsformen mit Apache ECharts: aus Tabelle (ChartSpec.rows) und Farben des Dokuments wird eine
 * ECharts-Option, daraus ohne Bildschirm ein SVG (renderToSVGString). Bedienung, Farben und Schriften bleiben unsere;
 * ECharts zeichnet nur. Das Modul wird nachgeladen, das Ergebnis je Tabelle und Größe zwischengespeichert.
 */
import { useEffect, useState } from 'react';
import type { Palette } from '@/lib/blatt';
import { chartData } from '@/lib/blatt';
import { fmt, isGeoKind, mix, niceStep, seriesColors, type ChartSpec } from '@/lib/infographic';
import { findArea, loadMap, maps, type MapData } from './mapData';

type Core = typeof import('./ecCore');
let core: Core | null = null;
let loading: Promise<Core> | null = null;
const waiters = new Set<() => void>();

const notify = () => waiters.forEach((f) => f());
export function loadEcharts(): Promise<Core> {
  if (core) return Promise.resolve(core);
  loading ??= import('./ecCore').then((m) => {
    core = m;
    notify();
    return m;
  });
  return loading;
}
/** ECharts und, für Arten mit Orten, die Karte laden (vor dem Umwandeln in ein Bild) */
export async function loadFor(c: ChartSpec) {
  await loadEcharts();
  if (isGeoKind(c.kind)) await loadMap(c.map ?? 'europa');
}
export const ecReady = () => !!core;

/** ECharts nachladen und danach neu zeichnen */
export function useEcharts(need: boolean): boolean {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!need) return;
    const f = () => tick((n) => n + 1);
    waiters.add(f);
    void loadEcharts();
    return () => void waiters.delete(f);
  }, [need]);
  return !!core;
}

const cache = new Map<string, string>();
const registered = new Set<string>();
const PX = 4; // Bildpunkte je mm beim Zeichnen

const num = (s: string | undefined) => {
  const v = parseFloat(String(s ?? '').replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(v) ? v : null;
};
const body = (rows: string[][]) => rows.slice(1).filter((r) => r.some((c) => (c ?? '').trim()));

function quantile(s: number[], q: number): number {
  const p = (s.length - 1) * q;
  const lo = Math.floor(p), hi = Math.ceil(p);
  return s[lo] + (s[hi] - s[lo]) * (p - lo);
}

/** SVG-Inhalt (ohne äußeres svg) in w × h mm, oder null, solange ECharts noch lädt */
export function ecSvg(c: ChartSpec, w: number, h: number, pal: Palette, font: string, res: (x: string) => string | undefined): string | null {
  if (!core) return null;
  let geo: MapData | undefined;
  if (isGeoKind(c.kind)) {
    const name = c.map ?? 'europa';
    geo = maps.get(name);
    if (!geo) return void loadMap(name).then(notify), null;
    if (!registered.has(name)) {
      // unsere Karte als SVG mit benannten Gebieten anmelden (ECharts: Karte aus SVG)
      core.echarts.registerMap('cg-' + name, { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${geo.w} ${geo.h}">${geo.areas.map((a) => `<path name="${a.name.replace(/"/g, '')}" d="${a.d}"/>`).join('')}</svg>` });
      registered.add(name);
    }
  }
  const key = JSON.stringify([c, w, h, pal, font]);
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const W = Math.max(40, Math.round(w * PX)), H = Math.max(30, Math.round(h * PX));
  const F = Math.max(1.6, Math.min(w, h) / 22) * PX;
  let svg = '';
  const chart = core.echarts.init(null, null, { renderer: 'svg', ssr: true, width: W, height: H });
  try {
    chart.setOption(option(c, F, pal, font, res, geo));
    svg = chart.renderToSVGString();
  } catch (e) {
    svg = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" font-size="${F}" fill="#999">Diese Tabelle passt nicht zur Darstellung</text>`;
    console.warn(e);
  } finally {
    chart.dispose();
  }
  const inner = /^<svg[^>]*>([\s\S]*)<\/svg>\s*$/.exec(svg)?.[1] ?? svg;
  const out = `<svg viewBox="0 0 ${W} ${H}" width="${w}" height="${h}">${inner}</svg>`;
  if (cache.size > 80) cache.delete(cache.keys().next().value!);
  cache.set(key, out);
  return out;
}

function option(c: ChartSpec, F: number, pal: Palette, font: string, res: (x: string) => string | undefined, geo?: MapData): Record<string, unknown> {
  const ink = pal.ink;
  const soft = mix(pal.ink, pal.paper, 0.5);
  const line = mix(pal.ink, pal.paper, 0.85);
  const { cats, series } = chartData(c.rows);
  const rows = body(c.rows);
  const head = c.rows[0] ?? [];
  const unit = c.unit;
  const values = c.values !== false;
  const f = (v: number) => fmt(v, unit);
  const nColors = ['radar', 'combo', 'box'].includes(c.kind) ? series.length : Math.max(cats.length, series.length, 8);
  const color = seriesColors(pal, Math.max(1, nColors), c.colors, res);
  const legendOn = (n: number) => c.legend !== false && n > 1;
  const base = (legendN: number) => ({
    animation: false,
    color,
    textStyle: { fontFamily: font, color: ink, fontSize: F },
    legend: legendOn(legendN) ? { bottom: 0, icon: 'roundRect', itemWidth: F * 0.9, itemHeight: F * 0.9, textStyle: { color: soft, fontSize: F * 0.95 } } : { show: false },
  });
  const grid = (legendN: number) => ({ left: F * 0.6, right: F * 1.2, top: F * 1.6, bottom: legendOn(legendN) ? F * 2.6 : F * 0.6, containLabel: true });
  const axis = (extra: Record<string, unknown> = {}) => ({
    axisLine: { lineStyle: { color: soft } },
    axisTick: { show: false },
    axisLabel: { color: soft, fontSize: F * 0.85 },
    splitLine: { show: c.grid !== false, lineStyle: { color: line } },
    nameTextStyle: { color: soft, fontSize: F * 0.85 },
    ...extra,
  });
  const label = (pos = 'top') => ({ show: values, position: pos, fontSize: F * 0.8, color: soft, formatter: (p: { value: number | number[] }) => f(Array.isArray(p.value) ? p.value[p.value.length - 1] : p.value) });
  const radius = c.round !== false ? F * 0.25 : 0;

  switch (c.kind) {
    case 'combo': {
      const [first, ...rest] = series;
      return {
        ...base(series.length),
        grid: grid(series.length),
        xAxis: axis({ type: 'category', data: cats, splitLine: { show: false } }),
        yAxis: [axis({ type: 'value', name: first?.name, nameTextStyle: { color: soft, fontSize: F * 0.85, align: 'left' } }), axis({ type: 'value', name: rest[0]?.name, position: 'right', splitLine: { show: false }, nameTextStyle: { color: soft, fontSize: F * 0.85, align: 'right' } })],
        series: [
          { type: 'bar', name: first?.name, data: first?.vals, itemStyle: { borderRadius: [radius, radius, 0, 0] }, label: label() },
          ...rest.map((s) => ({ type: 'line', name: s.name, data: s.vals, yAxisIndex: 1, smooth: true, symbol: 'circle', symbolSize: F * 0.6, lineStyle: { width: F * 0.22 }, label: { ...label(), show: false } })),
        ],
      };
    }
    case 'radar': {
      const all = series.flatMap((s) => s.vals).filter((v): v is number => v !== null);
      const top = Math.max(1, ...all);
      const step = niceStep(top, 4);
      const max = Math.ceil(top / step) * step;
      return {
        ...base(series.length),
        radar: { indicator: cats.map((n) => ({ name: n, max })), radius: '62%', center: ['50%', legendOn(series.length) ? '46%' : '52%'], axisName: { color: ink, fontSize: F * 0.9 }, splitLine: { lineStyle: { color: line } }, splitArea: { show: false }, axisLine: { lineStyle: { color: line } } },
        series: [{ type: 'radar', data: series.map((s) => ({ name: s.name, value: s.vals.map((v) => v ?? 0), areaStyle: { opacity: 0.18 }, lineStyle: { width: F * 0.18 }, symbolSize: F * 0.4 })) }],
      };
    }
    case 'treemap':
    case 'sunburst': {
      type N = { name: string; value?: number; children?: N[] };
      const root: N[] = [];
      for (const r of rows) {
        const v = num(r[r.length - 1]);
        const path = r.slice(0, -1).map((x) => (x ?? '').trim()).filter(Boolean);
        if (v === null || !path.length) continue;
        let level = root;
        path.forEach((p, i) => {
          let n = level.find((x) => x.name === p);
          if (!n) level.push((n = { name: p }));
          if (i === path.length - 1) n.value = (n.value ?? 0) + v;
          else level = n.children ??= [];
        });
      }
      if (c.kind === 'treemap')
        return {
          ...base(0),
          series: [
            {
              type: 'treemap',
              data: root,
              roam: false,
              nodeClick: false,
              breadcrumb: { show: false },
              left: 0,
              right: 0,
              top: 0,
              bottom: 0,
              label: { show: true, fontSize: F * 0.9, color: pal.paper, formatter: (p: { name: string; value: number }) => (values ? `${p.name}\n${f(p.value)}` : p.name) },
              upperLabel: { show: true, height: F * 1.7, color: pal.paper, fontSize: F * 0.9, fontWeight: 'bold' },
              itemStyle: { borderColor: pal.paper, borderWidth: 1, gapWidth: 1 },
              levels: [{ itemStyle: { borderWidth: F * 0.25, gapWidth: F * 0.25, borderColor: pal.paper } }, { colorSaturation: [0.35, 0.6], itemStyle: { gapWidth: 1, borderColorSaturation: 0.7 } }],
            },
          ],
        };
      return {
        ...base(0),
        series: [{ type: 'sunburst', data: root, radius: ['12%', '92%'], nodeClick: false, sort: undefined, itemStyle: { borderColor: pal.paper, borderWidth: 1 }, label: { rotate: 'radial', fontSize: F * 0.8, color: pal.paper }, levels: [{}, { label: { rotate: 'tangential', fontWeight: 'bold' } }, { label: { align: 'right' } }] }],
      };
    }
    case 'rose':
    case 'funnel': {
      const s = series[0];
      const data = cats.map((n, i) => ({ name: n, value: s?.vals[i] ?? 0 }));
      if (c.kind === 'rose')
        return { ...base(cats.length), series: [{ type: 'pie', roseType: 'area', radius: ['12%', '72%'], center: ['50%', legendOn(cats.length) ? '45%' : '50%'], data, itemStyle: { borderRadius: radius, borderColor: pal.paper, borderWidth: 1 }, label: { fontSize: F * 0.8, color: soft, formatter: (p: { name: string; value: number }) => (values ? `${p.name} ${f(p.value)}` : p.name) } }] };
      return { ...base(0), series: [{ type: 'funnel', data, left: '8%', right: '8%', top: F, bottom: F, sort: 'none', gap: F * 0.2, label: { position: 'inside', fontSize: F * 0.9, color: pal.paper, formatter: (p: { name: string; value: number }) => (values ? `${p.name}: ${f(p.value)}` : p.name) }, itemStyle: { borderColor: pal.paper, borderWidth: 0 } }] };
    }
    case 'histogram': {
      const s = series[0];
      const vals = (s?.vals ?? []).filter((v): v is number => v !== null);
      if (!vals.length) return { ...base(0) };
      const lo = Math.min(...vals), hi = Math.max(...vals);
      const k = Math.max(3, Math.ceil(Math.log2(vals.length) + 1));
      const step = niceStep(Math.max(1e-9, hi - lo), k);
      const start = Math.floor(lo / step) * step;
      const n = Math.max(1, Math.ceil((hi - start + 1e-9) / step));
      const bins = Array.from({ length: n }, () => 0);
      for (const v of vals) bins[Math.min(n - 1, Math.floor((v - start) / step))]++;
      const name = (i: number) => `${fmt(start + i * step)}–${fmt(start + (i + 1) * step)}`;
      return {
        ...base(0),
        grid: grid(0),
        xAxis: axis({ type: 'category', data: bins.map((_, i) => name(i)), name: s?.name, nameLocation: 'middle', nameGap: F * 2, splitLine: { show: false } }),
        yAxis: axis({ type: 'value', name: 'Anzahl', minInterval: 1, nameTextStyle: { color: soft, fontSize: F * 0.85, align: 'left' } }),
        series: [{ type: 'bar', data: bins, barCategoryGap: '4%', itemStyle: { borderRadius: [radius * 0.5, radius * 0.5, 0, 0] }, label: { ...label(), formatter: (p: { value: number }) => String(p.value) } }],
      };
    }
    case 'box': {
      const stats = series.map((s) => {
        const v = s.vals.filter((x): x is number => x !== null).sort((a, b) => a - b);
        if (!v.length) return { box: [0, 0, 0, 0, 0], out: [] as number[] };
        const q1 = quantile(v, 0.25), q2 = quantile(v, 0.5), q3 = quantile(v, 0.75), iqr = q3 - q1;
        const inside = v.filter((x) => x >= q1 - 1.5 * iqr && x <= q3 + 1.5 * iqr);
        return { box: [inside[0], q1, q2, q3, inside[inside.length - 1]], out: v.filter((x) => !inside.includes(x)) };
      });
      return {
        ...base(0),
        grid: grid(0),
        xAxis: axis({ type: 'category', data: series.map((s) => s.name), splitLine: { show: false } }),
        yAxis: axis({ type: 'value', scale: true }),
        series: [
          { type: 'boxplot', data: stats.map((x, i) => ({ value: x.box, itemStyle: { color: mix(color[i % color.length], pal.paper, 0.6), borderColor: color[i % color.length], borderWidth: F * 0.15 } })), boxWidth: ['20%', '45%'] },
          { type: 'scatter', data: stats.flatMap((x, i) => x.out.map((v) => [i, v])), symbolSize: F * 0.5, itemStyle: { color: soft } },
        ],
      };
    }
    case 'scatter':
    case 'bubble': {
      const pts = rows.map((r) => ({ name: (r[0] ?? '').trim(), x: num(r[1]), y: num(r[2]), s: num(r[3]) })).filter((p) => p.x !== null && p.y !== null) as { name: string; x: number; y: number; s: number | null }[];
      const smax = Math.max(1, ...pts.map((p) => p.s ?? 0));
      const out: Record<string, unknown>[] = [
        {
          type: 'scatter',
          name: head[2] || 'Werte',
          data: pts.map((p) => ({ name: p.name, value: [p.x, p.y, p.s ?? 0] })),
          symbolSize: c.kind === 'bubble' ? (v: number[]) => Math.max(F * 0.5, Math.sqrt((v[2] ?? 0) / smax) * F * 6) : F * 0.8,
          itemStyle: { color: color[0], opacity: c.kind === 'bubble' ? 0.7 : 0.9, borderColor: pal.paper, borderWidth: 0.5 },
          label: { show: values, position: 'right', fontSize: F * 0.75, color: soft, formatter: (p: { name: string }) => p.name },
        },
      ];
      if (c.kind === 'scatter' && pts.length > 2) {
        // Ausgleichsgerade (kleinste Quadrate)
        const n = pts.length, mx = pts.reduce((a, p) => a + p.x, 0) / n, my = pts.reduce((a, p) => a + p.y, 0) / n;
        const sxx = pts.reduce((a, p) => a + (p.x - mx) ** 2, 0), sxy = pts.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0);
        if (sxx > 0) {
          const b = sxy / sxx, a = my - b * mx;
          const x0 = Math.min(...pts.map((p) => p.x)), x1 = Math.max(...pts.map((p) => p.x));
          out.push({ type: 'line', name: 'Trend', data: [[x0, a + b * x0], [x1, a + b * x1]], symbol: 'none', lineStyle: { type: 'dashed', width: F * 0.15, color: color[1] }, silent: true });
        }
      }
      return {
        ...base(out.length),
        grid: { ...grid(out.length), bottom: (legendOn(out.length) ? F * 2.6 : F * 0.6) + F * 1.6 },
        xAxis: axis({ type: 'value', scale: true, name: head[1], nameLocation: 'middle', nameGap: F * 1.8 }),
        yAxis: axis({ type: 'value', scale: true, name: head[2], nameTextStyle: { color: soft, fontSize: F * 0.85, align: 'left' } }),
        series: out,
      };
    }
    case 'heatmap': {
      const all = series.flatMap((s) => s.vals).filter((v): v is number => v !== null);
      const data = series.flatMap((s, x) => s.vals.map((v, y) => [x, y, v ?? '-']));
      return {
        ...base(0),
        grid: { ...grid(0), bottom: F * 3.2 },
        xAxis: axis({ type: 'category', data: series.map((s) => s.name), splitLine: { show: false }, axisLine: { show: false } }),
        yAxis: axis({ type: 'category', data: cats, inverse: true, splitLine: { show: false }, axisLine: { show: false } }),
        visualMap: { min: Math.min(...all), max: Math.max(...all), calculable: false, orient: 'horizontal', left: 'center', bottom: 0, itemWidth: F * 0.8, itemHeight: F * 8, textStyle: { color: soft, fontSize: F * 0.8 }, inRange: { color: [mix(pal.accent, pal.paper, 0.88), mix(pal.accent, pal.paper, 0.45), pal.accent] } },
        series: [{ type: 'heatmap', data, itemStyle: { borderColor: pal.paper, borderWidth: F * 0.15, borderRadius: radius * 0.6 }, label: { show: values, fontSize: F * 0.8, color: ink, formatter: (p: { value: number[] }) => f(p.value[2]) } }],
      };
    }
    case 'sankey':
    case 'graph': {
      const links = rows.map((r) => ({ source: (r[0] ?? '').trim(), target: (r[1] ?? '').trim(), value: num(r[2]) ?? 1 })).filter((l) => l.source && l.target && l.source !== l.target);
      const names = [...new Set(links.flatMap((l) => [l.source, l.target]))];
      if (c.kind === 'sankey')
        return {
          ...base(0),
          series: [
            {
              type: 'sankey',
              data: names.map((name, i) => ({ name, itemStyle: { color: color[i % color.length] } })),
              links,
              left: F * 0.5,
              right: F * 6,
              top: F,
              bottom: F,
              nodeWidth: F * 0.9,
              nodeGap: F * 0.8,
              draggable: false,
              lineStyle: { color: 'gradient', curveness: 0.5, opacity: 0.35 },
              label: { fontSize: F * 0.85, color: ink, formatter: (p: { name: string; value: number }) => (values ? `${p.name} ${f(p.value)}` : p.name) },
            },
          ],
        };
      const deg = new Map<string, number>();
      for (const l of links) for (const n of [l.source, l.target]) deg.set(n, (deg.get(n) ?? 0) + l.value);
      const dmax = Math.max(1, ...deg.values());
      const vmax = Math.max(1, ...links.map((l) => l.value));
      return {
        ...base(0),
        series: [
          {
            type: 'graph',
            layout: 'circular',
            circular: { rotateLabel: false },
            top: F * 2,
            bottom: F * 2,
            left: F * 4,
            right: F * 4,
            data: names.map((name, i) => ({ name, symbolSize: F * (1.2 + 2 * Math.sqrt((deg.get(name) ?? 0) / dmax)), itemStyle: { color: color[i % color.length] } })),
            links: links.map((l) => ({ ...l, lineStyle: { width: Math.max(0.5, (l.value / vmax) * F * 0.45) } })),
            lineStyle: { color: soft, opacity: 0.6, curveness: 0.15 },
            label: { show: true, position: 'right', fontSize: F * 0.85, color: ink },
          },
        ],
      };
    }
    case 'gauge': {
      const v = series[0]?.vals[0] ?? 0;
      const max = unit === '%' ? 100 : (() => {
        const st = niceStep(Math.max(1, v * 1.25), 4);
        return Math.ceil((v * 1.25) / st) * st;
      })();
      return {
        ...base(0),
        series: [
          {
            type: 'gauge',
            min: 0,
            max,
            radius: '88%',
            center: ['50%', '58%'],
            startAngle: 200,
            endAngle: -20,
            progress: { show: true, width: F * 1.2, itemStyle: { color: color[0] } },
            axisLine: { lineStyle: { width: F * 1.2, color: [[1, line]] } },
            axisTick: { show: false },
            splitLine: { show: false },
            axisLabel: { show: false },
            pointer: { show: false },
            title: { offsetCenter: [0, '30%'], fontSize: F, color: soft },
            detail: { offsetCenter: [0, '-5%'], fontSize: F * 2.6, fontWeight: 'bold', color: ink, formatter: () => f(v) },
            data: [{ value: v, name: cats[0] ?? '' }],
          },
        ],
      };
    }
    case 'geoarea':
    case 'geobubble':
    case 'geoflow': {
      if (!geo) return { ...base(0) };
      const name = 'cg-' + (c.map ?? 'europa');
      const land = mix(pal.ink, pal.paper, 0.9);
      const geoC = { map: name, roam: false, left: F * 0.5, right: F * 0.5, top: F * 0.5, bottom: c.kind === 'geoarea' ? F * 3 : F * 0.5, itemStyle: { areaColor: land, borderColor: pal.paper, borderWidth: 0.6 }, emphasis: { disabled: true }, label: { show: false }, silent: true };
      const hits = rows.map((r) => ({ a: findArea(geo, r[0] ?? ''), b: findArea(geo, r[1] ?? ''), v: num(r[c.kind === 'geoflow' ? 2 : 1]), r }));
      if (c.kind === 'geoarea') {
        const data = hits.filter((x) => x.a && x.v !== null).map((x) => ({ name: x.a!.name, value: x.v }));
        const vs = data.map((d) => d.value as number);
        return {
          ...base(0),
          geo: geoC,
          visualMap: { min: Math.min(...vs), max: Math.max(...vs), calculable: false, orient: 'horizontal', left: 'center', bottom: 0, itemWidth: F * 0.8, itemHeight: F * 9, text: [f(Math.max(...vs)), f(Math.min(...vs))], textStyle: { color: soft, fontSize: F * 0.8 }, inRange: { color: [mix(pal.accent, pal.paper, 0.82), pal.accent] } },
          series: [{ type: 'map', geoIndex: 0, data }],
        };
      }
      if (c.kind === 'geobubble') {
        const pts = hits.filter((x) => x.a && x.v !== null);
        const vmax = Math.max(1, ...pts.map((x) => x.v as number));
        return {
          ...base(0),
          geo: geoC,
          series: [
            {
              type: 'scatter',
              coordinateSystem: 'geo',
              data: pts.map((x) => ({ name: x.a!.name, value: [x.a!.x, x.a!.y, x.v] })),
              symbolSize: (v: number[]) => Math.max(F * 0.4, Math.sqrt(v[2] / vmax) * F * 4),
              itemStyle: { color: color[0], opacity: 0.75, borderColor: pal.paper, borderWidth: 0.6 },
              label: { show: values, position: 'right', fontSize: F * 0.7, color: ink, formatter: (p: { name: string; value: number[] }) => `${p.name} ${f(p.value[2])}` },
            },
          ],
        };
      }
      const fl = hits.filter((x) => x.a && x.b && x.v !== null);
      const vmax = Math.max(1, ...fl.map((x) => x.v as number));
      const ends = [...new Map(fl.flatMap((x) => [x.a!, x.b!]).map((a) => [a.name, a])).values()];
      return {
        ...base(0),
        geo: geoC,
        series: [
          { type: 'lines', coordinateSystem: 'geo', data: fl.map((x) => ({ coords: [[x.a!.x, x.a!.y], [x.b!.x, x.b!.y]], lineStyle: { width: Math.max(0.6, (x.v! / vmax) * F * 0.7) } })), lineStyle: { color: color[0], opacity: 0.8, curveness: 0.25 }, symbol: ['none', 'arrow'], symbolSize: F * 0.8, silent: true },
          { type: 'scatter', coordinateSystem: 'geo', data: ends.map((a) => ({ name: a.name, value: [a.x, a.y] })), symbolSize: F * 0.55, itemStyle: { color: color[1] }, label: { show: true, position: 'right', fontSize: F * 0.7, color: ink, formatter: (p: { name: string }) => p.name } },
        ],
      };
    }
    default:
      return { ...base(0) };
  }
}
