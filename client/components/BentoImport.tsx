'use client';
/** Fenster „Folien übernehmen“: Präsentation wählen, Folien anklicken, einsetzen (Layout-Editor und Arbeitsblatt) */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { bentoDeck, bentoDecks, slideSvg, slideTitle, type BentoDeck, type BentoDeckRef } from '@/lib/bentoImport';
import st from './bentoImport.module.css';

export function BentoImport({ projectId, newPageLabel, onCancel, onPick }: { projectId: number; /** Text der Wahl „jede Folie auf eine neue Seite“ (leer = keine Wahl) */ newPageLabel?: string; onCancel: () => void; onPick: (deck: BentoDeck, slides: number[], newPages: boolean) => Promise<void> | void }) {
  const [decks, setDecks] = useState<BentoDeckRef[] | null>(null);
  const [docId, setDocId] = useState<number | null>(null);
  const [deck, setDeck] = useState<BentoDeck | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [newPages, setNewPages] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    bentoDecks(projectId).then(
      (l) => (setDecks(l), setDocId(l[0]?.docId ?? null)),
      (e) => setErr(e instanceof Error ? e.message : String(e)),
    );
  }, [projectId]);
  useEffect(() => {
    if (docId === null) return;
    setDeck(null);
    setPicked([]);
    bentoDeck(docId).then(setDeck, (e) => setErr(e instanceof Error ? e.message : String(e)));
  }, [docId]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onCancel();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [busy, onCancel]);
  const thumbs = useMemo(() => (deck ? deck.slides.map((s) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(slideSvg(deck, s))) : []), [deck]);
  const toggle = (i: number) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i].sort((a, b) => a - b)));
  return createPortal(
    <div className={st.back} onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel()}>
      <div className={st.box} role="dialog" aria-label="Folien übernehmen">
        <h2>Folien übernehmen</h2>
        {decks && decks.length > 1 && (
          <label className={st.row}>
            Präsentation
            <select value={docId ?? ''} onChange={(e) => setDocId(Number(e.target.value))} disabled={busy}>
              {decks.map((d) => (
                <option key={d.docId} value={d.docId}>
                  {d.title} ({d.owner})
                </option>
              ))}
            </select>
          </label>
        )}
        {decks && !decks.length && <p className="muted">In diesem Projekt gibt es noch keine Präsentation.</p>}
        {err && <p className={st.err}>{err}</p>}
        {docId !== null && !deck && !err && <p className="muted">Lädt …</p>}
        {deck && !deck.slides.length && <p className="muted">Diese Präsentation hat noch keine Folien.</p>}
        {deck && deck.slides.length > 0 && (
          <>
            <div className={st.row}>
              <span className="muted">{picked.length ? `${picked.length} von ${deck.slides.length} gewählt` : 'Folien anklicken'}</span>
              <span style={{ flex: 1 }} />
              <button type="button" className="btn" onClick={() => setPicked(picked.length === deck.slides.length ? [] : deck.slides.map((_, i) => i))}>
                {picked.length === deck.slides.length ? 'Keine' : 'Alle'}
              </button>
            </div>
            <div className={st.grid}>
              {deck.slides.map((s, i) => (
                <button key={s.id ?? i} type="button" className={`${st.item} ${picked.includes(i) ? st.on : ''}`} onClick={() => toggle(i)} aria-pressed={picked.includes(i)} title={slideTitle(s, i)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={thumbs[i]} alt="" style={{ aspectRatio: `${deck.size.width} / ${deck.size.height}` }} />
                  <span>
                    {picked.includes(i) && <b>{picked.indexOf(i) + 1}</b>} {slideTitle(s, i)}
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
        <div className={st.foot}>
          {newPageLabel && (
            <label className={st.check}>
              <input type="checkbox" checked={newPages} onChange={(e) => setNewPages(e.target.checked)} /> {newPageLabel}
            </label>
          )}
          <span style={{ flex: 1 }} />
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>
            Abbrechen
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!deck || !picked.length || busy}
            onClick={async () => {
              if (!deck) return;
              setBusy(true);
              try {
                await onPick(deck, picked, newPages);
              } catch (e) {
                setErr(e instanceof Error ? e.message : String(e));
                setBusy(false);
              }
            }}
          >
            {busy ? 'Setzt ein …' : 'Einsetzen'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
