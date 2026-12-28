'use client';
/**
 * Fenster „Aus Moodle übernehmen“ (Wunsch Jo, 28. Dezember 2026) für Lernseite und Layout-Editor: Adresse einer
 * Moodle-Textseite, eines Buchs, eines Textfelds oder eines Kurses (auch eines Abschnitts, #section-4) eingeben. Bei
 * einem Kurs wählt man die Teile aus; sie werden nacheinander geholt und zu Abschnitten.
 */
import { useState } from 'react';
import { ApiError } from '@/lib/api';
import { fetchMoodle, joinDocs, MOD_LABEL, type MoodleCourse, type MoodleDoc } from '@/lib/moodleImport';
import { Icon } from './Icon';
import st from './uebungImport.module.css';

type State = { ask: true } | { busy: string } | { error: string } | { course: MoodleCourse; pick: Set<number> };

export function MoodleImport({ project, what, onDone, onClose }: { project: number; what: string; onDone: (d: MoodleDoc) => void; onClose: () => void }) {
  const [url, setUrl] = useState('');
  const [state, setState] = useState<State>({ ask: true });

  async function get(u: string) {
    setState({ busy: 'Moodle wird gefragt …' });
    try {
      const r = await fetchMoodle(project, u);
      if (r.kind === 'course') {
        if (!r.items.length) return setState({ error: 'In diesem Kurs (oder Abschnitt) gibt es keine Textseiten, Bücher oder Textfelder.' });
        return setState({ course: r, pick: new Set(r.items.map((x) => x.cmid)) });
      }
      onDone(r);
    } catch (e) {
      setState({ error: e instanceof ApiError ? e.message : String(e) });
    }
  }
  async function takeCourse(c: MoodleCourse, pick: Set<number>) {
    const items = c.items.filter((x) => pick.has(x.cmid));
    const docs: MoodleDoc[] = [];
    for (let i = 0; i < items.length; i++) {
      setState({ busy: `Teil ${i + 1} von ${items.length} wird geholt: ${items[i].name}` });
      try {
        const r = await fetchMoodle(project, items[i].url);
        if (r.kind === 'doc') docs.push(r);
      } catch (e) {
        return setState({ error: `„${items[i].name}“: ${e instanceof ApiError ? e.message : String(e)}` });
      }
    }
    if (!docs.length) return setState({ error: 'Es kam nichts.' });
    onDone(joinDocs(c.title || docs[0].title, c.url, docs));
  }

  const sections = 'course' in state ? [...new Set(state.course.items.map((x) => x.section))] : [];
  return (
    <div className={st.bg} role="dialog" aria-modal="true" aria-label="Aus Moodle übernehmen" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={st.box}>
        <div className={st.head}>
          <Icon name="download" size={18} />
          <strong>Aus Moodle übernehmen</strong>
          <span className="muted">als {what}</span>
          <span className="grow" />
          <button className="btn icon" onClick={onClose} aria-label="Schließen">
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className={st.body}>
          {('ask' in state || 'error' in state) && (
            <>
              <form
                className={st.urlRow}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (url.trim()) void get(url.trim());
                }}
              >
                <input type="url" autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://moodle.schule.de/mod/page/view.php?id=…" aria-label="Adresse in Moodle" />
                <button className="btn primary" type="submit" disabled={!url.trim()}>
                  Holen
                </button>
              </form>
              <p className={st.formats}>Adresse aus der Adresszeile, während in Moodle eine Textseite, ein Buch, ein Kurs oder ein Kursabschnitt offen ist. Bilder kommen mit und liegen danach einmal in der Bilderablage des Projekts.</p>
            </>
          )}
          {'busy' in state && <p className={st.busy}>{state.busy}</p>}
          {'error' in state && <p className={st.error}>{state.error}</p>}
          {'course' in state && (
            <>
              <p className={st.sum}>Welche Teile sollen übernommen werden? Sie kommen in dieser Reihenfolge als Abschnitte.</p>
              {sections.map((sec) => (
                <div key={sec}>
                  <p className="muted" style={{ margin: '8px 0 4px', fontSize: 12 }}>
                    {sec}
                  </p>
                  <ul className={st.list}>
                    {state.course.items
                      .filter((x) => x.section === sec)
                      .map((x) => (
                        <li key={x.cmid}>
                          <label style={{ display: 'flex', gap: 8, alignItems: 'baseline', cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={state.pick.has(x.cmid)}
                              onChange={(e) => {
                                const p = new Set(state.pick);
                                if (e.target.checked) p.add(x.cmid);
                                else p.delete(x.cmid);
                                setState({ ...state, pick: p });
                              }}
                            />
                            <span>
                              {x.name} <span className="muted">· {MOD_LABEL[x.mod] ?? x.mod}</span>
                            </span>
                          </label>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </>
          )}
        </div>
        <div className={st.foot}>
          <span className="grow" />
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          {'course' in state && (
            <button className="btn primary" disabled={!state.pick.size} onClick={() => void takeCourse(state.course, state.pick)}>
              {state.pick.size} {state.pick.size === 1 ? 'Teil' : 'Teile'} übernehmen
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
