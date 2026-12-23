'use client';
/**
 * Editoren der Pinnwand (WordArt, Formen, Formel) als Fenster über einem Collegare-Editor. Lädt client/public/pinnwand/
 * editor.html im iframe und spricht nur per postMessage mit ihm (die Pinnwand bleibt getrennt vom Kern).
 */
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { BASE_PATH } from '@/lib/api';
import st from './bentoImport.module.css';

export type PwKind = 'wordart' | 'shape' | 'formula';
export type PwResult = { svg?: string; data?: string; tex?: string };
const TITLE: Record<PwKind, string> = { wordart: 'WordArt', shape: 'Formen-Editor', formula: 'Formel' };

export function PwOverlay({ kind, data, text, onDone, onCancel }: { kind: PwKind; data: string; text?: string; onDone: (r: PwResult) => void; onCancel: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      if (ev.origin !== location.origin || ev.source !== frame.current?.contentWindow) return;
      const m = ev.data as { pinnwandEditor?: string } & PwResult;
      if (m?.pinnwandEditor === 'ready') frame.current?.contentWindow?.postMessage({ pinnwandEditor: 'init', kind, data, text: text ?? '', teacher: true }, location.origin);
      else if (m?.pinnwandEditor === 'done') done.current(m);
      else if (m?.pinnwandEditor === 'cancel') cancel.current();
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [kind, data, text]);
  return createPortal(
    <div className={st.back} onClick={(e) => e.target === e.currentTarget && onCancel()}>
      <div className={`panel ${st.pwBox} ${kind === 'formula' ? st.pwFormula : ''}`} role="dialog" aria-label={TITLE[kind]}>
        <iframe ref={frame} className={st.pwFrame} src={`${BASE_PATH}/pinnwand/editor.html`} title={TITLE[kind]} />
      </div>
    </div>,
    document.body,
  );
}
