'use client';
/**
 * Rückfrage bei doppelten Ideen (Wunsch Jo, 7. Dezember 2026): „Die Idee gibt es schon. Willst du sie ein zweites Mal
 * anlegen?“ Erscheint nur auf dem Bildschirm der Person, die gerade schreibt.
 */
import { useCallback, useRef, useState } from 'react';
import type { MapCard } from '@/lib/types';
import s from './dupask.module.css';

export type DupAnswer = 'yes' | 'no';

export function useDupAsk(): [React.ReactNode, (title: string, existing: MapCard) => Promise<DupAnswer>] {
  const [q, setQ] = useState<{ title: string; existing: MapCard } | null>(null);
  const done = useRef<((a: DupAnswer) => void) | null>(null);
  // Die Eingabetaste, mit der die Idee bestätigt wurde, darf den Knopf mit dem Fokus nicht gleich mit auslösen
  const opened = useRef(0);
  const ask = useCallback(
    (title: string, existing: MapCard) =>
      new Promise<DupAnswer>((res) => {
        done.current = res;
        opened.current = Date.now();
        setQ({ title, existing });
      }),
    [],
  );
  const answer = (a: DupAnswer, key = false) => {
    if (key && Date.now() - opened.current < 400) return;
    setQ(null);
    done.current?.(a);
    done.current = null;
  };
  const el = q && (
    <div className={s.back} onPointerDown={(e) => e.stopPropagation()} data-ui>
      <div className={`panel ${s.box}`} role="alertdialog" aria-labelledby="cg-dup-t" onKeyDown={(e) => (e.stopPropagation(), e.key === 'Escape' && answer('no'))}>
        <h3 id="cg-dup-t" className={s.title}>
          Diese Idee gibt es schon
        </h3>
        <p className={s.text}>
          In der Mindmap steht bereits <strong>„{q.existing.title}“</strong>. Willst du <strong>„{q.title}“</strong> ein zweites Mal anlegen?
        </p>
        <div className={s.btns}>
          <button className="btn" onClick={(e) => answer('yes', e.detail === 0)}>
            Ja, trotzdem anlegen
          </button>
          <button className="btn primary" autoFocus onClick={(e) => answer('no', e.detail === 0)} title="Nicht anlegen und die vorhandene Idee zeigen">
            Nein, zur vorhandenen Idee
          </button>
        </div>
      </div>
    </div>
  );
  return [el, ask];
}
