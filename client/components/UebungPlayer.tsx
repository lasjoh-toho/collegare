'use client';
/**
 * Lernansicht einer Übung (geschlossene Formate, Wunsch Jo, 7. Dezember 2026). Alles geht mit Tippen: erst ein
 * Kärtchen wählen, dann den Platz; Ziehen mit der Maus ist nur eine Abkürzung (WCAG 2.2, 2.5.7). Tastatur: Tab
 * und Enter oder Leertaste, bei „Bild markieren“ Pfeiltasten für das Fadenkreuz.
 */
import { Fragment, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as U from '@/lib/uebung';
import { Icon } from './Icon';
import { UebungText as TufteInline } from './UebungText';
import st from './uebung.module.css';

/** Ton an einem Kärtchen oder an der Aufgabe: kleiner Knopf zum Abspielen */
export function AudioChip({ src, label = 'Anhören' }: { src: string; label?: string }) {
  const [on, setOn] = useState(false);
  const el = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => el.current?.pause(), []);
  function toggle(e: React.MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (!el.current) {
      el.current = new Audio(src);
      el.current.onended = () => setOn(false);
    }
    if (on) {
      el.current.pause();
      el.current.currentTime = 0;
      setOn(false);
    } else {
      void el.current.play();
      setOn(true);
    }
  }
  return (
    <button type="button" className={`${st.audio} ${on ? st.audioOn : ''}`} onClick={toggle} aria-label={on ? 'Anhalten' : label} title={on ? 'Anhalten' : label}>
      <Icon name={on ? 'stop' : 'louder'} size={15} />
    </button>
  );
}

/** Inhalt eines Kärtchens: Bild, Text, Ton */
export function ItemView({ x }: { x: U.Media & { text: string } }) {
  return (
    <span className={st.itemInner}>
      {x.img && <ZoomImg src={x.img} alt={x.text || 'Bild'} className={st.itemImg} />}
      {x.text && <span className={st.itemText}>{x.text}</span>}
      {x.audio && <AudioChip src={x.audio} />}
    </span>
  );
}

const seedOf = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

/** gespeicherter Stand einer Aufgabe (Lernende, vom Server) */
export interface SavedTask {
  answer: U.Answer | null;
  best: number | null;
  tries: number;
  helped: boolean;
}

/** Verbindung zum Server: Versuche speichern (nur Lernende) */
export interface UebungApi {
  record: (taskId: string, kind: 'check' | 'solution', answer?: U.Answer) => Promise<{ moodle?: string } | void>;
  saved?: Record<string, SavedTask>;
  /** Stapel „nach einigen Stunden“: wann welche Aufgabe wieder dran ist (ms) */
  due?: Record<string, number>;
  markDue?: (taskId: string, ok: boolean) => Promise<unknown>;
  clearDue?: () => Promise<unknown>;
  /** Aufgaben, die schon in der eigenen Lernkartei liegen */
  cards?: string[];
  collect?: (taskId: string, on: boolean) => Promise<unknown>;
  /** Adresse der eigenen Lernkartei */
  karteiHref?: string;
}

/**
 * Bilder per Klick vergrößern (Jo, 26. Dezember 2026). Mit der Option „Galerie“ blättert man im großen Bild durch alle
 * Bilder der Übung; ohne sie zeigt das große Bild nur das eine.
 */
const GalleryCtx = createContext<string[] | null>(null);
const allImages = (doc: U.UebungDoc) => {
  const out: string[] = [];
  for (const m of JSON.stringify(doc.tasks).matchAll(/"(?:img|image)":"([^"]+)"/g)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
};

function Lightbox({ list, start, onClose }: { list: string[]; start: number; onClose: () => void }) {
  const [i, setI] = useState(start);
  const n = list.length;
  const go = (d: number) => setI((x) => (x + d + n) % n);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') (e.stopPropagation(), onClose());
      else if (n > 1 && e.key === 'ArrowRight') go(1);
      else if (n > 1 && e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);
  const swipe = useRef<number | null>(null);
  return createPortal(
    <div
      ref={box}
      className={st.zoomBack}
      role="dialog"
      aria-modal="true"
      aria-label={n > 1 ? `Bild ${i + 1} von ${n}` : 'Bild groß'}
      tabIndex={-1}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onPointerDown={(e) => (swipe.current = e.clientX)}
      onPointerUp={(e) => {
        const d = swipe.current === null ? 0 : e.clientX - swipe.current;
        swipe.current = null;
        if (n > 1 && Math.abs(d) > 50) go(d < 0 ? 1 : -1);
      }}
    >
      <img src={list[i]} alt="" className={st.zoomImg} draggable={false} />
      <button type="button" className={st.zoomClose} onClick={onClose} aria-label="Schließen" title="Schließen (Esc)">
        <Icon name="close" size={18} />
      </button>
      {n > 1 && (
        <>
          <button type="button" className={`${st.zoomNav} ${st.zoomPrev}`} onClick={() => go(-1)} aria-label="Voriges Bild" title="Voriges Bild (←)">
            <Icon name="back" size={22} />
          </button>
          <button type="button" className={`${st.zoomNav} ${st.zoomNext}`} onClick={() => go(1)} aria-label="Nächstes Bild" title="Nächstes Bild (→)">
            <Icon name="back" size={22} />
          </button>
          <span className={st.zoomCount}>
            {i + 1} / {n}
          </span>
        </>
      )}
    </div>,
    document.body,
  );
}

/** Bild mit Lupe: Aufgabenbilder öffnen auf Klick, Bilder auf Kärtchen über die Lupe (der Klick wählt die Karte) */
export function ZoomImg({ src, alt, className, whole }: { src: string; alt: string; className?: string; whole?: boolean }) {
  const gallery = useContext(GalleryCtx);
  const [open, setOpen] = useState(false);
  const list = gallery && gallery.includes(src) ? gallery : [src];
  const show = (e: React.SyntheticEvent) => (e.stopPropagation(), e.preventDefault(), setOpen(true));
  return (
    <>
      {whole ? (
        <button type="button" className={st.zoomWhole} onClick={show} title="Bild vergrößern" aria-label="Bild vergrößern">
          <img src={src} alt={alt} className={className} draggable={false} />
        </button>
      ) : (
        <span className={st.zoomWrap}>
          <img src={src} alt={alt} className={className} draggable={false} />
          <span
            role="button"
            tabIndex={0}
            data-nodrag
            className={st.zoomBtn}
            title="Bild vergrößern"
            aria-label="Bild vergrößern"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={show}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && show(e)}
          >
            <Icon name="search" size={13} />
          </span>
        </span>
      )}
      {open && <Lightbox list={list} start={Math.max(0, list.indexOf(src))} onClose={() => setOpen(false)} />}
    </>
  );
}

type PlayerProps = {
  doc: U.UebungDoc;
  round?: number;
  api?: UebungApi;
  teacher?: boolean;
  /** Lehrkraft im Editor: Stift je Aufgabe springt zurück zu genau dieser Aufgabe */
  onEdit?: (taskId: string) => void;
  /** so beginnen: bei dieser Aufgabe, als Abspielen oder im Vollbild (Play-Menü im Editor) */
  start?: { at?: string; how?: 'try' | 'auto' | 'full' };
};
export function UebungPlayer(props: PlayerProps) {
  const { doc } = props;
  const gallery = useMemo(() => (doc.gallery ? allImages(doc) : null), [doc]);
  return (
    <GalleryCtx.Provider value={gallery}>
      <PlayerInner {...props} />
    </GalleryCtx.Provider>
  );
}

function PlayerInner({ doc, round = 0, api, teacher = !api, onEdit, start: begin }: PlayerProps) {
  const [r, setR] = useState(round);
  const tasks = useMemo(() => {
    const list = doc.tasks.filter((t) => !U.problem(t));
    return doc.shuffleTasks ? U.shuffled(list, seedOf('t' + r), false) : list;
  }, [doc, r]);
  const [idx, setIdx] = useState(0);
  // gespeicherte Antworten der Lernenden: Ergebnis wie zuletzt geprüft
  const [results, setResults] = useState<Record<string, U.Verdict>>(() => {
    const out: Record<string, U.Verdict> = {};
    for (const t of doc.tasks) {
      const a = api?.saved?.[t.id]?.answer;
      if (a) out[t.id] = U.check(t, a);
    }
    return out;
  });
  const [best, setBest] = useState<Record<string, number>>(() => Object.fromEntries(Object.entries(api?.saved ?? {}).map(([k, v]) => [k, v.best ?? 0])));
  const [saveState, setSaveState] = useState<'' | 'saving' | 'saved' | 'error'>('');
  const [helped, setHelped] = useState<Record<string, boolean>>(() => Object.fromEntries(Object.entries(api?.saved ?? {}).map(([k, v]) => [k, v.helped])));
  const [cards, setCards] = useState<string[]>(() => api?.cards ?? []);
  const [cardBusy, setCardBusy] = useState<string | null>(null);
  // „Trotzdem jetzt üben“: Fälligkeiten für diese Sitzung übergehen
  const [waived, setWaived] = useState(false);
  // Vollbild (Jo, 26. Dezember 2026): echtes Vollbild, eine Aufgabe nach der anderen, bis man es beendet
  const [full, setFull] = useState(false);
  const fullRef = useRef<HTMLDivElement>(null);
  // Standard ist die Reihe: alle Aufgaben untereinander, jede mit eigenem Startknopf (Jo, 26. Dezember 2026)
  const single = (doc.layout ?? 'list') === 'single' || full;
  useEffect(() => {
    if (!full) return;
    const el = fullRef.current;
    if (el && !document.fullscreenElement) el.requestFullscreen?.().catch(() => undefined);
    const off = () => !document.fullscreenElement && setFull(false);
    document.addEventListener('fullscreenchange', off);
    return () => document.removeEventListener('fullscreenchange', off);
  }, [full]);
  const startFull = (i: number) => (setIdx(i), setFull(true));
  const stopFull = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    setFull(false);
  };
  const restored = r === round;
  // Abspielen: Startaufgabe, solange es läuft (null = normal üben). Die Übung darunter bleibt, wie sie war.
  const [auto, setAuto] = useState<number | null>(null);
  const canAuto = U.autoplayAllowed(doc, teacher);
  // Start aus dem Play-Menü des Editors: genau bei der gewählten Aufgabe
  useEffect(() => {
    if (!begin) return;
    const i = Math.max(0, tasks.findIndex((t) => t.id === begin.at));
    if (begin.how === 'auto' && canAuto) return setAuto(i);
    if (begin.how === 'full') return startFull(i);
    setIdx(i);
    if (begin.at) requestAnimationFrame(() => document.querySelector(`[data-task="${begin.at}"]`)?.scrollIntoView({ block: 'start' }));
  }, [begin]); // eslint-disable-line react-hooks/exhaustive-deps
  async function send(taskId: string, kind: 'check' | 'solution', a?: U.Answer) {
    if (!api) return;
    setSaveState('saving');
    try {
      await api.record(taskId, kind, a);
      setSaveState('saved');
    } catch {
      setSaveState('error');
    }
  }
  const points = Math.round(tasks.reduce((sum, t) => sum + (best[t.id] ?? 0), 0) * 100) / 100;
  useEffect(() => setIdx((i) => Math.min(i, Math.max(0, tasks.length - 1))), [tasks.length]);
  const done = tasks.filter((t) => results[t.id]?.ok).length;
  const checked = tasks.filter((t) => results[t.id]).length;
  const finished = tasks.length > 0 && checked === tasks.length;

  if (!tasks.length)
    return (
      <div className={st.player}>
        <p className="muted">Diese Übung hat noch keine fertige Aufgabe.</p>
      </div>
    );
  const restart = () => (setResults({}), setIdx(0), setR(r + 1));
  const autoBtn = canAuto ? (
    <button className={`btn ${st.autoBtn}`} onClick={() => setAuto(single ? idx : 0)} title="Aufgaben von selbst ablaufen lassen: erst die Aufgabe, nach einer Pause die Lösung, dann die nächste. Nur zum Ansehen, es zählt nicht als Versuch.">
      <Icon name="play" size={14} /> Abspielen
    </button>
  ) : null;
  const autoView =
    auto !== null ? (
      <div className={st.player}>
        <AutoPlay tasks={tasks} startAt={auto} onClose={() => setAuto(null)} closeLabel="Selbst üben" />
      </div>
    ) : null;
  const hide = auto !== null ? { display: 'none' } : undefined;
  const mode: U.RepeatMode = doc.repeat ?? 'end';
  const hours = U.repeatHours(doc);
  // Stapel nach Stunden: beim Öffnen nur, was fällig ist, und was noch nie geübt wurde
  const now = Date.now();
  const dueMap = mode === 'later' && restored && !waived ? (api?.due ?? {}) : {};
  const waiting = Object.values(dueMap).filter((x) => x > now);
  const start = Object.keys(dueMap).length ? tasks.filter((t) => (dueMap[t.id] !== undefined ? dueMap[t.id] <= now : !api?.saved?.[t.id])).map((t) => t.id) : undefined;
  const karteiFor = (t: U.Task): KarteiToggle | undefined =>
    api?.collect && doc.collect !== false
      ? {
          has: cards.includes(t.id),
          busy: cardBusy === t.id,
          toggle: () => {
            const on = !cards.includes(t.id);
            setCardBusy(t.id);
            api.collect!(t.id, on).then(
              () => (setCards((c) => (on ? [...c, t.id] : c.filter((x) => x !== t.id))), setCardBusy(null)),
              () => (setSaveState('error'), setCardBusy(null)),
            );
          },
        }
      : undefined;
  if (doc.layout === 'stack')
    return (
      <>
      {autoView}
      <div className={`${st.player} ${st.stackMode}`} style={hide}>
        {doc.intro.trim() && (
          <div className={st.intro}>
            <TufteInline text={doc.intro} />
          </div>
        )}
        {(api || autoBtn) && (
          <div className={st.dots}>
            {api?.karteiHref && doc.collect !== false && (
              <a className={`btn ${st.karteiLink}`} href={api.karteiHref}>
                Meine Lernkartei{cards.length ? ` (${cards.length})` : ''}
              </a>
            )}
            <span className="grow" />
            {autoBtn}
            <SaveNote api={!!api} state={saveState} points={points} max={tasks.length} />
          </div>
        )}
        {start && !start.length ? (
          <div className={st.summary} role="status">
            <strong>Gerade ist keine Karte dran.</strong>
            <span>Die nächste kommt {whenText(Math.min(...waiting))} wieder.</span>
            <span className="grow" />
            <button className="btn" onClick={() => (setWaived(true), setR(r + 1), void api?.clearDue?.())}>
              Trotzdem alle jetzt üben
            </button>
          </div>
        ) : (
        <StackPlay
          key={r}
          tasks={tasks}
          start={start}
          round={r}
          mode={mode}
          hours={hours}
          kartei={karteiFor}
          allowSolution={doc.solution !== false}
          onSettle={mode === 'later' && api?.markDue ? (t, perfect) => void api.markDue!(t.id, perfect).catch(() => setSaveState('error')) : undefined}
          onResult={(t, v, a) => {
            setResults((x) => ({ ...x, [t.id]: v }));
            if (!helped[t.id]) setBest((b) => ({ ...b, [t.id]: Math.max(b[t.id] ?? 0, U.taskPoints(v)) }));
            void send(t.id, 'check', a);
          }}
          onSolution={(t) => {
            setHelped((h) => ({ ...h, [t.id]: true }));
            void send(t.id, 'solution');
          }}
          onRestart={() => (setWaived(true), restart())}
        />
        )}
      </div>
      </>
    );
  const shown = single ? [tasks[idx]] : tasks;
  return (
    <div ref={fullRef} className={full ? st.fullBox : st.fullOff}>
    {autoView}
    <div className={st.player} style={hide}>
      {doc.intro.trim() && (
        <div className={st.intro}>
          <TufteInline text={doc.intro} />
        </div>
      )}
      {single && (
        <nav className={st.dots} aria-label="Aufgaben">
          {tasks.map((t, i) => (
            <button
              key={t.id}
              className={`${st.dotBtn} ${i === idx ? st.dotOn : ''} ${results[t.id] ? (results[t.id].ok ? st.dotOk : st.dotBad) : ''}`}
              onClick={() => setIdx(i)}
              aria-current={i === idx ? 'step' : undefined}
              aria-label={`Aufgabe ${i + 1}${results[t.id] ? (results[t.id].ok ? ', richtig' : ', noch nicht richtig') : ''}`}
            >
              {i + 1}
              {results[t.id] && (
                <span className={st.dotMark} aria-hidden>
                  <Icon name={results[t.id].ok ? 'check' : 'close'} size={10} />
                </span>
              )}
            </button>
          ))}
          <span className="grow" />
          {autoBtn}
          <SaveNote api={!!api} state={saveState} points={points} max={tasks.length} />
          <span className="muted">
            {done} von {tasks.length} richtig
          </span>
          {full ? (
            <button className="btn" onClick={stopFull} title="Vollbild beenden">
              <Icon name="stop" size={14} /> Beenden
            </button>
          ) : (
            <button className="btn" onClick={() => startFull(idx)} title="Im Vollbild üben, bis du es beendest">
              <Icon name="fullscreen" size={14} /> Vollbild
            </button>
          )}
        </nav>
      )}
      {!single && (
        <div className={st.dots}>
          <span className="grow" />
          {autoBtn}
          <SaveNote api={!!api} state={saveState} points={points} max={tasks.length} />
          <button className="btn" onClick={() => startFull(0)} title="Im Vollbild üben, eine Aufgabe nach der anderen, bis du es beendest">
            <Icon name="fullscreen" size={14} /> Vollbild
          </button>
        </div>
      )}
      {shown.map((t) => (
        <TaskPlay
          key={`${t.id}-${r}`}
          t={t}
          n={tasks.indexOf(t) + 1}
          seed={seedOf(t.id + r)}
          allowSolution={doc.solution !== false}
          saved={restored ? api?.saved?.[t.id] : undefined}
          kartei={karteiFor(t)}
          onResult={(v, a) => {
            setResults((x) => ({ ...x, [t.id]: v }));
            if (!helped[t.id]) setBest((b) => ({ ...b, [t.id]: Math.max(b[t.id] ?? 0, U.taskPoints(v)) }));
            void send(t.id, 'check', a);
          }}
          onSolution={() => {
            setHelped((h) => ({ ...h, [t.id]: true }));
            void send(t.id, 'solution');
          }}
          next={single && idx < tasks.length - 1 ? () => setIdx(idx + 1) : undefined}
          onStart={single ? undefined : () => startFull(tasks.indexOf(t))}
          onEdit={onEdit && !full ? () => onEdit(t.id) : undefined}
        />
      ))}
      {finished && (
        <div className={`${st.summary} ${done === tasks.length ? st.summaryOk : ''}`} role="status">
          <strong>{done === tasks.length ? 'Geschafft, alles richtig!' : `${done} von ${tasks.length} Aufgaben richtig.`}</strong>
          <button className="btn" onClick={restart}>
            Von vorn
          </button>
        </div>
      )}
    </div>
    </div>
  );
}

/** Zeitpunkt für Lernende: „heute 14:30“, „morgen 9:00“ oder „Mo, 28.12., 9:00“ */
export function whenText(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(new Date(now))) / 86_400_000);
  const time = d.toLocaleTimeString('de-DE', { hour: 'numeric', minute: '2-digit' });
  if (diff === 0) return `heute ${time}`;
  if (diff === 1) return `morgen ${time}`;
  return `${d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' })}, ${time}`;
}
const hoursText = (h: number) => (h % 24 === 0 ? (h === 24 ? '1 Tag' : `${h / 24} Tagen`) : h === 1 ? '1 Stunde' : `${h} Stunden`);

/**
 * Stapel zum Wiederholen (Wunsch Jo, 25. Dezember 2026): Die Aufgaben liegen als Stapel. Wer die oberste beim ersten
 * Prüfen ohne Hilfe richtig hat, sieht sie hell aufleuchten und nach oben wegfliegen. Alle anderen kommen wieder, je
 * nach Wiederholmodus der Lehrkraft:
 * - „sofort danach“: dieselbe Karte gleich noch einmal, neu gemischt,
 * - „am Ende des Stapels“: hinten einsortiert, sie kommt wieder, wenn die anderen durch sind,
 * - „nach einigen Stunden“: sie verlässt den Stapel und ist erst nach der eingestellten Zeit wieder dran.
 * Am Ende zeigt die Reihe mit Haken und Kreuz, welche Aufgaben beim ersten Versuch Probleme gemacht haben.
 * Die Lernkartei nutzt denselben Stapel (mode 'end', eigene Beschriftung je Karte).
 */
export function StackPlay({
  tasks,
  start,
  round,
  allowSolution,
  mode = 'end',
  hours = 24,
  caption,
  kartei,
  doneText = 'Stapel geschafft!',
  restartLabel = 'Von vorn',
  onResult,
  onSolution,
  onSettle,
  onRestart,
}: {
  tasks: U.Task[];
  /** Aufgaben, mit denen der Stapel beginnt (Standard: alle) */
  start?: string[];
  round: number;
  allowSolution: boolean;
  mode?: U.RepeatMode;
  hours?: number;
  caption?: (t: U.Task) => React.ReactNode;
  kartei?: (t: U.Task) => KarteiToggle | undefined;
  doneText?: string;
  restartLabel?: string;
  /** first = erstes Prüfen dieser Karte in dieser Runde (nicht: nach „Nochmal“) */
  onResult: (t: U.Task, v: U.Verdict, a: U.Answer, first: boolean) => void;
  onSolution: (t: U.Task) => void;
  /** Karte verlässt den Platz oben: perfect = auf Anhieb ohne Hilfe richtig */
  onSettle?: (t: U.Task, perfect: boolean) => void;
  onRestart: () => void;
}) {
  const [queue, setQueue] = useState<string[]>(() => start ?? tasks.map((t) => t.id));
  const [pass, setPass] = useState<Record<string, number>>({});
  const [first, setFirst] = useState<Record<string, boolean>>({});
  const [later, setLater] = useState<string[]>([]);
  const [anim, setAnim] = useState<'' | 'glow' | 'up' | 'back' | 'again' | 'away'>('');
  const cur = useRef({ checks: 0, helped: false, ok: false });
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((x) => clearTimeout(x)), []);
  const wait = (ms: number, f: () => void) => timers.current.push(window.setTimeout(f, ms));
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const top = queue.length ? byId.get(queue[0]) : undefined;
  const n = (id: string) => tasks.findIndex((t) => t.id === id) + 1;
  const played = tasks.filter((t) => first[t.id] !== undefined);

  function reset() {
    cur.current = { checks: 0, helped: false, ok: false };
  }
  function flyUp() {
    if (anim || !top) return;
    onSettle?.(top, true);
    setAnim('glow');
    wait(650, () => setAnim('up'));
    wait(1250, () => {
      setQueue((q) => q.slice(1));
      setAnim('');
      reset();
    });
  }
  /** nicht auf Anhieb: je nach Modus gleich nochmal, hinten einsortieren oder für später zurücklegen */
  function repeat() {
    if (anim || !top) return;
    onSettle?.(top, false);
    const id = top.id;
    const step = () => setPass((p) => ({ ...p, [id]: (p[id] ?? 0) + 1 }));
    if (mode === 'now') {
      setAnim('again');
      wait(500, () => (step(), setAnim(''), reset()));
    } else if (mode === 'later') {
      setAnim('away');
      wait(650, () => (setQueue((q) => q.slice(1)), setLater((l) => (l.includes(id) ? l : [...l, id])), setAnim(''), reset()));
    } else {
      setAnim('back');
      wait(650, () => (setQueue((q) => [...q.slice(1), q[0]]), step(), setAnim(''), reset()));
    }
  }
  function result(t: U.Task, v: U.Verdict, a: U.Answer) {
    const isFirst = cur.current.checks === 0 && !cur.current.helped;
    const perfect = v.ok && isFirst;
    cur.current.checks++;
    cur.current.ok = v.ok;
    if (first[t.id] === undefined) setFirst((f) => ({ ...f, [t.id]: v.ok }));
    onResult(t, v, a, isFirst);
    if (perfect) flyUp();
  }
  const left = queue.length;
  if (!top) {
    const all = played.length > 0 && played.every((t) => first[t.id]);
    return (
      <>
        <div className={`${st.summary} ${all && !later.length ? st.summaryOk : ''}`} role="status">
          <strong>{later.length ? 'Für heute geschafft!' : doneText}</strong>
          {later.length > 0 && (
            <span>
              {later.length === 1 ? 'Eine Karte kommt' : `${later.length} Karten kommen`} {whenText(Date.now() + hours * 3_600_000)} wieder.
            </span>
          )}
          <span className="grow" />
          <button className="btn" onClick={onRestart}>
            {restartLabel}
          </button>
        </div>
        {played.length > 0 && (
          <nav className={st.dots} aria-label="Erster Versuch je Aufgabe">
            <span className="muted">Beim ersten Versuch:</span>
            {played.map((t) => (
              <span key={t.id} className={`${st.dotBtn} ${first[t.id] ? st.dotOk : st.dotBad}`} data-type={t.type} title={first[t.id] ? 'gleich richtig' : later.includes(t.id) ? 'kommt später wieder' : 'erst beim Wiederholen richtig'}>
                {n(t.id)}
                <span className={st.dotMark} aria-hidden>
                  <Icon name={first[t.id] ? 'check' : later.includes(t.id) ? 'clock' : 'close'} size={10} />
                </span>
              </span>
            ))}
          </nav>
        )}
      </>
    );
  }
  const perfectNow = cur.current.ok && cur.current.checks === 1 && !cur.current.helped;
  const againLabel = mode === 'now' ? 'Gleich nochmal' : mode === 'later' ? `In ${hoursText(hours)} wieder` : 'Hinten einsortieren';
  return (
    <div className={`${st.stack} ${left > 1 ? st.stack2 : ''} ${left > 2 ? st.stack3 : ''}`}>
      <div className={st.stackCount} aria-live="polite">
        {caption && <span className={st.stackCaption}>{caption(top)}</span>}
        <span>
          Noch {left} {left === 1 ? 'Karte' : 'Karten'} im Stapel
          {later.length > 0 && `, ${later.length} für später zurückgelegt`}
        </span>
      </div>
      <div
        key={`${top.id}-${pass[top.id] ?? 0}-${round}`}
        className={`${st.stackTop} ${anim === 'glow' || anim === 'up' ? st.stackGlow : ''} ${anim === 'up' ? st.stackUp : ''} ${anim === 'back' ? st.stackBack : ''} ${anim === 'again' ? st.stackAgain : ''} ${anim === 'away' ? st.stackAway : ''}`}
      >
        <TaskPlay
          t={top}
          n={n(top.id)}
          seed={seedOf(top.id + round + (pass[top.id] ?? 0))}
          allowSolution={allowSolution}
          kartei={kartei?.(top)}
          onResult={(v, a) => result(top, v, a)}
          onSolution={() => {
            cur.current.helped = true;
            onSolution(top);
          }}
          next={() => (perfectNow ? flyUp() : repeat())}
          nextLabel={perfectNow ? 'Weiter →' : againLabel}
        />
      </div>
    </div>
  );
}

/** Tempo beim Abspielen: Faktor auf die Zeit zum Nachdenken und zum Ansehen der Lösung */
export const AUTO_TEMPO = { slow: { label: 'Langsam', f: 1.6 }, normal: { label: 'Mittel', f: 1 }, fast: { label: 'Schnell', f: 0.55 } } as const;
export type AutoTempo = keyof typeof AUTO_TEMPO;
const TEMPO_KEY = 'cg-uebung-tempo';
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Wie lange Aufgabe und Lösung stehen bleiben (ms): wächst mit der Menge an Text, Bilder zählen wie einige Wörter */
export function autoTimes(t: U.Task, tempo: AutoTempo = 'normal'): { task: number; solution: number } {
  const words = U.taskWords(t).split(' ').filter(Boolean).length + (t.img || t.image ? 8 : 0);
  const f = AUTO_TEMPO[tempo].f;
  return { task: Math.round(clamp(4000 + words * 300, 5000, 25000) * f), solution: Math.round(clamp(3000 + words * 150, 4000, 15000) * f) };
}

/**
 * Abspielen (Wunsch Jo, 26. Dezember 2026): Die Aufgaben laufen von selbst ab, ohne dass jemand antwortet. Erst steht
 * die Aufgabe leer da, nach einer Pause erscheint die Lösung, dann geht es zur nächsten. Geht für eine einzelne Aufgabe
 * (läuft immer wieder) und für die ganze Kette. Nur zum Ansehen: Es wird nichts gespeichert, es zählt nicht als Versuch,
 * nicht für Punkte, Wiederholmodi oder Lernkartei. Leertaste hält an, Pfeiltasten gehen einen Schritt zurück oder vor.
 */
export function AutoPlay({ tasks, startAt = 0, caption, onClose, closeLabel = 'Beenden' }: { tasks: U.Task[]; startAt?: number; caption?: (t: U.Task) => React.ReactNode; onClose?: () => void; closeLabel?: string }) {
  const [idx, setIdx] = useState(() => clamp(startAt, 0, Math.max(0, tasks.length - 1)));
  const [phase, setPhase] = useState<'task' | 'solution'>('task');
  const [playing, setPlaying] = useState(true);
  const [ended, setEnded] = useState(false);
  const [cycle, setCycle] = useState(0);
  const [onlyOne, setOnlyOne] = useState(tasks.length === 1);
  const [tempo, setTempoState] = useState<AutoTempo>(() => {
    try {
      const x = localStorage.getItem(TEMPO_KEY) as AutoTempo | null;
      return x && x in AUTO_TEMPO ? x : 'normal';
    } catch {
      return 'normal';
    }
  });
  const setTempo = (x: AutoTempo) => {
    setTempoState(x);
    try {
      localStorage.setItem(TEMPO_KEY, x);
    } catch {}
  };
  const t0 = tasks[idx];
  const t = useMemo(() => (t0 ? U.usable(t0) : undefined), [t0]);
  const seed = seedOf((t0?.id ?? '') + 'auto' + cycle);
  const times = t ? autoTimes(t, tempo) : { task: 0, solution: 0 };
  const ms = phase === 'task' ? times.task : times.solution;
  // Restzeit merken, damit Anhalten und Weiterlaufen an derselben Stelle fortsetzt
  const left = useRef(ms);
  const since = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    left.current = ms;
  }, [idx, phase, cycle, ms]);

  function forward() {
    if (ended) return;
    if (phase === 'task') return setPhase('solution');
    // am Ende der Kette bleibt die letzte Lösung stehen
    if (!onlyOne && idx >= tasks.length - 1) return (setPlaying(false), setEnded(true));
    setPhase('task');
    if (onlyOne) setCycle((c) => c + 1);
    else setIdx(idx + 1);
  }
  function back() {
    setEnded(false);
    if (phase === 'solution') return setPhase('task');
    if (idx > 0 && !onlyOne) setIdx(idx - 1);
    setCycle((c) => c + 1);
  }
  useEffect(() => {
    if (!playing || ended || !t) return;
    since.current = Date.now();
    const id = window.setTimeout(forward, Math.max(200, left.current));
    return () => {
      clearTimeout(id);
      left.current = Math.max(0, left.current - (Date.now() - since.current));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, ended, idx, phase, cycle, onlyOne, tempo]);
  function restart() {
    setIdx(0);
    setPhase('task');
    setCycle((c) => c + 1);
    setEnded(false);
    setPlaying(true);
  }
  function key(e: React.KeyboardEvent) {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'SELECT' || tag === 'INPUT') return;
    if (e.key === ' ' && tag !== 'BUTTON') (e.preventDefault(), ended ? restart() : setPlaying(!playing));
    else if (e.key === 'ArrowRight') (e.preventDefault(), forward());
    else if (e.key === 'ArrowLeft') (e.preventDefault(), back());
    else if (e.key === 'Escape' && onClose) onClose();
  }
  if (!t) return null;
  const multi = t.type === 'choice' && U.isChoiceMulti(t);
  const a = phase === 'task' ? U.emptyAnswer(t, seed) : U.solution(t);
  const v = phase === 'solution' ? U.check(t, a) : null;
  return (
    <div className={st.auto} onKeyDown={key} tabIndex={-1} ref={box}>
      <div className={st.autoBar} role="toolbar" aria-label="Abspielen">
        <button className="btn" onClick={back} title="Einen Schritt zurück (Pfeil links)" aria-label="Zurück">
          <Icon name="skipBack" size={15} />
        </button>
        <button className={`btn primary ${st.autoMain}`} onClick={() => (ended ? restart() : setPlaying(!playing))} title="Anhalten oder weiterlaufen lassen (Leertaste)">
          <Icon name={playing && !ended ? 'pause' : ended ? 'repeat' : 'play'} size={15} />
          {ended ? 'Von vorn' : playing ? 'Anhalten' : 'Weiter'}
        </button>
        <button className="btn" onClick={forward} title={phase === 'task' ? 'Lösung gleich zeigen (Pfeil rechts)' : 'Zur nächsten Aufgabe (Pfeil rechts)'} aria-label="Vor">
          <Icon name="skipNext" size={15} />
        </button>
        <span className={st.autoWhere} aria-live="polite">
          {tasks.length > 1 && `Aufgabe ${idx + 1} von ${tasks.length} · `}
          {ended ? 'Ende' : phase === 'task' ? 'Aufgabe' : 'Lösung'}
        </span>
        <span className="grow" />
        {tasks.length > 1 && (
          <label className={st.autoCheck} title="Die Aufgabe immer wieder abspielen, statt zur nächsten zu gehen">
            <input type="checkbox" checked={onlyOne} onChange={(e) => (setOnlyOne(e.target.checked), setEnded(false))} /> Nur diese Aufgabe
          </label>
        )}
        <select className="input" value={tempo} onChange={(e) => setTempo(e.target.value as AutoTempo)} aria-label="Tempo" title="Wie lange Aufgabe und Lösung stehen bleiben">
          {(Object.keys(AUTO_TEMPO) as AutoTempo[]).map((x) => (
            <option key={x} value={x}>
              {AUTO_TEMPO[x].label}
            </option>
          ))}
        </select>
        {onClose && (
          <button className="btn" onClick={onClose} title="Abspielen beenden (Esc)">
            <Icon name="stop" size={14} /> {closeLabel}
          </button>
        )}
      </div>
      <div className={st.autoTrack} aria-hidden>
        <i key={`${idx}-${phase}-${cycle}-${tempo}`} className={phase === 'solution' ? st.autoSol : ''} style={{ animationDuration: `${ms}ms`, animationPlayState: playing && !ended ? 'running' : 'paused' }} />
      </div>
      {caption && <div className={st.stackCount}>{caption(t0)}</div>}
      <section key={`${t.id}-${cycle}`} className={`${st.task} ${phase === 'solution' ? st.autoShowSol : ''}`} data-type={t.type} aria-labelledby={`tp-${t.id}`}>
        <TaskHead t={t} n={tasks.length > 1 ? idx + 1 : 1} multi={multi} />
        <div className={st.autoBody}>
          <TaskBody t={t} a={a} v={v} seed={seed} multi={multi} change={() => {}} />
        </div>
        <footer className={st.taskFoot}>
          {phase === 'solution' ? (
            <span className={`${st.verdict} ${st.ok}`} role="status">
              <Icon name="check" size={16} /> So ist es richtig.
            </span>
          ) : (
            <span className={`${st.verdict} muted`} role="status">
              Zum Nachdenken …
            </span>
          )}
        </footer>
      </section>
      {ended && (
        <div className={st.summary} role="status">
          <strong>{tasks.length > 1 ? 'Alle Aufgaben abgespielt.' : 'Abgespielt.'}</strong>
          <span className="grow" />
          <button className="btn" onClick={restart}>
            Von vorn
          </button>
          {onClose && (
            <button className="btn primary" onClick={onClose}>
              {closeLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Knopf an der Aufgabe: in die eigene Lernkartei legen oder herausnehmen */
export interface KarteiToggle {
  has: boolean;
  busy?: boolean;
  toggle: () => void;
}

function KarteiButton({ k }: { k: KarteiToggle }) {
  return (
    <button
      className={`btn ${st.karteiBtn} ${k.has ? st.karteiOn : ''}`}
      onClick={k.toggle}
      disabled={k.busy}
      aria-pressed={k.has}
      title={k.has ? 'Liegt in deiner Lernkartei. Klicken nimmt sie wieder heraus.' : 'Diese Aufgabe in deine Lernkartei legen und später wiederholen'}
    >
      <Icon name={k.has ? 'check' : 'plus'} size={14} />
      {k.has ? 'In der Lernkartei' : 'Lernkartei'}
    </button>
  );
}

/** Hinweis für Lernende: Punkte und ob der Versuch gespeichert ist */
function SaveNote({ api, state, points, max }: { api: boolean; state: '' | 'saving' | 'saved' | 'error'; points: number; max: number }) {
  if (!api) return null;
  return (
    <span className={`${st.saveNote} ${state === 'error' ? st.saveErr : ''}`} role="status">
      {state === 'error' ? 'Nicht gespeichert, bitte erneut prüfen' : state === 'saving' ? 'Speichert …' : `${String(points).replace('.', ',')} von ${max} Punkten`}
    </span>
  );
}

/** Bedienhinweis zur Aufgabe: steht im ⓘ neben „Prüfen“ statt unter der Aufgabe (Jo, 26. Dezember 2026) */
export function taskHint(t: U.Task): string | null {
  if (t.type === 'pairs') return 'Zieh ein Kärtchen auf das passende (oder tipp beide nacheinander an), dann kleben sie zusammen: neben das andere gezogen nebeneinander, darüber oder darunter übereinander. Tipp auf den Klebestreifen, um sie wieder zu trennen.';
  if (t.type === 'groups') return 'Zieh das oberste Kärtchen vom Stapel in seine Gruppe oder tipp es an und dann die Gruppe. „Aufdecken“ zeigt, was schon in einer Gruppe liegt; von dort kannst du ein Kärtchen wieder herausziehen.';
  if (t.type === 'timeline' && t.line) {
    const l = t.line;
    const what = l.kind === 'year' ? 'das Jahr' : l.kind === 'date' ? 'das Datum (auch nur Monat und Jahr oder nur das Jahr)' : 'den Wert';
    const marks = l.marks ? ' (von Termin zu Termin, die Punkte auf dem Strahl)' : '';
    const tol = l.tol ? ` Bis ${U.fmtValue(l.tol)}${l.kind === 'date' ? ' Tage' : ''} daneben zählt als richtig.` : '';
    return `Die Kärtchen liegen schon über dem Strahl; noch nicht gelegte haben einen gelben Rand. Schieb jedes an seine Stelle; beim Ziehen siehst du ${what}. Mit − und + oder durch Eintippen stellst du genau ein${marks}. Du kannst ein Kärtchen auch antippen und dann auf den Strahl tippen; mit der Tastatur: Kärtchen wählen, Strahl wählen, Enter.${tol}`;
  }
  return null;
}

function HintButton({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className={st.hintWrap}>
      <button type="button" className={`btn icon ${open ? st.hintOn : ''}`} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="So geht es" title="So geht es">
        <Icon name="info" size={16} />
      </button>
      {open && (
        <span className={st.hintPop} role="note" onClick={() => setOpen(false)}>
          {text}
        </span>
      )}
    </span>
  );
}

export function TaskPlay({ t: t0, n, seed, allowSolution, saved, kartei, onResult, onSolution, next, nextLabel = 'Weiter →', onStart, onEdit }: { t: U.Task; n: number; seed: number; allowSolution: boolean; saved?: SavedTask; kartei?: KarteiToggle; onResult: (v: U.Verdict, a: U.Answer) => void; onSolution?: () => void; next?: () => void; nextLabel?: string; onStart?: () => void; onEdit?: () => void }) {
  const t = useMemo(() => U.usable(t0), [t0]);
  const [a, setA] = useState<U.Answer>(() => saved?.answer ?? U.emptyAnswer(t, seed));
  const [v, setV] = useState<U.Verdict | null>(() => (saved?.answer ? U.check(t, saved.answer) : null));
  const [shownSolution, setShownSolution] = useState(false);
  const change = (x: U.Answer) => {
    setA(x);
    setV(null);
  };
  function doCheck() {
    const r = U.check(t, a);
    setV(r);
    onResult(r, a);
  }
  function retry() {
    if (!v) return;
    setA(U.keepRight(t, a, v));
    setV(null);
    setShownSolution(false);
  }
  function showSolution() {
    onSolution?.();
    setA(U.solution(t));
    setV(U.check(t, U.solution(t)));
    setShownSolution(true);
  }
  const multi = t.type === 'choice' && U.isChoiceMulti(t);
  return (
    <section className={st.task} data-type={t.type} data-task={t.id} aria-labelledby={`tp-${t.id}`}>
      {/* ⓘ, Prüfen und Start rechts in der Zeile der Aufgabenstellung (Jo, 26. Dezember 2026) */}
      <TaskHead
        t={t}
        n={n}
        multi={multi}
        actions={
          <>
            {kartei && <KarteiButton k={kartei} />}
            {taskHint(t) && <HintButton text={taskHint(t)!} />}
            {!v && (
              <button className="btn primary" onClick={doCheck}>
                Prüfen
              </button>
            )}
            {v && next && (
              <button className="btn primary" onClick={next}>
                {nextLabel}
              </button>
            )}
            {onStart && (
              <button className={`btn ${st.startBtn}`} onClick={onStart} title="Ab dieser Aufgabe im Vollbild üben. Das Vollbild bleibt, bis du es beendest." aria-label={`Aufgabe ${n} im Vollbild starten`}>
                <Icon name="fullscreen" size={14} />
              </button>
            )}
            {onEdit && (
              <button className={`btn ${st.startBtn} ${st.editBtn}`} onClick={onEdit} title="Diese Aufgabe bearbeiten" aria-label={`Aufgabe ${n} bearbeiten`}>
                <Icon name="pen" size={14} />
              </button>
            )}
          </>
        }
      />
      <TaskBody t={t} a={a} v={v} seed={seed} multi={multi} change={change} />
      {(v || shownSolution) && (
      <footer className={st.taskFoot}>
        {v && !shownSolution && (
          <span className={`${st.verdict} ${v.ok ? st.ok : st.bad}`} role="status">
            <Icon name={v.ok ? 'check' : 'close'} size={16} />
            {v.ok ? t.ok?.trim() || 'Richtig!' : t.bad?.trim() || (v.max > 1 ? `${v.score} von ${v.max} richtig.` : 'Noch nicht richtig.')}
          </span>
        )}
        {shownSolution && <span className={st.verdict}>So wäre es richtig.</span>}
        <span className="grow" />
        {v && !v.ok && !shownSolution && (
          <button className="btn" onClick={retry}>
            Nochmal
          </button>
        )}
        {v && !v.ok && allowSolution && !shownSolution && (
          <button className="btn" onClick={showSolution}>
            Lösung zeigen
          </button>
        )}
        {shownSolution && (
          <button className="btn" onClick={() => (setA(U.emptyAnswer(t, seed + 1)), setV(null), setShownSolution(false))}>
            Selbst versuchen
          </button>
        )}
      </footer>
      )}
    </section>
  );
}

/** Kopf einer Aufgabe: Nummer, Aufgabenstellung, Bild und Ton */
function TaskHead({ t, n, multi, actions }: { t: U.Task; n: number; multi: boolean; actions?: React.ReactNode }) {
  return (
    <>
      <header className={st.taskHead}>
        <span className={st.num}>{n}</span>
        <div className={st.prompt} id={`tp-${t.id}`}>
          {t.prompt.trim() ? <TufteInline text={t.prompt} /> : <span className="muted">{U.TASK_LABEL[t.type]}</span>}
          {multi && <div className={st.sub}>Mehrere Antworten können richtig sein.</div>}
        </div>
        {actions && <div className={st.headActions}>{actions}</div>}
      </header>
      {(t.img || t.audio) && (
        <div className={st.taskMedia}>
          {t.img && <ZoomImg src={t.img} alt="" className={st.promptImg} whole />}
          {t.audio && <AudioChip src={t.audio} label="Aufgabe anhören" />}
        </div>
      )}
    </>
  );
}

/** Antwortbereich je Format (beim Abspielen nur zum Ansehen) */
function TaskBody({ t, a, v, seed, multi, change }: { t: U.Task; a: U.Answer; v: U.Verdict | null; seed: number; multi: boolean; change: (a: U.Answer) => void }) {
  return (
    <div
      className={`${st.taskBody} ${t.bg?.img || t.bg?.color ? st.bodyBg : ''}`}
      style={t.bg?.img || t.bg?.color ? { backgroundColor: t.bg.color, backgroundImage: t.bg.img ? `url("${t.bg.img.replace(/"/g, '%22')}")` : undefined } : undefined}
    >
      {t.type === 'choice' && a.type === 'choice' && <Choice t={t} a={a} v={v} multi={multi} seed={seed} change={change} />}
      {t.type === 'pairs' && a.type === 'pairs' && <Pairs t={t} a={a} v={v} seed={seed} change={change} />}
      {t.type === 'groups' && a.type === 'groups' && <Groups t={t} a={a} v={v} seed={seed} change={change} />}
      {t.type === 'order' && a.type === 'order' && <Order t={t} a={a} v={v} change={change} />}
      {t.type === 'cloze' && a.type === 'cloze' && <Cloze t={t} a={a} v={v} seed={seed} change={change} />}
      {t.type === 'timeline' && a.type === 'timeline' && <Timeline t={t} a={a} v={v} seed={seed} change={change} />}
      {t.type === 'hotspot' && a.type === 'hotspot' && <Hotspot t={t} a={a} v={v} change={change} />}
      {t.type === 'hotspot' && a.type === 'place' && (t.spotView && t.spotView !== 'drag' ? <PinsOnImage t={t} a={a} v={v} seed={seed} change={change} /> : <PlaceOnImage t={t} a={a} v={v} seed={seed} change={change} />)}
    </div>
  );
}

type P<T extends U.Answer['type']> = { t: U.Task; a: Extract<U.Answer, { type: T }>; v: U.Verdict | null; change: (a: U.Answer) => void };
const markCls = (v: U.Verdict | null, id: string) => (!v || v.marks[id] === undefined ? '' : v.marks[id] ? st.right : st.wrong);

function Choice({ t, a, v, multi, seed, change }: P<'choice'> & { multi: boolean; seed: number }) {
  const opts = useMemo(() => (t.shuffle === false ? t.options! : U.shuffled(t.options!, seed, false)), [t, seed]);
  return (
    <div className={st.choices} role={multi ? 'group' : 'radiogroup'}>
      {opts.map((o) => {
        const on = a.picked.includes(o.id);
        return (
          <button
            key={o.id}
            role={multi ? 'checkbox' : 'radio'}
            aria-checked={on}
            className={`${st.card} ${st.choice} ${on ? st.picked : ''} ${markCls(v, o.id)}`}
            onClick={() => change({ ...a, picked: multi ? (on ? a.picked.filter((x) => x !== o.id) : [...a.picked, o.id]) : [o.id] })}
          >
            <span className={multi ? st.box : st.radio} aria-hidden>
              {on && <Icon name="check" size={13} />}
            </span>
            <ItemView x={o} />
          </button>
        );
      })}
    </div>
  );
}

/** gemeinsame Logik für „wählen, dann ablegen“ mit Ziehen als Abkürzung */
function usePick() {
  const [picked, setPicked] = useState<string | null>(null);
  const drag = (id: string) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData('text/x-cg-item', id);
      e.dataTransfer.effectAllowed = 'move';
      setPicked(id);
    },
  });
  const drop = (place: (id: string) => void) => ({
    onDragOver: (e: React.DragEvent) => e.dataTransfer.types.includes('text/x-cg-item') && e.preventDefault(),
    onDrop: (e: React.DragEvent) => {
      const id = e.dataTransfer.getData('text/x-cg-item');
      if (id) {
        e.preventDefault();
        place(id);
        setPicked(null);
      }
    },
  });
  return { picked, setPicked, drag, drop };
}

function Card({ x, id, picked, setPicked, drag, cls = '' }: { x: U.Media & { text: string }; id: string; picked: string | null; setPicked: (id: string | null) => void; drag: (id: string) => object; cls?: string }) {
  return (
    <button type="button" className={`${st.card} ${picked === id ? st.cardPicked : ''} ${cls}`} aria-pressed={picked === id} onClick={() => setPicked(picked === id ? null : id)} {...drag(id)}>
      <ItemView x={x} />
    </button>
  );
}

function Pool({ children, label, drop }: { children: React.ReactNode; label: string; drop: object }) {
  return (
    <div className={st.pool} aria-label={label} role="group" {...drop}>
      {children}
    </div>
  );
}

/**
 * Ziehen mit Maus, Finger und Stift (Pointer Events, geht anders als HTML-Ziehen auch auf dem Handy). Ein Tippen ohne
 * Bewegung bleibt ein Klick, damit „antippen, dann Platz antippen“ und die Tastatur weiter gehen (WCAG 2.2, 2.5.7).
 * Abgelegt wird auf dem Element unter dem Finger mit data-drop.
 */
interface DragNow {
  id: string;
  dx: number;
  dy: number;
  x: number;
  y: number;
}
function usePointerDrag(opts: { onMove?: (id: string, x: number, y: number) => void; onDrop: (id: string, target: HTMLElement | null, d: DragNow) => void; off?: boolean }) {
  const [drag, setDrag] = useState<DragNow | null>(null);
  const live = useRef(opts);
  live.current = opts;
  const swallow = useRef(false);
  const begin = (id: string) => (e: React.PointerEvent) => {
    if (live.current.off || e.button !== 0 || (e.target as HTMLElement).closest('[data-nodrag]')) return;
    const el = e.currentTarget as Element;
    const sx = e.clientX;
    const sy = e.clientY;
    let on = false;
    let last: DragNow = { id, dx: 0, dy: 0, x: sx, y: sy };
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      if (!on && Math.hypot(dx, dy) < 6) return;
      if (!on) {
        // ab jetzt gehört der Zeiger dem gezogenen Element, auch wenn er schnell aus ihm (oder aus einem iframe) herausläuft
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          /* nicht schlimm */
        }
      }
      on = true;
      ev.preventDefault();
      last = { id, dx, dy, x: ev.clientX, y: ev.clientY };
      setDrag(last);
      live.current.onMove?.(id, ev.clientX, ev.clientY);
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (!on) return;
      swallow.current = true;
      setTimeout(() => (swallow.current = false), 0);
      setDrag(null);
      if (ev.type === 'pointercancel') return;
      const under = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
      live.current.onDrop(id, under?.closest<HTMLElement>('[data-drop]') ?? null, { ...last, x: ev.clientX, y: ev.clientY });
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const bind = (id: string) => ({
    onPointerDown: begin(id),
    onClickCapture: (e: React.MouseEvent) => {
      if (swallow.current) {
        e.stopPropagation();
        e.preventDefault();
      }
    },
  });
  /** Verschiebung des gerade gezogenen Elements; es lässt Klicks durch, damit darunter das Ziel gefunden wird */
  const moved = (id: string): React.CSSProperties | undefined => (drag?.id === id ? { translate: `${drag.dx}px ${drag.dy}px`, zIndex: 60, pointerEvents: 'none' } : undefined);
  return { drag, bind, moved };
}

/** Kärtchen hochkant: Bild oder Ton oben, darunter der Text (Jo, 26. Dezember 2026) */
export function ItemTile({ x }: { x: U.Media & { text: string } }) {
  return (
    <span className={st.tile}>
      {x.img && <ZoomImg src={x.img} alt={x.text || 'Bild'} className={st.tileImg} />}
      {x.audio && (
        <span className={st.tileAudio}>
          <AudioChip src={x.audio} />
        </span>
      )}
      {x.text && <span className={st.tileText}>{x.text}</span>}
    </span>
  );
}

/** leicht schräg wie von Hand gelegt, für jede Karte immer gleich */
const tilt = (id: string, max = 3) => ((seedOf(id) % 1000) / 1000 - 0.5) * 2 * max;

/**
 * Paare zusammenfügen (Jo, 26. Dezember 2026): alle Kärtchen liegen lose auf einer Fläche. Zieht man eines auf sein
 * Gegenstück (oder tippt beide nacheinander an), kleben sie mit einem Streifen Klebefilm zusammen; Antippen des
 * Streifens zieht ihn wieder ab. Kärtchen und Paare lassen sich frei auf der Fläche verschieben.
 * Linke Kärtchen sind weiß, rechte cremefarben wie Karteikarten, damit man sieht, was zusammenpassen kann.
 */
function Pairs({ t, a, v, seed, change }: P<'pairs'> & { seed: number }) {
  const pairs = t.pairs!;
  const board = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(720);
  useEffect(() => {
    const el = board.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || 720));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const cards = useMemo(() => U.shuffled([...pairs.map((p) => ({ ...p.a, side: 'a' as const })), ...pairs.map((p) => ({ ...p.b, side: 'b' as const }))], seed, false), [pairs, seed]);
  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);
  const [picked, setPicked] = useState<string | null>(null);
  /** von Hand verschobene Stellen (Kärtchen oder Paar, Schlüssel = linkes Kärtchen) */
  const [pos, setPos] = useState<Record<string, { x: number; y: number }>>({});
  const [fresh, setFresh] = useState<string | null>(null);
  const narrow = w < 560;
  const media = cards.some((c) => c.img);
  const cw = narrow ? 128 : 160;
  const gap = 12;
  const tape = 10;
  const pw = narrow ? cw : cw * 2 + tape;
  const cellH = media ? (narrow ? 170 : 190) : narrow ? 78 : 84;
  const pairH = narrow ? cellH * 2 - 20 : cellH;
  const bToA = a.to;
  const aToB = useMemo(() => Object.fromEntries(Object.entries(bToA).map(([b, x]) => [x, b])), [bToA]);
  const joinedA = pairs.map((p) => p.a.id).filter((id) => aToB[id]);
  // Paare ohne eigene Stelle (gespeichert, Lösung, „Nochmal“) liegen ordentlich oben
  const tidy = joinedA.filter((id) => !pos[id]);
  const tidyCols = Math.max(1, Math.floor((w + gap) / (pw + gap)));
  // jede ordentliche Reihe so hoch wie ihr höchstes Paar
  const tidyTop: number[] = [0];
  for (let r = 0; r * tidyCols < tidy.length; r++) {
    const img = tidy.slice(r * tidyCols, r * tidyCols + tidyCols).some((aid) => byId.get(aid)?.img || byId.get(aToB[aid])?.img);
    tidyTop.push(tidyTop[r] + (img ? (narrow ? pairH : 150) : narrow ? 2 * 60 + 6 : 64) + gap);
  }
  const tidyH = tidyTop[tidyTop.length - 1];
  const loose = cards.filter((c) => (c.side === 'a' ? !aToB[c.id] : !bToA[c.id]));
  const cols = Math.max(2, Math.floor(w / (cw + gap * 2)));
  const cellW = w / cols;
  // jede Reihe so hoch wie ihr höchstes Kärtchen (mit Bild höher)
  const rowTop: number[] = [0];
  for (let r = 0; r * cols < cards.length; r++) rowTop.push(rowTop[r] + (cards.slice(r * cols, r * cols + cols).some((c) => c.img) ? cellH : narrow ? 78 : 84));
  const home = (i: number, id: string) => {
    const r = U.rng(seedOf(id) + seed);
    const col = i % cols;
    const row = Math.floor(i / cols);
    return { x: col * cellW + (cellW - cw) / 2 + (r() - 0.5) * Math.max(0, cellW - cw) * 0.5, y: tidyH + rowTop[row] + 6 + r() * 10 };
  };
  const homes = new Map(cards.map((c, i) => [c.id, home(i, c.id)]));
  const where = (id: string, width: number) => {
    const p = pos[id] ?? homes.get(id)!;
    return { x: Math.max(0, Math.min(w - width, p.x)), y: Math.max(0, p.y) };
  };
  const tidyAt = (k: number) => ({ x: (k % tidyCols) * (pw + gap), y: tidyTop[Math.floor(k / tidyCols)] });
  const pairAt = (aid: string) => (pos[aid] ? where(aid, pairW(aid)) : tidyAt(tidy.indexOf(aid)));
  // so hoch, dass alles darauf passt: Grundraster oder das unterste Kärtchen, wie es tatsächlich liegt
  const [deepest, setDeepest] = useState(0);
  useLayoutEffect(() => {
    const els = [...(board.current?.querySelectorAll<HTMLElement>('[data-k]') ?? [])];
    const d = Math.max(0, ...els.map((el) => el.offsetTop + el.offsetHeight));
    if (Math.abs(d - deepest) > 2) setDeepest(d);
  });
  const height = Math.max(tidyH + (loose.length ? rowTop[rowTop.length - 1] : 0) + 20, deepest + 16, 120);

  // freie Stelle in der Nähe suchen, damit sich Kärtchen und Paare nicht verdecken (Maße aus dem Bild)
  type Box = { x: number; y: number; w: number; h: number };
  const boxes = (skip: string[]): Box[] =>
    [...(board.current?.querySelectorAll<HTMLElement>('[data-k]') ?? [])].filter((el) => !skip.includes(el.dataset.k!)).map((el) => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }));
  const sizeOf = (k: string): { w: number; h: number } => {
    const el = board.current?.querySelector<HTMLElement>(`[data-k="${k}"]`);
    return el ? { w: el.offsetWidth, h: el.offsetHeight } : { w: cw, h: 60 };
  };
  const freeSpot = (at: { x: number; y: number }, size: { w: number; h: number }, skip: string[], extra: Box[] = []) => {
    const others = [...boxes(skip), ...extra];
    const hit = (x: number, y: number) => others.some((r) => x < r.x + r.w + 6 && x + size.w + 6 > r.x && y < r.y + r.h + 6 && y + size.h + 6 > r.y);
    for (let rad = 0; rad < 1500; rad += 14) {
      const steps = rad ? Math.max(8, Math.round((2 * Math.PI * rad) / 18)) : 1;
      for (let i = 0; i < steps; i++) {
        const ang = (i / steps) * 2 * Math.PI;
        const x = Math.max(0, Math.min(w - size.w, at.x + rad * Math.cos(ang)));
        const y = Math.max(0, at.y + rad * Math.sin(ang));
        if (!hit(x, y)) return { x, y };
      }
    }
    return at;
  };
  /**
   * Wie ein Paar klebt (Jo, 26. Dezember 2026: „gerne auch übereinander“): nebeneinander oder übereinander, je nachdem,
   * ob man das Kärtchen neben oder über/unter das andere gezogen hat; first = welches links bzw. oben liegt.
   */
  const [lay, setLay] = useState<Record<string, { col: boolean; bFirst: boolean }>>({});
  const layOf = (aid: string) => lay[aid] ?? { col: narrow, bFirst: false };
  const pairW = (aid: string) => (layOf(aid).col ? cw : cw * 2 + tape);
  const join = (x: string, y: string, at?: { x: number; y: number }, how?: { col: boolean; xFirst: boolean }) => {
    const cx = byId.get(x);
    const cy = byId.get(y);
    if (!cx || !cy || cx.side === cy.side) return false;
    const aid = cx.side === 'a' ? x : y;
    const bid = cx.side === 'a' ? y : x;
    const to = { ...a.to };
    for (const k of Object.keys(to)) if (k === bid || to[k] === aid) delete to[k];
    to[bid] = aid;
    // das Paar liegt dort, wo das Ziel lag, oder gleich daneben, wenn dort schon etwas liegt
    const sa = sizeOf(aid);
    const sb = sizeOf(bid);
    const l = how ? { col: how.col, bFirst: how.xFirst === (x === bid) } : { col: narrow, bFirst: false };
    const size = l.col ? { w: cw, h: sa.h + sb.h + 6 } : { w: cw * 2 + tape, h: Math.max(sa.h, sb.h) };
    const spot = freeSpot(at ?? where(y, cw), size, [aid, bid]);
    setLay((o) => ({ ...o, [aid]: l }));
    setPos((p) => ({ ...p, [aid]: spot }));
    setFresh(aid);
    change({ ...a, to });
    return true;
  };
  const split = (aid: string) => {
    const bid = aToB[aid];
    if (!bid) return;
    const at = pairAt(aid);
    const to = { ...a.to };
    delete to[bid];
    const sa = sizeOf(aid);
    const col = layOf(aid).col;
    const spot = freeSpot(col ? { x: at.x, y: at.y + sa.h / 2 + 30 } : { x: at.x + cw + tape + 20, y: at.y + 8 }, { w: cw, h: sa.h / (col ? 2 : 1) }, [aid], [{ x: at.x, y: at.y, w: cw, h: col ? sa.h / 2 : sa.h }]);
    setPos((p) => ({ ...p, [aid]: at, [bid]: spot }));
    change({ ...a, to });
  };
  const { drag, bind, moved } = usePointerDrag({
    onDrop: (id, target, d) => {
      setPicked(null);
      const isPair = id.startsWith('p:');
      const key = isPair ? id.slice(2) : id;
      const old = isPair ? pairAt(key) : where(key, cw);
      const next = { x: old.x + d.dx, y: old.y + d.dy };
      const onCard = target?.dataset.drop?.startsWith('c:') ? target.dataset.drop.slice(2) : null;
      if (!isPair && onCard && onCard !== id) {
        // eher darüber/darunter abgelegt als daneben? Dann übereinander kleben
        const r = target!.getBoundingClientRect();
        const rx = (d.x - (r.left + r.width / 2)) / r.width;
        const ry = (d.y - (r.top + r.height / 2)) / r.height;
        const col = Math.abs(ry) > Math.abs(rx);
        if (join(id, onCard, undefined, { col, xFirst: col ? ry < 0 : rx < 0 })) return;
      }
      if (target && board.current?.contains(target)) setPos((p) => ({ ...p, [key]: freeSpot(next, sizeOf(key), [key]) }));
    },
  });
  const tap = (id: string) => {
    if (!picked || picked === id) return setPicked(picked === id ? null : id);
    if (join(picked, id)) setPicked(null);
    else setPicked(id);
  };
  const side = (c: { side: 'a' | 'b' }) => (c.side === 'a' ? st.sideA : st.sideB);
  return (
    <div className={st.pairsBoard}>
      <div ref={board} className={st.pairCanvas} style={{ height }} data-drop="board">
        {loose.map((c) => {
          const p = where(c.id, cw);
          return (
            <button
              key={c.id}
              type="button"
              className={`${st.card} ${st.pCard} ${side(c)} ${picked === c.id ? st.cardPicked : ''} ${picked && picked !== c.id && byId.get(picked)?.side !== c.side ? st.pReady : ''} ${markCls(v, c.id)}`}
              style={{ left: p.x, top: p.y, width: cw, rotate: `${tilt(c.id)}deg`, ...moved(c.id) }}
              aria-pressed={picked === c.id}
              aria-label={`${c.text || 'Kärtchen'}${picked && picked !== c.id ? ': daran kleben' : ''}`}
              data-drop={`c:${c.id}`}
              data-k={c.id}
              onClick={() => tap(c.id)}
              {...bind(c.id)}
            >
              <ItemTile x={c} />
            </button>
          );
        })}
        {joinedA.map((aid) => {
          const l = layOf(aid);
          const ca0 = byId.get(aid)!;
          const cb0 = byId.get(aToB[aid])!;
          // ca = das erste (links/oben), cb = das zweite, an dessen Vorderkante der Streifen klebt
          const [ca, cb] = l.bFirst ? [cb0, ca0] : [ca0, cb0];
          const p = pairAt(aid);
          const mark = v && v.marks[cb0.id] !== undefined ? (v.marks[cb0.id] ? st.right : st.wrong) : '';
          return (
            <div
              key={aid}
              className={`${st.pJoined} ${l.col ? st.pJoinedCol : ''} ${mark} ${drag?.id === 'p:' + aid ? st.pLift : ''}`}
              style={{ left: p.x, top: p.y, rotate: `${tilt(aid, 1.5)}deg`, ...moved('p:' + aid) }}
              data-k={aid}
              {...bind('p:' + aid)}
            >
              <div className={`${st.card} ${st.pCard} ${st.pIn} ${side(ca)}`} style={{ width: cw }}>
                <ItemTile x={ca} />
              </div>
              <div className={`${st.card} ${st.pCard} ${st.pIn} ${side(cb)}`} style={{ width: cw }}>
                <ItemTile x={cb} />
                {/* der Streifen klebt über der Fuge, also an der Vorderkante des zweiten Kärtchens */}
                <button type="button" data-nodrag className={`${st.tape} ${fresh === aid ? st.tapeFresh : ''}`} style={{ rotate: `${(l.col ? 0 : 90) + tilt(cb.id, 7)}deg` }} onClick={() => split(aid)} aria-label={`Klebestreifen abziehen: ${ca.text} und ${cb.text} trennen`} title="Abziehen" />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** wo die Gruppen um den Stapel liegen: zwei links und rechts, drei darüber, sonst in den Ecken und an den Seiten */
const RING: Record<number, string[]> = {
  4: ['tl', 'tr', 'bl', 'br'],
  5: ['tl', 't', 'tr', 'bl', 'br'],
  6: ['tl', 't', 'tr', 'bl', 'b', 'br'],
  7: ['tl', 't', 'tr', 'l', 'r', 'bl', 'br'],
  8: ['tl', 't', 'tr', 'l', 'r', 'bl', 'b', 'br'],
};

/**
 * Gruppen zuordnen (Jo, 26. Dezember 2026, wie bei LearningApps): die Kärtchen liegen als Stapel, nur das oberste ist
 * zu sehen. Bei zwei Gruppen liegt der Stapel zwischen ihnen (links und rechts), bei drei unter den drei Spalten, bei
 * mehr in der Mitte mit den Gruppen in den Ecken und an den Seiten. Abgelegte Kärtchen bilden in jeder Gruppe einen
 * kleinen Stapel; „Aufdecken“ fächert ihn auf, nach dem Prüfen ist er immer aufgefächert.
 */
function Groups({ t, a, v, seed, change }: P<'groups'> & { seed: number }) {
  const groups = t.groups!;
  const n = groups.length;
  const all = useMemo(() => U.shuffled(groups.flatMap((g) => g.items), seed, false), [groups, seed]);
  const byId = useMemo(() => new Map(all.map((x) => [x.id, x])), [all]);
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const place = (id: string, gid: string | null) => {
    const to = { ...a.to };
    delete to[id];
    if (gid) to[id] = gid;
    change({ ...a, to });
    setPicked(null);
  };
  const { bind, moved } = usePointerDrag({
    onDrop: (id, target) => {
      const g = target?.dataset.drop;
      if (g === 'stack') place(id, null);
      else if (g?.startsWith('g:')) place(id, g.slice(2));
    },
  });
  const free = all.filter((x) => !a.to[x.id]);
  const top = free[0];
  const shape = n === 2 ? st.gTwo : n === 3 ? st.gThree : n <= 8 ? st.gRing : st.gMany;
  const area = (i: number) => (n === 2 ? ['a', 'b'][i] : n === 3 ? ['a', 'b', 'c'][i] : (RING[n]?.[i] ?? 'auto'));
  const pickedPlaced = picked && a.to[picked];
  return (
    <div className={st.groupsPlay}>
      <div className={`${st.gBoard} ${shape}`}>
        {groups.map((g, i) => {
          const inside = Object.keys(a.to)
            .filter((id) => a.to[id] === g.id && byId.has(id))
            .map((id) => byId.get(id)!);
          const fan = !!v || open[g.id];
          const ready = picked && a.to[picked] !== g.id;
          const title = g.title || `Gruppe ${i + 1}`;
          return (
            <div key={g.id} className={`${st.gZone} ${ready ? st.slotReady : ''}`} style={{ gridArea: area(i), ['--gi' as string]: i }} data-drop={`g:${g.id}`} onClick={() => picked && ready && place(picked, g.id)}>
              <button type="button" className={st.gTitle} aria-disabled={!ready} onClick={(e) => (e.stopPropagation(), picked && ready && place(picked, g.id))} aria-label={ready ? `In „${title}“ legen` : `${title}, ${inside.length} Kärtchen`}>
                {title}
              </button>
              {inside.length > 0 && (
                <div className={fan ? st.gFan : st.gPile} onClick={(e) => e.stopPropagation()}>
                  {(fan ? inside : inside.slice(-4)).map((x, k, arr) => {
                    const isTop = k === arr.length - 1;
                    return (
                      <button
                        key={x.id}
                        type="button"
                        className={`${st.card} ${st.gCard} ${picked === x.id ? st.cardPicked : ''} ${markCls(v, x.id)}`}
                        style={fan ? moved(x.id) : { rotate: `${tilt(x.id, 4)}deg`, translate: `${(k - arr.length + 1) * 3}px ${(k - arr.length + 1) * 4}px`, ...(isTop ? moved(x.id) : { pointerEvents: 'none' }) }}
                        tabIndex={fan || isTop ? 0 : -1}
                        aria-hidden={!fan && !isTop}
                        aria-pressed={picked === x.id}
                        onClick={() => setPicked(picked === x.id ? null : x.id)}
                        {...bind(x.id)}
                      >
                        <ItemTile x={x} />
                      </button>
                    );
                  })}
                </div>
              )}
              {inside.length > 1 && !v && (
                <button type="button" className={st.gCount} onClick={(e) => (e.stopPropagation(), setOpen((o) => ({ ...o, [g.id]: !o[g.id] })))} aria-expanded={!!open[g.id]}>
                  {open[g.id] ? 'Zusammenschieben' : `${inside.length} Kärtchen aufdecken`}
                </button>
              )}
            </div>
          );
        })}
        <div className={`${st.gStack} ${free.length > 1 ? st.gStack2 : ''} ${free.length > 2 ? st.gStack3 : ''} ${pickedPlaced ? st.slotReady : ''} ${!top && !pickedPlaced ? st.gStackEmpty : ''}`} style={{ gridArea: 's' }} data-drop="stack" onClick={() => pickedPlaced && place(picked!, null)}>
          {top ? (
            <span className={st.gDeck}>
            <button key={top.id} type="button" className={`${st.card} ${st.gTop} ${picked === top.id ? st.cardPicked : ''}`} style={moved(top.id)} aria-pressed={picked === top.id} onClick={(e) => (e.stopPropagation(), pickedPlaced ? place(picked!, null) : setPicked(picked === top.id ? null : top.id))} {...bind(top.id)}>
              <ItemTile x={top} />
            </button>
            </span>
          ) : (
            <span className={st.gEmpty}>{pickedPlaced ? 'Zurück auf den Stapel' : 'Alle Kärtchen liegen.'}</span>
          )}
          {free.length > 0 && <span className={st.gLeft}>{free.length === 1 ? 'letztes Kärtchen' : `noch ${free.length}`}</span>}
        </div>
      </div>
    </div>
  );
}

function Order({ t, a, v, change }: P<'order'>) {
  const { picked, setPicked, drag, drop } = usePick();
  const items = new Map(t.items!.map((x) => [x.id, x]));
  const move = (id: string, to: number) => {
    const o = a.order.filter((x) => x !== id);
    o.splice(Math.max(0, Math.min(o.length, to)), 0, id);
    change({ ...a, order: o });
  };
  if (t.orderView === 'polaroid')
    return (
      <ol className={st.polaroids}>
        {a.order.map((id, i) => {
          const x = items.get(id);
          if (!x) return null;
          return (
            <li key={id} className={st.polaroidAt} style={{ ['--tilt' as string]: `${((seedOf(id) % 7) - 3) * 0.7}deg` }} {...drop((d) => move(d, i))}>
              <button
                type="button"
                className={`${st.polaroid} ${!x.img ? st.polaroidText : ''} ${picked === id ? st.cardPicked : ''} ${markCls(v, id)}`}
                aria-pressed={picked === id}
                onClick={() => {
                  if (picked && picked !== id) {
                    move(picked, i);
                    setPicked(null);
                  } else setPicked(picked === id ? null : id);
                }}
                {...drag(id)}
                aria-label={`${x.text || 'Bild'}, Platz ${i + 1}. ${picked && picked !== id ? 'Gewähltes Bild hierher setzen' : 'Wählen, dann auf einen anderen Platz tippen'}`}
              >
                <span className={st.polaroidNum}>{i + 1}</span>
                <ItemView x={x} />
              </button>
              <span className={st.polaroidMove}>
                <button type="button" className="btn icon" onClick={() => move(id, i - 1)} disabled={i === 0} aria-label="Nach vorn">
                  <Icon name="left" size={14} />
                </button>
                <button type="button" className="btn icon" onClick={() => move(id, i + 1)} disabled={i === a.order.length - 1} aria-label="Nach hinten">
                  <Icon name="right" size={14} />
                </button>
              </span>
            </li>
          );
        })}
      </ol>
    );
  return (
    <ol className={st.order}>
      {a.order.map((id, i) => {
        const x = items.get(id);
        if (!x) return null;
        return (
          <li key={id} className={st.orderRow} {...drop((d) => move(d, i))}>
            <span className={st.orderNum}>{i + 1}.</span>
            <button
              type="button"
              className={`${st.card} ${st.grow} ${picked === id ? st.cardPicked : ''} ${markCls(v, id)}`}
              aria-pressed={picked === id}
              onClick={() => {
                if (picked && picked !== id) {
                  move(picked, i);
                  setPicked(null);
                } else setPicked(picked === id ? null : id);
              }}
              {...drag(id)}
              aria-label={`${x.text || 'Kärtchen'}, Platz ${i + 1}. ${picked && picked !== id ? 'Gewähltes Kärtchen hierher setzen' : 'Wählen, dann auf einen anderen Platz tippen'}`}
            >
              <ItemView x={x} />
            </button>
            <button type="button" className="btn icon" onClick={() => move(id, i - 1)} disabled={i === 0} aria-label="Nach oben">
              <Icon name="up" size={15} />
            </button>
            <button type="button" className="btn icon" onClick={() => move(id, i + 1)} disabled={i === a.order.length - 1} aria-label="Nach unten">
              <Icon name="down" size={15} />
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function Cloze({ t, a, v, seed, change }: P<'cloze'> & { seed: number }) {
  const { parts, gaps } = useMemo(() => U.parseCloze(t.text ?? ''), [t.text]);
  const mode = t.gapMode ?? 'type';
  const { picked, setPicked, drag, drop } = usePick();
  // Wortsammlung: Kärtchen mit fester Kennung, in der Antwort steht die Kennung
  const bank = useMemo(() => U.shuffled(U.clozeBank(t.text ?? ''), seed, false), [t.text, seed]);
  const usedBy = (wid: string) => a.values.findIndex((x) => x === U.BANK + wid);
  const shownVal = (val: string) => U.clozeValue(t.text ?? '', val);
  const set = (i: number, val: string) => {
    const values = a.values.map((x, k) => (k === i ? val : x === val && val.startsWith(U.BANK) ? '' : x));
    change({ ...a, values });
  };
  const pickOpts = useMemo(() => gaps.map((g, i) => U.shuffled([...new Set([...g.answers.slice(0, 1), ...g.wrong])], seed + i, false)), [gaps, seed]);
  return (
    <div className={st.cloze}>
      <div className={st.clozeText}>
        {parts.map((p, k) => {
          if ('text' in p) return <span key={k}>{p.text}</span>;
          const i = p.gap;
          const g = gaps[i];
          const cls = markCls(v, String(i));
          const val = a.values[i] ?? '';
          if (mode === 'pick')
            return (
              <select key={k} className={`${st.gap} ${cls}`} value={val} onChange={(e) => set(i, e.target.value)} aria-label={`Lücke ${i + 1}`}>
                <option value="">…</option>
                {pickOpts[i].map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            );
          if (mode === 'bank')
            return (
              <span key={k} className={`${st.gapSlot} ${cls} ${picked ? st.slotReady : ''}`} {...drop((id) => set(i, U.BANK + id))}>
                {val ? (
                  <button type="button" className={st.gapWord} onClick={() => set(i, '')} aria-label={`Lücke ${i + 1}: ${shownVal(val)}. Herausnehmen`}>
                    {shownVal(val)}
                  </button>
                ) : (
                  <button type="button" className={st.gapEmpty} disabled={!picked} onClick={() => picked && (set(i, U.BANK + picked), setPicked(null))} aria-label={`Lücke ${i + 1}`}>
                    {picked ? 'hier' : ' '}
                  </button>
                )}
              </span>
            );
          return (
            <input
              key={k}
              className={`${st.gap} ${cls}`}
              value={val}
              onChange={(e) => set(i, e.target.value)}
              aria-label={`Lücke ${i + 1}`}
              size={Math.max(4, Math.min(24, Math.max(...g.answers.map((x) => x.length)) + 1))}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
            />
          );
        })}
      </div>
      {mode === 'bank' && (
        <Pool label="Wörter zum Einsetzen" drop={{}}>
          {bank
            .filter((w) => usedBy(w.id) < 0)
            .map((w) => (
              <Card key={w.id} x={w} id={w.id} picked={picked} setPicked={setPicked} drag={drag} />
            ))}
        </Pool>
      )}
    </div>
  );
}

function Hotspot({ t, a, v, change }: P<'hotspot'>) {
  const spots = t.spots!;
  const [cur, setCur] = useState<string | null>(spots.find((s) => !a.hits[s.id])?.id ?? null);
  const [cross, setCross] = useState<{ x: number; y: number } | null>(null);
  const img = useRef<HTMLDivElement>(null);
  const put = (x: number, y: number) => {
    if (!cur) return;
    const hits = { ...a.hits, [cur]: { x, y } };
    change({ ...a, hits });
    setCur(spots.find((s) => !hits[s.id])?.id ?? null);
  };
  function click(e: React.MouseEvent) {
    const r = img.current!.getBoundingClientRect();
    put(((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100);
  }
  function key(e: React.KeyboardEvent) {
    const c = cross ?? { x: 50, y: 50 };
    const d = e.shiftKey ? 1 : 5;
    const k = e.key;
    if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown') {
      e.preventDefault();
      setCross({ x: Math.max(0, Math.min(100, c.x + (k === 'ArrowLeft' ? -d : k === 'ArrowRight' ? d : 0))), y: Math.max(0, Math.min(100, c.y + (k === 'ArrowUp' ? -d : k === 'ArrowDown' ? d : 0))) });
    } else if (k === 'Enter' || k === ' ') {
      e.preventDefault();
      put(c.x, c.y);
    }
  }
  return (
    <div className={st.hotspot}>
      <div className={st.labels} role="group" aria-label="Was gesucht ist">
        {spots.map((s, i) => (
          <button key={s.id} type="button" className={`${st.card} ${cur === s.id ? st.cardPicked : ''} ${markCls(v, s.id)} ${a.hits[s.id] ? st.placed : ''}`} aria-pressed={cur === s.id} onClick={() => setCur(s.id)}>
            <span className={st.spotNum}>{i + 1}</span> {s.label || `Stelle ${i + 1}`}
          </button>
        ))}
      </div>
      <p className={st.sub}>{cur ? `Tipp auf das Bild: „${spots.find((s) => s.id === cur)?.label || 'Stelle'}“. Mit der Tastatur: Pfeile bewegen das Kreuz, Enter setzt.` : 'Alle Stellen gesetzt. Zum Ändern oben eine wählen.'}</p>
      <div
        ref={img}
        className={st.hotImg}
        onClick={click}
        tabIndex={0}
        role="application"
        aria-label="Bild. Pfeiltasten bewegen das Fadenkreuz, Enter setzt die Markierung."
        onKeyDown={key}
        onFocus={() => !cross && setCross({ x: 50, y: 50 })}
        onBlur={() => setCross(null)}
      >
        <img src={t.image} alt="" draggable={false} />
        {v &&
          spots.map((s) =>
            v.marks[s.id] === false ? <span key={s.id} className={st.spotShow} style={{ left: `${s.x}%`, top: `${s.y}%`, width: `${s.w}%`, height: `${s.h}%` }} /> : null,
          )}
        {spots.map((s, i) => {
          const h = a.hits[s.id];
          return h ? (
            <span key={s.id} className={`${st.pin} ${markCls(v, s.id)}`} style={{ left: `${h.x}%`, top: `${h.y}%` }}>
              {i + 1}
            </span>
          ) : null;
        })}
        {cross && cur && <span className={st.cross} style={{ left: `${cross.x}%`, top: `${cross.y}%` }} />}
      </div>
    </div>
  );
}

/**
 * Zeit- und Zahlenstrahl. Seit dem 27. Dezember 2026 (Jo) liegen alle Kärtchen gleich über dem Strahl, die noch nicht
 * gelegten obenauf mit gelbem Rand, nach dem Prüfen die falschen rot, bis sie neu liegen. Seit dem
 * 26. Dezember 2026 (Jo, wie bei LearningApps): Kärtchen werden auf den Strahl gezogen; beim Ziehen zeigt das Kärtchen
 * die Zahl an der Stelle und ändert sie mit. Abgelegte Kärtchen stehen über ihrer Stelle (bei Gedränge übereinander)
 * und lassen sich weiterschieben oder mit − und + genau einstellen.
 * Mit „Stellen vorgeben“ rasten sie an den Terminen (Punkten) ein. Ohne Ziehen: antippen, dann auf den Strahl tippen;
 * mit der Tastatur Kärtchen wählen, Strahl wählen und Enter, dann die Zahl im Feld ändern.
 */
function Timeline({ t, a, v, seed, change }: P<'timeline'> & { seed: number }) {
  const l = t.line!;
  const items = useMemo(() => U.shuffled(t.lineItems!, seed, false), [t.lineItems, seed]);
  const [picked, setPicked] = useState<string | null>(null);
  // Skala: proportional, gleicher Abstand oder logarithmisch; senkrecht auf Wunsch zusätzlich (Jo, 27. Dezember 2026)
  const values = useMemo(() => t.lineItems!.map((x) => x.value), [t.lineItems]);
  const S = useMemo(() => U.makeScale(l, values), [l, values]);
  // senkrecht: Kärtchen stehen so hoch wie ihr Wert, oder (img…) ihre Bilder wachsen mit dem Wert (Jo, 27. Dezember 2026)
  const imgGrow = l.vertical === 'imgLin' || l.vertical === 'imgLog';
  const Vs = useMemo(() => (l.vertical ? U.makeScale(l, values, l.vertical === 'log' || l.vertical === 'imgLog' ? 'log' : 'linear', 1) : null), [l, values]);
  const Y = imgGrow ? null : Vs;
  const IMG_MIN = 22;
  const IMG_MAX = 150;
  const imgH = (v: number | undefined) => (Vs && v !== undefined ? Math.round(IMG_MIN + Vs.pos(v) * (IMG_MAX - IMG_MIN)) : undefined);
  const curved = (l.scale ?? 'linear') !== 'linear';
  const pct = (x: number) => S.pos(x) * 100;
  const unit = l.kind === 'year' || l.kind === 'date' ? 1 : l.scale === 'log' ? 0 : Math.max(l.tol || 0, l.step / 10);
  const snapTo = (x: number) => (curved ? S.snap(x, unit) : Math.max(l.min, Math.min(l.max, Math.round((x - l.min) / unit) * unit + l.min)));
  /** Pfeile bei gekrümmter Skala: ein Stück auf dem Strahl weiter statt eine Einheit */
  const nudge = curved
    ? (v: number, dir: 1 | -1) => {
        for (let d = 0.01; d < 0.5; d *= 1.6) {
          const nv = snapTo(S.inv(Math.max(0, Math.min(1, S.pos(v) + dir * d))));
          if (dir > 0 ? nv > v : nv < v) return nv;
        }
        return v;
      }
    : undefined;
  // Termine nur aus Kärtchen mit Wert; ein Kärtchen ohne Wert (z. B. frisch angelegt) darf das Einrasten nicht verhindern
  const dots = l.marks ? [...new Set(t.lineItems!.map((x) => x.value).filter((v) => Number.isFinite(v)))].sort((p, q) => p - q) : [];
  const start = snapTo((l.min + l.max) / 2);
  const axisRef = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  const tickList = useMemo(() => U.fitLabels(S.ticks, S.pos, w), [S, w]);
  useEffect(() => {
    const el = axisRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || 600));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [over, setOver] = useState<number | null>(null);
  const [lift, setLift] = useState<number | null>(null);
  // aktueller Stand für Gedrückthalten der Pfeile (sonst zählte jede Wiederholung vom alten Wert aus)
  const cur = useRef(a);
  cur.current = a;
  // nach dem Prüfen falsch gelegte Kärtchen: bleiben rot und obenauf, bis sie neu gelegt sind (Jo, 27. Dezember 2026)
  const [wrong, setWrong] = useState<string[]>([]);
  useEffect(() => {
    if (v) setWrong(Object.keys(v.marks).filter((k) => v.marks[k] === false));
  }, [v]);
  const put = (id: string, value: number | null, prec?: U.DatePrec) => {
    setWrong((w) => (w.includes(id) ? w.filter((k) => k !== id) : w));
    const a = cur.current;
    const at = { ...a.at };
    const pr = { ...(a.prec ?? {}) };
    delete pr[id];
    if (value === null || !Number.isFinite(value)) delete at[id];
    else {
      at[id] = Math.max(l.min, Math.min(l.max, Math.round(value * 1e6) / 1e6));
      if (prec) pr[id] = prec;
    }
    const next = { ...a, at, prec: pr };
    cur.current = next;
    change(next);
  };
  const valueAt = (clientX: number) => {
    const r = axisRef.current!.getBoundingClientRect();
    const x = snapTo(S.inv((clientX - r.left) / r.width));
    if (!dots.length) return x;
    return dots.reduce((best, d) => (Math.abs(d - x) < Math.abs(best - x) ? d : best), dots[0]);
  };
  /** liegt der Finger über dem Strahl (mit etwas Spielraum darüber und darunter)? */
  const overLine = (x: number, y: number) => {
    const r = axisRef.current?.parentElement?.getBoundingClientRect();
    return !!r && x >= r.left - 20 && x <= r.right + 20 && y >= r.top - 10 && y <= r.bottom + 30;
  };
  const { drag, bind, moved } = usePointerDrag({
    onMove: (id, x, y) => {
      const on = overLine(x, y);
      setOver(on ? valueAt(x) : null);
      // Unterkante des gezogenen Kärtchens: dort beginnt die gepunktete Linie zum Strahl
      const el = on ? document.querySelector<HTMLElement>(`[data-tl="${id}"]`) : null;
      setLift(el ? el.getBoundingClientRect().bottom + 15 : null);
    },
    onDrop: (id, target, d) => {
      setOver(null);
      setLift(null);
      setPicked(null);
      if (overLine(d.x, d.y)) put(id, valueAt(d.x));
    },
  });
  const num = (id: string) => items.findIndex((x) => x.id === id) + 1;
  const loggedIn = (id: string) => a.at[id] !== undefined && !a.prec?.[id] && dots.includes(a.at[id]);
  const fmtAt = (id: string) => U.fmtAnswer(a.at[id], l.kind, a.prec?.[id], l.unit);
  const untilOf = (d: number) => t.lineItems!.find((x) => x.value === d && x.until !== undefined)?.until;
  const media = items.some((x) => x.img);
  const narrow = w < 520;
  const cw = narrow ? 112 : 136;
  const laneH = (media ? (imgGrow ? IMG_MAX + 60 : 138) : 74) + 20; // +14: das Zahlfeld ragt halb unter dem Kärtchen hervor
  // abgelegte Kärtchen: nach der Stelle sortiert in Reihen übereinander, damit sich keine verdecken
  const placed = items.filter((x) => a.at[x.id] !== undefined).sort((p, q) => a.at[p.id] - a.at[q.id]);
  const lanes: number[] = [];
  const laneOf: Record<string, number> = {};
  const leftOf: Record<string, number> = {};
  /** Höhe über dem Strahl: Reihe oder bei senkrechter Darstellung der Wert */
  const bottomOf: Record<string, number> = {};
  const VH = 170;
  const boxes: { l: number; b: number }[] = [];
  for (const x of placed) {
    const cx = (pct(a.at[x.id]) / 100) * w;
    const left = Math.max(-16, Math.min(w - cw + 16, cx - cw / 2));
    leftOf[x.id] = left;
    if (Y) {
      let b = 26 + Y.pos(a.at[x.id]) * VH;
      while (boxes.some((o) => o.l < left + cw + 6 && left < o.l + cw + 6 && o.b < b + laneH - 8 && b < o.b + laneH - 8)) b += laneH - 8;
      boxes.push({ l: left, b });
      bottomOf[x.id] = b;
      continue;
    }
    let k = lanes.findIndex((r) => r + 6 <= left);
    if (k < 0) k = lanes.push(-Infinity) - 1;
    lanes[k] = left + cw;
    laneOf[x.id] = k;
    bottomOf[x.id] = k * laneH + 26;
  }
  const vTop = boxes.length ? Math.max(...boxes.map((o) => o.b)) + laneH - 26 : 0;
  // noch nicht angefasste Kärtchen liegen gleich auf der Fläche, gleichmäßig verteilt und über den gelegten (Jo, 27. Dezember 2026)
  const pool = items.filter((x) => a.at[x.id] === undefined);
  // feste Plätze für alle Kärtchen, damit die übrigen nicht springen, wenn eines gelegt wird
  const allRows = Math.max(1, Math.min(3, Math.ceil((items.length * cw * 0.8) / Math.max(w, 1))));
  const perRow = Math.ceil(items.length / allRows);
  const homeOf: Record<string, { left: number; row: number }> = {};
  items.forEach((x, i) => {
    if (a.at[x.id] !== undefined) return;
    const row = Math.floor(i / perRow);
    const k = i % perRow;
    const n = Math.min(perRow, items.length - row * perRow);
    const cx = ((k + 0.5) / n) * w;
    homeOf[x.id] = { left: Math.max(-16, Math.min(w - cw + 16, cx - cw / 2)), row };
  });
  const homeRows = pool.length ? Math.max(...pool.map((x) => homeOf[x.id].row)) + 1 : 0;
  const standH = Math.max(Math.max(lanes.length, homeRows) ? Math.max(lanes.length, homeRows) * laneH + 26 : 18, Y ? Math.max(vTop, VH + laneH) : 0);
  /** Wert unter der Mitte eines liegenden, noch nicht gelegten Kärtchens: dort setzen die Pfeile an */
  const homeValue = (id: string) => {
    const h = homeOf[id];
    if (!h) return start;
    const x = snapTo(S.inv((h.left + cw / 2) / Math.max(w, 1)));
    return dots.length ? dots.reduce((best, d) => (Math.abs(d - x) < Math.abs(best - x) ? d : best), dots[0]) : x;
  };
  const shown = (id: string) => (drag?.id === id && over !== null ? over : a.at[id]);
  const card = (x: U.LineItem, onLine: boolean) => {
    const active = picked === x.id || drag?.id === x.id;
    const live = drag?.id === x.id && over !== null ? over : a.at[x.id];
    const home = onLine ? null : homeOf[x.id];
    const isWrong = onLine && !v && wrong.includes(x.id);
    // wachsende SVG- und durchsichtige Bilder (PNG, WebP) brauchen keinen Rahmen (Jo): gelegt und ohne Markierung nur Bild und Text
    const bare = imgGrow && onLine && /^data:image\/(svg|png|webp|gif)/.test(x.img ?? '') && !isWrong && !(v && v.marks[x.id] !== undefined) && picked !== x.id;
    return (
      <div
        key={x.id}
        data-k={x.id}
        data-tl={x.id}
        className={`${st.tlCard3} ${onLine ? st.tlOnLine : ''} ${active ? st.tlActive : ''} ${loggedIn(x.id) ? st.tlIn : ''} ${picked === x.id ? st.cardPicked : ''} ${markCls(v, x.id)} ${home ? st.tlUntouched : ''} ${bare ? st.tlBare : ''} ${isWrong || (onLine && v?.marks[x.id] === false) ? st.tlWrongTop : ''} ${drag?.id === x.id ? st.tlLift : ''}`}
        style={{ width: cw, ...(onLine ? { left: leftOf[x.id], bottom: bottomOf[x.id] } : home ? { left: home.left, bottom: home.row * laneH + 26 } : {}), ...moved(x.id) }}
        onDragStart={(e) => e.preventDefault()}
        {...bind(x.id)}
      >
        <button type="button" className={st.tlFace} aria-pressed={picked === x.id} onClick={() => setPicked(picked === x.id ? null : x.id)} aria-label={`${x.text || `Kärtchen ${num(x.id)}`}${onLine ? `, liegt bei ${fmtAt(x.id)}` : ''}`}>
          {x.img && (imgGrow && onLine ? (
            <span className={st.tlImgGrow} style={{ height: imgH(live) }}>
              <ZoomImg src={x.img} alt="" className={st.tlImg3} />
            </span>
          ) : (
            <ZoomImg src={x.img} alt="" className={st.tlImg3} />
          ))}
          {x.text && <span className={st.tlText3}>{x.text}</span>}
        </button>
        {x.audio && (
          <span className={st.tlAudio}>
            <AudioChip src={x.audio} />
          </span>
        )}
        {/* Eingabefeld unter dem Objekt; die Pfeile daneben erscheinen, wenn es gewählt ist oder gezogen wird (Jo, 26. Dezember 2026) */}
        <span data-nodrag className={st.tlStep}>
          <YearStep side value={live} prec={a.prec?.[x.id]} kind={l.kind} unit={l.unit} step={unit} stops={dots.length ? dots : undefined} start={home ? homeValue(x.id) : start} nudge={dots.length ? undefined : nudge} min={l.min} max={l.max} label={x.text || `Kärtchen ${num(x.id)}`} onChange={(nv, pr) => put(x.id, nv, pr)} />
        </span>
      </div>
    );
  };
  return (
    <div className={st.timeline}>
      <div className={st.tlScroll}>
        <div
          className={`${st.tlBoard} ${Y ? st.tlBoardV : ''} ${picked ? st.slotReady : ''}`}
          data-drop="line"
          tabIndex={0}
          role="button"
          aria-label={picked ? 'Strahl: gewähltes Kärtchen in die Mitte legen (Enter), dann die Zahl einstellen' : 'Zeitstrahl'}
          onClick={(e) => picked && !(e.target as HTMLElement).closest('[data-k]') && (put(picked, valueAt(e.clientX)), setPicked(null))}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && picked && e.target === e.currentTarget) {
              e.preventDefault();
              put(picked, a.at[picked] ?? (dots.length ? dots[0] : start));
              setPicked(null);
            }
          }}
        >
          <div className={`${st.tlStand} ${Y ? st.tlVertical : ''}`} style={{ height: standH }}>
            {Y &&
              Y.ticks
                .filter((g) => g.label)
                .filter((g, i, all) => i === 0 || Math.abs(Y.pos(g.v) - Y.pos(all[i - 1].v)) * VH >= 13)
                .map((g) => (
                  <span key={'g' + g.v} className={st.tlVGrid} style={{ bottom: 26 + Y.pos(g.v) * VH }}>
                    <span>{g.label}</span>
                  </span>
                ))}
            {placed.map((x) => {
              const cx = (pct(a.at[x.id]) / 100) * w;
              return <span key={'s' + x.id} className={`${st.tlStem} ${loggedIn(x.id) ? st.tlStemIn : ''} ${markCls(v, x.id)}`} style={{ left: cx, height: bottomOf[x.id], display: drag?.id === x.id ? 'none' : undefined }} />;
            })}
            {placed.map((x) => card(x, true))}
            {pool.map((x) => card(x, false))}
          </div>
          <div ref={axisRef} className={st.tlAxisBox}>
            <span className={st.tlAxis3} />
            {tickList.map((x) => (
              <span key={x.v} className={st.tlTick3} style={{ left: `${pct(x.v)}%` }}>
                {x.label && <span className={st.tlTickLabel3}>{x.label}</span>}
              </span>
            ))}
            {dots.map((d) => {
              const u = untilOf(d);
              return u !== undefined && <span key={'r' + d} className={st.tlRange3} style={{ left: `${pct(d)}%`, width: `${pct(Math.min(l.max, u)) - pct(d)}%` }} />;
            })}
            {l.unit && <span className={st.tlUnit3}>{l.unit}</span>}
            {dots.map((d, i) => {
              const taken = items.some((x) => a.at[x.id] === d);
              return (
                <button
                  key={d}
                  type="button"
                  className={`${st.tlTermin3} ${taken ? st.tlTaken : ''}`}
                  style={{ left: `${pct(d)}%` }}
                  data-label={U.fmtRange(d, untilOf(d), l.kind, l.unit)}
                  aria-label={`Termin ${i + 1}: ${U.fmtRange(d, untilOf(d), l.kind, l.unit)}${picked ? ', hier ablegen' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (picked) (put(picked, d), setPicked(null));
                  }}
                />
              );
            })}
            {v && t.lineItems!.filter((x) => v.marks[x.id] === false).map((x) => <span key={x.id} className={st.tlRight3} style={{ left: `${pct(x.value)}%` }} title={`${x.text}: ${U.fmtRange(x.value, x.until, l.kind, l.unit)}`} />)}
            {over !== null && lift === null && <span className={st.tlCross3} style={{ left: `${pct(over)}%` }} />}
            {over !== null && lift !== null && axisRef.current && (
              <span className={st.tlDragLine} style={{ left: `${pct(over)}%`, height: Math.max(0, axisRef.current.getBoundingClientRect().top + 9 - lift) }} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Jahr, Datum oder Wert mit − links und + rechts; Gedrückthalten zählt weiter. Mit stops (vorgegebene Termine)
 * springen − und + von Termin zu Termin. Daten dürfen auch nur Monat und Jahr oder nur das Jahr sein.
 */
function YearStep({ side, value, prec, kind, unit, step, stops, start, nudge, min, max, label, onChange }: { nudge?: (v: number, dir: 1 | -1) => number; side?: boolean; value: number | undefined; prec?: U.DatePrec; kind?: U.LineKind; unit?: string; step: number; stops?: number[]; start: number; min: number; max: number; label: string; onChange: (v: number | null, prec?: U.DatePrec) => void }) {
  const show = (v: number | undefined, p?: U.DatePrec) => (v === undefined ? '' : U.fmtAnswer(v, kind, p));
  const [txt, setTxt] = useState(show(value, prec));
  useEffect(() => setTxt(show(value, prec)), [value, prec, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = useRef(value);
  live.current = value;
  const timer = useRef<{ t?: ReturnType<typeof setTimeout>; i?: ReturnType<typeof setInterval> }>({});
  const halt = () => {
    clearTimeout(timer.current.t);
    clearInterval(timer.current.i);
    timer.current = {};
  };
  useEffect(() => halt, []);
  const bump = (dir: 1 | -1) => {
    // am Strahl liegende, noch nicht gelegte Kärtchen: der erste Klick zählt schon von der Stelle aus, an der es liegt
    const base = live.current ?? (side ? start : undefined);
    let next: number;
    if (stops?.length) {
      // von Termin zu Termin; ohne Wert der erste (−: der letzte)
      if (base === undefined) next = dir > 0 ? stops[0] : stops[stops.length - 1];
      else {
        const cand = dir > 0 ? stops.find((x) => x > base + 1e-9) : [...stops].reverse().find((x) => x < base - 1e-9);
        next = cand ?? base;
      }
    } else if (nudge && base !== undefined) next = nudge(base, dir);
    else next = base === undefined ? start : Math.max(min, Math.min(max, Math.round((base + dir * step) * 1e6) / 1e6));
    live.current = next;
    onChange(next);
  };
  const press = (dir: 1 | -1) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    bump(dir);
    halt();
    timer.current.t = setTimeout(() => (timer.current.i = setInterval(() => bump(dir), stops ? 260 : 70)), 420);
  };
  const what = kind === 'year' ? 'Jahr' : kind === 'date' ? 'Datum' : 'Wert';
  const less = stops ? 'früherer Termin' : `${what} kleiner`;
  const more = stops ? 'späterer Termin' : `${what} größer`;
  return (
    <span className={`${st.yearStep} ${kind === 'date' ? st.yearStepWide : ''} ${side ? st.yearSide : ''}`}>
      <button type="button" onPointerDown={press(-1)} onPointerUp={halt} onPointerLeave={halt} onPointerCancel={halt} onClick={(e) => e.detail === 0 && bump(-1)} aria-label={`${label}: ${less}`} title={less} className={side ? st.sideArrow : undefined}>
        {side ? <Icon name="back" size={16} /> : '−'}
      </button>
      <input
        value={txt}
        style={side && txt.length > 7 ? { width: Math.min(150, txt.length * 7.6 + 18) } : undefined}
        placeholder={kind === 'year' ? 'Jahr?' : kind === 'date' ? 'Datum?' : '?'}
        inputMode={kind === 'date' ? 'text' : 'decimal'}
        aria-label={`${label}: ${what}${unit && kind !== 'date' ? ` in ${unit}` : ''}`}
        onChange={(e) => setTxt(e.target.value)}
        onBlur={() => {
          if (txt.trim() === '') return onChange(null);
          if (kind === 'date') {
            const r = U.parseDate(txt);
            if (r) return onChange(r.v, r.prec);
          } else {
            const n = U.parseValue(txt, kind);
            if (Number.isFinite(n)) return onChange(n);
          }
          setTxt(show(value, prec));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            bump(e.key === 'ArrowUp' ? 1 : -1);
          }
        }}
      />
      <button type="button" onPointerDown={press(1)} onPointerUp={halt} onPointerLeave={halt} onPointerCancel={halt} onClick={(e) => e.detail === 0 && bump(1)} aria-label={`${label}: ${more}`} title={more} className={side ? `${st.sideArrow} ${st.sideRight}` : undefined}>
        {side ? <Icon name="back" size={16} /> : '+'}
      </button>
    </span>
  );
}

/** Begriffe und Töne auf die richtigen Stellen eines Bildes legen */
/**
 * Begriffe aufs Bild ohne Ziehen (Jo, 28. Dezember 2026):
 *  - pins: Marker auf dem Bild, Antippen öffnet eine Auswahl von Begriffen (wie die Ortsmarken bei LearningApps)
 *  - seq: die Begriffe kommen nacheinander (mit Ton), Antippen eines Markers setzt den aktuellen
 *  - seqFree: ebenso, aber ohne Marker: Antippen irgendwo im Bild, gewertet wird die Stelle darunter
 */
function PinsOnImage({ t, a, v, seed, change }: P<'place'> & { seed: number }) {
  const spots = t.spots!;
  const view = t.spotView === 'seqFree' ? 'seq' : t.spotView ?? 'pins';
  const seq = view === 'seq';
  // Auf dem Bild: Marker, Zonen oder nichts (frei antippen, nur bei Begriff für Begriff)
  const show = t.spotView === 'seqFree' ? 'none' : seq ? t.spotShow ?? 'pins' : t.spotShow === 'zones' ? 'zones' : 'pins';
  const free = seq && show === 'none';
  const pinW = t.pinSize === 's' ? 18 : t.pinSize === 'l' ? 34 : 24;
  // Ton beim Zeigen auf einen Begriff
  const voice = useRef<HTMLAudioElement | null>(null);
  const say = (src?: string) => {
    voice.current?.pause();
    if (!src) return;
    voice.current = new Audio(src);
    voice.current.play().catch(() => undefined);
  };
  useEffect(() => () => voice.current?.pause(), []);
  const step = view === 'step';
  const [tall, setTall] = useState(false);
  const [curZ, setCurZ] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [cur, setCur] = useState<string | null>(null);
  const [taps, setTaps] = useState<Record<string, { x: number; y: number }>>({});
  const img = useRef<HTMLDivElement>(null);
  const mk = (id: string) => (!v || v.marks[id] === undefined ? '' : v.marks[id] ? st.mRight : st.mWrong);
  const key = (s: U.Spot) => `${s.label.trim().toLocaleLowerCase('de')}|${s.audio ?? ''}`;
  const order = useMemo(() => U.shuffled(spots, seed, false), [spots, seed]);
  const queue = order.filter((x) => !a.to[x.id]);
  // Marken nacheinander: in Lesefolge (oben links zuerst)
  const zoneOrder = useMemo(() => [...spots].sort((p, q) => p.y + p.h / 2 - (q.y + q.h / 2) || p.x - q.x), [spots]);
  const now = seq ? queue.find((x) => x.id === cur) ?? queue[0] ?? null : null;
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => !(e.target as HTMLElement).closest?.('[data-pin]') && setOpen(null);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    document.addEventListener('pointerdown', off);
    document.addEventListener('keydown', esc);
    return () => (document.removeEventListener('pointerdown', off), document.removeEventListener('keydown', esc));
  }, [open]);
  // neuer Begriff: Ton einmal abspielen (nach dem ersten Antippen erlauben Browser das)
  const nowId = now?.id;
  const nowAudio = now?.audio;
  useEffect(() => {
    if (!seq || !nowAudio || v) return;
    const au = new Audio(nowAudio);
    au.play().catch(() => undefined);
    return () => au.pause();
  }, [seq, nowId, nowAudio, v]);
  const cardAt = (zid: string) => {
    const cid = Object.keys(a.to).find((k) => a.to[k] === zid);
    return cid ? spots.find((x) => x.id === cid) ?? null : null;
  };
  const zFree = zoneOrder.filter((z) => !cardAt(z.id));
  const zNow = step && !v ? zoneOrder.find((z) => z.id === curZ) ?? zFree[0] ?? null : null;
  /** Kärtchen cid an Ziel (Stelle oder freier Punkt) legen; was dort lag, kommt zurück */
  const putCard = (cid: string, target: string) => {
    const to = { ...a.to };
    if (!target.startsWith('x:')) for (const k of Object.keys(to)) if (to[k] === target) delete to[k];
    to[cid] = target;
    change({ ...a, to });
    setCur(null);
  };
  // Auswahl am Marker: ein Kärtchen mit diesem Begriff, zuerst ein freies
  const choose = (zid: string, opt: U.Spot | null) => {
    const to = { ...a.to };
    for (const k of Object.keys(to)) if (to[k] === zid) delete to[k];
    if (opt) {
      const same = spots.filter((x) => key(x) === key(opt));
      const c = same.find((x) => !to[x.id]) ?? same[0];
      to[c.id] = zid;
    }
    change({ ...a, to });
    setOpen(null);
    setCurZ(null);
  };
  const back = (cid: string) => {
    const to = { ...a.to };
    delete to[cid];
    change({ ...a, to });
    setCur(cid);
  };
  const skip = () => {
    if (!now || queue.length < 2) return;
    const i = queue.findIndex((x) => x.id === now.id);
    setCur(queue[(i + 1) % queue.length].id);
  };
  const tapFree = (e: React.MouseEvent) => {
    if (!now || v) return;
    const r = img.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 100;
    const y = ((e.clientY - r.top) / r.height) * 100;
    // getroffen: Stelle unter dem Finger, sonst die nächste in der Nähe (kleine Stellen, etwa aus LearningApps-Punkten)
    const r2 = img.current!.clientHeight / img.current!.clientWidth;
    const gap = (z: U.Spot) => Math.hypot(Math.max(z.x - x, 0, x - z.x - z.w), Math.max(z.y - y, 0, y - z.y - z.h) * r2);
    const hits = spots.filter((z) => gap(z) <= 4).sort((p, q) => gap(p) - gap(q) || p.w * p.h - q.w * q.h);
    // freie Stelle: frei = nicht schon belegt; sonst die kleinste darunter
    const z = hits.find((h) => !cardAt(h.id)) ?? hits[0];
    setTaps((m) => ({ ...m, [now.id]: { x, y } }));
    putCard(now.id, z ? z.id : `x:${x.toFixed(1)},${y.toFixed(1)}`);
  };
  const tag = (c: U.Spot, extra = '') => (
    <span className={`${st.pinTag} ${extra} ${mk(c.id)}`}>
      {seq && !v ? (
        <button type="button" className={st.pinBack} onClick={(e) => (e.stopPropagation(), back(c.id))} title="Zurücknehmen">
          <ItemView x={{ text: c.label, audio: c.audio }} />
        </button>
      ) : (
        <ItemView x={{ text: c.label, audio: c.audio }} />
      )}
    </span>
  );
  return (
    <div className={`${st.hotspot} ${tall ? st.hotTall : ''}`}>
      {step && zNow && (
        <div className={st.stepPanel}>
          <span className="muted">Welcher Begriff gehört zur markierten Stelle?</span>
          <div className={st.stepOpts} role="group" aria-label="Begriffe">
            {U.pinOptions(spots, zNow, t.pinChoices ?? 6, seed).map((o) => (
              <button key={o.id} type="button" className={st.card} onClick={() => choose(zNow.id, o)} onPointerEnter={() => say(o.audio)} onFocus={() => say(o.audio)}>
                <ItemView x={{ text: o.label, audio: o.audio }} />
              </button>
            ))}
          </div>
          <span className="muted">noch {zFree.length}</span>
          {zFree.length > 1 && (
            <button type="button" className={st.slotBtn} onClick={() => setCurZ(zFree[(zFree.findIndex((z) => z.id === zNow.id) + 1) % zFree.length].id)}>
              Später
            </button>
          )}
        </div>
      )}
      {step && !zNow && !v && <span className="muted">Alle Stellen sind benannt. Antippen eines Begriffs fragt die Stelle noch einmal.</span>}
      {seq && !v && (
        <div className={st.seqBar} aria-live="polite">
          {now ? (
            <>
              <span className="muted">{show === 'pins' ? 'Tippe auf die passende Marke:' : show === 'zones' ? 'Tippe auf das passende Feld:' : 'Tippe auf die passende Stelle im Bild:'}</span>
              <span className={`${st.card} ${st.seqCard}`}>
                <ItemView x={{ text: now.label, audio: now.audio }} />
              </span>
              <span className="muted">
                noch {queue.length}
              </span>
              {queue.length > 1 && (
                <button type="button" className={st.slotBtn} onClick={skip}>
                  Später
                </button>
              )}
            </>
          ) : (
            <span className="muted">Alle Begriffe liegen. Antippen eines Begriffs nimmt ihn zurück.</span>
          )}
        </div>
      )}
      <div className={st.pinsWrap} style={{ ['--pin-w' as string]: `${pinW}px`, ...(t.pinColor ? { ['--pin-c' as string]: t.pinColor } : {}) }}>
        <div ref={img} className={`${st.hotImg} ${free && now && !v ? st.seqFree : ''}`} style={free ? undefined : { cursor: 'default' }} onClick={free ? tapFree : undefined}>
          <img src={t.image} alt="" draggable={false} onLoad={(e) => setTall(e.currentTarget.naturalHeight > e.currentTarget.naturalWidth * 1.1)} />
        </div>
        {free &&
          spots.map((c) => {
            const to = a.to[c.id];
            if (!to) return null;
            const z = spots.find((x) => x.id === to);
            const m = /^x:([\d.]+),([\d.]+)$/.exec(to);
            const pt = taps[c.id] ?? (z ? { x: z.x + z.w / 2, y: z.y + z.h / 2 } : m ? { x: +m[1], y: +m[2] } : null);
            if (!pt) return null;
            return (
              <div key={c.id} className={st.pinAt} style={{ left: `${pt.x}%`, top: `${pt.y}%` }}>
                <span className={`${st.dot} ${mk(c.id)}`} />
                {tag(c, st.pinTagDot)}
              </div>
            );
          })}
        {!free &&
          spots.map((z, i) => {
            const c = cardAt(z.id);
            const cx = z.x + z.w / 2;
            const cy = z.y + z.h / 2;
            const isOpen = open === z.id;
            const ready = seq && !!now && !v;
            if (step && !c && zNow?.id !== z.id) return null;
            return (
              <Fragment key={z.id}>
              {show === 'zones' && (
                <button
                  type="button"
                  data-pin
                  className={`${st.zoneBox} ${c ? mk(c.id) : ''} ${ready || zNow?.id === z.id ? st.zoneBoxReady : ''}`}
                  style={{ left: `${z.x}%`, top: `${z.y}%`, width: `${z.w}%`, height: `${z.h}%` }}
                  aria-expanded={seq || step ? undefined : isOpen}
                  aria-label={`Feld ${i + 1}${c ? `: ${c.label || 'Ton'}` : ''}`}
                  disabled={seq && !ready}
                  onClick={() => (step ? !v && setCurZ(z.id) : seq ? now && putCard(now.id, z.id) : setOpen(isOpen ? null : z.id))}
                />
              )}
              <div className={`${st.pinAt} ${isOpen ? st.pinOpen : ''} ${show === 'zones' ? st.pinAtZone : ''}`} style={{ left: `${cx}%`, top: `${cy}%` }} data-pin>
                {show === 'pins' && <button
                  type="button"
                  className={`${st.marker} ${c ? st.markerSet : ''} ${c ? mk(c.id) : ''} ${ready || zNow?.id === z.id ? st.markerReady : ''} ${zNow?.id === z.id ? st.markerNow : ''}`}
                  aria-expanded={seq || step ? undefined : isOpen}
                  aria-label={`Marke ${i + 1}${c ? `: ${c.label || 'Ton'}` : ''}`}
                  disabled={seq && !ready}
                  onClick={() => (step ? !v && setCurZ(z.id) : seq ? now && putCard(now.id, z.id) : setOpen(isOpen ? null : z.id))}
                >
                  <svg viewBox="0 0 24 32" aria-hidden="true">
                    <path d="M12 1C6 1 1.5 5.4 1.5 11.2 1.5 19 12 31 12 31s10.5-12 10.5-19.8C22.5 5.4 18 1 12 1z" />
                    <circle cx="12" cy="11" r="4" />
                  </svg>
                </button>}
                {c && !isOpen && (step && !v ? <span onClick={() => setCurZ(z.id)}>{tag(c, st.pinTagTap)}</span> : tag(c))}
                {isOpen && (
                  <div className={`${st.pinMenu} ${cy > 55 ? st.pinMenuUp : ''} ${cx > 70 ? st.pinMenuLeft : cx < 30 ? st.pinMenuRight : ''}`} role="menu">
                    {U.pinOptions(spots, z, t.pinChoices ?? 6, seed).map((o) => (
                      <div key={o.id} onPointerEnter={() => say(o.audio)} onFocus={() => say(o.audio)} role="menuitemradio" aria-checked={!!c && key(c) === key(o)} tabIndex={0} className={`${st.pinOpt} ${c && key(c) === key(o) ? st.pinOptOn : ''}`} onClick={() => choose(z.id, o)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), choose(z.id, o))}>
                        <ItemView x={{ text: o.label, audio: o.audio }} />
                      </div>
                    ))}
                    {c && (
                      <div role="menuitem" tabIndex={0} className={`${st.pinOpt} ${st.pinClear}`} onClick={() => choose(z.id, null)} onKeyDown={(e) => e.key === 'Enter' && choose(z.id, null)}>
                        leeren
                      </div>
                    )}
                  </div>
                )}
              </div>
              </Fragment>
            );
          })}
      </div>
    </div>
  );
}

function PlaceOnImage({ t, a, v, seed, change }: P<'place'> & { seed: number }) {
  const { picked, setPicked, drag, drop } = usePick();
  const spots = t.spots!;
  const cards = useMemo(() => U.shuffled(spots, seed, false), [spots, seed]);
  const put = (id: string, zone: string | null) => {
    const to = { ...a.to };
    if (zone) for (const k of Object.keys(to)) if (to[k] === zone) delete to[k];
    if (zone) to[id] = zone;
    else delete to[id];
    change({ ...a, to });
    setPicked(null);
  };
  const free = cards.filter((x) => !a.to[x.id]);
  const asItem = (s: U.Spot) => ({ text: s.label, audio: s.audio });
  const [tall, setTall] = useState(false);
  return (
    <div className={`${st.hotspot} ${tall ? st.hotTall : ''}`}>
      <Pool label="Begriffe und Töne" drop={drop((id) => put(id, null))}>
        {free.map((x) => (
          <Card key={x.id} x={asItem(x)} id={x.id} picked={picked} setPicked={setPicked} drag={drag} />
        ))}
        {picked && a.to[picked] && (
          <button type="button" className={st.slotBtn} onClick={() => put(picked, null)}>
            Zurücklegen
          </button>
        )}
        {!free.length && !picked && <span className="muted">Alle Kärtchen liegen.</span>}
      </Pool>
      <div className={st.hotImg} style={{ cursor: 'default' }}>
        <img src={t.image} alt="" draggable={false} onLoad={(e) => setTall(e.currentTarget.naturalHeight > e.currentTarget.naturalWidth * 1.1)} />
        {spots.map((z, i) => {
          const cid = Object.keys(a.to).find((k) => a.to[k] === z.id);
          const c = cid ? spots.find((x) => x.id === cid) : null;
          return (
            <div key={z.id} className={`${st.zone} ${picked ? st.zoneReady : ''}`} style={{ left: `${z.x}%`, top: `${z.y}%`, width: `${z.w}%`, height: `${z.h}%` }} {...drop((id) => put(id, z.id))} onClick={() => picked && put(picked, z.id)}>
              {c ? (
                <span onClick={(e) => e.stopPropagation()}>
                  <Card x={asItem(c)} id={c.id} picked={picked} setPicked={setPicked} drag={drag} cls={`${st.zoneCard} ${markCls(v, c.id)}`} />
                </span>
              ) : (
                <button type="button" className={st.zoneBtn} disabled={!picked} onClick={(e) => (e.stopPropagation(), picked && put(picked, z.id))} aria-label={`Stelle ${i + 1}`}>
                  {picked ? '+' : ''}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
