'use client';
/**
 * Navigator für Poster (Wunsch Jo, 22. Dezember 2026): Übersicht der Seite mit dem sichtbaren Ausschnitt als rotem
 * Feld; Ziehen oder Klicken verschiebt den Ausschnitt, darunter Zoom.
 */
import { useEffect, useState } from 'react';
import type { LayoutDoc } from '@/lib/layout';
import type { FlowOut } from '@/lib/layoutFlow';
import { MiniPage } from './PageView';
import st from './layout.module.css';

export function Navigator({ d, canvas, pageEls, cur, zoom, setZoom, fit, onClose, docked }: { d: LayoutDoc; flow: FlowOut | null; canvas: React.RefObject<HTMLDivElement | null>; pageEls: React.RefObject<Map<number, HTMLDivElement>>; cur: number; zoom: number; setZoom: (z: number) => void; fit: () => void; onClose: () => void; /** in der linken Leiste statt schwebend (Wunsch Jo) */ docked?: boolean }) {
  const [, tick] = useState(0);
  const [page, setPage] = useState(cur);
  useEffect(() => setPage(cur), [cur]);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const on = () => {
      // Seite, deren Mitte dem Mittelpunkt der Ansicht am nächsten ist
      const cr = c.getBoundingClientRect();
      const cy = cr.top + cr.height / 2, cx = cr.left + cr.width / 2;
      let best = page, bd = Infinity;
      pageEls.current?.forEach((el, i) => {
        const r = el.getBoundingClientRect();
        const dd = Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy);
        if (dd < bd) (bd = dd), (best = i);
      });
      setPage(best);
      tick((t) => t + 1);
    };
    c.addEventListener('scroll', on, { passive: true });
    addEventListener('resize', on);
    const t = setTimeout(on, 50);
    return () => {
      c.removeEventListener('scroll', on);
      removeEventListener('resize', on);
      clearTimeout(t);
    };
  }, [canvas, pageEls, page, zoom]);
  const W = docked ? 190 : 204;
  const H = (W * d.h) / d.w;
  const el = pageEls.current?.get(page);
  const c = canvas.current;
  let view = { x: 0, y: 0, w: W, h: H };
  if (el && c) {
    const r = el.getBoundingClientRect();
    const cr = c.getBoundingClientRect();
    const k = W / r.width;
    const x0 = Math.max(cr.left, r.left), x1 = Math.min(cr.right, r.right);
    const y0 = Math.max(cr.top, r.top), y1 = Math.min(cr.bottom, r.bottom);
    view = { x: (x0 - r.left) * k, y: (y0 - r.top) * k, w: Math.max(0, x1 - x0) * k, h: Math.max(0, y1 - y0) * k };
  }
  /** Mittelpunkt der Ansicht auf (mx, my) in Navigator-Pixeln setzen */
  function centerAt(mx: number, my: number) {
    const el2 = pageEls.current?.get(page);
    const cv = canvas.current;
    if (!el2 || !cv) return;
    const r = el2.getBoundingClientRect();
    const cr = cv.getBoundingClientRect();
    const k = r.width / W;
    const tx = r.left + mx * k, ty = r.top + my * k;
    cv.scrollLeft += tx - (cr.left + cr.width / 2);
    cv.scrollTop += ty - (cr.top + cr.height / 2);
  }
  function down(e: React.PointerEvent) {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const at = (ev: { clientX: number; clientY: number }) => centerAt(ev.clientX - box.left, ev.clientY - box.top);
    at(e);
    const mv = (ev: PointerEvent) => at(ev);
    const up = () => (removeEventListener('pointermove', mv), removeEventListener('pointerup', up));
    addEventListener('pointermove', mv);
    addEventListener('pointerup', up);
  }
  const pct = Math.round(zoom * 100);
  return (
    <div className={docked ? st.navDocked : st.nav} aria-label="Navigator">
      <div className={st.navHead}>
        Navigator <span className="muted" style={{ fontWeight: 400 }}>Seite {page + 1}</span>
        <span className="grow" style={{ flex: 1 }} />
        {!docked && <button onClick={onClose} aria-label="Navigator schließen" title="Navigator schließen (Ansicht → Navigator)">
          ×
        </button>}
      </div>
      <div className={st.navMap} onPointerDown={down}>
        <MiniPage d={d} i={Math.min(page, d.pages.length - 1)} width={W} />
        <div className={st.navView} style={{ left: view.x, top: view.y, width: view.w, height: view.h }} />
      </div>
      <div className={st.navZoom}>
        <button className="btn" style={{ height: 22, padding: '0 6px' }} onClick={() => setZoom(zoom / 1.25)} aria-label="Verkleinern">
          −
        </button>
        <input type="range" min={-3.2} max={1.6} step={0.01} value={Math.log(zoom)} onChange={(e) => setZoom(Math.exp(+e.target.value))} aria-label="Zoom" />
        <button className="btn" style={{ height: 22, padding: '0 6px' }} onClick={() => setZoom(zoom * 1.25)} aria-label="Vergrößern">
          +
        </button>
        <span style={{ minWidth: 34, textAlign: 'right', whiteSpace: 'nowrap' }}>{pct} %</span>
        <button className="btn" style={{ height: 22, padding: '0 6px' }} onClick={fit} title="Ganze Seite">
          ⤢
        </button>
      </div>
      <div className="muted" style={{ fontSize: 10.5, marginTop: 4 }}>
        1 : {Math.max(1, Math.round(1 / zoom))} · {Math.round(d.w)} × {Math.round(d.h)} mm
      </div>
    </div>
  );
}
