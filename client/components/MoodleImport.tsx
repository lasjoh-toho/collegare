'use client';
/**
 * Fenster „Aus Moodle übernehmen“ (Wunsch Jo, 28. Dezember 2026) für Lernseite und Layout-Editor: Adresse einer
 * Moodle-Textseite, eines Buchs, eines Textfelds oder eines Kurses (auch eines Abschnitts, #section-4) eingeben. Bei
 * einem Kurs wählt man die Teile aus; sie werden nacheinander geholt und zu Abschnitten. Danach kommt alles erst als
 * Rohmaterial in eine Ausarbeitung (MoodleStaging), dort werden Abschnitte verbunden, geteilt und geordnet. Das
 * Rohmaterial bleibt in der Materialübersicht, auch wenn man hier abbricht (Jo, 28. Dezember 2026).
 */
import { useState } from 'react';
import { ApiError, patch, post } from '@/lib/api';
import { deflateText } from '@/lib/layoutAssets';
import { RAW_LABEL, fetchMoodle, pasteWeb, webClip, joinDocs, MOD_LABEL, rawBody, stage, type MoodleCourse, type MoodleDoc, type RawKind, type Staged } from '@/lib/moodleImport';
import { MoodleStaging } from './MoodleStaging';
import { Icon } from './Icon';
import st from './uebungImport.module.css';

type State = { ask: true } | { pasted: { html: string; chars: number; imgs: number } } | { busy: string } | { error: string } | { course: MoodleCourse; pick: Set<number> } | { staged: Staged; mid: number | null };

export function MoodleImport({ project, what, onDone, onClose, pasted }: { project: number; what: string; onDone: (d: Staged) => void; onClose: () => void; pasted?: { html: string; chars: number; imgs: number } }) {
  const [url, setUrl] = useState('');
  const [page, setPage] = useState('');
  /** Ausschnitt aus einer Webseite eingefügt (HTML aus der Zwischenablage) statt einer Adresse */
  function onPaste(e: React.ClipboardEvent<HTMLInputElement>) {
    const html = e.clipboardData.getData('text/html');
    const text = e.clipboardData.getData('text/plain').trim();
    if (!html || (/^https?:\/\/\S+$/.test(text) && !/<img\b/i.test(html))) return;
    e.preventDefault();
    const c = webClip(html);
    const d = new DOMParser().parseFromString(html, 'text/html');
    setState({ pasted: c ?? { html, chars: (d.body.textContent ?? '').trim().length, imgs: d.querySelectorAll('img').length } });
  }
  async function takePaste(html: string) {
    setState({ busy: 'Ausschnitt und Bilder werden geholt …' });
    try {
      await keep(stage(await pasteWeb(project, html, page.trim() || null), project));
    } catch (e) {
      setState({ error: e instanceof ApiError ? e.message : String(e) });
    }
  }
  const [state, setState] = useState<State>(pasted ? { pasted } : { ask: true });
  const [kind, setKind] = useState<RawKind>('roh');
  const [saved, setSaved] = useState('');

  /** Geholtes gleich als Rohmaterial ablegen, damit nichts verloren geht */
  async function keep(d: Staged) {
    let mid: number | null = null;
    try {
      mid = (await post<{ id: number }>(`/api/projects/${project}/materials/page`, { kind: 'roh', title: d.title, visible: false, note: d.url ? `Quelle: ${d.url}` : '', body: await deflateText(rawBody(d), project) })).id;
      setSaved('Als Rohmaterial in der Materialübersicht');
    } catch (e) {
      setSaved(`Nicht gespeichert: ${e instanceof ApiError ? e.message : String(e)}`);
    }
    setState({ staged: d, mid });
  }
  async function store(mid: number | null, d: Staged) {
    if (mid === null) return;
    try {
      await patch(`/api/projects/${project}/materials/${mid}`, { title: d.title, body: await deflateText(rawBody(d), project) });
      setSaved(`Gespeichert als ${RAW_LABEL[kind]}`);
    } catch (e) {
      setSaved(`Nicht gespeichert: ${e instanceof ApiError ? e.message : String(e)}`);
    }
  }
  async function reclass(mid: number | null, k: RawKind) {
    setKind(k);
    if (mid === null) return;
    try {
      await patch(`/api/projects/${project}/materials/${mid}`, { kind: k });
      setSaved(`Jetzt ${RAW_LABEL[k]}`);
    } catch (e) {
      setSaved(`Nicht umklassifiziert: ${e instanceof ApiError ? e.message : String(e)}`);
    }
  }

  async function get(u: string) {
    setState({ busy: 'Moodle wird gefragt …' });
    try {
      const r = await fetchMoodle(project, u);
      if (r.kind === 'course') {
        if (!r.items.length) return setState({ error: 'In diesem Kurs (oder Abschnitt) gibt es keine Textseiten, Bücher oder Textfelder.' });
        return setState({ course: r, pick: new Set(r.items.map((x) => x.cmid)) });
      }
      await keep(stage(r, project));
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
    await keep(stage(joinDocs(c.title || docs[0].title, c.url, docs), project));
  }

  if ('staged' in state) {
    const mid = state.mid;
    return <MoodleStaging staged={state.staged} takes={[{ label: `In ${what} übernehmen`, run: onDone }]} meId={0} onBack={() => setState({ ask: true })} onClose={onClose} onChange={(d) => void store(mid, d)} kind={kind} onKind={(k) => void reclass(mid, k)} status={saved} />;
  }
  const sections = 'course' in state ? [...new Set(state.course.items.map((x) => x.section))] : [];
  return (
    <div className={st.bg} role="dialog" aria-modal="true" aria-label="Aus Moodle oder dem Netz übernehmen" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={st.box}>
        <div className={st.head}>
          <Icon name="download" size={18} />
          <strong>Aus Moodle oder dem Netz übernehmen</strong>
          <span className="muted">für {what}</span>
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
                <input type="text" inputMode="url" data-paste-free autoFocus value={url} onChange={(e) => setUrl(e.target.value)} onPaste={onPaste} placeholder="Adresse aus Moodle oder einer Webseite, oder einen kopierten Ausschnitt einsetzen" aria-label="Adresse in Moodle" />
                <button className="btn primary" type="submit" disabled={!url.trim()}>
                  Holen
                </button>
              </form>
              <p className={st.formats}>
                Moodle: Adresse aus der Adresszeile, während eine Textseite, ein Buch, ein Kurs oder ein Kursabschnitt offen ist. Webseite: ihre Adresse holt den Haupttext; oder markiere auf der Seite, was du brauchst, kopiere es und setze es hier ein. Bilder kommen mit Quellennotiz (Urheber, Lizenz, Seite) und liegen danach einmal in der Bilderablage des Projekts.
              </p>
            </>
          )}
          {'pasted' in state && (
            <>
              <p className={st.sum}>
                Eingefügt: {state.pasted.chars} Zeichen{state.pasted.imgs ? `, ${state.pasted.imgs} Bild${state.pasted.imgs === 1 ? '' : 'er'}` : ''}. Von welcher Seite stammt der Ausschnitt? Dann stehen Urheber und Lizenz gleich in den Quellennotizen.
              </p>
              <form
                className={st.urlRow}
                onSubmit={(e) => {
                  e.preventDefault();
                  void takePaste(state.pasted.html);
                }}
              >
                <input type="text" inputMode="url" data-paste-free autoFocus value={page} onChange={(e) => setPage(e.target.value)} placeholder="https://… (Adresse der Seite, für die Quellenangabe)" aria-label="Adresse der Seite" />
                <button className="btn primary" type="submit">
                  Übernehmen
                </button>
              </form>
              <p className={st.formats}>Ohne Adresse steht unter dem Text „Quelle: bitte ergänzen“.</p>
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
