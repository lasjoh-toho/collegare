'use client';
/**
 * Seitenleiste Bildbearbeitung (Wunsch Jo, 23. Dezember 2026: „für vektorisieren (und filtern?) eine eigene
 * Seitenleiste … helligkeitsverläufe und abwedeln, um die im Bild erkannten Formen zu verbessern“).
 * Von oben nach unten: Vorschau (darauf wird abgewedelt und nachbelichtet), Tonwerte, Helligkeitsverlauf,
 * Abwedeln/Nachbelichten, Schärfe, Filter mit seinen Reglern, Vektorisieren mit „In Formen umwandeln“.
 * Gerechnet wird wie bisher im Browser (lib/layoutFx.ts); im Dokument stehen nur Original und Einstellungen.
 */
import { useEffect, useRef, useState } from 'react';
import type { Frame, ImgFx } from '@/lib/layout';
import { FX_GROUPS, FX_LABEL, applyFx, fxActive, fxGroupOf } from '@/lib/layoutFx';
import { Lupe } from './Lupe';
import { Slider } from './Brushes';
import st from './layout.module.css';

type Brush = 'dodge' | 'burn' | null;
const pct = (v: number) => `${Math.round(v)} %`;
const sg = (v: number) => (v > 0 ? `+${Math.round(v)}` : String(Math.round(v)));

function Sec({ title, open, toggle, reset, children }: { title: string; open: boolean; toggle: () => void; reset?: () => void; children: React.ReactNode }) {
  return (
    <div className={st.fxSec}>
      <div className={st.fxSecHead}>
        <button type="button" onClick={toggle} aria-expanded={open}>
          <span>{open ? '▾' : '▸'}</span> {title}
        </button>
        {reset && (
          <button type="button" className={st.fxReset} onClick={reset} title="Zurücksetzen">
            ↺
          </button>
        )}
      </div>
      {open && <div className={st.brushSet}>{children}</div>}
    </div>
  );
}

export function ImageFxPanel({ f, set, onVectorize, onClose }: { f: Frame; set: (p: Partial<ImgFx>) => void; onVectorize: (keep: boolean) => Promise<string | null>; onClose: () => void }) {
  const fx: ImgFx = f.fx ?? { mode: 'none' };
  const src = f.src!;
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [before, setBefore] = useState(false);
  const [brush, setBrush] = useState<Brush>(null);
  const [size, setSize] = useState(8);
  const [force, setForce] = useState(30);
  const [keep, setKeep] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [lupe, setLupe] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({ ton: true, verlauf: false, wedeln: false, schaerfe: false, filter: true, vektor: true });
  const tog = (k: string) => () => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const box = useRef<HTMLDivElement>(null);
  const ov = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<number[] | null>(null);
  const lens = useRef<number[]>([]);

  useEffect(() => {
    if (!fxActive(fx)) return setUrl(null);
    let off = false;
    setBusy(true);
    const t = setTimeout(() => {
      applyFx(src, fx).then(
        (u) => !off && (setUrl(u), setBusy(false)),
        () => !off && (setUrl(null), setBusy(false)),
      );
    }, 120);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [src, fx]);
  useEffect(() => {
    setMsg(null);
    lens.current = [];
  }, [f.id]);

  const m = fx.mode;
  const mono = (fx.levels ?? 2) === 2;
  const dabs = fx.dabs ?? [];

  // Abwedeln/Nachbelichten auf der Vorschau malen
  const pos = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { u: (e.clientX - r.left) / r.width, v: (e.clientY - r.top) / r.height, r };
  };
  const dot = (u: number, v: number) => {
    const c = ov.current, b = box.current;
    if (!c || !b) return;
    const w = b.clientWidth, h = b.clientHeight;
    if (c.width !== w || c.height !== h) (c.width = w), (c.height = h);
    const g = c.getContext('2d')!;
    const rr = ((size / 100) * Math.max(w, h)) / 1;
    const gr = g.createRadialGradient(u * w, v * h, 0, u * w, v * h, rr);
    gr.addColorStop(0, brush === 'dodge' ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.25)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(u * w - rr, v * h - rr, 2 * rr, 2 * rr);
  };
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const down = (e: React.PointerEvent) => {
    if (!brush) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    const { u, v } = pos(e);
    stroke.current = [r3(u), r3(v), r3(size / 100), r3(((brush === 'dodge' ? 1 : -1) * force) / 100)];
    dot(u, v);
  };
  const move = (e: React.PointerEvent) => {
    const s = stroke.current;
    if (!brush || !s) return;
    const { u, v, r } = pos(e);
    const lu = s[s.length - 4], lv = s[s.length - 3];
    // Abstand der Tupfer: ein Drittel des Durchmessers
    const step = ((size / 100) * Math.max(r.width, r.height)) / 3;
    if (Math.hypot((u - lu) * r.width, (v - lv) * r.height) < step) return;
    s.push(r3(u), r3(v), r3(size / 100), s[3]);
    dot(u, v);
  };
  const up = () => {
    const s = stroke.current;
    stroke.current = null;
    if (!s) return;
    // je Tupfer weniger Wirkung, damit ein Strich nicht zu stark wird
    const k = s.length / 4 > 1 ? 0.45 : 1;
    for (let i = 3; i < s.length; i += 4) s[i] = r3(s[i] * k);
    lens.current.push(s.length);
    set({ dabs: [...dabs, ...s] });
    const c = ov.current;
    setTimeout(() => c?.getContext('2d')?.clearRect(0, 0, c.width, c.height), 400);
  };

  async function vectorize() {
    setBusy(true);
    setMsg(null);
    try {
      setMsg(await onVectorize(keep));
    } finally {
      setBusy(false);
    }
  }

  const pick = (k: ImgFx['mode']) => set({ mode: k, ink: fx.ink ?? (k === 'gray' ? undefined : '#111111') });
  return (
    <div className={st.brushes}>
      {lupe && <Lupe fid={f.id} src={url ?? src} onClose={() => setLupe(false)} />}
      <div className={st.layersHead}>
        <b>Bildbearbeitung</b>
        <span style={{ flex: 1 }} />
        <button type="button" className={`${st.fxLupeBtn} ${lupe ? st.fxOn : ''}`} onClick={() => setLupe((x) => !x)} title="Lupe: erst mit der Zielmarke die Stelle im Bild auf der Seite wählen, dann zeigt ein Fenster sie vergrößert">
          🔍 Lupe
        </button>
        <button type="button" className={st.fxReset} onClick={onClose} title="Leiste schließen">
          ×
        </button>
      </div>
      <div
        ref={box}
        className={`${st.fxPrev} ${brush ? st.fxPaint : ''}`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        title={brush ? 'Auf dem Bild malen' : undefined}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={before || !url ? src : url} alt="" draggable={false} />
        <canvas ref={ov} />
        {busy && <span className={st.fxBusy}>rechnet …</span>}
      </div>
      <div className={st.brushBtns}>
        <button type="button" onPointerDown={() => setBefore(true)} onPointerUp={() => setBefore(false)} onPointerLeave={() => setBefore(false)} title="Gedrückt halten: Original zeigen">
          Vorher
        </button>
        <button type="button" disabled={!fxActive(fx)} onClick={() => set({ mode: 'none', grad: undefined, flat: undefined, ramp: undefined, rampA: undefined, dabs: undefined, blur: undefined, sharp: undefined, bright: undefined, contrast: undefined, invert: undefined })}>
          Alles zurück
        </button>
      </div>

      <Sec title="Tonwerte" open={open.ton} toggle={tog('ton')} reset={fx.bright || fx.contrast || fx.grad ? () => set({ bright: undefined, contrast: undefined, grad: undefined }) : undefined}>
        <Slider label="Helligkeit" value={fx.bright ?? 0} min={-80} max={150} step={5} onChange={(v) => set({ bright: v || undefined })} fmt={sg} />
        <Slider label="Kontrast" value={fx.contrast ?? 0} min={-80} max={200} step={5} onChange={(v) => set({ contrast: v || undefined })} fmt={sg} />
        <Slider label="Gradation" value={fx.grad ?? 0} min={-100} max={100} step={5} onChange={(v) => set({ grad: v || undefined })} fmt={sg} />
      </Sec>

      <Sec title="Helligkeitsverlauf" open={open.verlauf} toggle={tog('verlauf')} reset={fx.flat || fx.ramp ? () => set({ flat: undefined, ramp: undefined, rampA: undefined }) : undefined}>
        <Slider label="Schatten weg" value={fx.flat ?? 0} min={0} max={100} step={5} onChange={(v) => set({ flat: v || undefined })} fmt={pct} />
        <Slider label="Verlauf" value={fx.ramp ?? 0} min={-100} max={100} step={5} onChange={(v) => set({ ramp: v || undefined })} fmt={sg} />
        {!!fx.ramp && <Slider label="Richtung" value={fx.rampA ?? 0} min={0} max={345} step={15} onChange={(v) => set({ rampA: v || undefined })} fmt={(v) => `${v}°`} />}
      </Sec>

      <Sec title="Abwedeln und Nachbelichten" open={open.wedeln} toggle={tog('wedeln')} reset={dabs.length ? () => set({ dabs: undefined }) : undefined}>
        <div className={st.brushBtns}>
          <button type="button" className={brush === 'dodge' ? st.fxOn : ''} onClick={() => setBrush(brush === 'dodge' ? null : 'dodge')} title="Mit dem Pinsel auf der Vorschau aufhellen">
            Abwedeln
          </button>
          <button type="button" className={brush === 'burn' ? st.fxOn : ''} onClick={() => setBrush(brush === 'burn' ? null : 'burn')} title="Mit dem Pinsel auf der Vorschau abdunkeln">
            Nachbelichten
          </button>
        </div>
        <Slider label="Pinsel" value={size} min={2} max={40} step={1} onChange={setSize} fmt={pct} />
        <Slider label="Stärke" value={force} min={5} max={100} step={5} onChange={setForce} fmt={pct} />
        <div className={st.brushBtns}>
          <button
            type="button"
            disabled={!dabs.length || !lens.current.length}
            onClick={() => {
              const n = lens.current.pop() ?? 0;
              const rest = dabs.slice(0, Math.max(0, dabs.length - n));
              set({ dabs: rest.length ? rest : undefined });
            }}
            title="Letzten Strich zurücknehmen"
          >
            Letzten Strich weg
          </button>
        </div>
      </Sec>

      <Sec title="Schärfe" open={open.schaerfe} toggle={tog('schaerfe')} reset={fx.blur || fx.sharp ? () => set({ blur: undefined, sharp: undefined }) : undefined}>
        <Slider label="Weichzeichnen" value={fx.blur ?? 0} min={0} max={20} step={0.5} onChange={(v) => set({ blur: v || undefined })} />
        <Slider label="Schärfen" value={fx.sharp ?? 0} min={0} max={200} step={10} onChange={(v) => set({ sharp: v || undefined })} fmt={pct} />
      </Sec>

      <Sec title="Filter" open={open.filter} toggle={tog('filter')} reset={m !== 'none' && m !== 'trace' ? () => set({ mode: 'none' }) : undefined}>
        {/* erst die Art, dann die Spielart, dann Details und Rastergröße (Jo, 26. Dezember 2026) */}
        <div className={st.fxGroups}>
          <button type="button" className={m === 'none' ? st.fxOn : ''} onClick={() => set({ mode: 'none' })}>
            Ohne
          </button>
          {FX_GROUPS.map((g) => (
            <button key={g.label} type="button" className={fxGroupOf(m) === g ? st.fxOn : ''} onClick={() => fxGroupOf(m) !== g && pick(g.modes[0][0])}>
              {g.label}
            </button>
          ))}
        </div>
        {fxGroupOf(m) && fxGroupOf(m)!.modes.length > 1 && (
          <div className={st.fxModes}>
            {fxGroupOf(m)!.modes.map(([k, l]) => (
              <button key={k} type="button" className={m === k ? st.fxOn : ''} title={FX_LABEL[k][1]} onClick={() => pick(k)}>
                {l}
              </button>
            ))}
          </div>
        )}
        {m !== 'none' && <p className={st.fxHint}>{FX_LABEL[m][1]}</p>}
        {m === 'poster' && <Slider label="Stufen" value={fx.levels ?? 4} min={2} max={12} step={1} onChange={(v) => set({ levels: v })} />}
        {(m === 'threshold' || m === 'fs' || m === 'atkinson' || m === 'bayer' || m === 'xerox' || (m === 'trace' && mono)) && <Slider label={m === 'bayer' ? 'Helligkeit' : 'Schwelle'} value={fx.thresh ?? (m === 'xerox' ? 120 : 128)} min={1} max={254} step={1} onChange={(v) => set({ thresh: v })} />}
        {(m === 'fs' || m === 'atkinson') && <Slider label="Rastergröße" value={fx.cell ?? 1} min={1} max={12} step={1} onChange={(v) => set({ cell: v === 1 ? undefined : v })} fmt={(v) => (v === 1 ? 'fein' : `${v} px`)} />}
        {m === 'bayer' && <Slider label="Rastergröße" value={fx.cell ?? 2} min={1} max={24} step={1} onChange={(v) => set({ cell: v })} fmt={(v) => `${v} px`} />}
        {(m === 'halftone' || m === 'lines') && <Slider label="Rastergröße" value={fx.cell ?? 10} min={3} max={80} step={1} onChange={(v) => set({ cell: v })} fmt={(v) => `${v} px`} />}
        {(m === 'halftone' || m === 'lines') && <Slider label="Winkel" value={fx.angle ?? 45} min={0} max={180} step={5} onChange={(v) => set({ angle: v })} fmt={(v) => `${v}°`} />}
        {m === 'xerox' && <Slider label="Körnung" value={fx.noise ?? 35} min={0} max={100} step={5} onChange={(v) => set({ noise: v })} fmt={pct} />}
        <label className={st.brushCheck}>
          <input type="checkbox" checked={!!fx.invert} onChange={(e) => set({ invert: e.target.checked || undefined })} /> Invertieren
        </label>
        {m === 'poster' && (
          <label className={st.brushCheck}>
            <input type="checkbox" checked={!!fx.color} onChange={(e) => set({ color: e.target.checked || undefined })} /> Farbig (je Farbkanal)
          </label>
        )}
      </Sec>

      <Sec title="Vektorisieren" open={open.vektor} toggle={tog('vektor')}>
        {m !== 'trace' ? (
          <div className={st.brushBtns}>
            <button type="button" onClick={() => set({ mode: 'trace', ink: fx.ink ?? '#111111' })}>
              Vektorisieren einschalten
            </button>
          </div>
        ) : (
          <>
            <Slider label="Farben" value={fx.levels ?? 2} min={2} max={16} step={1} onChange={(v) => set({ levels: v })} fmt={(v) => (v === 2 ? '1 + Papier' : String(v))} />
            <Slider label="Glätten" value={fx.smooth ?? 1} min={0} max={4} step={1} onChange={(v) => set({ smooth: v === 1 ? undefined : v })} fmt={(v) => ['fein', 'normal', 'weich', 'sehr weich', 'rund'][v]} />
            <Slider label="Kleinste Fläche" value={fx.omit ?? 8} min={0} max={200} step={2} onChange={(v) => set({ omit: v === 8 ? undefined : v })} fmt={(v) => `${v} px`} />
            <Slider label="Entrauschen" value={fx.tblur ?? (mono ? 0 : 2)} min={0} max={5} step={1} onChange={(v) => set({ tblur: v })} />
            <label className={st.brushCheck}>
              <input type="checkbox" checked={!!fx.corners} onChange={(e) => set({ corners: e.target.checked || undefined })} /> Ecken betonen
            </label>
            <label className={st.brushCheck}>
              <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Bild behalten (ausgeblendet)
            </label>
            <div className={st.brushBtns}>
              <button type="button" disabled={busy} onClick={vectorize} title="Jede Fläche wird eine eigene Form mit Bézier-Punkten auf einer neuen Ebene">
                In Formen umwandeln
              </button>
            </div>
          </>
        )}
        {msg && <p className={st.fxMsg}>{msg}</p>}
      </Sec>
    </div>
  );
}
