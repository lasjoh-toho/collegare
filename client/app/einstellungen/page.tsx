'use client';
/**
 * Einstellungsseite je Projekt nach dem Aufbau von Autogra.fi (public/einstellungen.html):
 * Voreinstellungen oben (aktiver Knopf leuchtet), Akkordeons je Thema, ein Speichern-Knopf,
 * Export/Import als JSON, Konfliktschutz über die Revision. Was der Rahmen der Administration
 * nicht zulässt, ist ausgegraut.
 */
import { useEffect, useMemo, useState } from 'react';
import { Topbar } from '@/components/Topbar';
import { ApiError, get, href, patch } from '@/lib/api';
import type { Frame, ProjectSettings } from '@/lib/types';
import { useMe, useQuery } from '@/lib/useMe';
import { DOC_LABELS, EXPORT_LABELS, IMPORT_LABELS, PHASE_LABELS, RESULT_TYPES } from '@/lib/labels';
import e from './einstellungen.module.css';

interface Page {
  title: string;
  mode: 'group' | 'single';
  settings: ProjectSettings;
  revision: number;
  frame: Frame;
  presets: { id: string; title: string; patch: Partial<ProjectSettings> }[];
}

/** Welches Werkzeug zu einer Phase gehört (damit klar ist, wann z. B. die Mindmap kommt). */
const PHASE_TOOLS: Record<string, string> = {
  topic: 'Mindmap für die ganze Klasse, vor den Gruppen',
  groups: 'Board: Gruppen bilden',
  orientation: 'Mindmap je Gruppe, daraus die Gliederung',
  research: 'Notizen und Quellen',
  drafting: 'Texteditor je Abschnitt',
  presentation: 'Folien und Handout',
};

const toLocal = (ms: number | null) => (ms === null ? '' : new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16));
const fromLocal = (v: string) => (v ? new Date(v).getTime() : null);

/** Gleicht eine Voreinstellung mit den aktuellen Werten ab (für das Leuchten des Knopfs). */
function matches(s: ProjectSettings, p: Partial<ProjectSettings>): boolean {
  return Object.entries(p).every(([k, v]) => JSON.stringify((s as unknown as Record<string, unknown>)[k]) === JSON.stringify(v));
}

export default function Einstellungen() {
  const [me] = useMe();
  const idParam = useQuery('id');
  const id = idParam ? Number(idParam) : NaN;
  // frisch angelegtes Projekt: erst festlegen, wie gearbeitet wird (Wunsch Jo)
  const fresh = !!useQuery('neu');
  const [page, setPage] = useState<Page | null>(null);
  const [s, setS] = useState<ProjectSettings | null>(null);
  const [title, setTitle] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set(['project', 'groups']));
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  const load = () =>
    get<Page>(`/api/projects/${id}/settings`)
      .then((p) => {
        setPage(p);
        setS(p.settings);
        setTitle(p.title);
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : String(err)));

  useEffect(() => {
    if (Number.isInteger(id)) void load();
  }, [id]);
  useEffect(() => {
    if (fresh) setOpen(new Set(['project', 'results', 'phases', 'groups']));
  }, [fresh]);

  const dirty = useMemo(() => !!page && !!s && (JSON.stringify(page.settings) !== JSON.stringify(s) || title !== page.title), [page, s, title]);

  useEffect(() => {
    const warn = (ev: BeforeUnloadEvent) => {
      if (dirty) ev.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (error && !page)
    return (
      <>
        <Topbar me={me ?? null} />
        <main className={e.main}>
          <div className="error">{error}</div>
        </main>
      </>
    );
  if (!page || !s) return null;
  const f = page.frame;
  const set = <K extends keyof ProjectSettings>(k: K, v: ProjectSettings[K]) => setS({ ...s, [k]: v });
  const flag = (k: 'docTypes' | 'importTypes' | 'exportFormats', key: string, v: boolean) => setS({ ...s, [k]: { ...s[k], [key]: v } });

  async function save() {
    setError('');
    try {
      const r = await patch<{ settings: ProjectSettings; revision: number }>(`/api/projects/${id}`, {
        title: title.trim() || page!.title,
        settings: s,
        revision: page!.revision,
      });
      setPage({
        ...page!,
        settings: r.settings,
        revision: r.revision,
        title: title.trim() || page!.title,
      });
      setS(r.settings);
      setSaved('Gespeichert');
      setTimeout(() => setSaved(''), 2500);
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
      return false;
    }
  }

  async function saveAndGo() {
    if (!dirty || (await save())) location.href = href(`/projekt/?id=${id}`);
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify({ collegare: 'projekt-einstellungen', version: 1, settings: s }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `collegare-einstellungen-${title.replace(/[^\w-]+/g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function importJson(file: File) {
    void file.text().then((txt) => {
      try {
        const j = JSON.parse(txt) as { settings?: Partial<ProjectSettings> };
        if (!j.settings) throw new Error('keine Einstellungen in der Datei');
        // Termine gehören zum alten Projekt
        const { choiceDeadline: _d, phases: _p, ...rest } = j.settings;
        setS({ ...s!, ...rest });
        setSaved('Importiert – bitte prüfen und speichern');
      } catch (err) {
        setError('Datei nicht lesbar: ' + (err instanceof Error ? err.message : String(err)));
      }
    });
  }

  const toggle = (aid: string) => setOpen((o) => (o.has(aid) ? new Set([...o].filter((x) => x !== aid)) : new Set([...o, aid])));

  return (
    <>
      <Topbar me={me ?? null} title={`Einstellungen · ${page.title}`}>
        <a className="btn" href={href(`/projekt/?id=${id}`)}>
          ← zum Projekt
        </a>
      </Topbar>
      <main className={e.main}>
        {fresh && (
          <div className={`panel ${e.intro}`}>
            <strong>Neues Projekt: Lege zuerst fest, wie gearbeitet wird.</strong> Wähle oben eine Voreinstellung oder stelle selbst ein, welche Ergebnisse entstehen, welche Phasen es gibt (zum Beispiel ob und wann eine Mindmap
            genutzt wird) und wie die Gruppen entstehen. Alles lässt sich später ändern.
          </div>
        )}
        <div className={e.presets}>
          {page.presets.map((p) => (
            <button key={p.id} className={`${e.preset} ${matches(s, p.patch) ? e.active : ''}`} onClick={() => setS({ ...s, ...p.patch })} title="Setzt mehrere Einstellungen auf einmal">
              {p.title}
            </button>
          ))}
        </div>

        <AccBox open={open.has('project')} onToggle={toggle} id="project" title="Projekt">
          <div className="field">
            <label>Titel</label>
            <input value={title} onChange={(ev) => setTitle(ev.target.value)} />
          </div>
          <div className="field">
            <label>Leitfrage bzw. Aufgabenstellung (für Lernende sichtbar)</label>
            <textarea rows={4} value={s.brief} onChange={(ev) => set('brief', ev.target.value)} />
          </div>
          <div className="field">
            <label>Fach (für KI-Vorlagen und Dokumentvorlagen)</label>
            <input value={s.subject ?? ''} onChange={(ev) => set('subject', ev.target.value || null)} placeholder="z. B. Geschichte" />
          </div>
        </AccBox>

        <AccBox open={open.has('results')} onToggle={toggle} id="results" title="Ergebnisse">
          <p className="muted">Was am Ende entsteht. Danach richten sich die Kacheln und Anleitungen der Lernenden.</p>
          {RESULT_TYPES.map((r) => (
            <div key={r.key} className={e.result}>
              <Check label={r.label} checked={!!s.docTypes[r.key]} disabled={f.docTypes[r.key] === false} onChange={(v) => flag('docTypes', r.key, v)} />
              <small className="muted">{r.help}</small>
            </div>
          ))}
          <div className="field" style={{ maxWidth: 520 }}>
            <label>Gliederung für die Lernenden</label>
            <select value={s.outlineLines ?? 'both'} onChange={(ev) => set('outlineLines', ev.target.value as 'both' | 'praes' | 'ausarb')}>
              <option value="both">Präsentation und Ausarbeitung (zwei Linien, auch nebeneinander)</option>
              <option value="praes">nur Präsentation</option>
              <option value="ausarb">nur Ausarbeitung</option>
            </select>
            <small className="muted">Die Gliederung erscheint als U-Bahn-Linie neben Mindmap und Notizen: rot für die Präsentation, blau für die Ausarbeitung.</small>
          </div>
        </AccBox>

        <AccBox open={open.has('groups')} onToggle={toggle} id="groups" title="Gruppenbildung" inactive={page.mode === 'single'}>
          {page.mode === 'single' ? (
            <p className="muted">Einzelarbeit: Jede Person hat eine eigene Karte.</p>
          ) : (
            <>
              <div className="field">
                <label>Wer bildet die Gruppen?</label>
                <div className="seg">
                  {(
                    [
                      ['teacher', 'Lehrkraft'],
                      ['choice', 'Lernende wählen'],
                      ['open', 'Lernende wählen und legen an'],
                    ] as const
                  ).map(([v, l]) => (
                    <button key={v} className={`btn ${s.groupFormation === v ? 'on' : ''}`} onClick={() => set('groupFormation', v)}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>
              {s.groupFormation !== 'teacher' && (
                <div className={e.grid3}>
                  <div className="field">
                    <label>Mindestens</label>
                    <input type="number" min={1} max={30} value={s.groupMin} onChange={(ev) => set('groupMin', Number(ev.target.value))} />
                  </div>
                  <div className="field">
                    <label>Höchstens je Gruppe</label>
                    <input type="number" min={1} max={30} value={s.groupMax} onChange={(ev) => set('groupMax', Number(ev.target.value))} />
                  </div>
                  <div className="field">
                    <label>Wahl offen bis</label>
                    <input type="datetime-local" value={toLocal(s.choiceDeadline)} onChange={(ev) => set('choiceDeadline', fromLocal(ev.target.value))} />
                  </div>
                </div>
              )}
              <Check label="Lernende dürfen das Thema ihrer Gruppe setzen" checked={s.studentsSetTopic} onChange={(v) => set('studentsSetTopic', v)} />
            </>
          )}
          <div className="field">
            <label>Rollen zur Auswahl (eine je Zeile)</label>
            <textarea
              rows={4}
              value={s.roles.join('\n')}
              onChange={(ev) =>
                set(
                  'roles',
                  ev.target.value
                    .split('\n')
                    .map((x) => x.trim())
                    .filter(Boolean)
                    .slice(0, 20),
                )
              }
            />
          </div>
          <Check label="Eigene Rollen erlaubt" checked={s.freeRoles} onChange={(v) => set('freeRoles', v)} />
          <h4>Chat</h4>
          <Check label="Chat je Gruppe" checked={s.chatGroups ?? true} onChange={(v) => set('chatGroups', v)} hint="Nur die Gruppe und du lesen mit." />
          <Check label="Chat für alle im Projekt" checked={s.chatAll ?? true} onChange={(v) => set('chatAll', v)} hint="Du kannst jede Nachricht löschen." />
        </AccBox>

        <AccBox open={open.has('phases')} onToggle={toggle} id="phases" title="Phasen und Werkzeuge">
          <p className="muted">Wie die Schritte in Autogra.fi: an, geschlossen, zeitgesteuert oder aus. Dasselbe geht auch direkt auf der Projektkarte der Übersicht. Was aus ist, sehen die Lernenden nicht. Gruppen können zurückgehen; ein Wechsel wird protokolliert.</p>
          {Object.entries(PHASE_LABELS).map(([k, l]) => {
            const ph = s.phases[k] ?? { state: 'on', from: null, to: null };
            return (
              <div key={k} className={e.phase}>
                <span className={e.phaseName}>
                  {l}
                  {PHASE_TOOLS[k] && <small className={e.phaseTool}>{PHASE_TOOLS[k]}</small>}
                </span>
                <div className="seg">
                  {(
                    [
                      ['on', 'an'],
                      ['closed', 'geschlossen'],
                      ['scheduled', 'zeitgesteuert'],
                      ['release', 'nach Freigabe'],
                      ['off', 'aus'],
                    ] as const
                  ).map(([v, t]) => (
                    <button key={v} className={`btn ${ph.state === v ? 'on' : ''}`} onClick={() => set('phases', { ...s.phases, [k]: { ...ph, state: v } })}>
                      {t}
                    </button>
                  ))}
                </div>
                {ph.state === 'scheduled' && (
                  <>
                    <input
                      className="input"
                      type="datetime-local"
                      value={toLocal(ph.from)}
                      onChange={(ev) =>
                        set('phases', {
                          ...s.phases,
                          [k]: { ...ph, from: fromLocal(ev.target.value) },
                        })
                      }
                      aria-label="von"
                    />
                    <input
                      className="input"
                      type="datetime-local"
                      value={toLocal(ph.to)}
                      onChange={(ev) =>
                        set('phases', {
                          ...s.phases,
                          [k]: { ...ph, to: fromLocal(ev.target.value) },
                        })
                      }
                      aria-label="bis"
                    />
                  </>
                )}
                {k === 'topic' && ph.state !== 'off' && (
                  <div className="field" style={{ flexBasis: '100%', margin: '2px 0 8px' }}>
                    <label>Wer arbeitet an der Themen-Mindmap?</label>
                    <div className="seg">
                      {(
                        [
                          ['all', 'alle gemeinsam'],
                          ['teacher', 'nur die Lehrkraft (Lernende lesen)'],
                        ] as const
                      ).map(([v, t]) => (
                        <button key={v} className={`btn ${(s.topicMapEdit ?? 'all') === v ? 'on' : ''}`} onClick={() => set('topicMapEdit', v)}>
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </AccBox>

        <AccBox open={open.has('grading')} onToggle={toggle} id="grading" title="Benotung">
          <p className="muted">
            Welche Schritte benotet werden, ob als Leistung der ganzen Gruppe oder jeder Person einzeln, und mit welchem Anteil. Die Korrektur zeigt oben die Gruppenbewertung, darunter die Einzelbewertung, und errechnet daraus die Gesamtnote; ändern kannst du sie dort jederzeit.
          </p>
          {(() => {
            const gr = s.grading ?? {};
            const total = Object.keys(PHASE_LABELS).reduce((n, k) => n + (gr[k]?.on ? gr[k].share : 0), 0);
            return (
              <>
                {Object.entries(PHASE_LABELS).map(([k, l]) => {
                  const g = gr[k] ?? { on: false, who: 'single' as const, share: 0 };
                  const put = (patch: Partial<typeof g>) => set('grading', { ...gr, [k]: { ...g, ...patch } });
                  return (
                    <div key={k} className={e.phase}>
                      <label className={e.gradeOn}>
                        <input type="checkbox" checked={g.on} onChange={(ev) => put({ on: ev.target.checked, share: ev.target.checked && !g.share ? 10 : g.share })} />
                        <span className={e.phaseName}>{l}</span>
                      </label>
                      {g.on && (
                        <>
                          <div className="seg">
                            {(
                              [
                                ['group', 'Gruppe'],
                                ['single', 'einzeln'],
                              ] as const
                            ).map(([v, t]) => (
                              <button key={v} className={`btn ${g.who === v ? 'on' : ''}`} onClick={() => put({ who: v })}>
                                {t}
                              </button>
                            ))}
                          </div>
                          <label className={e.gradeShare}>
                            Anteil
                            <input className="input" type="number" min={0} max={100} step={5} value={g.share} onChange={(ev) => put({ share: Math.max(0, Math.min(100, Math.round(Number(ev.target.value) || 0))) })} aria-label={`Anteil ${l}`} />
                          </label>
                          <small className="muted">{total > 0 ? `${Math.round((g.share / total) * 100)} % der Gesamtnote` : ''}</small>
                        </>
                      )}
                    </div>
                  );
                })}
                <p className={total === 100 || total === 0 ? 'muted' : e.gradeWarn}>
                  {total === 0 ? 'Kein Schritt benotet: Die Korrektur hat dann nur die Gesamtnote.' : total === 100 ? 'Die Anteile ergeben 100.' : `Die Anteile ergeben ${total}; gerechnet wird mit ihrem Verhältnis.`}
                </p>
              </>
            );
          })()}
        </AccBox>

        <AccBox open={open.has('docs')} onToggle={toggle} id="docs" title="Dokumente und Dateien">
          <h4>Weitere Dokumente und Werkzeuge</h4>
          {Object.entries(DOC_LABELS).filter(([k]) => !RESULT_TYPES.some((r) => r.key === k)).map(([k, l]) => (
            <Check key={k} label={l} checked={s.docTypes[k]} disabled={f.docTypes[k] === false} onChange={(v) => flag('docTypes', k, v)} />
          ))}
          <h4>Was importiert werden darf</h4>
          <p className="muted">Ein Import gilt wie ein großes Einfügen und steht unter „Arbeitsprozess“.</p>
          {Object.entries(IMPORT_LABELS).map(([k, l]) => (
            <Check key={k} label={l} checked={s.importTypes[k]} disabled={f.importTypes[k] === false} onChange={(v) => flag('importTypes', k, v)} />
          ))}
          <Check
            label="Lernende dürfen Präsentationen importieren"
            checked={s.slidesImportStudents}
            onChange={(v) => set('slidesImportStudents', v)}
            hint="PowerPoint, Bento-Datei oder JSON in die Folien der Gruppe. Ein Import ersetzt die ganze Präsentation; ohne Häkchen sehen Lernende im Menü „Datei“ nur die Exporte."
          />
          <Check
            label="Lernende dürfen Bilder aus dem Netz direkt auf Folien ziehen"
            checked={s.imagesDirect}
            onChange={(v) => set('imagesDirect', v)}
            hint="Ohne Häkchen legen Lernende Bilder aus anderen Tabs zuerst bei „Notizen und Quellen“ ab, dort mit Urheber, Lizenz und Ursprungsseite, und ziehen sie von dort auf die Folie. Mit Häkchen geht es auch direkt; die Quelle wird dann am Bild vermerkt. Lehrkräfte dürfen immer."
          />
          <h4>Exportformate</h4>
          {Object.entries(EXPORT_LABELS).map(([k, l]) => (
            <Check key={k} label={l} checked={s.exportFormats[k]} disabled={f.exportFormats[k] === false} onChange={(v) => flag('exportFormats', k, v)} />
          ))}
          <div className="field" style={{ maxWidth: 220 }}>
            <label>Höchstgröße je Datei (MB, Rahmen: {f.maxFileMb})</label>
            <input type="number" min={1} max={f.maxFileMb} value={s.maxFileMb} onChange={(ev) => set('maxFileMb', Math.min(Number(ev.target.value), f.maxFileMb))} />
          </div>
          <h4>Medien in den Notizen</h4>
          <p className="muted">
            Was Lernende in „Notizen und Quellen“ ablegen dürfen. Ohne Änderung nur Fotos. Links auf Webseiten und Videos gehen immer. Größen und Speicher je Person legt die Administration fest
            {f.mediaMb ? ` (Foto ${f.mediaMb.foto} MB, Bild ${f.mediaMb.bild} MB, Ton ${f.mediaMb.ton} MB, Video ${f.mediaMb.video} MB je Datei${f.quotaMb ? `, ${f.quotaMb} MB je Person und Projekt` : ''})` : ''}.
          </p>
          <Check label="Foto mit dem Dokumentenscanner aufnehmen" checked={s.notesPhoto !== false} onChange={(v) => set('notesPhoto', v)} />
          <Check label="Bilder vom Gerät oder aus dem Netz übernehmen" checked={!!s.notesImages} onChange={(v) => set('notesImages', v)} />
          <Check label={`Ton aufnehmen und hochladen${f.notesAudio === false ? ' (von der Administration nicht erlaubt)' : ''}`} checked={s.notesAudio} disabled={f.notesAudio === false} onChange={(v) => set('notesAudio', v)} />
          <Check label={`Video aufnehmen und hochladen${f.notesVideo === false ? ' (von der Administration nicht erlaubt)' : ''}`} checked={s.notesVideo} disabled={f.notesVideo === false} onChange={(v) => set('notesVideo', v)} />
          <h4>Texterkennung</h4>
          <Check label="Text in aufgenommenen Bildern erkennen (KI)" checked={s.notesOcr} disabled={f.ocr === false} onChange={(v) => set('notesOcr', v)} />
        </AccBox>

        <AccBox open={open.has('formula')} onToggle={toggle} id="formula" title="Formeln" inactive={!s.docTypes.formula}>
          <Check
            label="Lernende dürfen im Formeleditor umformen"
            checked={s.formulaTransform}
            onChange={(v) => set('formulaTransform', v)}
            hint="Seiten tauschen, erweitern, kürzen. Lehrkräfte haben es immer."
          />
          <Check label="Lernende dürfen im Formeleditor rechnen" checked={s.formulaCalc} onChange={(v) => set('formulaCalc', v)} hint="Taschenrechner. Lehrkräfte haben es immer." />
        </AccBox>

        <AccBox open={open.has('collab')} onToggle={toggle} id="collab" title="Zusammenarbeit">
          <Check label="„Fertig“-Sperre: fertig markierte Karten und Folien kann nur noch die Person selbst ändern" checked={s.finishLock} onChange={(v) => set('finishLock', v)} />
          <div className="field">
            <label>Sperre aufheben darf</label>
            <div className="seg">
              <button className={`btn ${s.reopenBy === 'teacher' ? 'on' : ''}`} onClick={() => set('reopenBy', 'teacher')}>
                nur die Lehrkraft
              </button>
              <button className={`btn ${s.reopenBy === 'group' ? 'on' : ''}`} onClick={() => set('reopenBy', 'group')}>
                die Gruppe mit Zustimmung der Person
              </button>
            </div>
          </div>
        </AccBox>

        <AccBox open={open.has('log')} onToggle={toggle} id="log" title="Protokoll und Logbuch">
          <p className="muted">Es ist Bestandteil wissenschaftlichen Arbeitens, bei der Wiedergabe fremder Texte die Quelle anzugeben. Was von außen eingesetzt wird, steht unter „Arbeitsprozess“, mit der Spur, wie viel davon noch im Text steckt.</p>
          <Check
            label="Jedes Einsetzen von außen protokollieren"
            checked={s.pasteLogAll}
            onChange={(v) => set('pasteLogAll', v)}
            hint="Empfohlen: So lässt sich die Grenze nicht umgehen, indem man absatzweise kopiert. Ohne Häkchen erst ab der erlaubten Zeichenzahl."
          />
          <div className="field" style={{ maxWidth: 320 }}>
            <label>Erlaubte Zeichen von außen je Karte bzw. Notiz</label>
            <input type="number" min={20} value={s.pasteThreshold} onChange={(ev) => set('pasteThreshold', Number(ev.target.value))} />
          </div>
          <div className="field" style={{ maxWidth: 420 }}>
            <label>Wenn es mehr wird</label>
            <select value={s.pasteOutside} onChange={(ev) => set('pasteOutside', ev.target.value as typeof s.pasteOutside)}>
              <option value="allow">Erlauben und protokollieren</option>
              <option value="ask">Nach der Herkunft fragen</option>
              <option value="limit">Nicht mehr einsetzen lassen</option>
            </select>
          </div>
          <p className="muted">Die Zeichen zählen je Karte bzw. Notiz zusammen, auch wenn sie in mehreren Stücken eingesetzt wurden.</p>
          <p className="muted">Kopieren und Einsetzen innerhalb des Projekts ist immer erlaubt; die Herkunft lässt sich als Zuschreibung anfügen.</p>
          <Check label="Logbuch verpflichtend" checked={s.logbookRequired} onChange={(v) => set('logbookRequired', v)} />
          {f.typingHints === 'off' && <p className="muted">Tippfluss-Hinweise sind von der Administration abgeschaltet.</p>}
        </AccBox>

        <AccBox open={open.has('ai')} onToggle={toggle} id="ai" title="KI" inactive={(!f.ai || !s.aiFeedback) && (!f.aiSpelling || !s.aiSpelling)}>
          <Check
            label="Sprachrichtigkeit mit KI prüfen lassen"
            checked={s.aiSpelling && !!f.aiSpelling}
            disabled={!f.aiSpelling}
            onChange={(v) => set('aiSpelling', v)}
            hint="Lernende finden in ihren Texten den Knopf „Sprache“: Rechtschreibung, Zeichensetzung und Grammatik. Jede Prüfung wird protokolliert, der Text nicht."
          />
          {f.aiSpelling && s.aiSpelling && (
            <>
              <div className="field" style={{ maxWidth: 420 }}>
                <label>Was Lernende sehen</label>
                <select value={s.aiSpellingFix ? 'fix' : 'hint'} onChange={(ev) => set('aiSpellingFix', ev.target.value === 'fix')}>
                  <option value="hint">Stelle, Fehlerart und Hinweis; verbessern selbst</option>
                  <option value="fix">Auch die Verbesserung zum Übernehmen</option>
                </select>
              </div>
              <div className="field" style={{ maxWidth: 260 }}>
                <label>Prüfungen je Person und Tag</label>
                <input type="number" min={1} max={200} value={s.aiSpellingDaily} onChange={(ev) => set('aiSpellingDaily', Math.max(1, Math.min(200, Number(ev.target.value) || 1)))} />
              </div>
            </>
          )}
          <Check
            label="KI-Feedback für Lernende"
            checked={s.aiFeedback}
            disabled={!f.ai}
            onChange={(v) => set('aiFeedback', v)}
            hint="Jede Nutzung erscheint automatisch im Logbuch. Keine Namen im Prompt."
          />
          <div className="field" style={{ maxWidth: 260 }}>
            <label>Anfragen je Person und Tag</label>
            <input type="number" min={0} max={100} value={s.aiDailyLimit} disabled={!f.ai} onChange={(ev) => set('aiDailyLimit', Number(ev.target.value))} />
          </div>
        </AccBox>

        <div className={e.footer}>
          <button className="btn" onClick={exportJson}>
            Einstellungen exportieren
          </button>
          <label className="btn">
            Einstellungen importieren
            <input type="file" accept="application/json,.json" hidden onChange={(ev) => ev.target.files?.[0] && importJson(ev.target.files[0])} />
          </label>
          <span className="grow" />
          {error && <span className="error">{error}</span>}
          {saved && <span className={e.saved}>{saved}</span>}
          {fresh ? (
            <button className="btn primary big" onClick={saveAndGo}>
              {dirty ? 'Speichern und zum Projekt' : 'Weiter zum Projekt'}
            </button>
          ) : (
            <button className="btn primary big" disabled={!dirty} onClick={save}>
              Speichern
            </button>
          )}
        </div>
      </main>
    </>
  );
}

// Außerhalb der Seite definiert, damit Eingabefelder beim Tippen nicht neu entstehen und den Fokus verlieren
function AccBox({
  id: aid,
  title: t,
  inactive,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  inactive?: boolean;
  open: boolean;
  onToggle: (id: string) => void;
  children: React.ReactNode;
}) {
  return (
    <section className={`${e.acc} ${open ? e.open : ''} ${inactive ? e.inactive : ''}`}>
      <button className={e.head} onClick={() => onToggle(aid)} aria-expanded={open}>
        <span className={e.chev}>›</span>
        {t}
      </button>
      {open && <div className={e.body}>{children}</div>}
    </section>
  );
}

function Check({ label, checked, onChange, disabled, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; hint?: string }) {
  return (
    <label className={`${e.check} ${disabled ? e.off : ''}`} title={disabled ? 'von der Administration abgeschaltet' : undefined}>
      <input type="checkbox" checked={checked && !disabled} disabled={disabled} onChange={(ev) => onChange(ev.target.checked)} />
      <span>
        {label}
        {disabled && <em> – von der Administration abgeschaltet</em>}
        {hint && <small>{hint}</small>}
      </span>
    </label>
  );
}
