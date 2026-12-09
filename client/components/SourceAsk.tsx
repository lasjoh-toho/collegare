'use client';
/**
 * Frage nach der Quelle beim Einsetzen von Text von außen (lib/sourcePaste.ts, Wunsch Jo 9. Dezember 2026). Ohne
 * Angabe kommt der Text nicht hinein; die Quelle wandert danach beim Weiterkopieren in Collegare mit.
 */
import { useState } from 'react';
import type { ClipSource } from '@/lib/clip';
import { CITE_RULE, PASTE_ANSWERS } from '@/lib/pasteRules';
import type { SourceRequest } from '@/lib/sourcePaste';
import e from './cardeditor.module.css';

export function SourceAsk({ req, onDone }: { req: SourceRequest; onDone: (s: ClipSource | null) => void }) {
  const [answer, setAnswer] = useState<ClipSource['answer']>('quote');
  const [note, setNote] = useState('');
  const ok = note.trim().length >= 2;
  const preview = req.text.trim().replace(/\s+/g, ' ');
  const chars = [...req.text].length;
  return (
    <div className="modal-bg" style={{ zIndex: 70 }} data-paste-free onPointerDown={(ev) => ev.target === ev.currentTarget && onDone(null)}>
      <form
        className="modal"
        role="dialog"
        aria-label="Quelle angeben"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (ok) onDone({ answer, note: note.trim().slice(0, 1000) });
        }}
        onKeyDown={(ev) => {
          if (ev.key !== 'Escape') return;
          // Esc schließt nur die Frage, nicht den Editor darunter
          ev.stopPropagation();
          ev.nativeEvent.stopImmediatePropagation();
          onDone(null);
        }}
      >
        <h2>Quelle angeben</h2>
        <p style={{ margin: 0 }}>{CITE_RULE} Text von außen lässt sich deshalb nur mit Quellenangabe einfügen.</p>
        <blockquote className="muted" style={{ margin: 0, padding: '6px 10px', borderLeft: '3px solid var(--line)', fontSize: 13, maxHeight: 96, overflow: 'auto' }}>
          {preview.length > 400 ? preview.slice(0, 400) + ' …' : preview}
          <br />
          <small>
            {chars} Zeichen · {req.place}
          </small>
        </blockquote>
        <fieldset className={e.ask}>
          <legend>Woher stammt der Text?</legend>
          {PASTE_ANSWERS.map((o) => (
            <label key={o.key} className={e.opt}>
              <input type="radio" name="quelle-art" checked={answer === o.key} onChange={() => setAnswer(o.key)} /> {o.label}
            </label>
          ))}
          <input autoFocus value={note} onChange={(ev) => setNote(ev.target.value)} maxLength={1000} placeholder={PASTE_ANSWERS.find((o) => o.key === answer)?.hint} aria-label="Quellenangabe" />
        </fieldset>
        <div className="row">
          <span className="muted">Die Quelle bleibt beim Text, auch wenn er in Collegare weiterkopiert wird.</span>
          <span className="grow" />
          <button type="button" className="btn" onClick={() => onDone(null)}>
            Abbrechen
          </button>
          <button type="submit" className="btn primary" disabled={!ok}>
            Mit Quelle einfügen
          </button>
        </div>
      </form>
    </div>
  );
}
