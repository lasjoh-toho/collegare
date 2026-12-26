'use client';
/**
 * Aufgabenkartei der Lehrkräfte (Wunsch Jo, 26. Dezember 2026): jede Aufgabe aus den eigenen Übungen ist auch ein
 * einzelner Baustein. Hier: Liste mit Suche und Filtern, Vorschau wie bei Lernenden und das Fenster „Aus der
 * Aufgabenkartei“ im Übungseditor. Nicht zu verwechseln mit „Meine Lernkartei“ der Lernenden.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { TagEditor } from '@/components/Materials';
import { AutoPlay, TaskPlay } from '@/components/UebungPlayer';
import { ApiError, get, href, patch, post } from '@/lib/api';
import * as U from '@/lib/uebung';
import m from '../app/projekt/material/material.module.css';
import k from './aufgabenkartei.module.css';
import st from './uebung.module.css';

export interface Baustein {
  id: number;
  type: U.TaskType;
  prompt: string;
  words: string;
  tags: string[];
  subject: string;
  grade: string;
  shared: boolean;
  mine: boolean;
  ownerName: string;
  media: boolean;
  projectId: number | null;
  materialId: number | null;
  sourceTitle: string;
  projectTitle: string;
  uses: number;
  createdAt: number;
  updatedAt: number;
}

export const TYPES: U.TaskType[] = ['choice', 'pairs', 'groups', 'order', 'timeline', 'cloze', 'hotspot'];
const plain = (s: string) => s.replace(/\*\*?([^*]+)\*\*?/g, '$1').replace(/\s+/g, ' ').trim();
const distinct = (l: string[]) => [...new Set(l.map((x) => x.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');

export type Meta = { tags?: string[]; subject?: string; grade?: string; shared?: boolean };

/** Fach und Jahrgang oder Lernjahr wie an den Materialien; gespeichert beim Verlassen des Feldes */
function SubjectGrade({ subject, grade, subjects = [], grades = [], onChange }: { subject: string; grade: string; subjects?: string[]; grades?: string[]; onChange: (p: { subject?: string; grade?: string }) => void }) {
  const [s, setS] = useState(subject);
  const [g, setG] = useState(grade);
  useEffect(() => setS(subject), [subject]);
  useEffect(() => setG(grade), [grade]);
  const enter = (e: React.KeyboardEvent<HTMLInputElement>) => e.key === 'Enter' && e.currentTarget.blur();
  return (
    <span className={k.subjectGrade}>
      <label>
        <span>Fach</span>
        <input className="input" value={s} maxLength={60} list="kartei-faecher" onChange={(e) => setS(e.target.value)} onBlur={() => s.trim() !== subject && onChange({ subject: s.trim() })} onKeyDown={enter} />
      </label>
      <label>
        <span>Jahrgang oder Lernjahr</span>
        <input className="input" value={g} maxLength={30} list="kartei-jahrgaenge" onChange={(e) => setG(e.target.value)} onBlur={() => g.trim() !== grade && onChange({ grade: g.trim() })} onKeyDown={enter} />
      </label>
      <datalist id="kartei-faecher">
        {subjects.map((x) => (
          <option key={x} value={x} />
        ))}
      </datalist>
      <datalist id="kartei-jahrgaenge">
        {grades.map((x) => (
          <option key={x} value={x} />
        ))}
      </datalist>
    </span>
  );
}

export function loadBausteine(): Promise<{ bausteine: Baustein[]; collected: { added: number } | null }> {
  return get('/api/aufgabenkartei');
}
/** Aufgaben zu Bausteinen holen; einsetzen = zählt als Verwendung */
export async function fetchTasks(ids: number[], einsetzen = false): Promise<{ id: number; task: U.Task }[]> {
  if (!ids.length) return [];
  return (await post<{ tasks: { id: number; task: U.Task }[] }>('/api/aufgabenkartei/aufgaben', { ids, einsetzen })).tasks;
}

/** Filter der Liste: Suchtext, Formate, Schlagwort, Übung */
export interface Filter {
  q: string;
  types: Set<U.TaskType>;
  tag: string | null;
  source: string;
  subject: string;
  grade: string;
  /** alle, nur eigene oder nur die von anderen Lehrkräften freigegebenen */
  who: 'all' | 'mine' | 'others';
}
export const emptyFilter = (): Filter => ({ q: '', types: new Set(), tag: null, source: '', subject: '', grade: '', who: 'all' });
const sourceKey = (b: Baustein) => (b.materialId ? `${b.materialId}` : `${b.ownerName}|${b.sourceTitle}`);

export function applyFilter(list: Baustein[], f: Filter): Baustein[] {
  const words = fold(f.q).split(/\s+/).filter(Boolean);
  return list.filter((b) => {
    if (f.types.size && !f.types.has(b.type)) return false;
    if (f.tag && !b.tags.includes(f.tag)) return false;
    if (f.source && sourceKey(b) !== f.source) return false;
    if (f.subject && b.subject !== f.subject) return false;
    if (f.grade && b.grade !== f.grade) return false;
    if (f.who === 'mine' && !b.mine) return false;
    if (f.who === 'others' && b.mine) return false;
    if (!words.length) return true;
    const hay = fold(`${b.words} ${b.tags.join(' ')} ${b.subject} ${b.grade} ${b.sourceTitle} ${b.ownerName} ${U.TASK_LABEL[b.type]}`);
    return words.every((w) => hay.includes(w));
  });
}

/** Suchfeld und Filterzeile über der Liste */
export function FilterBar({ list, f, set }: { list: Baustein[]; f: Filter; set: (f: Filter) => void }) {
  const types = TYPES.filter((t) => list.some((b) => b.type === t));
  const tags = useMemo(() => [...new Set(list.flatMap((b) => b.tags))].sort((a, b) => a.localeCompare(b, 'de')), [list]);
  const sources = useMemo(() => {
    const s = new Map<string, { title: string; project: string; n: number }>();
    for (const b of list) {
      const key = sourceKey(b);
      const x = s.get(key);
      if (x) x.n++;
      else s.set(key, { title: b.sourceTitle || 'Übung', project: b.mine ? b.projectTitle : b.ownerName, n: 1 });
    }
    return [...s.entries()].sort((a, b) => a[1].title.localeCompare(b[1].title, 'de'));
  }, [list]);
  const subjects = useMemo(() => distinct(list.map((b) => b.subject)), [list]);
  const grades = useMemo(() => distinct(list.map((b) => b.grade)), [list]);
  const others = list.some((b) => !b.mine);
  const active = !!(f.q || f.types.size || f.tag || f.source || f.subject || f.grade || f.who !== 'all');
  return (
    <div className={k.filters}>
      <div className={k.searchRow}>
        <span className={k.search}>
          <Icon name="search" size={15} />
          <input value={f.q} onChange={(e) => set({ ...f, q: e.target.value })} placeholder="Wörter aus Aufgabe, Antworten, Schlagworten" aria-label="In der Aufgabenkartei suchen" />
        </span>
        {subjects.length > 0 && (
          <select className={k.select} value={f.subject} onChange={(e) => set({ ...f, subject: e.target.value })} aria-label="Fach">
            <option value="">Alle Fächer</option>
            {subjects.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        )}
        {grades.length > 0 && (
          <select className={k.select} value={f.grade} onChange={(e) => set({ ...f, grade: e.target.value })} aria-label="Jahrgang oder Lernjahr">
            <option value="">Alle Jahrgänge</option>
            {grades.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        )}
        {sources.length > 1 && (
          <select className={k.select} value={f.source} onChange={(e) => set({ ...f, source: e.target.value })} aria-label="Aus der Übung">
            <option value="">Aus allen Übungen</option>
            {sources.map(([key, x]) => (
              <option key={key} value={key}>
                {x.title}
                {x.project ? ` (${x.project})` : ''} · {x.n}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className={k.filterRow} role="group" aria-label="Filter">
        {others && (
          <>
            {(
              [
                ['all', 'Alle'],
                ['mine', 'Meine'],
                ['others', 'Von anderen Lehrkräften'],
              ] as const
            ).map(([w, l]) => (
              <button key={w} className={`${k.chip} ${f.who === w ? k.on : ''}`} aria-pressed={f.who === w} onClick={() => set({ ...f, who: w })}>
                {l}
              </button>
            ))}
            <span className={k.sep} />
          </>
        )}
        {types.map((t) => (
          <button key={t} className={`${k.chip} ${f.types.has(t) ? k.on : ''}`} aria-pressed={f.types.has(t)} onClick={() => set({ ...f, types: f.types.has(t) ? new Set([...f.types].filter((x) => x !== t)) : new Set([...f.types, t]) })}>
            <Icon name={t} size={14} /> {U.TASK_LABEL[t]}
          </button>
        ))}
        {tags.length > 0 && <span className={k.sep} />}
        {tags.map((x) => (
          <button key={x} className={`${m.tag} ${f.tag === x ? m.on : ''}`} onClick={() => set({ ...f, tag: f.tag === x ? null : x })}>
            {x}
          </button>
        ))}
        {active && (
          <button className={k.reset} onClick={() => set(emptyFilter())}>
            Filter zurücksetzen
          </button>
        )}
      </div>
    </div>
  );
}

/** eine Zeile je Baustein: Häkchen, Format, Aufgabenstellung, Herkunft */
export function BausteinList({ list, selected, toggle, current, open }: { list: Baustein[]; selected: Set<number>; toggle: (id: number) => void; current: number | null; open: (id: number) => void }) {
  return (
    <ol className={k.list}>
      {list.map((b) => {
        const head = plain(b.prompt) || U.TASK_LABEL[b.type];
        const rest = plain(b.words).slice(plain(b.prompt).length).trim();
        return (
          <li
            key={b.id}
            className={`${k.item} ${current === b.id ? k.current : ''}`}
            data-type={b.type}
            role="button"
            tabIndex={0}
            aria-current={current === b.id || undefined}
            onClick={(e) => !(e.target as HTMLElement).closest('input, button') && open(b.id)}
            onKeyDown={(e) => e.target === e.currentTarget && (e.key === 'Enter' ? open(b.id) : e.key === ' ' && (e.preventDefault(), toggle(b.id)))}
          >
            <input type="checkbox" checked={selected.has(b.id)} onChange={() => toggle(b.id)} aria-label={`„${head}“ auswählen`} />
            <span className={k.type} title={U.TASK_LABEL[b.type]}>
              <Icon name={b.type} size={16} />
            </span>
            <span className={k.text}>
              <span className={k.prompt}>{head}</span>
              {rest && <span className={k.words}>{rest}</span>}
              <span className={k.meta}>
                {b.media && (
                  <span title="mit Bild oder Ton">
                    <Icon name="image" size={12} />
                  </span>
                )}
                {(b.subject || b.grade) && <span className={k.level}>{[b.subject, b.grade].filter(Boolean).join(' · ')}</span>}
                <span>
                  {b.sourceTitle || 'Übung'}
                  {b.mine ? (b.projectTitle ? ` · ${b.projectTitle}` : '') : ` · von ${b.ownerName || 'einer Lehrkraft'}`}
                </span>
                {b.mine && b.shared && (
                  <span className={k.free} title="Frei für alle Lehrkräfte dieses Servers">
                    <Icon name="share" size={12} /> frei
                  </span>
                )}
                {b.uses > 0 && <span>{b.uses}× eingesetzt</span>}
                {b.tags.map((t) => (
                  <span key={t} className={m.tag}>
                    {t}
                  </span>
                ))}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Vorschau eines Bausteins so, wie Lernende ihn sehen (zum Ausprobieren, nichts wird gespeichert) */
export function Preview({ b, all, subjects, grades, onMeta, children }: { b: Baustein; all?: string[]; subjects?: string[]; grades?: string[]; onMeta?: (p: Meta) => void; children?: React.ReactNode }) {
  const [task, setTask] = useState<U.Task | null>(null);
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);
  const [auto, setAuto] = useState(false);
  useEffect(() => {
    setTask(null);
    setAuto(false);
    setError('');
    fetchTasks([b.id]).then(
      (r) => (r[0] ? setTask(r[0].task) : setError('Baustein nicht gefunden')),
      (e) => setError(e instanceof ApiError ? e.message : String(e)),
    );
  }, [b.id]);
  const edit = b.mine && onMeta;
  return (
    <div className={k.preview}>
      <div className={k.previewHead}>
        <Icon name={b.type} size={16} />
        <strong>{U.TASK_LABEL[b.type]}</strong>
        <span className="grow" />
        <button className="btn" onClick={() => setAuto(!auto)} aria-pressed={auto} disabled={!task} title="Aufgabe von selbst ablaufen lassen: erst leer, nach einer Pause mit Lösung, immer wieder">
          <Icon name={auto ? 'stop' : 'play'} size={14} /> {auto ? 'Selbst lösen' : 'Abspielen'}
        </button>
        <button className="btn" onClick={() => (setAuto(false), setRound((r) => r + 1))} title="Antworten zurücksetzen und neu mischen">
          <Icon name="repeat" size={14} /> Neu
        </button>
      </div>
      <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
        Aus „{b.sourceTitle || 'Übung'}“{b.mine ? (b.projectTitle ? ` (${b.projectTitle})` : '') : `, freigegeben von ${b.ownerName || 'einer Lehrkraft'}`}, zuletzt geändert am {new Date(b.updatedAt).toLocaleDateString('de-DE')}
        {!b.mine && (b.subject || b.grade) ? ` · ${[b.subject, b.grade].filter(Boolean).join(', ')}` : ''}
      </p>
      {edit && (
        <div className={k.metaEdit}>
          <TagEditor tags={b.tags} all={all ?? []} onChange={(tags) => onMeta({ tags })} compact />
          <SubjectGrade key={b.id} subject={b.subject} grade={b.grade} subjects={subjects} grades={grades} onChange={onMeta} />
          <label className={m.check} title="Alle Lehrkräfte dieses Collegare sehen den Baustein, probieren ihn aus und setzen ihn als Kopie in ihre Übungen ein. Lernende sehen die Kartei nie.">
            <input type="checkbox" checked={b.shared} onChange={(e) => onMeta({ shared: e.target.checked })} /> Frei für alle Lehrkräfte
          </label>
        </div>
      )}
      {!b.mine && b.tags.length > 0 && (
        <div className={k.tags}>
          {b.tags.map((t) => (
            <span key={t} className={m.tag}>
              {t}
            </span>
          ))}
        </div>
      )}
      {error && <div className="error">{error}</div>}
      {!task && !error && <p className="muted">Wird geladen …</p>}
      {task && (
        <div className={`${st.player} ${k.play}`}>
          {auto ? <AutoPlay key={b.id} tasks={[task]} /> : <TaskPlay key={`${b.id}-${round}`} t={task} n={1} seed={round + 1} allowSolution onResult={() => {}} />}
        </div>
      )}
      {children}
    </div>
  );
}

/** Schlagworte, Fach, Jahrgang oder Freigabe am Baustein speichern und die Liste nachziehen */
export async function saveMeta(b: Baustein, p: Meta, set: (f: (l: Baustein[]) => Baustein[]) => void) {
  await patch(`/api/aufgabenkartei/${b.id}`, p);
  set((l) => l.map((x) => (x.id === b.id ? { ...x, ...p } : x)));
}

/**
 * Fenster im Übungseditor: Bausteine suchen, ansehen, auswählen und als Kopien mit neuen Kennungen einsetzen.
 */
export function KarteiPicker({ onInsert, onClose }: { onInsert: (tasks: U.Task[]) => void; onClose: () => void }) {
  const [list, setList] = useState<Baustein[] | null>(null);
  const [error, setError] = useState('');
  const [f, setF] = useState<Filter>(emptyFilter);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [current, setCurrent] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    loadBausteine().then(
      (r) => setList(r.bausteine),
      (e) => setError(e instanceof ApiError ? e.message : String(e)),
    );
  }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [onClose]);
  const shown = list ? applyFilter(list, f) : [];
  const cur = list?.find((b) => b.id === current) ?? null;
  const toggle = (id: number) => setSelected((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  async function insert(ids: number[]) {
    setBusy(true);
    try {
      // in der Reihenfolge der Liste einsetzen
      const order = (list ?? []).filter((b) => ids.includes(b.id)).map((b) => b.id);
      const got = await fetchTasks(order, true);
      onInsert(got.map((g) => U.freshTask(g.task)));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
      setBusy(false);
    }
  }
  return (
    <div className="modal-bg" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${k.picker}`} role="dialog" aria-label="Aus der Aufgabenkartei einsetzen">
        <div className={k.pickerHead}>
          <h2>
            <Icon name="puzzle" size={20} /> Aus der Aufgabenkartei
          </h2>
          <span className="grow" />
          <button className="btn icon" onClick={onClose} aria-label="Schließen">
            <Icon name="close" size={16} />
          </button>
        </div>
        {error && <div className="error">{error}</div>}
        {!list && !error && <p className="muted">Die Aufgabenkartei wird geladen …</p>}
        {list && !list.length && <p className="muted">Die Aufgabenkartei ist noch leer. Jede fertige Aufgabe deiner Übungen kommt beim Speichern von selbst hinein, dazu die Aufgaben, die andere Lehrkräfte frei gegeben haben.</p>}
        {list && list.length > 0 && (
          <>
            <FilterBar list={list} f={f} set={setF} />
            <div className={k.split}>
              <div className={k.left}>
                {!shown.length && <p className="muted">Nichts gefunden.</p>}
                <BausteinList list={shown} selected={selected} toggle={toggle} current={current} open={setCurrent} />
              </div>
              <div className={k.right}>
                {cur ? (
                  <Preview b={cur}>
                    <button className="btn" disabled={busy} onClick={() => void insert([cur.id])}>
                      Nur diese einsetzen
                    </button>
                  </Preview>
                ) : (
                  <p className="muted">Eine Zeile anklicken, um die Aufgabe anzusehen und auszuprobieren. Mit dem Häkchen wählst du mehrere aus.</p>
                )}
              </div>
            </div>
          </>
        )}
        <div className={k.pickerFoot}>
          <span className="muted">Eingesetzt wird eine Kopie unter der gewählten Aufgabe; Änderungen daran ändern den Baustein nicht.</span>
          <span className="grow" />
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" disabled={!selected.size || busy} onClick={() => void insert([...selected])}>
            {selected.size === 1 ? '1 Aufgabe einsetzen' : `${selected.size} Aufgaben einsetzen`}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Stempel im Übungseditor (Jo, 26. Dezember 2026): Schlagworte, Fach, Jahrgang und „frei für alle Lehrkräfte“. Immer
 * sichtbar, solange man Aufgaben anlegt; jede neue Aufgabe bekommt ihn, wie er gerade steht. Voreingestellt: nicht frei.
 */
/**
 * Schlagworte wählen (Jo, 26. Dezember 2026): Feld, das eine Auswahl aufklappt, mit Suche, den schon benutzten
 * Schlagworten der Kartei und „neu anlegen“. Gewählte fliegen an den oberen Rand der Karte (dort mit ×).
 */
function TagChooser({ tags, onAdd }: { tags: string[]; onAdd: (t: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [known, setKnown] = useState<string[] | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open || known) return;
    loadBausteine()
      .then((r) => setKnown(distinct(r.bausteine.flatMap((b) => b.tags))))
      .catch(() => setKnown([]));
  }, [open, known]);
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', off);
    return () => document.removeEventListener('pointerdown', off);
  }, [open]);
  const f = fold(q.trim());
  const list = (known ?? []).filter((t) => !tags.includes(t) && (!f || fold(t).includes(f)));
  const fresh = q.trim() && !tags.some((t) => fold(t) === f) && !(known ?? []).some((t) => fold(t) === f) ? q.replace(/,/g, ' ').trim().slice(0, 40) : '';
  const add = (t: string) => {
    onAdd(t);
    setQ('');
  };
  return (
    <span className={k.chooser} ref={box}>
      <input
        className="input"
        value={q}
        placeholder="Schlagwort wählen …"
        onFocus={() => setOpen(true)}
        onChange={(e) => (setQ(e.target.value), setOpen(true))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (fresh || list[0])) (e.preventDefault(), add(fresh || list[0]));
          if (e.key === 'Escape') setOpen(false);
        }}
        aria-expanded={open}
        aria-haspopup="listbox"
      />
      <Icon name="chevronDown" size={14} className={k.chooserCaret} />
      {open && (
        <span className={k.chooserPop} role="listbox">
          {fresh && (
            <button type="button" className={k.chooserNew} onClick={() => add(fresh)}>
              + „{fresh}“ neu anlegen
            </button>
          )}
          {list.slice(0, 60).map((t) => (
            <button key={t} type="button" role="option" aria-selected={false} onClick={() => add(t)}>
              {t}
            </button>
          ))}
          {known === null && <span className="muted">Lade Schlagworte …</span>}
          {known !== null && !list.length && !fresh && <span className="muted">{q ? 'Nichts gefunden.' : 'Keine weiteren Schlagworte. Tipp ein neues ein.'}</span>}
        </span>
      )}
    </span>
  );
}

/** Stempel-Symbol: Griff, Hals und Stempelplatte */
const StampIcon = () => (
  <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3a3 3 0 0 1 3 3c0 1.6-1 2.4-1.5 3.6-.3.7-.5 1.6-.5 2.4h-2c0-.8-.2-1.7-.5-2.4C10 8.4 9 7.6 9 6a3 3 0 0 1 3-3zM5 12h14a1 1 0 0 1 1 1v3H4v-3a1 1 0 0 1 1-1zM6 19h12" />
  </svg>
);

/**
 * Klassifizierung für die Kartei (früher „Stempel“; Jo, 26. Dezember 2026): Stempel-Symbol, alle Felder in einer Zeile
 * mit der Beschriftung darüber, Schlagworte über eine aufklappende Auswahl; gewählte Schlagworte stehen am oberen Rand
 * der Karte mit × zum Löschen.
 */
export function KarteiStamp({ meta, onChange }: { meta: U.KarteiMeta; onChange: (m: U.KarteiMeta) => void }) {
  const [flown, setFlown] = useState<string | null>(null);
  return (
    <div className={k.stamp} aria-label="Klassifizierung für die Kartei">
      <div className={k.stampTop}>
        <h3>
          <StampIcon /> Klassifizierung für die Kartei
        </h3>
        <span className={k.stampTags}>
          {meta.tags.map((t) => (
            <span key={t} className={`${m.tag} ${flown === t ? k.tagFly : ''}`}>
              {t}
              <button onClick={() => onChange({ ...meta, tags: meta.tags.filter((x) => x !== t) })} aria-label={`Schlagwort ${t} entfernen`} title="Entfernen">
                <Icon name="close" size={10} />
              </button>
            </span>
          ))}
        </span>
        <a href={href('/aufgabenkartei/')} className={k.stampLink}>
          Zur Aufgabenkartei
        </a>
      </div>
      <div className={k.stampRow}>
        <div className={k.stampField}>
          <span>Schlagworte</span>
          <TagChooser
            tags={meta.tags}
            onAdd={(t) => {
              if (!meta.tags.includes(t)) onChange({ ...meta, tags: [...meta.tags, t].slice(0, 20) });
              setFlown(t);
            }}
          />
        </div>
        <SubjectGrade subject={meta.subject} grade={meta.grade} onChange={(p) => onChange({ ...meta, ...p })} />
        <label className={k.stampField} title="Alle Lehrkräfte dieses Collegare sehen die Aufgaben in ihrer Aufgabenkartei und können sie als Kopie einsetzen. Lernende sehen die Kartei nie.">
          <span>Freigabe</span>
          <span className={`${m.check} ${k.stampCheck}`}>
            <input type="checkbox" checked={meta.shared} onChange={(e) => onChange({ ...meta, shared: e.target.checked })} /> frei für alle Lehrkräfte
          </span>
        </label>
      </div>
      <small className="muted">
        Jede neue Aufgabe kommt so klassifiziert in deine Aufgabenkartei{meta.shared ? ' und ist dort für alle Lehrkräfte sichtbar' : ', nur für dich'}. Änderst du etwas, gilt das ab der nächsten
        Aufgabe; die schon gesammelten änderst du einzeln in der Kartei.
      </small>
    </div>
  );
}
