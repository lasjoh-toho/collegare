'use client';
/**
 * Aufgabenkartei der Lehrkräfte (Wunsch Jo, 26. Dezember 2026): jede Aufgabe aus den eigenen Übungen ist auch ein
 * einzelner Baustein. Hier: Liste mit Suche und Filtern, Vorschau wie bei Lernenden und das Fenster „Aus der
 * Aufgabenkartei“ im Übungseditor. Nicht zu verwechseln mit „Meine Lernkartei“ der Lernenden.
 */
import { useEffect, useMemo, useState } from 'react';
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
  level: string;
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
const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');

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
  level: string;
  /** alle, nur eigene oder nur die von anderen Lehrkräften freigegebenen */
  who: 'all' | 'mine' | 'others';
}
export const emptyFilter = (): Filter => ({ q: '', types: new Set(), tag: null, source: '', level: '', who: 'all' });
const sourceKey = (b: Baustein) => (b.materialId ? `${b.materialId}` : `${b.ownerName}|${b.sourceTitle}`);

export function applyFilter(list: Baustein[], f: Filter): Baustein[] {
  const words = fold(f.q).split(/\s+/).filter(Boolean);
  return list.filter((b) => {
    if (f.types.size && !f.types.has(b.type)) return false;
    if (f.tag && !b.tags.includes(f.tag)) return false;
    if (f.source && sourceKey(b) !== f.source) return false;
    if (f.level && b.level !== f.level) return false;
    if (f.who === 'mine' && !b.mine) return false;
    if (f.who === 'others' && b.mine) return false;
    if (!words.length) return true;
    const hay = fold(`${b.words} ${b.tags.join(' ')} ${b.level} ${b.sourceTitle} ${b.ownerName} ${U.TASK_LABEL[b.type]}`);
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
  const levels = useMemo(() => [...new Set(list.map((b) => b.level).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de')), [list]);
  const others = list.some((b) => !b.mine);
  const active = !!(f.q || f.types.size || f.tag || f.source || f.level || f.who !== 'all');
  return (
    <div className={k.filters}>
      <div className={k.searchRow}>
        <span className={k.search}>
          <Icon name="search" size={15} />
          <input value={f.q} onChange={(e) => set({ ...f, q: e.target.value })} placeholder="Wörter aus Aufgabe, Antworten, Schlagworten" aria-label="In der Aufgabenkartei suchen" />
        </span>
        {levels.length > 0 && (
          <select className={k.select} value={f.level} onChange={(e) => set({ ...f, level: e.target.value })} aria-label="Lerngruppe">
            <option value="">Alle Lerngruppen</option>
            {levels.map((l) => (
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
                {b.level && <span className={k.level}>{b.level}</span>}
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
export function Preview({ b, all, levels, onMeta, children }: { b: Baustein; all?: string[]; levels?: string[]; onMeta?: (p: { tags?: string[]; level?: string; shared?: boolean }) => void; children?: React.ReactNode }) {
  const [task, setTask] = useState<U.Task | null>(null);
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);
  const [auto, setAuto] = useState(false);
  const [level, setLevel] = useState(b.level);
  useEffect(() => setLevel(b.level), [b.id, b.level]);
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
        {!b.mine && b.level ? ` · ${b.level}` : ''}
      </p>
      {edit && (
        <div className={k.metaEdit}>
          <TagEditor tags={b.tags} all={all ?? []} onChange={(tags) => onMeta({ tags })} compact />
          <input className="input" list="kartei-lerngruppen" value={level} maxLength={100} placeholder="Lerngruppe, z. B. Spanisch, 2. Lernjahr" aria-label="Lerngruppe" onChange={(e) => setLevel(e.target.value)} onBlur={() => level.trim() !== b.level && onMeta({ level: level.trim() })} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
          <datalist id="kartei-lerngruppen">
            {(levels ?? []).map((l) => (
              <option key={l} value={l} />
            ))}
          </datalist>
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

/** Schlagworte, Lerngruppe oder Freigabe am Baustein speichern und die Liste nachziehen */
export async function saveMeta(b: Baustein, p: { tags?: string[]; level?: string; shared?: boolean }, set: (f: (l: Baustein[]) => Baustein[]) => void) {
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
 * Stempel im Übungseditor (Jo, 26. Dezember 2026): Schlagworte, Lerngruppe und „frei für alle Lehrkräfte“. Immer
 * sichtbar, solange man Aufgaben anlegt; jede neue Aufgabe bekommt ihn, wie er gerade steht. Voreingestellt: nicht frei.
 */
export function KarteiStamp({ meta, onChange }: { meta: U.KarteiMeta; onChange: (m: U.KarteiMeta) => void }) {
  const [level, setLevel] = useState(meta.level);
  useEffect(() => setLevel(meta.level), [meta.level]);
  return (
    <div className={k.stamp} aria-label="Stempel für die Aufgabenkartei">
      <h3>
        <Icon name="puzzle" size={15} /> Stempel für die Aufgabenkartei
        <span className="grow" />
        <a href={href('/aufgabenkartei/')} style={{ fontSize: 12.5, fontWeight: 400 }}>
          Zur Aufgabenkartei
        </a>
      </h3>
      <div className={k.stampRow}>
        <TagEditor tags={meta.tags} all={[]} onChange={(tags) => onChange({ ...meta, tags })} compact />
        <input className="input" value={level} maxLength={100} placeholder="Lerngruppe, z. B. Spanisch, 2. Lernjahr" aria-label="Lerngruppe" onChange={(e) => setLevel(e.target.value)} onBlur={() => level.trim() !== meta.level && onChange({ ...meta, level: level.trim() })} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
        <label className={m.check} title="Alle Lehrkräfte dieses Collegare sehen die Aufgaben in ihrer Aufgabenkartei und können sie als Kopie einsetzen. Lernende sehen die Kartei nie.">
          <input type="checkbox" checked={meta.shared} onChange={(e) => onChange({ ...meta, shared: e.target.checked })} /> Frei für alle Lehrkräfte
        </label>
      </div>
      <small className="muted">
        Jede neue Aufgabe kommt mit diesem Stempel in deine Aufgabenkartei{meta.shared ? ' und ist dort für alle Lehrkräfte sichtbar' : ', nur für dich'}. Änderst du ihn, gilt das ab der nächsten Aufgabe; die
        schon gesammelten änderst du einzeln in der Kartei.
      </small>
    </div>
  );
}
