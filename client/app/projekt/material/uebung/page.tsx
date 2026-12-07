'use client';
/**
 * Übung (Material, Art „uebung“, Wunsch Jo, 7. Dezember 2026): geschlossene Formate wie bei LearningApps, aber
 * einfacher als LearningApps und H5P: kein Formular je Format, sondern alle Aufgaben untereinander auf einer Seite,
 * bearbeitet so, wie Lernende sie sehen (WYSIWYG, Menüband darüber). Format wählen unter „Einfügen“, dann direkt in
 * die Aufgabe schreiben. „Ausprobieren“ zeigt die Lernansicht. Lernende sehen nur die Lernansicht.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioEditor } from '@/components/AudioEditor';
import { Icon } from '@/components/Icon';
import { ProjectShell } from '@/components/ProjectShell';
import { Topbar } from '@/components/Topbar';
import { AudioChip, UebungPlayer } from '@/components/UebungPlayer';
import { ApiError, get, href, patch } from '@/lib/api';
import { blobToDataUrl } from '@/lib/audio';
import type { ProjectView } from '@/lib/types';
import * as U from '@/lib/uebung';
import { useMe, useQuery } from '@/lib/useMe';
import rb from '@/components/ribbon.module.css';
import pl from '@/components/uebung.module.css';
import st from './uebung.module.css';

const MAX = 4_000_000;
const TYPES: U.TaskType[] = ['choice', 'pairs', 'groups', 'order', 'cloze', 'hotspot'];

const INFO = `## So entsteht eine Übung
Unter „Einfügen“ wählst du das Format einer Aufgabe. Sie erscheint unter der gewählten Aufgabe und du schreibst direkt hinein: oben die Aufgabenstellung, darunter Antworten, Paare, Gruppen oder Kärtchen. Leere Zeilen zählen nicht, eine neue Zeile kommt mit dem Plus oder mit Enter in der letzten Zeile. „Ausprobieren“ oben rechts zeigt die Übung so, wie Lernende sie sehen.

## Formate
**Auswahl**: Haken an jede richtige Antwort. Ist mehr als eine richtig, dürfen Lernende mehrere wählen (Multiple Choice), sonst nur eine (Single Choice, auch Richtig/Falsch).
**Paare zuordnen**: links und rechts, was zusammengehört. Lernende sehen die rechte Seite gemischt.
**Gruppen zuordnen**: Gruppen mit ihren Kärtchen. Lernende bekommen alle Kärtchen gemischt.
**Reihenfolge**: Kärtchen in der richtigen Folge eintragen; Lernende bekommen sie gemischt.
**Lückentext**: Text schreiben, ein Wort markieren und „Lücke“ wählen. In eckigen Klammern geht es auch direkt: [Lösung], weitere richtige mit Semikolon [Rom;rom], falsche Vorschläge mit Strich [Rom|Paris|Athen]. Lernende tippen ein, wählen aus einer Liste oder setzen Wörter aus einer Sammlung ein (Menüband „Lückentext“).
**Bild markieren**: Bild einfügen, dann auf dem Bild Rechtecke um die gesuchten Stellen ziehen und benennen. Lernende tippen die Stellen an.

## Bild und Ton
Jede Aufgabe und jedes Kärtchen kann ein Bild und einen Ton haben (die kleinen Knöpfe rechts). Der Ton öffnet den Audioeditor: aufnehmen, Sounds importieren, schneiden.

## Für alle bedienbar
Lernende brauchen nie zu ziehen: Kärtchen antippen, dann den Platz antippen. Ziehen mit der Maus geht zusätzlich. Mit der Tastatur: Tab und Enter, bei „Bild markieren“ Pfeiltasten.

## Freigeben
Wie jedes Material: unter „Materialien“ in Projekte übernehmen, für alle, Gruppen oder einzelne Lernende. Ergebnisse der Lernenden werden noch nicht gespeichert; die Übung dient dem Üben mit sofortiger Rückmeldung.`;

/** Bild verkleinern (längste Seite px) und als data:-Adresse */
async function shrink(file: Blob, px = 1000): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const k = Math.min(1, px / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function pickImage(px: number): Promise<string | null> {
  return new Promise((res) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = 'image/*';
    i.onchange = () => (i.files?.[0] ? shrink(i.files[0], px).then(res, () => res(null)) : res(null));
    i.click();
  });
}

type Tab = 'insert' | 'uebung' | 'task';
type AudioTarget = { src: string | null; done: (url: string | null) => void } | null;

export default function UebungPage() {
  const [me] = useMe();
  const idParam = useQuery('id');
  const mParam = useQuery('m');
  const tryParam = useQuery('ausprobieren');
  const id = idParam ? Number(idParam) : NaN;
  const mid = mParam ? Number(mParam) : NaN;
  const [project, setProject] = useState<ProjectView | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [doc, setDoc] = useState<U.UebungDoc | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<'ok' | 'dirty' | 'saving'>('ok');
  const [mode, setMode] = useState<'edit' | 'try'>('edit');
  const [sel, setSel] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('insert');
  const [audio, setAudio] = useState<AudioTarget>(null);
  const [round, setRound] = useState(0);
  const hist = useRef<{ undo: U.UebungDoc[]; redo: U.UebungDoc[]; at: number }>({ undo: [], redo: [], at: 0 });
  const areas = useRef(new Map<string, HTMLTextAreaElement>());

  useEffect(() => {
    if (!Number.isInteger(id) || !Number.isInteger(mid)) return;
    get<ProjectView>(`/api/projects/${id}`).then(setProject, (e) => setError(String(e.message ?? e)));
    get<{ page: { title: string; body: string }; canEdit: boolean }>(`/api/projects/${id}/materials/${mid}`).then(
      (r) => {
        const d = U.parseUebung(r.page.body);
        setDoc(d);
        setTitle(r.page.title);
        setCanEdit(r.canEdit);
        setSel(d.tasks[0]?.id ?? null);
      },
      (e) => setError(e instanceof ApiError ? e.message : String(e)),
    );
  }, [id, mid]);
  useEffect(() => {
    if (tryParam) setMode('try');
  }, [tryParam]);

  /** Änderung mit Rückgängig (Tippen innerhalb einer Sekunde ist ein Schritt) */
  const change = useCallback((f: (d: U.UebungDoc) => U.UebungDoc) => {
    setDoc((d) => {
      if (!d) return d;
      const h = hist.current;
      const now = Date.now();
      if (now - h.at > 1000) {
        h.undo.push(d);
        if (h.undo.length > 80) h.undo.shift();
      }
      h.at = now;
      h.redo = [];
      return f(d);
    });
    setSaved('dirty');
  }, []);
  function undo() {
    const h = hist.current;
    const prev = h.undo.pop();
    if (!prev || !doc) return;
    h.redo.push(doc);
    h.at = 0;
    setDoc(prev);
    setSaved('dirty');
  }
  function redo() {
    const h = hist.current;
    const next = h.redo.pop();
    if (!next || !doc) return;
    h.undo.push(doc);
    h.at = 0;
    setDoc(next);
    setSaved('dirty');
  }
  const setTask = useCallback((tid: string, f: (t: U.Task) => U.Task) => change((d) => ({ ...d, tasks: d.tasks.map((t) => (t.id === tid ? f(t) : t)) })), [change]);

  const body = useMemo(() => (doc ? JSON.stringify(doc) : ''), [doc]);
  const save = useCallback(async () => {
    if (!doc || !canEdit) return;
    if (body.length > MAX) {
      setError('Die Übung ist zu groß (höchstens 4 MB samt Bildern und Tönen). Bitte Töne kürzen oder Bilder entfernen.');
      return;
    }
    setSaved('saving');
    try {
      await patch(`/api/projects/${id}/materials/${mid}`, { title: title.trim() || 'Übung', body });
      setSaved((s) => (s === 'saving' ? 'ok' : s));
      setError('');
    } catch (e) {
      setSaved('dirty');
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }, [doc, canEdit, body, id, mid, title]);
  useEffect(() => {
    if (saved !== 'dirty') return;
    const t = setTimeout(() => void save(), 1200);
    return () => clearTimeout(t);
  }, [saved, body, title, save]);
  useEffect(() => {
    if (saved === 'ok') return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [saved]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || mode !== 'edit') return;
      const t = e.target as HTMLElement;
      if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
      } else if (e.key.toLowerCase() === 'z' && !t.closest('input, textarea')) {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
      }
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  });

  if (!me || !project) return <Topbar me={me ?? null} />;
  const editing = canEdit && mode === 'edit';
  const task = doc?.tasks.find((t) => t.id === sel) ?? null;

  function addTask(type: U.TaskType) {
    const t = U.blankTask(type);
    change((d) => {
      const i = d.tasks.findIndex((x) => x.id === sel);
      const tasks = [...d.tasks];
      tasks.splice(i < 0 ? tasks.length : i + 1, 0, t);
      return { ...d, tasks };
    });
    setSel(t.id);
    setTab('task');
    setTimeout(() => {
      const el = document.getElementById(`task-${t.id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.querySelector<HTMLTextAreaElement>('textarea')?.focus();
    }, 50);
  }
  function moveTask(d: number) {
    if (!task) return;
    change((x) => {
      const i = x.tasks.findIndex((t) => t.id === task.id);
      const j = i + d;
      if (j < 0 || j >= x.tasks.length) return x;
      const tasks = [...x.tasks];
      [tasks[i], tasks[j]] = [tasks[j], tasks[i]];
      return { ...x, tasks };
    });
    setTimeout(() => document.getElementById(`task-${task.id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30);
  }
  function dupTask() {
    if (!task) return;
    // neue Kennungen, damit Antworten nicht verwechselt werden
    const json = JSON.stringify(task).replace(/"id":"[^"]+"/g, () => `"id":"${U.uid()}"`);
    const copy = JSON.parse(json) as U.Task;
    change((d) => {
      const i = d.tasks.findIndex((t) => t.id === task.id);
      const tasks = [...d.tasks];
      tasks.splice(i + 1, 0, copy);
      return { ...d, tasks };
    });
    setSel(copy.id);
  }
  function delTask() {
    if (!task || !doc) return;
    const i = doc.tasks.findIndex((t) => t.id === task.id);
    change((d) => ({ ...d, tasks: d.tasks.filter((t) => t.id !== task.id) }));
    setSel(doc.tasks[i + 1]?.id ?? doc.tasks[i - 1]?.id ?? null);
  }
  /** Lücke: markiertes Wort im Lückentext in Klammern setzen */
  function makeGap() {
    if (!task || task.type !== 'cloze') return;
    const ta = areas.current.get(task.id);
    const text = task.text ?? '';
    if (!ta) return;
    let s = ta.selectionStart;
    let e = ta.selectionEnd;
    if (s === e) {
      // ohne Markierung: Wort an der Schreibmarke
      while (s > 0 && /[\p{L}\p{N}'-]/u.test(text[s - 1])) s--;
      while (e < text.length && /[\p{L}\p{N}'-]/u.test(text[e])) e++;
    }
    const word = text.slice(s, e).trim();
    if (!word || /[[\]]/.test(word)) return;
    const lead = text.slice(s, e).length - text.slice(s, e).trimStart().length;
    const a = s + lead;
    const b = a + word.length;
    const next = `${text.slice(0, a)}[${word}]${text.slice(b)}`;
    setTask(task.id, (t) => ({ ...t, text: next }));
    setTimeout(() => {
      ta.focus();
      ta.setSelectionRange(b + 2, b + 2);
    }, 0);
  }
  const editAudio = (src: string | null, done: (url: string | null) => void) => setAudio({ src, done });

  return (
    <ProjectShell
      me={me}
      project={project}
      where="Material"
      fill
      info={{ key: 'uebung', title: 'Übung', text: INFO }}
      crumbs={
        canEdit ? (
          <input className={st.crumbTitle} value={title} onChange={(e) => (setTitle(e.target.value), setSaved('dirty'))} placeholder="Name der Übung" aria-label="Name der Übung" size={Math.max(12, Math.min(48, title.length + 2))} />
        ) : (
          <span className="muted">{title}</span>
        )
      }
      actions={
        <>
          <a className="btn" href={href(project.werkstatt ? '/materialien/' : `/projekt/material/?id=${id}`)}>
            ← {project.werkstatt ? 'Materialien' : 'Material'}
          </a>
          {canEdit && (
            <>
              <div className="seg" role="group" aria-label="Ansicht">
                <button className={`btn ${mode === 'edit' ? 'on' : ''}`} onClick={() => setMode('edit')}>
                  Bearbeiten
                </button>
                <button className={`btn ${mode === 'try' ? 'on' : ''}`} onClick={() => (setMode('try'), setRound((r) => r + 1))}>
                  Ausprobieren
                </button>
              </div>
              {mode === 'edit' && (
                <>
                  <button className="btn" onClick={undo} disabled={!hist.current.undo.length} title="Rückgängig (Strg+Z)">
                    ↶
                  </button>
                  <button className="btn" onClick={redo} disabled={!hist.current.redo.length} title="Wiederholen (Strg+Umschalt+Z)">
                    ↷
                  </button>
                </>
              )}
              <span className="muted" style={{ fontSize: 12 }}>
                {saved === 'ok' ? 'Gespeichert' : saved === 'saving' ? 'Speichert …' : 'Nicht gespeichert'}
              </span>
            </>
          )}
        </>
      }
    >
      {error && <div className="error">{error}</div>}
      {doc && !editing && (
        <div className={st.scrollArea}>
          <UebungPlayer doc={doc} round={round} />
        </div>
      )}
      {doc && editing && (
        <div className={st.shell}>
          <Ribbon tab={tab} setTab={setTab} doc={doc} task={task} change={change} setTask={setTask} addTask={addTask} moveTask={moveTask} dupTask={dupTask} delTask={delTask} makeGap={makeGap} editAudio={editAudio} />
          <div className={st.wrap}>
            <aside className={st.side} aria-label="Aufgaben">
              <div className={st.sideHead}>Aufgaben</div>
              {doc.tasks.map((t, i) => {
                const p = U.problem(t);
                return (
                  <button
                    key={t.id}
                    className={`${st.outItem} ${t.id === sel ? st.outOn : ''}`}
                    onClick={() => {
                      setSel(t.id);
                      document.getElementById(`task-${t.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    title={p ?? undefined}
                  >
                    <span className={st.outNum}>{i + 1}</span>
                    <Icon name={t.type} size={15} />
                    <span className={st.outText}>{t.prompt.trim() || U.TASK_LABEL[t.type]}</span>
                    {p && <span className={st.warn} aria-label="unvollständig" />}
                  </button>
                );
              })}
              {!doc.tasks.length && <p className="muted">Noch keine Aufgabe. Oben unter „Einfügen“ ein Format wählen.</p>}
            </aside>
            <main className={st.main}>
              <div className={pl.player}>
                <textarea
                  className={`${st.introEdit}`}
                  value={doc.intro}
                  onChange={(e) => change((d) => ({ ...d, intro: e.target.value }))}
                  placeholder="Einleitung (optional), z. B. worum es geht oder wie lange man braucht"
                  rows={Math.max(1, doc.intro.split('\n').length)}
                />
                {doc.tasks.map((t, i) => (
                  <TaskEdit
                    key={t.id}
                    t={t}
                    n={i + 1}
                    on={t.id === sel}
                    select={() => {
                      if (sel !== t.id) {
                        setSel(t.id);
                        if (tab === 'insert') setTab('task');
                      }
                    }}
                    set={(f) => setTask(t.id, f)}
                    editAudio={editAudio}
                    areaRef={(el) => (el ? areas.current.set(t.id, el) : areas.current.delete(t.id))}
                    onError={setError}
                  />
                ))}
                <div className={st.addRow}>
                  <span className="muted">Neue Aufgabe:</span>
                  {TYPES.map((k) => (
                    <button key={k} className="btn" onClick={() => (setSel(doc.tasks.at(-1)?.id ?? null), addTask(k))} title={U.TASK_HINT[k]}>
                      <Icon name={k} size={15} /> {U.TASK_LABEL[k]}
                    </button>
                  ))}
                </div>
              </div>
            </main>
          </div>
        </div>
      )}
      {audio && (
        <div className={st.modalBg} role="dialog" aria-modal="true" aria-label="Ton bearbeiten">
          <div className={st.modal}>
            <div className={st.modalHead}>
              <strong>Ton</strong>
              <span className="muted">aufnehmen, Sounds importieren, schneiden; gespeichert wird die Mischung</span>
              <span className="grow" />
              {audio.src && (
                <button className="btn danger" onClick={() => (audio.done(null), setAudio(null))}>
                  Ton entfernen
                </button>
              )}
              <button className="btn icon" onClick={() => setAudio(null)} aria-label="Schließen">
                <Icon name="close" size={16} />
              </button>
            </div>
            <AudioEditor
              compact
              src={audio.src}
              saveLabel="Übernehmen"
              maxBytes={2_500_000}
              onCancel={() => setAudio(null)}
              onSave={async (wav) => {
                audio.done(await blobToDataUrl(wav));
                setAudio(null);
              }}
            />
          </div>
        </div>
      )}
    </ProjectShell>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Menüband

type RibbonProps = {
  tab: Tab;
  setTab: (t: Tab) => void;
  doc: U.UebungDoc;
  task: U.Task | null;
  change: (f: (d: U.UebungDoc) => U.UebungDoc) => void;
  setTask: (id: string, f: (t: U.Task) => U.Task) => void;
  addTask: (t: U.TaskType) => void;
  moveTask: (d: number) => void;
  dupTask: () => void;
  delTask: () => void;
  makeGap: () => void;
  editAudio: (src: string | null, done: (url: string | null) => void) => void;
};

function G({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={rb.group}>
      <div className={rb.groupBody}>{children}</div>
      <div className={rb.groupLabel}>{label}</div>
    </div>
  );
}

function Ribbon({ tab, setTab, doc, task, change, setTask, addTask, moveTask, dupTask, delTask, makeGap, editAudio }: RibbonProps) {
  const set = (f: (t: U.Task) => U.Task) => task && setTask(task.id, f);
  const i = task ? doc.tasks.findIndex((t) => t.id === task.id) : -1;
  return (
    <div className={rb.ribbon} style={{ '--rb': 'var(--ue-color, #0f7b6c)' } as React.CSSProperties} onMouseDown={(e) => (e.target as Element).closest('button') && e.preventDefault()}>
      <div className={rb.tabs} role="tablist">
        {(
          [
            ['insert', 'Einfügen'],
            ['uebung', 'Übung'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`${rb.tab} ${tab === k ? rb.tabOn : ''}`} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
        {task && (
          <span className={rb.ctxWrap}>
            <button role="tab" aria-selected={tab === 'task'} className={`${rb.tab} ${rb.tabCtx} ${tab === 'task' ? rb.tabOn : ''}`} onClick={() => setTab('task')} title="Einstellungen der gewählten Aufgabe">
              {U.TASK_LABEL[task.type]}
            </button>
          </span>
        )}
      </div>
      <div className={rb.groups}>
        {tab === 'insert' && (
          <>
            <G label="Neue Aufgabe">
              {TYPES.map((k) => (
                <button key={k} className={`btn ${rb.big}`} onClick={() => addTask(k)} title={U.TASK_HINT[k]}>
                  <Icon name={k} size={20} />
                  {U.TASK_LABEL[k]}
                </button>
              ))}
            </G>
            <G label="Zur Aufgabe">
              <button className={`btn ${rb.big}`} disabled={!task} onClick={() => task && pickImage(1200).then((img) => img && set((t) => ({ ...t, img })))} title="Bild über der Aufgabe, z. B. eine Quelle oder Karte">
                <Icon name="image" size={20} />
                Bild
              </button>
              <button className={`btn ${rb.big}`} disabled={!task} onClick={() => task && editAudio(task.audio ?? null, (audio) => set((t) => ({ ...t, audio: audio ?? undefined })))} title="Ton zur Aufgabe: aufnehmen oder Sound importieren, z. B. Hörverstehen">
                <Icon name="mic" size={20} />
                Ton
              </button>
            </G>
          </>
        )}
        {tab === 'uebung' && (
          <>
            <G label="Ablauf">
              <select value={doc.layout ?? 'single'} onChange={(e) => change((d) => ({ ...d, layout: e.target.value as 'single' | 'list' }))} aria-label="Ablauf">
                <option value="single">Eine Aufgabe nach der anderen</option>
                <option value="list">Alle Aufgaben untereinander</option>
              </select>
              <label className={rb.check}>
                <input type="checkbox" checked={!!doc.shuffleTasks} onChange={(e) => change((d) => ({ ...d, shuffleTasks: e.target.checked }))} /> Aufgaben mischen
              </label>
            </G>
            <G label="Hilfe für Lernende">
              <label className={rb.check} title="Nach dem Prüfen dürfen Lernende sich die richtige Lösung zeigen lassen">
                <input type="checkbox" checked={doc.solution !== false} onChange={(e) => change((d) => ({ ...d, solution: e.target.checked }))} /> „Lösung zeigen“ erlauben
              </label>
            </G>
          </>
        )}
        {tab === 'task' && task && (
          <>
            <G label="Aufgabe">
              <button className={`btn ${rb.big}`} onClick={() => moveTask(-1)} disabled={i <= 0}>
                <Icon name="up" size={18} />
                Nach oben
              </button>
              <button className={`btn ${rb.big}`} onClick={() => moveTask(1)} disabled={i < 0 || i >= doc.tasks.length - 1}>
                <Icon name="down" size={18} />
                Nach unten
              </button>
              <button className={`btn ${rb.big}`} onClick={dupTask}>
                <Icon name="copy" size={18} />
                Kopie
              </button>
              <button className={`btn ${rb.big}`} onClick={delTask}>
                <Icon name="trash" size={18} />
                Löschen
              </button>
            </G>
            <G label="Bild und Ton">
              <button className={`btn ${rb.big}`} onClick={() => pickImage(1200).then((img) => img && set((t) => ({ ...t, img })))}>
                <Icon name="image" size={18} />
                {task.img ? 'Anderes Bild' : 'Bild'}
              </button>
              <button className={`btn ${rb.big}`} onClick={() => editAudio(task.audio ?? null, (audio) => set((t) => ({ ...t, audio: audio ?? undefined })))}>
                <Icon name="mic" size={18} />
                {task.audio ? 'Ton ändern' : 'Ton'}
              </button>
            </G>
            {task.type === 'cloze' && (
              <G label="Lücken">
                <button className={`btn ${rb.big}`} onClick={makeGap} title="Markiertes Wort (oder das Wort an der Schreibmarke) wird eine Lücke">
                  <Icon name="cloze" size={18} />
                  Lücke
                </button>
                <select value={task.gapMode ?? 'type'} onChange={(e) => set((t) => ({ ...t, gapMode: e.target.value as U.Task['gapMode'] }))} aria-label="Art der Lücken">
                  <option value="type">Eintippen</option>
                  <option value="pick">Aus Liste wählen</option>
                  <option value="bank">Wörter einsetzen</option>
                </select>
                {(task.gapMode ?? 'type') === 'type' && (
                  <label className={rb.check}>
                    <input type="checkbox" checked={!!task.exact} onChange={(e) => set((t) => ({ ...t, exact: e.target.checked }))} /> Groß/klein beachten
                  </label>
                )}
              </G>
            )}
            {(task.type === 'choice' || task.type === 'pairs' || task.type === 'order') && (
              <G label="Anzeige">
                <label className={rb.check} title={task.type === 'order' ? 'Aus bleibt die eingetragene Folge stehen (nur sinnvoll zum Vorführen)' : 'Antworten bzw. linke Seite in zufälliger Folge zeigen'}>
                  <input type="checkbox" checked={task.shuffle !== false} onChange={(e) => set((t) => ({ ...t, shuffle: e.target.checked }))} /> Mischen
                </label>
              </G>
            )}
            <G label="Rückmeldung">
              <input value={task.ok ?? ''} onChange={(e) => set((t) => ({ ...t, ok: e.target.value }))} placeholder="wenn richtig: Richtig!" aria-label="Rückmeldung, wenn richtig" style={{ width: 170 }} />
              <input value={task.bad ?? ''} onChange={(e) => set((t) => ({ ...t, bad: e.target.value }))} placeholder="wenn falsch: z. B. ein Tipp" aria-label="Rückmeldung, wenn falsch" style={{ width: 190 }} />
            </G>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Aufgaben bearbeiten (sieht aus wie die Lernansicht)

function AutoArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { areaRef?: (el: HTMLTextAreaElement | null) => void }) {
  const { areaRef, ...rest } = props;
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  });
  return (
    <textarea
      rows={1}
      {...rest}
      ref={(el) => {
        ref.current = el;
        areaRef?.(el);
      }}
    />
  );
}

/** Kärtchen bearbeiten: Text, Bild, Ton, Entfernen */
function ItemEdit({
  x,
  set,
  remove,
  placeholder,
  before,
  onEnter,
  editAudio,
  onError,
}: {
  x: U.Media & { text: string; id: string };
  set: (p: Partial<U.Item>) => void;
  remove?: () => void;
  placeholder: string;
  before?: React.ReactNode;
  onEnter?: () => void;
  editAudio: RibbonProps['editAudio'];
  onError: (m: string) => void;
}) {
  return (
    <div className={st.itemEdit} data-item={x.id}>
      {before}
      <div className={st.itemField}>
        {x.img && (
          <span className={st.thumb}>
            <img src={x.img} alt="" />
            <button className={st.thumbX} onClick={() => set({ img: undefined })} aria-label="Bild entfernen">
              ×
            </button>
          </span>
        )}
        <AutoArea
          className={st.itemInput}
          value={x.text}
          placeholder={placeholder}
          onChange={(e) => set({ text: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && onEnter) {
              e.preventDefault();
              onEnter();
            }
          }}
          onPaste={(e) => {
            const f = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
            if (f) {
              e.preventDefault();
              shrink(f, 600).then((img) => set({ img }), () => onError('Bild ließ sich nicht einfügen.'));
            }
          }}
        />
        {x.audio && <AudioChip src={x.audio} />}
      </div>
      <button className={`btn icon ${st.mini}`} onClick={() => pickImage(600).then((img) => img && set({ img }))} title={x.img ? 'Anderes Bild' : 'Bild (oder einfügen mit Strg+V)'} aria-label="Bild">
        <Icon name="image" size={15} />
      </button>
      <button className={`btn icon ${st.mini} ${x.audio ? st.miniOn : ''}`} onClick={() => editAudio(x.audio ?? null, (audio) => set({ audio: audio ?? undefined }))} title={x.audio ? 'Ton ändern' : 'Ton aufnehmen oder importieren'} aria-label="Ton">
        <Icon name="mic" size={15} />
      </button>
      {remove && (
        <button className={`btn icon ${st.mini}`} onClick={remove} title="Entfernen" aria-label="Entfernen">
          <Icon name="close" size={15} />
        </button>
      )}
    </div>
  );
}

const focusLast = (sel: string) => setTimeout(() => document.querySelector<HTMLTextAreaElement>(`${sel} [data-item]:last-of-type textarea`)?.focus(), 30);
const focusItem = (id: string) => setTimeout(() => document.querySelector<HTMLTextAreaElement>(`[data-item="${id}"] textarea`)?.focus(), 30);

function TaskEdit({
  t,
  n,
  on,
  select,
  set,
  editAudio,
  areaRef,
  onError,
}: {
  t: U.Task;
  n: number;
  on: boolean;
  select: () => void;
  set: (f: (t: U.Task) => U.Task) => void;
  editAudio: RibbonProps['editAudio'];
  areaRef: (el: HTMLTextAreaElement | null) => void;
  onError: (m: string) => void;
}) {
  const p = U.problem(t);
  const blank = (): U.Item => ({ id: U.uid(), text: '' });
  const PROMPT: Record<U.TaskType, string> = {
    choice: 'Frage, z. B. Wann begann der Erste Weltkrieg?',
    pairs: 'Aufgabe, z. B. Ordne jedem Begriff die passende Erklärung zu.',
    groups: 'Aufgabe, z. B. Sortiere die Tiere: Säugetier oder Vogel?',
    order: 'Aufgabe, z. B. Bring die Ereignisse in die richtige Reihenfolge.',
    cloze: 'Aufgabe, z. B. Ergänze die Lücken.',
    hotspot: 'Aufgabe, z. B. Finde die Teile der Zelle.',
  };
  return (
    <section id={`task-${t.id}`} className={`${pl.task} ${st.taskEdit} ${on ? st.taskOn : ''}`} onFocusCapture={select} onMouseDown={select}>
      <header className={pl.taskHead}>
        <span className={pl.num}>{n}</span>
        <div className={pl.prompt}>
          <span className={st.typeChip}>
            <Icon name={t.type} size={13} /> {U.TASK_LABEL[t.type]}
          </span>
          <AutoArea className={st.promptInput} value={t.prompt} placeholder={PROMPT[t.type]} onChange={(e) => set((x) => ({ ...x, prompt: e.target.value }))} />
        </div>
      </header>
      {(t.img || t.audio) && (
        <div className={pl.taskMedia}>
          {t.img && (
            <span className={st.thumbBig}>
              <img src={t.img} alt="" className={pl.promptImg} />
              <button className={st.thumbX} onClick={() => set((x) => ({ ...x, img: undefined }))} aria-label="Bild entfernen">
                ×
              </button>
            </span>
          )}
          {t.audio && (
            <>
              <AudioChip src={t.audio} label="Ton zur Aufgabe" />
              <button className="btn" onClick={() => editAudio(t.audio ?? null, (audio) => set((x) => ({ ...x, audio: audio ?? undefined })))}>
                Ton bearbeiten
              </button>
            </>
          )}
        </div>
      )}
      <div className={pl.taskBody}>
        {t.type === 'choice' && (
          <div className={st.list}>
            {(t.options ?? []).map((o, i) => (
              <ItemEdit
                key={o.id}
                x={o}
                placeholder={i === 0 ? 'Antwort' : 'weitere Antwort'}
                editAudio={editAudio}
                onError={onError}
                set={(q) => set((x) => ({ ...x, options: x.options!.map((y) => (y.id === o.id ? { ...y, ...q } : y)) }))}
                remove={(t.options ?? []).length > 2 ? () => set((x) => ({ ...x, options: x.options!.filter((y) => y.id !== o.id) })) : undefined}
                onEnter={
                  i === (t.options ?? []).length - 1
                    ? () => {
                        const it = { ...blank(), ok: false };
                        set((x) => ({ ...x, options: [...x.options!, it] }));
                        focusItem(it.id);
                      }
                    : undefined
                }
                before={
                  <button
                    className={`${st.okBtn} ${o.ok ? st.okOn : ''}`}
                    onClick={() => set((x) => ({ ...x, options: x.options!.map((y) => (y.id === o.id ? { ...y, ok: !y.ok } : y)) }))}
                    aria-pressed={o.ok}
                    title={o.ok ? 'Richtig (klicken: falsch)' : 'Falsch (klicken: richtig)'}
                  >
                    <Icon name={o.ok ? 'check' : 'close'} size={14} />
                  </button>
                }
              />
            ))}
            <button className={st.addBtn} onClick={() => (set((x) => ({ ...x, options: [...x.options!, { ...blank(), ok: false }] })), focusLast(`#task-${t.id}`))}>
              + Antwort
            </button>
            <p className={st.hint}>{U.isChoiceMulti(t) ? 'Mehrere Antworten sind richtig: Lernende dürfen mehrere wählen.' : 'Eine Antwort ist richtig: Lernende wählen genau eine.'}</p>
          </div>
        )}
        {t.type === 'pairs' && (
          <div className={st.list}>
            {(t.pairs ?? []).map((pr, i) => (
              <div key={pr.id} className={st.pairEdit}>
                <ItemEdit x={pr.a} placeholder="links, z. B. Begriff" editAudio={editAudio} onError={onError} set={(q) => set((x) => ({ ...x, pairs: x.pairs!.map((y) => (y.id === pr.id ? { ...y, a: { ...y.a, ...q } } : y)) }))} />
                <span className={pl.link}>↔</span>
                <ItemEdit
                  x={pr.b}
                  placeholder="rechts, z. B. Erklärung"
                  editAudio={editAudio}
                  onError={onError}
                  set={(q) => set((x) => ({ ...x, pairs: x.pairs!.map((y) => (y.id === pr.id ? { ...y, b: { ...y.b, ...q } } : y)) }))}
                  remove={(t.pairs ?? []).length > 2 ? () => set((x) => ({ ...x, pairs: x.pairs!.filter((y) => y.id !== pr.id) })) : undefined}
                  onEnter={
                    i === (t.pairs ?? []).length - 1
                      ? () => {
                          const np = { id: U.uid(), a: blank(), b: blank() };
                          set((x) => ({ ...x, pairs: [...x.pairs!, np] }));
                          focusItem(np.a.id);
                        }
                      : undefined
                  }
                />
              </div>
            ))}
            <button className={st.addBtn} onClick={() => set((x) => ({ ...x, pairs: [...x.pairs!, { id: U.uid(), a: blank(), b: blank() }] }))}>
              + Paar
            </button>
          </div>
        )}
        {t.type === 'groups' && (
          <div className={pl.groupCols}>
            {(t.groups ?? []).map((g, gi) => (
              <div key={g.id} className={`${pl.groupBox} ${st.groupEdit}`} id={`g-${g.id}`}>
                <div className={st.groupHead}>
                  <input className={st.groupTitleIn} value={g.title} placeholder={`Gruppe ${gi + 1}`} onChange={(e) => set((x) => ({ ...x, groups: x.groups!.map((y) => (y.id === g.id ? { ...y, title: e.target.value } : y)) }))} />
                  {(t.groups ?? []).length > 2 && (
                    <button className={`btn icon ${st.mini}`} onClick={() => set((x) => ({ ...x, groups: x.groups!.filter((y) => y.id !== g.id) }))} aria-label="Gruppe entfernen" title="Gruppe entfernen">
                      <Icon name="close" size={14} />
                    </button>
                  )}
                </div>
                {g.items.map((it, ii) => (
                  <ItemEdit
                    key={it.id}
                    x={it}
                    placeholder="Kärtchen"
                    editAudio={editAudio}
                    onError={onError}
                    set={(q) => set((x) => ({ ...x, groups: x.groups!.map((y) => (y.id === g.id ? { ...y, items: y.items.map((z) => (z.id === it.id ? { ...z, ...q } : z)) } : y)) }))}
                    remove={g.items.length > 1 ? () => set((x) => ({ ...x, groups: x.groups!.map((y) => (y.id === g.id ? { ...y, items: y.items.filter((z) => z.id !== it.id) } : y)) })) : undefined}
                    onEnter={
                      ii === g.items.length - 1
                        ? () => {
                            const ni = blank();
                            set((x) => ({ ...x, groups: x.groups!.map((y) => (y.id === g.id ? { ...y, items: [...y.items, ni] } : y)) }));
                            focusItem(ni.id);
                          }
                        : undefined
                    }
                  />
                ))}
                <button className={st.addBtn} onClick={() => set((x) => ({ ...x, groups: x.groups!.map((y) => (y.id === g.id ? { ...y, items: [...y.items, blank()] } : y)) }))}>
                  + Kärtchen
                </button>
              </div>
            ))}
            <button className={`${st.addBtn} ${st.addGroup}`} onClick={() => set((x) => ({ ...x, groups: [...x.groups!, { id: U.uid(), title: '', items: [blank()] }] }))}>
              + Gruppe
            </button>
          </div>
        )}
        {t.type === 'order' && (
          <div className={st.list}>
            <p className={st.hint}>In der richtigen Reihenfolge eintragen. Lernende bekommen die Kärtchen gemischt.</p>
            {(t.items ?? []).map((it, i) => (
              <ItemEdit
                key={it.id}
                x={it}
                placeholder={i === 0 ? 'erstes Kärtchen' : 'nächstes Kärtchen'}
                editAudio={editAudio}
                onError={onError}
                set={(q) => set((x) => ({ ...x, items: x.items!.map((y) => (y.id === it.id ? { ...y, ...q } : y)) }))}
                remove={(t.items ?? []).length > 2 ? () => set((x) => ({ ...x, items: x.items!.filter((y) => y.id !== it.id) })) : undefined}
                onEnter={
                  i === (t.items ?? []).length - 1
                    ? () => {
                        const ni = blank();
                        set((x) => ({ ...x, items: [...x.items!, ni] }));
                        focusItem(ni.id);
                      }
                    : undefined
                }
                before={
                  <span className={st.orderTools}>
                    <span className={pl.orderNum}>{i + 1}.</span>
                    <button
                      className={`btn icon ${st.mini}`}
                      disabled={i === 0}
                      aria-label="Nach oben"
                      onClick={() =>
                        set((x) => {
                          const items = [...x.items!];
                          [items[i - 1], items[i]] = [items[i], items[i - 1]];
                          return { ...x, items };
                        })
                      }
                    >
                      <Icon name="up" size={13} />
                    </button>
                  </span>
                }
              />
            ))}
            <button className={st.addBtn} onClick={() => set((x) => ({ ...x, items: [...x.items!, blank()] }))}>
              + Kärtchen
            </button>
          </div>
        )}
        {t.type === 'cloze' && <ClozeEdit t={t} set={set} areaRef={areaRef} />}
        {t.type === 'hotspot' && <HotspotEdit t={t} set={set} />}
      </div>
      {p && <div className={st.problem}>{p}</div>}
    </section>
  );
}

function ClozeEdit({ t, set, areaRef }: { t: U.Task; set: (f: (t: U.Task) => U.Task) => void; areaRef: (el: HTMLTextAreaElement | null) => void }) {
  const text = t.text ?? '';
  const { gaps } = U.parseCloze(text);
  const back = useRef<HTMLDivElement>(null);
  // Hintergrund mit hervorgehobenen Lücken hinter dem durchsichtigen Textfeld
  const shown: React.ReactNode[] = [];
  let last = 0;
  gaps.forEach((g, i) => {
    shown.push(text.slice(last, g.start));
    shown.push(
      <mark key={i} className={st.gapMark}>
        {text.slice(g.start, g.end)}
      </mark>,
    );
    last = g.end;
  });
  shown.push(text.slice(last) + '\n');
  const setGap = (i: number, p: Partial<U.Gap>) => {
    const g = gaps[i];
    const src = U.gapSource({ ...g, ...p });
    set((x) => ({ ...x, text: text.slice(0, g.start) + src + text.slice(g.end) }));
  };
  const list = (s: string) =>
    s
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  return (
    <div className={st.cloze}>
      <div className={st.clozeBox}>
        <div ref={back} className={st.clozeBack} aria-hidden>
          {shown}
        </div>
        <AutoArea
          areaRef={areaRef}
          className={st.clozeArea}
          value={text}
          placeholder="Text schreiben, dann ein Wort markieren und oben „Lücke“ wählen. Oder direkt: Die Hauptstadt von Italien ist [Rom]."
          onChange={(e) => set((x) => ({ ...x, text: e.target.value }))}
          onScroll={(e) => back.current && (back.current.scrollTop = e.currentTarget.scrollTop)}
          spellCheck
        />
      </div>
      {gaps.length > 0 && (
        <table className={st.gapTable}>
          <thead>
            <tr>
              <th>Lücke</th>
              <th>Lösung</th>
              <th>auch richtig</th>
              {(t.gapMode ?? 'type') !== 'type' && <th>falsche Vorschläge</th>}
            </tr>
          </thead>
          <tbody>
            {gaps.map((g, i) => (
              <tr key={i}>
                <td className={st.gapNo}>{i + 1}</td>
                <td>
                  <input value={g.answers[0]} onChange={(e) => setGap(i, { answers: [e.target.value || '…', ...g.answers.slice(1)] })} aria-label={`Lösung Lücke ${i + 1}`} />
                </td>
                <td>
                  <input defaultValue={g.answers.slice(1).join(', ')} key={g.answers.slice(1).join(',')} onBlur={(e) => setGap(i, { answers: [g.answers[0], ...list(e.target.value)] })} placeholder="mit Komma trennen" aria-label={`Weitere richtige Antworten Lücke ${i + 1}`} />
                </td>
                {(t.gapMode ?? 'type') !== 'type' && (
                  <td>
                    <input defaultValue={g.wrong.join(', ')} key={g.wrong.join(',')} onBlur={(e) => setGap(i, { wrong: list(e.target.value) })} placeholder={t.gapMode === 'pick' ? 'zur Auswahl, mit Komma' : 'zusätzliche Wörter, mit Komma'} aria-label={`Falsche Vorschläge Lücke ${i + 1}`} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {t.gapMode === 'pick' && gaps.some((g) => !g.wrong.length) && <p className={st.hint}>Für „Aus Liste wählen“ braucht jede Lücke falsche Vorschläge, sonst steht nur die Lösung zur Wahl.</p>}
    </div>
  );
}

function HotspotEdit({ t, set }: { t: U.Task; set: (f: (t: U.Task) => U.Task) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<U.Spot | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  if (!t.image)
    return (
      <div className={st.hotEmpty}>
        <button className="btn primary" onClick={() => pickImage(1600).then((image) => image && set((x) => ({ ...x, image })))}>
          <Icon name="image" size={16} /> Bild wählen
        </button>
        <span className="muted">z. B. eine Karte, ein Schaubild oder ein Foto</span>
      </div>
    );
  function down(e: React.PointerEvent) {
    if ((e.target as Element).closest('[data-spot]')) return;
    const r = box.current!.getBoundingClientRect();
    const pt = (ev: { clientX: number; clientY: number }) => ({ x: Math.max(0, Math.min(100, ((ev.clientX - r.left) / r.width) * 100)), y: Math.max(0, Math.min(100, ((ev.clientY - r.top) / r.height) * 100)) });
    const a = pt(e);
    const sid = U.uid();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    let cur: U.Spot = { id: sid, x: a.x, y: a.y, w: 0, h: 0, label: '' };
    const move = (ev: PointerEvent) => {
      const b = pt(ev);
      cur = { ...cur, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
      setDraft(cur);
    };
    const el = e.currentTarget as HTMLElement;
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      setDraft(null);
      if (cur.w < 1.5 || cur.h < 1.5) {
        // nur geklickt: kleines Quadrat um die Stelle
        cur = { ...cur, x: Math.max(0, a.x - 4), y: Math.max(0, a.y - 4), w: 8, h: 8 };
      }
      set((x) => ({ ...x, spots: [...(x.spots ?? []), cur] }));
      setFocus(sid);
      setTimeout(() => document.querySelector<HTMLInputElement>(`[data-spot-label="${sid}"]`)?.focus(), 30);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  }
  const spots = t.spots ?? [];
  return (
    <div className={st.hotEdit}>
      <p className={st.hint}>Rechteck um jede gesuchte Stelle ziehen (oder antippen) und rechts benennen.</p>
      <div className={st.hotRow}>
        <div ref={box} className={pl.hotImg} onPointerDown={down} style={{ touchAction: 'none' }}>
          <img src={t.image} alt="" draggable={false} />
          {[...spots, ...(draft ? [draft] : [])].map((s, i) => (
            <span key={s.id} data-spot className={`${st.spotRect} ${focus === s.id ? st.spotOn : ''}`} style={{ left: `${s.x}%`, top: `${s.y}%`, width: `${s.w}%`, height: `${s.h}%` }} onClick={() => setFocus(s.id)}>
              <span className={pl.spotNum}>{i + 1}</span>
            </span>
          ))}
        </div>
        <div className={st.spotList}>
          {spots.map((s, i) => (
            <div key={s.id} className={`${st.spotItem} ${focus === s.id ? st.spotOn : ''}`}>
              <span className={pl.spotNum}>{i + 1}</span>
              <input data-spot-label={s.id} value={s.label} placeholder="Was ist hier?" onFocus={() => setFocus(s.id)} onChange={(e) => set((x) => ({ ...x, spots: x.spots!.map((y) => (y.id === s.id ? { ...y, label: e.target.value } : y)) }))} />
              <button className={`btn icon ${st.mini}`} onClick={() => set((x) => ({ ...x, spots: x.spots!.filter((y) => y.id !== s.id) }))} aria-label="Stelle entfernen">
                <Icon name="close" size={14} />
              </button>
            </div>
          ))}
          <button className="btn" onClick={() => pickImage(1600).then((image) => image && set((x) => ({ ...x, image })))}>
            Anderes Bild
          </button>
        </div>
      </div>
    </div>
  );
}
