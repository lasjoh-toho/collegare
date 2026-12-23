'use client';
/**
 * Pinsel und Sprühdosen in der Seitenleiste (Wunsch Jo, 23. Dezember 2026: „im Malwerkzeug eine Auswahl
 * konfigurierbarer Pinsel und Spraydosen, auch Seitenleiste?“). Vorlagen mit Vorschau, darunter die Regler des
 * gewählten Werkzeugs; angepasste Werkzeuge lassen sich als eigene Vorlage auf diesem Gerät sichern.
 */
import { useEffect, useState } from 'react';
import { BRUSHES, brushPreview, paramsOf, softness, type BrushDef, type BrushParams } from '@/lib/brush';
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
  const b = softness(p, 2.5);
  const id = `pv-${Math.round((p.hardness ?? 1) * 100)}-${p.kind}-${Math.round(p.size * 10)}`;
  return (
    <svg viewBox="0 0 100 24" className={st.brushPrev} aria-hidden>
      {b > 0 && (
        <defs>
          <filter id={id} x="-20%" y="-50%" width="140%" height="200%">
            <feGaussianBlur stdDeviation={b} />
          </filter>
        </defs>
      )}
      {v.d && <path d={v.d} fill={color} opacity={p.opacity} filter={b > 0 ? `url(#${id})` : undefined} style={{ mixBlendMode: p.multiply ? 'multiply' : undefined }} />}
      {v.dots && (
        <g fill={color} opacity={p.opacity} filter={b > 0 ? `url(#${id})` : undefined}>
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

/** Pinselspitze wie in Photoshop: runder Tupfer, Härte als Verlauf zum Rand */
function Dab({ p, color }: { p: BrushParams; color: string }) {
  const h = p.hardness ?? 1;
  const id = `dab-${Math.round(h * 100)}-${Math.round(p.size * 10)}-${color.replace(/[^a-z0-9]/gi, '')}`;
  const r = Math.min(13, 4 + p.size * 0.9);
  return (
    <svg viewBox="0 0 30 30" className={st.brushDab} aria-hidden>
      <defs>
        <radialGradient id={id}>
          <stop offset={`${Math.round(h * 100)}%`} stopColor={color} stopOpacity={p.opacity} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </radialGradient>
      </defs>
      <circle cx="15" cy="15" r={r} fill={h >= 1 ? color : `url(#${id})`} opacity={h >= 1 ? p.opacity : 1} />
    </svg>
  );
}

const GROUPS: { id: NonNullable<BrushDef['group']> | 'own'; label: string }[] = [
  { id: 'round', label: 'Rund' },
  { id: 'pen', label: 'Stifte und Pinsel' },
  { id: 'spray', label: 'Sprühdosen' },
  { id: 'own', label: 'Eigene' },
];

function useOwn() {
  const [own, setOwn] = useState<BrushDef[]>([]);
  useEffect(() => setOwn(loadOwn()), []);
  return [own, (l: BrushDef[]) => (setOwn(l), saveOwn(l))] as const;
}

/** Reiter „Pinsel“: Vorlagen nach Art; runde Spitzen als Tupfer mit Härteverlauf */
export function BrushPanel({ ds, setDs, color, onPick }: { ds: DrawStyle; setDs: (p: Partial<DrawStyle>) => void; color: string; onPick: () => void }) {
  const [own, setOwn] = useOwn();
  const all = [...BRUSHES, ...own];
  const cur = all.find((b) => b.id === ds.brush);
  const p = ds.brush ? (ds.bp ?? cur?.p ?? paramsOf(ds.brush)) : null;
  const pick = (b: BrushDef) => {
    setDs({ brush: b.id, bp: b.own ? b.p : undefined, ...(b.id === 'marker' && (!ds.stroke || ds.stroke === 'ink') ? { stroke: '#f5d33a' } : {}), ...(b.id !== 'marker' && ds.stroke === '#f5d33a' ? { stroke: 'ink' } : {}) });
    onPick();
  };
  return (
    <div className={st.brushes}>
      {GROUPS.map((g) => {
        const list = all.filter((b) => (g.id === 'own' ? b.own : !b.own && (b.group ?? 'pen') === g.id));
        if (!list.length) return null;
        const dabs = g.id === 'round';
        return (
          <section key={g.id}>
            <div className={st.layersHead}>
              <b>{g.label}</b>
            </div>
            <div className={dabs ? st.dabList : st.brushList}>
              {list.map((b) => (
                <button key={b.id} type="button" className={`${dabs ? st.dabItem : st.brushItem} ${ds.brush === b.id ? st.brushOn : ''}`} onClick={() => pick(b)} title={b.name}>
                  {dabs ? <Dab p={ds.brush === b.id && p ? p : b.p} color={color} /> : <Preview p={ds.brush === b.id && p ? p : b.p} color={color} />}
                  <span>{dabs ? (b.id === 'airbrush' ? 'Airbrush' : `${Math.round((b.p.hardness ?? 1) * 100)} %`) : b.name}</span>
                  {b.own && (
                    <i
                      role="button"
                      title="Eigene Vorlage löschen"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOwn(own.filter((x) => x.id !== b.id));
                        if (ds.brush === b.id) setDs({ brush: 'round-100', bp: undefined });
                      }}
                    >
                      ×
                    </i>
                  )}
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** Reiter „Werkzeug“: Einstellungen des gewählten Pinsels, als eigene Vorlage sicherbar */
export function ToolPanel({ ds, setDs, color }: { ds: DrawStyle; setDs: (p: Partial<DrawStyle>) => void; color: string }) {
  const [own, setOwn] = useOwn();
  const all = [...BRUSHES, ...own];
  const cur = all.find((b) => b.id === ds.brush);
  const p = ds.brush ? (ds.bp ?? cur?.p ?? paramsOf(ds.brush)) : null;
  const changed = !!ds.bp && !!cur && JSON.stringify(ds.bp) !== JSON.stringify(cur.p);
  const set = (q: Partial<BrushParams>) => p && setDs({ bp: { ...p, ...q } });
  const pct = (v: number) => `${Math.round(v * 100)} %`;
  return (
    <div className={st.brushes}>
      <div className={st.layersHead}>
        <b>{cur?.name ?? 'Linie'}</b>
      </div>
      {p && <div className={st.toolPrev}>{p.kind === 'spray' ? <Preview p={p} color={color} /> : <><Dab p={p} color={color} /><Preview p={p} color={color} /></>}</div>}
      <div className={st.brushSet}>
        <Slider label="Stärke" value={ds.sw} min={0.25} max={24} step={0.25} onChange={(v) => setDs({ sw: v })} fmt={(v) => `${String(v).replace('.', ',')} pt`} />
        {p && (
          <>
            <Slider label="Breite" value={p.size} min={0.5} max={30} step={0.5} onChange={(v) => set({ size: v })} fmt={(v) => `×${String(v).replace('.', ',')}`} />
            <Slider label="Härte" value={p.hardness ?? 1} min={0} max={1} step={0.05} onChange={(v) => set({ hardness: v >= 1 ? undefined : v })} fmt={pct} />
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
              <button type="button" disabled={!changed} onClick={() => setDs({ bp: cur?.own ? cur.p : undefined })}>
                Zurücksetzen
              </button>
              <button
                type="button"
                onClick={() => {
                  const name = prompt('Name der eigenen Vorlage', `${cur?.name ?? 'Pinsel'} (eigen)`);
                  if (!name) return;
                  const b: BrushDef = { id: 'own-' + Date.now().toString(36), name, p, own: true };
                  setOwn([...own, b]);
                  setDs({ brush: b.id, bp: p });
                }}
              >
                Als Vorlage sichern
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
