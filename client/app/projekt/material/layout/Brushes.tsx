'use client';
/**
 * Pinsel und Sprühdosen in der Seitenleiste (Wunsch Jo, 23. Dezember 2026: „im Malwerkzeug eine Auswahl
 * konfigurierbarer Pinsel und Spraydosen, auch Seitenleiste?“). Vorlagen mit Vorschau, darunter die Regler des
 * gewählten Werkzeugs; angepasste Werkzeuge lassen sich als eigene Vorlage auf diesem Gerät sichern.
 */
import { useEffect, useState } from 'react';
import { BRUSHES, brushPreview, paramsOf, type BrushDef, type BrushParams } from '@/lib/brush';
import type { DrawStyle } from './types';
import st from './layout.module.css';

const OWN = 'cg-pinsel';
const loadOwn = (): BrushDef[] => {
  try {
    return (JSON.parse(localStorage.getItem(OWN) ?? '[]') as BrushDef[]).map((b) => ({ ...b, own: true }));
  } catch {
    return [];
  }
};
const saveOwn = (l: BrushDef[]) => {
  try {
    localStorage.setItem(OWN, JSON.stringify(l.map(({ own: _o, ...b }) => b)));
  } catch {
    /* privater Modus */
  }
};

function Preview({ p, color }: { p: BrushParams; color: string }) {
  const v = brushPreview(p);
  return (
    <svg viewBox="0 0 100 24" className={st.brushPrev} aria-hidden>
      {v.d && <path d={v.d} fill={color} opacity={p.opacity} style={{ mixBlendMode: p.multiply ? 'multiply' : undefined }} />}
      {v.dots && (
        <g fill={color} opacity={p.opacity}>
          {Array.from({ length: v.dots.length / 3 }, (_, k) => (
            <circle key={k} cx={v.dots![3 * k]} cy={v.dots![3 * k + 1]} r={v.dots![3 * k + 2]} />
          ))}
        </g>
      )}
    </svg>
  );
}

export function Slider({ label, value, min, max, step, onChange, fmt }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt?: (v: number) => string }) {
  return (
    <label className={st.brushSlider}>
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
      <em>{fmt ? fmt(value) : String(Math.round(value * 100) / 100).replace('.', ',')}</em>
    </label>
  );
}

export function BrushPanel({ ds, setDs, color, onPick }: { ds: DrawStyle; setDs: (p: Partial<DrawStyle>) => void; color: string; onPick: () => void }) {
  const [own, setOwn] = useState<BrushDef[]>([]);
  useEffect(() => setOwn(loadOwn()), []);
  const all = [...BRUSHES, ...own];
  const curDef = all.find((b) => b.id === ds.brush);
  const p = ds.brush ? (ds.bp ?? curDef?.p ?? paramsOf(ds.brush)) : null;
  const changed = !!ds.bp && !!curDef && JSON.stringify(ds.bp) !== JSON.stringify(curDef.p);
  const set = (q: Partial<BrushParams>) => p && setDs({ bp: { ...p, ...q } });
  const pick = (b: BrushDef) => {
    setDs({ brush: b.id, bp: b.own ? b.p : undefined, ...(b.id === 'marker' && (!ds.stroke || ds.stroke === 'ink') ? { stroke: '#f5d33a' } : {}), ...(b.id !== 'marker' && ds.stroke === '#f5d33a' ? { stroke: 'ink' } : {}) });
    onPick();
  };
  const pct = (v: number) => `${Math.round(v * 100)} %`;
  return (
    <div className={st.brushes}>
      <div className={st.layersHead}>
        <b>Pinsel und Sprühdosen</b>
      </div>
      <div className={st.brushList}>
        {all.map((b) => (
          <button key={b.id} type="button" className={`${st.brushItem} ${ds.brush === b.id ? st.brushOn : ''}`} onClick={() => pick(b)} title={b.name}>
            <Preview p={ds.brush === b.id && p ? p : b.p} color={color} />
            <span>{b.name}</span>
            {b.own && (
              <i
                role="button"
                title="Eigene Vorlage löschen"
                onClick={(e) => {
                  e.stopPropagation();
                  const l = own.filter((x) => x.id !== b.id);
                  setOwn(l);
                  saveOwn(l);
                  if (ds.brush === b.id) setDs({ brush: 'fountain', bp: undefined });
                }}
              >
                ×
              </i>
            )}
          </button>
        ))}
      </div>
      {p && (
        <div className={st.brushSet}>
          <Slider label="Breite" value={p.size} min={0.5} max={30} step={0.5} onChange={(v) => set({ size: v })} fmt={(v) => `×${String(v).replace('.', ',')}`} />
          <Slider label="Deckkraft" value={p.opacity} min={0.05} max={1} step={0.05} onChange={(v) => set({ opacity: v })} fmt={pct} />
          {p.kind === 'spray' ? (
            <>
              <Slider label="Dichte" value={p.density ?? 5} min={0.5} max={20} step={0.5} onChange={(v) => set({ density: v })} />
              <Slider label="Tropfen" value={p.dot ?? 0.25} min={0.05} max={1.5} step={0.05} onChange={(v) => set({ dot: v })} />
              <Slider label="zur Mitte" value={p.falloff ?? 0.5} min={0} max={1} step={0.05} onChange={(v) => set({ falloff: v })} fmt={pct} />
            </>
          ) : (
            <>
              <Slider label="Druck" value={p.thinning} min={0} max={0.95} step={0.05} onChange={(v) => set({ thinning: v })} fmt={pct} />
              <Slider label="Glätten" value={p.smoothing} min={0} max={1} step={0.05} onChange={(v) => set({ smoothing: v, streamline: Math.min(0.9, v * 0.85) })} fmt={pct} />
              <Slider label="Anfang spitz" value={p.taperStart} min={0} max={10} step={0.5} onChange={(v) => set({ taperStart: v })} />
              <Slider label="Ende spitz" value={p.taperEnd} min={0} max={10} step={0.5} onChange={(v) => set({ taperEnd: v })} />
            </>
          )}
          <label className={st.brushCheck}>
            <input type="checkbox" checked={!!p.multiply} onChange={(e) => set({ multiply: e.target.checked || undefined })} /> Multiplizieren (wie Textmarker)
          </label>
          <div className={st.brushBtns}>
            <button type="button" disabled={!changed} onClick={() => setDs({ bp: curDef?.own ? curDef.p : undefined })}>
              Zurücksetzen
            </button>
            <button
              type="button"
              onClick={() => {
                const name = prompt('Name der eigenen Vorlage', `${curDef?.name ?? 'Pinsel'} (eigen)`);
                if (!name) return;
                const b: BrushDef = { id: 'own-' + Date.now().toString(36), name, p, own: true };
                const l = [...own, b];
                setOwn(l);
                saveOwn(l);
                setDs({ brush: b.id, bp: p });
              }}
            >
              Als Vorlage sichern
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
