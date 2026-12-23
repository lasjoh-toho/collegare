'use client';
/**
 * Farbeditor mit Farbrad, Helligkeit, Deckkraft, Hex-Feld, Pipette und zuletzt benutzten Farben; dazu ein
 * Verlaufseditor (linear, radial) für Füllungen. Wunsch Jo, 23. Dezember 2026: „einen richtigen Farbeditor mit Rad
 * und Pipette. Und natürlich Verläufe.“
 */
import { useEffect, useRef, useState } from 'react';
import { parseGrad, formatGrad, gradCss, type Grad } from '@/lib/gradient';
import st from './colorEditor.module.css';

type Scheme = { key: string; css: string; label: string }[];
type HSV = { h: number; s: number; v: number; a: number };

export function hexToHsv(hex: string): HSV | null {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: ((h * 60) + 360) % 360, s: max ? d / max : 0, v: max, a: m[2] ? parseInt(m[2], 16) / 255 : 1 };
}
export function hsvToHex({ h, s, v, a }: HSV): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
  };
  const x = (n: number) => n.toString(16).padStart(2, '0');
  return `#${x(f(5))}${x(f(3))}${x(f(1))}${a < 0.995 ? x(Math.round(a * 255)) : ''}`;
}

const RECENT = 'cg-farben-zuletzt';
const recent = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT) ?? '[]');
  } catch {
    return [];
  }
};
export function rememberColor(c: string) {
  if (!/^#/.test(c)) return;
  try {
    localStorage.setItem(RECENT, JSON.stringify([c, ...recent().filter((x) => x !== c)].slice(0, 16)));
  } catch {
    /* privater Modus */
  }
}

/** Pipette des Browsers (Chrome, Edge); sonst null */
type EyeDropperT = { open: () => Promise<{ sRGBHex: string }> };
const eyeDropper = (): EyeDropperT | null => {
  const E = (globalThis as unknown as { EyeDropper?: new () => EyeDropperT }).EyeDropper;
  return E ? new E() : null;
};

/** Farbrad: Farbton im Kreis, Sättigung nach außen; Helligkeit und Deckkraft als Regler */
export function ColorWheel({ value, onChange, onPreview }: { value: string; onChange: (hex: string) => void; onPreview?: (hex: string) => void }) {
  const [hsv, setHsv] = useState<HSV>(() => hexToHsv(value) ?? { h: 0, s: 0, v: 0, a: 1 });
  const [hex, setHex] = useState(value);
  const cv = useRef<HTMLCanvasElement>(null);
  const S = 150;
  // von außen gesetzte Farbe übernehmen (nur wenn sie sich wirklich unterscheidet)
  useEffect(() => {
    const p = hexToHsv(value);
    if (p && hsvToHex(p) !== hsvToHex(hsv)) (setHsv((q) => ({ ...p, h: p.s ? p.h : q.h })), setHex(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  useEffect(() => {
    const c = cv.current;
    const g = c?.getContext('2d');
    if (!c || !g) return;
    const px = S * 2;
    const img = g.createImageData(px, px);
    const r0 = px / 2;
    for (let y = 0; y < px; y++)
      for (let x = 0; x < px; x++) {
        const dx = x - r0, dy = y - r0, r = Math.hypot(dx, dy) / r0;
        if (r > 1) continue;
        const h = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
        const k = hsvToHex({ h, s: r, v: hsv.v, a: 1 });
        const n = parseInt(k.slice(1, 7), 16), o = (y * px + x) * 4;
        img.data[o] = n >> 16;
        img.data[o + 1] = (n >> 8) & 255;
        img.data[o + 2] = n & 255;
        img.data[o + 3] = r > 0.985 ? Math.round((1 - r) / 0.015 * 255) : 255;
      }
    g.putImageData(img, 0, 0);
  }, [hsv.v]);
  const emit = (q: HSV, done: boolean) => {
    setHsv(q);
    const h = hsvToHex(q);
    setHex(h);
    if (done) onChange(h);
    else (onPreview ?? onChange)(h);
  };
  const pick = (e: React.PointerEvent, done: boolean) => {
    const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const dx = e.clientX - b.left - b.width / 2, dy = e.clientY - b.top - b.height / 2;
    const r = Math.min(1, Math.hypot(dx, dy) / (b.width / 2));
    // aus Schwarz heraus wäre das ganze Rad schwarz: dann volle Helligkeit
    emit({ ...hsv, v: hsv.v < 0.1 ? 1 : hsv.v, h: ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360, s: r }, done);
  };
  const ang = (hsv.h * Math.PI) / 180;
  const ed = typeof window !== 'undefined' && 'EyeDropper' in window;
  return (
    <div className={st.wheelBox}>
      <div
        className={st.wheel}
        style={{ width: S, height: S }}
        onPointerDown={(e) => ((e.currentTarget as HTMLElement).setPointerCapture(e.pointerId), pick(e, false))}
        onPointerMove={(e) => e.buttons && pick(e, false)}
        onPointerUp={(e) => pick(e, true)}
      >
        <canvas ref={cv} width={S * 2} height={S * 2} style={{ width: S, height: S }} />
        <span className={st.knob} style={{ left: S / 2 + Math.cos(ang) * hsv.s * (S / 2), top: S / 2 + Math.sin(ang) * hsv.s * (S / 2), background: hsvToHex({ ...hsv, a: 1 }) }} />
      </div>
      <label className={st.slider} title="Helligkeit">
        <span>Hell</span>
        <input type="range" min={0} max={100} value={Math.round(hsv.v * 100)} style={{ background: `linear-gradient(to right, #000, ${hsvToHex({ ...hsv, v: 1, a: 1 })})` }} onChange={(e) => emit({ ...hsv, v: +e.target.value / 100 }, false)} onPointerUp={() => onChange(hsvToHex(hsv))} />
      </label>
      <label className={st.slider} title="Deckkraft">
        <span>Deckkraft</span>
        <input type="range" min={0} max={100} value={Math.round(hsv.a * 100)} className={st.alpha} style={{ ['--c' as string]: hsvToHex({ ...hsv, a: 1 }) }} onChange={(e) => emit({ ...hsv, a: +e.target.value / 100 }, false)} onPointerUp={() => onChange(hsvToHex(hsv))} />
      </label>
      <div className={st.row}>
        <span className={st.swatch} style={{ ['--c' as string]: hex }} />
        <input
          className={st.hex}
          value={hex}
          spellCheck={false}
          onChange={(e) => {
            setHex(e.target.value);
            const p = hexToHsv(e.target.value);
            if (p) (setHsv(p), onChange(e.target.value.toLowerCase()));
          }}
        />
        <button
          type="button"
          className={st.btn}
          disabled={!ed}
          title={ed ? 'Pipette: Farbe irgendwo auf dem Bildschirm aufnehmen' : 'Pipette: geht in diesem Browser nicht (nur Chrome und Edge)'}
          onClick={async () => {
            try {
              const r = await eyeDropper()?.open();
              if (r) {
                const p = hexToHsv(r.sRGBHex);
                if (p) emit(p, true);
              }
            } catch {
              /* abgebrochen */
            }
          }}
        >
          <svg viewBox="0 0 24 24" width="16" height="16">
            <path d="M14.5 4.5l5 5M17 2.5l4.5 4.5-3 3-4.5-4.5zM15 8l-9.5 9.5-1 3.5 3.5-1L17.5 10.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
          Pipette
        </button>
      </div>
    </div>
  );
}

/** Verlauf bearbeiten: Art, Winkel, Farbstopps (klicken wählt, ziehen schiebt, Klick auf den Balken fügt ein) */
export function GradientEditor({ value, onChange, scheme }: { value: Grad; onChange: (g: Grad) => void; scheme: Scheme }) {
  const [cur, setCur] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const css = (c: string) => scheme.find((x) => x.key === c)?.css ?? c;
  const g = value;
  const k = Math.min(cur, g.stops.length - 1);
  const stop = g.stops[k];
  const set = (p: Partial<Grad>) => onChange({ ...g, ...p });
  const setStop = (i: number, p: Partial<Grad['stops'][number]>) => set({ stops: g.stops.map((s, j) => (j === i ? { ...s, ...p } : s)) });
  const atOf = (e: { clientX: number }) => {
    const b = bar.current!.getBoundingClientRect();
    return Math.round(Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)) * 100);
  };
  return (
    <div className={st.grad}>
      <div className={st.row}>
        {(['linear', 'radial'] as const).map((t) => (
          <button key={t} type="button" className={`${st.btn} ${g.type === t ? st.on : ''}`} onClick={() => set({ type: t })}>
            {t === 'linear' ? 'Linear' : 'Kreisförmig'}
          </button>
        ))}
        {g.type === 'linear' && (
          <label className={st.angle} title="Richtung des Verlaufs">
            <input type="number" min={0} max={359} step={15} value={g.angle} onChange={(e) => set({ angle: ((+e.target.value % 360) + 360) % 360 })} />°
          </label>
        )}
      </div>
      <div
        ref={bar}
        className={st.bar}
        style={{ ['--g' as string]: gradCss({ ...g, type: 'linear', angle: 90 }, css) }}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).dataset.stop) return;
          const at = atOf(e);
          const stops = [...g.stops, { c: stop?.c ?? '#000000', at }].sort((a, b) => a.at - b.at);
          set({ stops });
          setCur(stops.findIndex((s) => s.at === at));
        }}
      >
        {g.stops.map((s, i) => (
          <span
            key={i}
            data-stop="1"
            className={`${st.stop} ${i === k ? st.on : ''}`}
            style={{ left: `${s.at}%`, ['--c' as string]: css(s.c) }}
            title="Farbstopp: ziehen verschiebt, Doppelklick entfernt"
            onPointerDown={(e) => {
              e.stopPropagation();
              setCur(i);
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => e.buttons && setStop(i, { at: atOf(e) })}
            onDoubleClick={() => g.stops.length > 2 && (set({ stops: g.stops.filter((_, j) => j !== i) }), setCur(0))}
          />
        ))}
      </div>
      {stop && (
        <>
          <div className={st.chips}>
            {scheme.map((x) => (
              <button key={x.key} type="button" title={x.label} className={stop.c === x.key ? st.on : ''} style={{ background: x.css }} onClick={() => setStop(k, { c: x.key })} />
            ))}
          </div>
          <ColorWheel value={/^#/.test(css(stop.c)) ? css(stop.c) : '#000000'} onChange={(c) => setStop(k, { c })} />
        </>
      )}
    </div>
  );
}

/** Inhalt des Farbmenüs: Farbe oder Verlauf */
export function ColorPanel({ value, onChange, scheme, gradient }: { value: string | undefined; onChange: (c: string | undefined) => void; scheme: Scheme; gradient?: boolean }) {
  const g = parseGrad(value);
  const [mode, setMode] = useState<'solid' | 'grad'>(g ? 'grad' : 'solid');
  const css = (c?: string) => scheme.find((x) => x.key === c)?.css ?? c;
  const [rec, setRec] = useState<string[]>([]);
  useEffect(() => setRec(recent()), []);
  const solid = (c: string) => (rememberColor(c), onChange(c));
  const base = css(g ? g.stops[0]?.c : value) ?? '#000000';
  return (
    <div className={st.panel}>
      {gradient && (
        <div className={st.row}>
          <button type="button" className={`${st.btn} ${mode === 'solid' ? st.on : ''}`} onClick={() => setMode('solid')}>
            Farbe
          </button>
          <button
            type="button"
            className={`${st.btn} ${mode === 'grad' ? st.on : ''}`}
            onClick={() => {
              setMode('grad');
              if (!g) onChange(formatGrad({ type: 'linear', angle: 90, stops: [{ c: value ?? 'paper', at: 0 }, { c: 'accent', at: 100 }] }));
            }}
          >
            Verlauf
          </button>
        </div>
      )}
      {mode === 'grad' && g ? (
        <GradientEditor value={g} scheme={scheme} onChange={(n) => onChange(formatGrad(n))} />
      ) : (
        <>
          {rec.length > 0 && (
            <>
              <div className={st.head}>Zuletzt benutzt</div>
              <div className={st.chips}>
                {rec.map((c) => (
                  <button key={c} type="button" data-close="" title={c} style={{ ['--c' as string]: c }} className={`${st.chk} ${value === c ? st.on : ''}`} onClick={() => solid(c)} />
                ))}
              </div>
            </>
          )}
          <ColorWheel value={/^#/.test(base) ? base : '#000000'} onChange={solid} onPreview={onChange} />
        </>
      )}
    </div>
  );
}
