'use client';
/**
 * Lupe für die Bildbearbeitung (Wunsch Jo, 26. Dezember 2026): Nach dem Klick auf „Lupe“ liegt über dem Bild auf der
 * Seite eine Zielfläche; ein Klick setzt die Zielmarke, dann öffnet sich ein verschiebbares Fenster, das die Stelle mit
 * dem gefilterten Bild vergrößert zeigt (1:1 bis 8 Bildpunkte je Punkt, ohne Glätten). Die Marke lässt sich auf der
 * Seite weiterziehen; das Fenster folgt.
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import st from './layout.module.css';

type R = { left: number; top: number; width: number; height: number };
const rectOf = (fid: string): R | null => {
  const el = document.querySelector(`.ly-page .ly-frame[data-fid="${CSS.escape(fid)}"] .ly-img img`) as HTMLElement | null;
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};

export function Lupe({ fid, src, onClose }: { fid: string; src: string; onClose: () => void }) {
  const [rect, setRect] = useState<R | null>(null);
  const [at, setAt] = useState<{ u: number; v: number } | null>(null);
  const [zoom, setZoom] = useState(4);
  const [nat, setNat] = useState<[number, number] | null>(null);
  const [win, setWin] = useState({ x: Math.max(16, innerWidth - 640), y: 120 });

  // Lage des Bilds auf dem Bildschirm verfolgen (Scrollen, Zoomen, Verschieben)
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const r = rectOf(fid);
      setRect((o) => (!r ? null : o && o.left === r.left && o.top === r.top && o.width === r.width && o.height === r.height ? o : r));
      raf = requestAnimationFrame(tick);
    };
    tick();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', esc);
    return () => (cancelAnimationFrame(raf), removeEventListener('keydown', esc));
  }, [fid, onClose]);
  useEffect(() => {
    const im = new Image();
    im.onload = () => setNat([im.naturalWidth, im.naturalHeight]);
    im.src = src;
  }, [src]);

  const toUV = (e: { clientX: number; clientY: number }) => (rect ? { u: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)), v: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)) } : null);
  const dragMark = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const mv = (ev: PointerEvent) => setAt(toUV(ev));
    const up = () => (removeEventListener('pointermove', mv), removeEventListener('pointerup', up));
    addEventListener('pointermove', mv);
    addEventListener('pointerup', up);
  };
  const dragWin = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const x0 = e.clientX - win.x, y0 = e.clientY - win.y;
    const mv = (ev: PointerEvent) => setWin({ x: ev.clientX - x0, y: ev.clientY - y0 });
    const up = () => (removeEventListener('pointermove', mv), removeEventListener('pointerup', up));
    addEventListener('pointermove', mv);
    addEventListener('pointerup', up);
  };

  const VW = 320, VH = 240;
  return createPortal(
    <>
      {!at && rect && (
        <>
          <div
            className={st.lupeAim}
            style={rect}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setAt(toUV(e));
            }}
          />
          <div className={st.lupeHint} style={{ left: rect.left, top: Math.max(4, rect.top - 28) }}>
            Zielmarke setzen: auf die Stelle im Bild klicken
          </div>
        </>
      )}
      {at && rect && <div className={st.lupeMark} style={{ left: rect.left + at.u * rect.width, top: rect.top + at.v * rect.height }} onPointerDown={dragMark} title="Ziehen: andere Stelle" />}
      {at && (
        <div className={st.lupeWin} style={{ left: win.x, top: win.y }}>
          <div className={st.lupeHead} onPointerDown={dragWin}>
            <b>Lupe</b>
            <span style={{ flex: 1 }} />
            {[1, 2, 4, 8].map((z) => (
              <button key={z} type="button" className={zoom === z ? st.fxOn : ''} onClick={() => setZoom(z)} title={z === 1 ? 'ein Bildpunkt je Punkt' : `${z} Punkte je Bildpunkt`}>
                {z === 1 ? '1:1' : `${z}×`}
              </button>
            ))}
            <button type="button" onClick={() => setAt(null)} title="Zielmarke neu setzen">
              ⌖
            </button>
            <button type="button" onClick={onClose} title="Lupe schließen">
              ×
            </button>
          </div>
          <div className={st.lupeView}>
            {nat && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={src} alt="" draggable={false} style={{ width: nat[0] * zoom, height: nat[1] * zoom, left: VW / 2 - at.u * nat[0] * zoom, top: VH / 2 - at.v * nat[1] * zoom }} />
            )}
          </div>
        </div>
      )}
    </>,
    document.body,
  );
}
