'use client';
/**
 * Fenster über der Webseite (Wunsch Jo, 29. Dezember 2026): geht Übung für Übung durch, was sich aus dem Inhalt der
 * Seite machen lässt (lib/uebungAusSeite.ts). Je Vorschlag eine Vorschau mit „Übernehmen“ oder „Überspringen“; am Ende
 * legt „Übung anlegen“ eine Übung mit den übernommenen Aufgaben an und öffnet den Übungseditor. Die Webseite bleibt
 * unverändert.
 */
import { useMemo, useState } from 'react';
import { ApiError, href, post } from '@/lib/api';
import { TASK_LABEL, type Task } from '@/lib/uebung';
import { suggest, uebungFrom } from '@/lib/uebungAusSeite';
import { Icon } from './Icon';
import st from './uebungImport.module.css';

export function UebungVorschlag({ project, title, md, onClose }: { project: number; title: string; md: string; onClose: () => void }) {
  const list = useMemo(() => suggest(md).map((s) => ({ ...s, task: s.make() })), [md]);
  const [step, setStep] = useState(0);
  const [taken, setTaken] = useState<Task[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cur = list[step];
  const done = step >= list.length;

  async function create(tasks: Task[]) {
    setBusy(true);
    try {
      const doc = { ...uebungFrom(title, []), tasks };
      const r = await post<{ id: number }>(`/api/projects/${project}/materials/page`, { kind: 'uebung', title: `Übung: ${title || 'Webseite'}`, note: '', visible: false, body: JSON.stringify(doc) });
      location.href = href(`/projekt/material/uebung/?id=${project}&m=${r.id}`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
      setBusy(false);
    }
  }
  const take = (yes: boolean) => {
    if (yes && cur) setTaken((t) => [...t, cur.task]);
    setStep((s) => s + 1);
  };

  return (
    <div className={st.bg} role="dialog" aria-modal="true" aria-label="Übungen aus dieser Webseite" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={st.box}>
        <div className={st.head}>
          <Icon name="puzzle" size={18} />
          <strong>Übungen aus dieser Webseite</strong>
          {list.length > 0 && <span className="muted">{done ? 'fertig' : `Vorschlag ${step + 1} von ${list.length}`}</span>}
          <span className="grow" />
          <button className="btn icon" onClick={onClose} aria-label="Schließen">
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className={st.body}>
          {!list.length && (
            <p className={st.sum}>
              Aus dieser Seite lässt sich noch nichts von selbst vorschlagen. Vorschläge entstehen aus Worterklärungen, fett gesetzten Wörtern, Bildern mit Unterschrift, Überschriften mit Stichpunkten, nummerierten Listen und Jahreszahlen.
            </p>
          )}
          {cur && (
            <>
              <p className={st.sum}>
                {cur.title} <span className="muted">· {TASK_LABEL[cur.type]}</span>
              </p>
              <Preview t={cur.task} />
              <p className={st.formats}>Im Übungseditor lässt sich danach alles ändern.</p>
            </>
          )}
          {done && list.length > 0 && (
            <p className={st.sum}>{taken.length ? `${taken.length} ${taken.length === 1 ? 'Aufgabe' : 'Aufgaben'} übernommen. Die Übung wird angelegt und im Übungseditor geöffnet.` : 'Keine Aufgabe übernommen.'}</p>
          )}
          {error && <p className={st.error}>{error}</p>}
        </div>
        <div className={st.foot}>
          {step > 0 && !done && (
            <button className="btn" onClick={() => (setTaken((t) => t.filter((x) => x.id !== list[step - 1].task.id)), setStep(step - 1))}>
              Zurück
            </button>
          )}
          <span className="grow" />
          {cur ? (
            <>
              <button className="btn" onClick={() => take(false)}>
                Überspringen
              </button>
              <button className="btn primary" onClick={() => take(true)} autoFocus>
                Übernehmen
              </button>
            </>
          ) : (
            <>
              <button className="btn" onClick={onClose}>
                Abbrechen
              </button>
              <button className="btn primary" disabled={busy} onClick={() => void create(taken)}>
                {busy ? 'Wird angelegt …' : taken.length ? `Übung anlegen (${taken.length})` : 'Leere Übung anlegen'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** schlichte Vorschau einer Aufgabe */
function Preview({ t }: { t: Task }) {
  const row = { display: 'flex', gap: 8, alignItems: 'center', padding: '4px 8px', borderRadius: 6, background: 'var(--bg-soft, rgba(0,0,0,0.04))', fontSize: 13.5 } as const;
  if (t.type === 'pairs')
    return (
      <ul className={st.list}>
        {t.pairs!.map((p) => (
          <li key={p.id} style={row}>
            {p.a.img ? <img src={p.a.img} alt="" style={{ width: 56, height: 40, objectFit: 'cover', borderRadius: 4 }} /> : <strong>{p.a.text}</strong>}
            <span className="muted">↔</span>
            <span>{p.b.text}</span>
          </li>
        ))}
      </ul>
    );
  if (t.type === 'cloze')
    return (
      <p style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6, fontSize: 13.5 }}>
        {(t.text ?? '').split(/(\[[^\]]*\])/).map((s, i) =>
          s.startsWith('[') ? (
            <mark key={i} style={{ padding: '0 4px', borderRadius: 3 }}>
              {s.slice(1, -1)}
            </mark>
          ) : (
            s
          ),
        )}
      </p>
    );
  if (t.type === 'groups')
    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
        {t.groups!.map((g) => (
          <div key={g.id} style={{ ...row, flexDirection: 'column', alignItems: 'stretch' }}>
            <strong>{g.title}</strong>
            {g.items.map((x) => (
              <span key={x.id}>{x.text}</span>
            ))}
          </div>
        ))}
      </div>
    );
  if (t.type === 'order')
    return (
      <ol style={{ margin: 0, paddingLeft: 22, fontSize: 13.5 }}>
        {t.items!.map((x) => (
          <li key={x.id}>{x.text}</li>
        ))}
      </ol>
    );
  if (t.type === 'timeline')
    return (
      <ul className={st.list}>
        {[...t.lineItems!].sort((a, b) => a.value - b.value).map((x) => (
          <li key={x.id} style={row}>
            <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{x.value}</strong>
            <span>{x.text}</span>
          </li>
        ))}
      </ul>
    );
  return null;
}
