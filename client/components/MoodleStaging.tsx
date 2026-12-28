'use client';
/**
 * Zwischenansicht „Aus Moodle übernehmen“ (Wunsch Jo, 28. Dezember 2026): eine vorläufige Ausarbeitung. Jeder
 * Abschnitt ist eine Karte im Schreibeditor der Ausarbeitung (Tufte-Formate: Randnotiz, Bemerkung, Bildunterschrift,
 * Begriff …), links steht die Gliederung mit Abschnitten und Unterabschnitten.
 *
 *  - Plus zwischen zwei Karten: verbinden (der Titel der unteren bleibt als fette Zeile im Text)
 *  - Trennmarke im Text (Doppelklick › Trennmarke setzen): teilt die Karte dort
 *  - Pfeile im Kopf: Abschnitt oder Unterabschnitt; Titel direkt ändern; Weglassen
 *
 * Gespeichert wird als Rohmaterial in der Materialübersicht (onChange, kurz nach jeder Änderung); dort lässt es sich
 * zum Entwurf umklassifizieren (Jo, 28. Dezember 2026: „Entwurf“ heißt eigene Arbeit, „Rohmaterial“ Übernommenes).
 */
export type StagingTake = { label: string; run: (s: Staged) => void };
import { useEffect, useRef, useState } from 'react';
import { WriteCard, type WriteDoc } from './WriteCard';
import { RAW_LABEL, joinParts, splitAtMarks, type Part, type RawKind, type Staged } from '@/lib/moodleImport';
import { Icon } from './Icon';
import st from './moodleStaging.module.css';

export function MoodleStaging({ staged, takes, meId, onBack, onClose, onChange, kind, onKind, status, page = false }: { staged: Staged; takes: StagingTake[]; meId: number; onBack?: () => void; onClose?: () => void; onChange?: (s: Staged) => void; kind?: RawKind; onKind?: (k: RawKind) => void; status?: string; page?: boolean }) {
  const [parts, setParts] = useState<Part[]>(staged.parts);
  const [title, setTitle] = useState(staged.title);
  // Karten nach Teilen/Verbinden neu aufbauen (der Editor übernimmt seinen Text nur beim Anlegen)
  const [gen, setGen] = useState<Record<string, number>>({});
  const [msg, setMsg] = useState('');
  const cur = (): Staged => ({ ...staged, title: title.trim() || staged.title, parts });
  // Änderungen kurz danach speichern (erster Stand ist schon gespeichert)
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    if (!onChange) return;
    const t = setTimeout(() => onChange(cur()), 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parts, title]);
  const bump = (...ids: string[]) => setGen((g) => ({ ...g, ...Object.fromEntries(ids.map((i) => [i, (g[i] ?? 0) + 1])) }));

  const set = (id: string, ch: Partial<Part>) => setParts((ps) => ps.map((p) => (p.id === id ? { ...p, ...ch } : p)));
  function body(id: string, md: string) {
    const p = parts.find((x) => x.id === id);
    if (!p) return;
    const next = { ...p, md };
    const pieces = splitAtMarks(next);
    if (pieces.length > 1) {
      setParts((ps) => ps.flatMap((x) => (x.id === id ? pieces : [x])));
      bump(id);
      setMsg(`„${p.title}“ ist in ${pieces.length} Abschnitte geteilt.`);
    } else set(id, { md });
  }
  function join(i: number) {
    const a = parts[i - 1];
    const b = parts[i];
    if (!a || !b) return;
    setParts((ps) => [...ps.slice(0, i - 1), joinParts(a, b), ...ps.slice(i + 1)]);
    bump(a.id);
    setMsg(`„${b.title}“ hängt jetzt an „${a.title}“.`);
  }
  const jump = (id: string) => document.getElementById(`ms-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const taken = parts.filter((p) => !p.skip).length;

  const doc = (p: Part, i: number): WriteDoc => ({ id: i + 1, sectionId: p.id, sectionTitle: p.title, cardId: null, title: p.title, ownerId: null, doneAt: null, body: p.md, rev: 0, textBy: null, textAt: null, office: false });

  return (
    <div className={`${st.wrap} ${page ? st.page : ''}`} role={page ? undefined : 'dialog'} aria-modal={page ? undefined : true} aria-label="Abschnitte ordnen">
      <header className={st.top}>
        <Icon name="download" size={18} />
        <input className={st.docTitle} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Titel" />
        <span className={`muted ${st.count}`}>
          {taken} von {parts.length} Abschnitten · {staged.images} Bild{staged.images === 1 ? '' : 'er'}
          {staged.missing ? ` · ${staged.missing} kam${staged.missing === 1 ? '' : 'en'} nicht` : ''}
          {staged.skipped ? ` · ${staged.skipped} eingebettet, bleib${staged.skipped === 1 ? 't' : 'en'} draußen` : ''}
        </span>
        <span className="grow" />
        {msg && <span className={st.msg}>{msg}</span>}
        {status && <span className={st.msg}>{status}</span>}
        {kind && onKind && (
          <span className={st.kind} role="group" aria-label="Art">
            {(['roh', 'entwurf'] as const).map((k) => (
              <button key={k} className={`btn ${kind === k ? 'on' : ''}`} aria-pressed={kind === k} onClick={() => onKind(k)} title={k === 'roh' ? 'Übernommen, noch keine eigene Arbeit' : 'Als eigene Arbeit führen'}>
                {RAW_LABEL[k]}
              </button>
            ))}
          </span>
        )}
        {onBack && (
          <button className="btn" onClick={onBack}>
            Andere Adresse
          </button>
        )}
        {onClose && (
          <button className="btn" onClick={onClose}>
            {onChange ? 'Schließen' : 'Abbrechen'}
          </button>
        )}
        {takes.map((t, i) => (
          <button key={t.label} className={`btn ${i === takes.length - 1 ? 'primary' : ''}`} disabled={!taken} onClick={() => t.run(cur())}>
            {t.label}
          </button>
        ))}
      </header>
      <div className={st.main}>
        <nav className={st.outline} aria-label="Gliederung">
          <p className={st.hint}>Plus zwischen zwei Karten verbindet sie. Eine Trennmarke im Text (Doppelklick › Trennmarke setzen) teilt die Karte dort. Die Pfeile machen aus einem Abschnitt einen Unterabschnitt und zurück.</p>
          {parts.map((p, i) => (
            <div key={p.id} className={`${st.point} ${p.level === 2 ? st.sub : ''} ${p.skip ? st.skipped : ''}`}>
              <input type="checkbox" checked={!p.skip} onChange={(e) => set(p.id, { skip: !e.target.checked })} aria-label={`${p.title} übernehmen`} title="Übernehmen" />
              <button className={st.pointBtn} onClick={() => jump(p.id)}>
                <span className={st.num}>{numbering(parts, i)}</span> {p.title || 'Ohne Titel'}
              </button>
            </div>
          ))}
        </nav>
        <div className={st.cards}>
          {parts.map((p, i) => (
            <div key={p.id} id={`ms-${p.id}`} className={`${st.slot} ${p.level === 2 ? st.slotSub : ''} ${p.skip ? st.skipped : ''}`}>
              {i > 0 && (
                <button className={st.join} onClick={() => join(i)} title={`„${p.title}“ mit „${parts[i - 1].title}“ verbinden`} aria-label={`Mit dem Abschnitt darüber verbinden`}>
                  +
                </button>
              )}
              <WriteCard
                key={`${p.id}:${gen[p.id] ?? 0}`}
                doc={doc(p, i)}
                meId={meId}
                canEdit={!p.skip}
                owner={null}
                writer={() => null}
                remote={undefined}
                mayFinish={false}
                mayReopen={false}
                onFinish={() => {}}
                onReopen={() => {}}
                onBody={(_id, md) => body(p.id, md)}
                onOffice={() => {}}
                show={setMsg}
                local
                head={
                  <div className={st.head}>
                    <button className="btn icon" disabled={p.level === 1} onClick={() => set(p.id, { level: 1 })} title="Abschnitt (eine Ebene höher)" aria-label="Eine Ebene höher">
                      ←
                    </button>
                    <button className="btn icon" disabled={p.level === 2 || i === 0} onClick={() => set(p.id, { level: 2 })} title="Unterabschnitt (eine Ebene tiefer)" aria-label="Eine Ebene tiefer">
                      →
                    </button>
                    <span className={st.level}>{p.level === 2 ? 'Unterabschnitt' : 'Abschnitt'}</span>
                    <input className={st.title} value={p.title} onChange={(e) => set(p.id, { title: e.target.value })} aria-label="Titel des Abschnitts" />
                    <button className={`btn ${p.skip ? 'on' : ''}`} onClick={() => set(p.id, { skip: !p.skip })} title={p.skip ? 'Doch übernehmen' : 'Diesen Abschnitt nicht übernehmen'}>
                      {p.skip ? 'Weggelassen' : 'Weglassen'}
                    </button>
                  </div>
                }
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Nummern wie in der Gliederung: 1, 1.1, 1.2, 2 … */
function numbering(parts: Part[], i: number): string {
  let a = 0;
  let b = 0;
  for (let k = 0; k <= i; k++) {
    if (parts[k].level === 1) (a++, (b = 0));
    else b++;
  }
  return parts[i].level === 2 ? `${Math.max(1, a)}.${b}` : String(a);
}
