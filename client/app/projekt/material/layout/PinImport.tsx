'use client';
/** Fenster „Aus Pinnwand übernehmen“: Bereich und Board wählen, auf diese oder eine neue Seite setzen */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { pinBoards, pinScopes, type PinBoard, type PinScope } from '@/lib/pinImport';
import st from './layout.module.css';

export function PinImport({ projectId, pageEmpty, onCancel, onPick }: { projectId: number; pageEmpty: boolean; onCancel: () => void; onPick: (b: PinBoard, newPage: boolean) => Promise<void> }) {
  const [scopes, setScopes] = useState<PinScope[] | null>(null);
  const [scope, setScope] = useState('');
  const [boards, setBoards] = useState<PinBoard[] | null>(null);
  const [newPage, setNewPage] = useState(!pageEmpty);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    pinScopes(projectId)
      .then((s) => (setScopes(s), setScope(s[0]?.scope ?? '')))
      .catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  }, [projectId]);
  useEffect(() => {
    if (!scope) return;
    setBoards(null);
    pinBoards(projectId, scope)
      .then(setBoards)
      .catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  }, [projectId, scope]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onCancel();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [busy, onCancel]);
  return createPortal(
    <div className={st.modalBack} onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel()}>
      <div className={st.modal} role="dialog" aria-label="Aus Pinnwand übernehmen">
        <h2>Aus Pinnwand übernehmen</h2>
        {scopes && scopes.length > 1 && (
          <label className={st.modalRow}>
            Pinnwand von
            <select value={scope} onChange={(e) => setScope(e.target.value)} disabled={busy}>
              {scopes.map((s) => (
                <option key={s.scope} value={s.scope}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
        )}
        {scopes && !scopes.length && <p className="muted">In diesem Projekt gibt es keine Pinnwand.</p>}
        {!boards && scope && !err && <p className="muted">Lädt …</p>}
        {boards && !boards.length && <p className="muted">Auf dieser Pinnwand liegt noch nichts.</p>}
        {boards && boards.length > 0 && (
          <div className={st.modalList}>
            {boards.map((b) => (
              <button
                key={b.id}
                type="button"
                className={st.modalItem}
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setErr('');
                  try {
                    await onPick(b, newPage);
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : String(e));
                    setBusy(false);
                  }
                }}
              >
                <strong>{b.name}</strong>
                <span className="muted">
                  {b.photos.filter((p) => p.wordfielddata && !/"isWordArt":true/.test(p.wordfielddata)).length} Zettel · {b.photos.length} Objekte
                </span>
              </button>
            ))}
          </div>
        )}
        <label className={st.modalRow}>
          <input type="checkbox" checked={newPage} onChange={(e) => setNewPage(e.target.checked)} disabled={busy} />
          auf eine neue Seite setzen
        </label>
        {busy && <p className="muted">Übernimmt die Objekte …</p>}
        {err && <p className="error">{err}</p>}
        <div className={st.modalFoot}>
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>
            Abbrechen
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
