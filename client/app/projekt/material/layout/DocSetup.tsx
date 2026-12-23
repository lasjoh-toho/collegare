'use client';
/**
 * Fenster „Dokument einrichten“ (Wunsch Jo, 23. Dezember 2026: „was passiert beim umschalten des formats? Dialog! Wo
 * sind die schönen Broschüren einstellungen?“). Art, Format, Ausrichtung, Seitenzahl, Doppelseiten, Ränder und Druck an
 * einer Stelle, mit Vorschau der Seite und der Druckbögen. Beim Formatwechsel wächst oder schrumpft der Inhalt mit,
 * wahlweise bleibt er an seiner Stelle.
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { SIZES, type PageSize } from '@/lib/blatt';
import { LY_KIND_LABEL, newLayout, sheets, sizeOfKey, uid, type LayoutDoc, type LyKind, type PrintOrder } from '@/lib/layout';
import st from './layout.module.css';

const KINDS: { k: LyKind; hint: string }[] = [
  { k: 'zine', hint: 'Acht kleine Seiten (A7) aus einem A4-Blatt: falten, einmal schneiden, fertig.' },
  { k: 'broschuere', hint: 'Heft mit Doppelseiten, Bögen in Heftreihenfolge, gefaltet und geheftet.' },
  { k: 'flyer', hint: 'Ein Blatt, gern in drei Spalten oder zum Falten.' },
  { k: 'poster', hint: 'Groß bis A0, im Copyshop oder in Kacheln auf A4/A3 zum Kleben.' },
];
const ORDERS: { k: PrintOrder; label: string; hint: string }[] = [
  { k: 'single', label: 'Einzelseiten', hint: 'jede Seite auf ein Blatt ihrer Größe' },
  { k: 'zine', label: 'Mini-Zine', hint: 'acht A7-Seiten auf A4 quer' },
  { k: 'booklet', label: 'Broschüre', hint: 'Bögen in Heftreihenfolge, beidseitig an der kurzen Kante' },
  { k: 'tiles', label: 'Kacheln', hint: 'Poster auf A4 oder A3 mit Klebestreifen' },
];

/** kleine Zeichnung je Art */
function KindIcon({ k }: { k: LyKind }) {
  const s = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinejoin: 'round' as const };
  if (k === 'zine')
    return (
      <svg viewBox="0 0 48 34" aria-hidden>
        <rect x="2" y="3" width="44" height="28" {...s} />
        {[13, 24, 35].map((x) => <line key={x} x1={x} y1="3" x2={x} y2="31" {...s} strokeDasharray="2 2" />)}
        <line x1="2" y1="17" x2="46" y2="17" {...s} strokeDasharray="2 2" />
        <line x1="13" y1="17" x2="35" y2="17" stroke="#e11d48" strokeWidth="1.6" />
      </svg>
    );
  if (k === 'broschuere')
    return (
      <svg viewBox="0 0 48 34" aria-hidden>
        <path d="M24 6 L5 3 L5 30 L24 33 Z M24 6 L43 3 L43 30 L24 33" {...s} />
        <path d="M9 9 h10 M9 13 h11 M9 17 h9 M28 9 h11 M28 13 h10" {...s} strokeWidth={1} />
      </svg>
    );
  if (k === 'flyer')
    return (
      <svg viewBox="0 0 48 34" aria-hidden>
        <rect x="6" y="2" width="36" height="30" {...s} />
        <path d="M18 2 V32 M30 2 V32" {...s} strokeDasharray="2 2" />
      </svg>
    );
  return (
    <svg viewBox="0 0 48 34" aria-hidden>
      <rect x="12" y="1" width="24" height="32" {...s} />
      <rect x="15" y="4" width="18" height="9" fill="currentColor" opacity={0.25} />
      <path d="M15 17 h18 M15 21 h14 M15 25 h16" {...s} strokeWidth={1} />
    </svg>
  );
}

export type SetupResult = { doc: LayoutDoc };

/** Neues Dokument aus dem alten mit geänderter Einrichtung; scale = Inhalt mitwachsen lassen */
export function applySetup(old: LayoutDoc, draft: LayoutDoc, scale: boolean, pages: number): LayoutDoc {
  const sx = draft.w / old.w, sy = draft.h / old.h;
  const k = Math.sqrt(sx * sy);
  const changed = Math.abs(sx - 1) > 0.001 || Math.abs(sy - 1) > 0.001;
  let list = draft.pages;
  if (scale && changed) {
    list = list.map((p) => ({
      ...p,
      frames: p.frames.map((f) => ({ ...f, x: r1(f.x * sx), y: r1(f.y * sy), w: r1(f.w * sx), h: r1(f.h * sy), sw: f.sw !== undefined && f.type === 'shape' ? Math.round(f.sw * k * 100) / 100 : f.sw })),
    }));
  }
  // Seitenzahl: leere Seiten anhängen; am Ende nur leere Seiten wegnehmen
  list = [...list];
  while (list.length < pages) list.push({ id: uid(), frames: [] });
  while (list.length > pages && list.length > 1 && list[list.length - 1].frames.length === 0) list.pop();
  const stories = scale && changed ? Object.fromEntries(Object.entries(draft.stories).map(([id, s]) => [id, { ...s, size: Math.max(4, Math.round(s.size * k * 2) / 2) }])) : draft.stories;
  const guides = scale && changed ? { v: draft.guides.v.map((x) => r1(x * sx)), h: draft.guides.h.map((y) => r1(y * sy)) } : draft.guides;
  return { ...draft, pages: list, stories, guides };
}
const r1 = (v: number) => Math.round(v * 10) / 10;

export function DocSetup({ d, onCancel, onApply }: { d: LayoutDoc; onCancel: () => void; onApply: (doc: LayoutDoc) => void }) {
  const [x, setX] = useState<LayoutDoc>(d);
  const [pages, setPages] = useState(d.pages.length);
  const [scale, setScale] = useState(true);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onCancel]);
  const land = x.w > x.h;
  const g = x.grid;
  const set = (p: Partial<LayoutDoc>) => setX((o) => ({ ...o, ...p }));
  const setGrid = (p: Partial<LayoutDoc['grid']>) => setX((o) => ({ ...o, grid: { ...o.grid, ...p } }));
  const pickKind = (k: LyKind) => {
    // Voreinstellungen der Art; Seiten und Inhalt bleiben
    const n = newLayout(k);
    setX((o) => ({ ...o, kind: k, size: n.size, w: n.w, h: n.h, facing: n.facing, grid: { ...n.grid, cols: o.grid.cols, rows: o.grid.rows }, print: n.print }));
    if (k === 'zine') setPages((p) => Math.max(8, Math.ceil(p / 8) * 8));
    if (k === 'broschuere') setPages((p) => Math.max(4, Math.ceil(p / 4) * 4));
  };
  const setSize = (k: PageSize) => set({ size: k, ...sizeOfKey(k, land) });
  const draft = useMemo(() => ({ ...x, pages: Array.from({ length: pages }, (_, i) => x.pages[i] ?? { id: 'n' + i, frames: [] }) }), [x, pages]);
  const sh = useMemo(() => sheets(draft), [draft]);
  const resized = Math.abs(x.w - d.w) > 0.05 || Math.abs(x.h - d.h) > 0.05;
  const warn = x.print.order === 'booklet' && pages % 4 ? `${4 - (pages % 4)} Seiten bleiben beim Drucken leer.` : x.print.order === 'zine' && pages % 8 ? `${8 - (pages % 8)} Seiten bleiben beim Drucken leer.` : x.print.order === 'zine' && (Math.abs(x.w - 74) > 2 || Math.abs(x.h - 105) > 2) ? 'Die Seiten werden beim Drucken auf A7 verkleinert.' : '';

  // Vorschau: eine Seite oder eine Doppelseite mit Satzspiegel
  const PV = 150;
  const k = PV / Math.max(x.w * (x.facing ? 2 : 1), x.h);
  const pageBox = (left: boolean, ox: number) => {
    const inner = x.facing ? (left ? g.outer : g.inner) : g.inner;
    const outer = x.facing ? (left ? g.inner : g.outer) : g.outer;
    const cw = (x.w - inner - outer - (g.cols - 1) * g.gutter) / g.cols;
    return (
      <g key={ox}>
        <rect x={ox} y={0} width={x.w * k} height={x.h * k} fill="#fff" stroke="#bbb" strokeWidth={0.8} />
        {Array.from({ length: g.cols }, (_, c) => (
          <rect key={c} x={ox + (inner + c * (cw + g.gutter)) * k} y={g.top * k} width={Math.max(0, cw * k)} height={Math.max(0, (x.h - g.top - g.bottom) * k)} fill="rgba(225,29,72,0.08)" stroke="rgba(225,29,72,0.45)" strokeWidth={0.6} />
        ))}
      </g>
    );
  };
  const sheet = sh[0];
  const SK = sheet ? 150 / Math.max(sheet.w, sheet.h) : 1;
  return createPortal(
    <div className={st.modalBack} onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className={`${st.modal} ${st.setupModal}`} role="dialog" aria-label="Dokument einrichten">
        <h2>Dokument einrichten</h2>
        <div className={st.setupCols}>
          <div className={st.setupMain}>
            <h3 className={st.tplHead}>Art</h3>
            <div className={st.kindGrid}>
              {KINDS.map((t) => (
                <button key={t.k} type="button" className={`${st.kindCard} ${x.kind === t.k ? st.kindOn : ''}`} onClick={() => pickKind(t.k)} title={t.hint}>
                  <KindIcon k={t.k} />
                  <b>{LY_KIND_LABEL[t.k]}</b>
                  <small>{t.hint}</small>
                </button>
              ))}
            </div>
            <h3 className={st.tplHead}>Format</h3>
            <div className={st.chipRow}>
              {(Object.keys(SIZES) as PageSize[]).map((s) => (
                <button key={s} type="button" className={x.size === s ? st.chipOn : ''} onClick={() => setSize(s)} title={`${SIZES[s][0]} × ${SIZES[s][1]} mm`}>
                  {s.toUpperCase()}
                </button>
              ))}
              <button type="button" className={x.size === 'custom' ? st.chipOn : ''} onClick={() => set({ size: 'custom' })}>
                eigenes
              </button>
            </div>
            <div className={st.setupRow}>
              <label>
                Breite <input type="number" min={20} max={3000} value={Math.round(x.w * 10) / 10} onChange={(e) => set({ size: 'custom', w: Math.max(20, +e.target.value || x.w) })} /> mm
              </label>
              <label>
                Höhe <input type="number" min={20} max={3000} value={Math.round(x.h * 10) / 10} onChange={(e) => set({ size: 'custom', h: Math.max(20, +e.target.value || x.h) })} /> mm
              </label>
              <span className={st.chipRow}>
                <button type="button" className={!land ? st.chipOn : ''} onClick={() => land && set({ w: x.h, h: x.w })}>
                  Hoch
                </button>
                <button type="button" className={land ? st.chipOn : ''} onClick={() => !land && set({ w: x.h, h: x.w })}>
                  Quer
                </button>
              </span>
            </div>
            <h3 className={st.tplHead}>Seiten und Ränder</h3>
            <div className={st.setupRow}>
              <label>
                Seiten <input type="number" min={1} max={200} step={x.print.order === 'booklet' ? 4 : x.print.order === 'zine' ? 8 : 1} value={pages} onChange={(e) => setPages(Math.max(1, Math.min(200, Math.round(+e.target.value || 1))))} />
              </label>
              <label className={st.setupCheck}>
                <input type="checkbox" checked={x.facing} onChange={(e) => set({ facing: e.target.checked })} /> Doppelseiten (innen und außen)
              </label>
            </div>
            <div className={st.setupRow}>
              {(
                [
                  ['top', 'oben'],
                  ['bottom', 'unten'],
                  ['inner', x.facing ? 'innen' : 'links'],
                  ['outer', x.facing ? 'außen' : 'rechts'],
                ] as const
              ).map(([key, label]) => (
                <label key={key}>
                  {label} <input type="number" min={0} max={200} value={g[key]} onChange={(e) => setGrid({ [key]: Math.max(0, +e.target.value || 0) })} /> mm
                </label>
              ))}
            </div>
            <h3 className={st.tplHead}>Druck</h3>
            <div className={st.chipRow}>
              {ORDERS.map((o) => (
                <button key={o.k} type="button" className={x.print.order === o.k ? st.chipOn : ''} onClick={() => set({ print: { ...x.print, order: o.k } })} title={o.hint}>
                  {o.label}
                </button>
              ))}
            </div>
            <div className={st.setupRow}>
              {(x.print.order === 'tiles' || x.print.order === 'booklet') && (
                <span className={st.chipRow}>
                  Papier
                  {(['a4', 'a3'] as const).map((p) => (
                    <button key={p} type="button" className={x.print.paper === p ? st.chipOn : ''} onClick={() => set({ print: { ...x.print, paper: p } })}>
                      {p.toUpperCase()}
                    </button>
                  ))}
                </span>
              )}
              {x.print.order === 'tiles' && (
                <label>
                  Klebestreifen <input type="number" min={0} max={40} value={x.print.overlap} onChange={(e) => set({ print: { ...x.print, overlap: Math.max(0, +e.target.value || 0) } })} /> mm
                </label>
              )}
              <label className={st.setupCheck}>
                <input type="checkbox" checked={x.print.marks} onChange={(e) => set({ print: { ...x.print, marks: e.target.checked } })} /> Schnittlinien
              </label>
            </div>
            {resized && (
              <>
                <h3 className={st.tplHead}>Inhalt beim neuen Format</h3>
                <div className={st.chipRow}>
                  <button type="button" className={scale ? st.chipOn : ''} onClick={() => setScale(true)} title="Rahmen, Schrift und Striche wachsen oder schrumpfen mit">
                    mitwachsen lassen
                  </button>
                  <button type="button" className={!scale ? st.chipOn : ''} onClick={() => setScale(false)} title="Alles bleibt in Millimetern an seiner Stelle">
                    an seiner Stelle lassen
                  </button>
                </div>
              </>
            )}
          </div>
          <aside className={st.setupPreview}>
            <h3 className={st.tplHead}>Seite</h3>
            <svg width={PV} height={x.h * k + 2} viewBox={`-1 -1 ${PV + 2} ${x.h * k + 2}`}>
              {x.facing ? [pageBox(true, 0), pageBox(false, x.w * k)] : pageBox(false, 0)}
            </svg>
            <small>
              {Math.round(x.w)} × {Math.round(x.h)} mm{x.facing ? ', Doppelseite' : ''}
            </small>
            {sheet && (
              <>
                <h3 className={st.tplHead}>Druckbogen{sh.length > 1 ? ` (1 von ${sh.length})` : ''}</h3>
                <svg width={sheet.w * SK} height={sheet.h * SK} viewBox={`0 0 ${sheet.w} ${sheet.h}`}>
                  <rect width={sheet.w} height={sheet.h} fill="#fff" stroke="#999" strokeWidth={sheet.w / 150} />
                  {sheet.cells.map((c, i) => (
                    <g key={i}>
                      <rect x={c.x} y={c.y} width={c.w} height={c.h} fill="rgba(11,107,96,0.08)" stroke="#0b6b60" strokeWidth={sheet.w / 200} />
                      <text x={c.x + c.w / 2} y={c.y + c.h / 2} fontSize={Math.min(c.w, c.h) / 3} textAnchor="middle" dominantBaseline="middle" fill="#0b6b60" transform={c.rot ? `rotate(180 ${c.x + c.w / 2} ${c.y + c.h / 2})` : undefined}>
                        {c.label ?? c.page + 1}
                      </text>
                    </g>
                  ))}
                  {sheet.cuts?.map((c, i) => <line key={i} x1={c.x1} y1={c.y1} x2={c.x2} y2={c.y2} stroke="#e11d48" strokeWidth={sheet.w / 150} />)}
                </svg>
                <small>
                  {sh.length} {sh.length === 1 ? 'Bogen' : 'Bögen'} {Math.round(sheet.w)} × {Math.round(sheet.h)} mm
                </small>
              </>
            )}
            {warn && <small className={st.setupWarn}>{warn}</small>}
          </aside>
        </div>
        <div className={st.modalFoot}>
          <button type="button" className="btn" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="button" className="btn primary" onClick={() => onApply(applySetup(d, x, scale, pages))}>
            Übernehmen
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
