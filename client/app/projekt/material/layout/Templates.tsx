'use client';
/** Fenster „Vorlagen“: Titelseiten, Inhaltsverzeichnis, Text- und Bildseiten, Poster; Vorschau im Format des Dokuments */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { LayoutDoc } from '@/lib/layout';
import { TEMPLATES, TPL_GROUPS, templateFrames, type Template } from '@/lib/layoutTemplates';
import { MiniPage } from './PageView';
import st from './layout.module.css';

export function TemplatePicker({ d, cur, onCancel, onPick }: { d: LayoutDoc; cur: number; onCancel: () => void; onPick: (t: Template, newPage: boolean) => void }) {
  const [newPage, setNewPage] = useState(d.pages[cur]?.frames.length > 0);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onCancel]);
  // Vorschau: jede Vorlage auf einer leeren Seite des Dokuments
  const previews = useMemo(
    () =>
      Object.fromEntries(
        TEMPLATES.map((t) => {
          const { frames, stories } = templateFrames(d, cur, t);
          const doc: LayoutDoc = { ...d, pages: [{ id: 'v', frames: frames.map((f) => (f.type === 'image' ? { ...f, src: undefined } : f)) }], stories: { ...d.stories, ...stories } };
          return [t.id, doc];
        }),
      ),
    [d, cur],
  );
  const W = d.w > d.h ? 150 : 104;
  return createPortal(
    <div className={st.modalBack} onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className={`${st.modal} ${st.tplModal}`} role="dialog" aria-label="Vorlagen">
        <h2>Vorlagen</h2>
        {TPL_GROUPS.map((g) => (
          <section key={g}>
            <h3 className={st.tplHead}>{g}</h3>
            <div className={st.tplGrid}>
              {TEMPLATES.filter((t) => t.group === g).map((t) => (
                <button key={t.id} type="button" className={st.tplItem} onClick={() => onPick(t, newPage)} title={`${t.name} einsetzen`}>
                  <MiniPage d={previews[t.id]} i={0} width={W} />
                  <span>{t.name}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
        <label className={st.modalRow}>
          <input type="checkbox" checked={newPage} onChange={(e) => setNewPage(e.target.checked)} />
          auf eine neue Seite nach Seite {cur + 1} setzen (sonst zusätzlich auf diese Seite)
        </label>
        <div className={st.modalFoot}>
          <button type="button" className="btn" onClick={onCancel}>
            Abbrechen
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
