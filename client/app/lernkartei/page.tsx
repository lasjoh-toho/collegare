'use client';
/**
 * Meine Lernkartei (Wunsch Jo, 25. Dezember 2026): Lernende sammeln in Übungen einzelne Aufgaben und üben sie hier
 * nach Leitner mit fünf Fächern. Richtig wandert eine Karte ein Fach weiter (wieder dran nach 1, 2, 4, 8 Tagen),
 * falsch zurück ins erste Fach; nach dem fünften gilt sie als gelernt. Geübt wird im selben Stapel wie in den Übungen.
 * Beim Start aus Moodle (Sitzung für ein Projekt) zeigt der Server nur die Karten dieses Projekts.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '@/components/Icon';
import { PortalHead, PortalShell } from '@/components/PortalShell';
import { AutoPlay, StackPlay, whenText } from '@/components/UebungPlayer';
import { ApiError, del, get, href, patch, post } from '@/lib/api';
import * as U from '@/lib/uebung';
import { useMe, useQuery } from '@/lib/useMe';
import st from '@/components/uebung.module.css';
import k from './lernkartei.module.css';

interface Card {
  id: number;
  projectId: number;
  materialId: number;
  taskId: string;
  task: U.Task;
  title: string;
  projectTitle: string;
  box: number;
  due: number;
  addedAt: number;
}

const LEARNED = U.KARTEI_BOXES + 1;
const boxName = (b: number) => (b >= LEARNED ? 'Gelernt' : `Fach ${b}`);
const boxHint = (b: number) => (b >= LEARNED ? 'sitzt' : b === 1 ? 'gleich wieder dran' : U.KARTEI_DAYS[b - 1] === 1 ? 'nach 1 Tag dran' : `nach ${U.KARTEI_DAYS[b - 1]} Tagen dran`);
/** Karte als Aufgabe mit eigener id (dieselbe Aufgabe kann aus kopierten Übungen zweimal kommen) */
const asTask = (c: Card): U.Task => ({ ...c.task, id: `k${c.id}` });
const plain = (s: string) => s.replace(/\*\*?([^*]+)\*\*?/g, '$1').replace(/\s+/g, ' ').trim();
/** Zeile in der Liste: Aufgabenstellung, beim Lückentext dazu der Text mit Lücken */
const line = (t: U.Task) => [plain(t.prompt), t.type === 'cloze' && t.text ? plain(t.text.replace(/\[[^\]]*\]/g, '___')) : ''].filter(Boolean).join(' ') || U.TASK_LABEL[t.type];

export default function Lernkartei() {
  const [me] = useMe();
  const back = useQuery('id');
  const [cards, setCards] = useState<Card[] | null>(null);
  const [error, setError] = useState('');
  const [box, setBox] = useState<number | null>(null);
  const [source, setSource] = useState<number | 'all'>('all');
  // laufende Übungsrunde: Karten-ids in der Reihenfolge des Stapels
  const [session, setSession] = useState<{ ids: number[]; round: number; watch?: boolean } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : String(e));

  const load = useCallback(() => {
    get<{ cards: Card[] }>('/api/lernkartei').then((r) => (setCards(r.cards), setNow(Date.now())), fail);
  }, []);
  useEffect(() => {
    if (me === null) location.replace(href('/'));
    if (me) load();
  }, [me, load]);

  const sources = useMemo(() => {
    const m = new Map<number, { title: string; project: string; n: number }>();
    for (const c of cards ?? []) {
      const x = m.get(c.materialId);
      if (x) x.n++;
      else m.set(c.materialId, { title: c.title, project: c.projectTitle, n: 1 });
    }
    return [...m.entries()];
  }, [cards]);
  const mine = (cards ?? []).filter((c) => source === 'all' || c.materialId === source);
  const due = mine.filter((c) => c.box < LEARNED && c.due <= now);
  const upcoming = mine.filter((c) => c.box < LEARNED && c.due > now).map((c) => c.due);
  const next = upcoming.length ? Math.min(...upcoming) : null;
  const inBox = (b: number) => mine.filter((c) => (b >= LEARNED ? c.box >= LEARNED : c.box === b));

  /** watch = nur abspielen (Aufgabe, Pause, Lösung): ändert keine Fächer */
  function practise(list: Card[], watch = false) {
    // niedrigste Fächer zuerst, innerhalb gemischt
    const order = U.shuffled(list, Date.now() % 100000, false).sort((a, b) => a.box - b.box);
    setSession({ ids: order.map((c) => c.id), round: (session?.round ?? 0) + 1, watch });
  }
  function answer(c: Card, body: { answer?: U.Answer; helped?: boolean }) {
    post<{ box: number; due: number }>(`/api/lernkartei/${c.id}/antwort`, body).then(
      (r) => setCards((l) => (l ?? []).map((x) => (x.id === c.id ? { ...x, box: r.box, due: r.due } : x))),
      fail,
    );
  }
  async function remove(c: Card) {
    await del(`/api/lernkartei/${c.id}`).then(() => setCards((l) => (l ?? []).filter((x) => x.id !== c.id)), fail);
  }
  async function move(c: Card, b: number) {
    await patch(`/api/lernkartei/${c.id}`, { box: b }).then(() => setCards((l) => (l ?? []).map((x) => (x.id === c.id ? { ...x, box: b, due: Date.now() } : x))), fail);
  }

  if (!me) return null;
  const byKey = new Map((cards ?? []).map((c) => [`k${c.id}`, c]));
  const backLink = back ? (
    <a className="btn" href={href(`/projekt/material/?id=${encodeURIComponent(back)}`)}>
      ← Material
    </a>
  ) : null;

  if (session && cards) {
    const list = session.ids.map((id) => cards.find((c) => c.id === id)).filter((c): c is Card => !!c);
    const tasks = list.map(asTask);
    return (
      <PortalShell me={me} active="kartei">
        <PortalHead icon="repeat" title="Meine Lernkartei" sub="Richtig auf Anhieb: ein Fach weiter. Sonst zurück in Fach 1, und die Karte kommt in dieser Runde noch einmal.">
          <button className="btn" onClick={() => (setSession(null), setNow(Date.now()))}>
            Fertig
          </button>
        </PortalHead>
        {session.watch ? (
          <div className={`${st.player} ${k.practice}`}>
            <AutoPlay
              key={session.round}
              tasks={tasks}
              caption={(t) => {
                const c = byKey.get(t.id);
                return c ? `${c.title} · ${boxName(c.box)}` : '';
              }}
              onClose={() => (setSession(null), setNow(Date.now()))}
              closeLabel="Zur Lernkartei"
            />
          </div>
        ) : (
        <div className={`${st.player} ${st.stackMode} ${k.practice}`}>
          <StackPlay
            key={session.round}
            tasks={tasks}
            round={session.round}
            allowSolution
            mode="end"
            doneText="Alle Karten dieser Runde geschafft!"
            restartLabel="Zur Lernkartei"
            caption={(t) => {
              const c = byKey.get(t.id);
              return c ? `${c.title} · ${boxName(c.box)}` : '';
            }}
            onResult={(t, _v, a, first) => {
              const c = byKey.get(t.id);
              if (c && first) answer(c, { answer: a });
            }}
            onSolution={() => {}}
            onRestart={() => (setSession(null), setNow(Date.now()))}
          />
        </div>
        )}
      </PortalShell>
    );
  }

  return (
    <PortalShell me={me} active="kartei">
      <PortalHead icon="repeat" title="Meine Lernkartei" sub="Aufgaben, die du in Übungen gesammelt hast. Was sitzt, wandert Fach für Fach nach hinten und kommt seltener.">
        {backLink}
        <button className="btn primary" disabled={!due.length} onClick={() => practise(due)}>
          <Icon name={due.length ? 'play' : 'clock'} size={15} /> {due.length ? `Jetzt üben (${due.length} dran)` : next ? `Nächste Karte ${whenText(next, now)}` : 'Gerade nichts dran'}
        </button>
      </PortalHead>
      {error && <div className="error">{error}</div>}
      {cards && !cards.length && (
        <div className={k.empty}>
          <p>Deine Lernkartei ist noch leer.</p>
          <p className="muted">In einer Übung legst du mit dem Knopf „Lernkartei“ unten an einer Aufgabe eine Karte hinein. Hier übst du sie dann, bis sie sitzt.</p>
        </div>
      )}
      {cards && cards.length > 0 && (
        <div className={k.wrap}>
          {sources.length > 1 && (
            <label className={k.source}>
              Aus der Übung
              <select value={source} onChange={(e) => setSource(e.target.value === 'all' ? 'all' : Number(e.target.value))}>
                <option value="all">alle ({cards.length})</option>
                {sources.map(([id, x]) => (
                  <option key={id} value={id}>
                    {x.title}
                    {x.project ? ` (${x.project})` : ''} · {x.n}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className={k.boxes} role="tablist" aria-label="Fächer">
            {Array.from({ length: LEARNED }, (_, i) => i + 1).map((b) => {
              const list = inBox(b);
              const d = b < LEARNED ? list.filter((c) => c.due <= now).length : 0;
              return (
                <button key={b} role="tab" aria-selected={box === b} className={`${k.box} ${box === b ? k.boxOn : ''} ${b >= LEARNED ? k.boxDone : ''}`} onClick={() => setBox(box === b ? null : b)}>
                  <span className={k.pile} data-n={Math.min(4, list.length)} aria-hidden>
                    {[0, 1, 2, 3].map((i) => (
                      <i key={i} />
                    ))}
                  </span>
                  <strong>{boxName(b)}</strong>
                  <span className={k.count}>
                    {list.length} {list.length === 1 ? 'Karte' : 'Karten'}
                  </span>
                  <small>{d ? `${d} dran` : boxHint(b)}</small>
                </button>
              );
            })}
          </div>
          {box !== null && (
            <section className={k.list} aria-label={boxName(box)}>
              <div className={k.listHead}>
                <h2>{boxName(box)}</h2>
                <span className="grow" />
                {inBox(box).length > 0 && (
                  <>
                  <button className="btn" onClick={() => practise(inBox(box), true)} title="Karten von selbst ablaufen lassen: Aufgabe, Pause, Lösung. Nur zum Ansehen, die Fächer bleiben, wie sie sind.">
                    <Icon name="play" size={14} /> Abspielen
                  </button>
                  <button className="btn" onClick={() => practise(inBox(box))}>
                    <Icon name="play" size={14} /> Dieses Fach üben
                  </button>
                  </>
                )}
              </div>
              {!inBox(box).length && <p className="muted">Keine Karte in diesem Fach.</p>}
              {inBox(box).map((c) => (
                <div key={c.id} className={k.row} data-type={c.task.type}>
                  <Icon name={c.task.type} size={16} />
                  <div className="grow">
                    <div className={k.prompt}>{line(c.task)}</div>
                    <small className="muted">
                      {c.title}
                      {c.projectTitle ? ` · ${c.projectTitle}` : ''} · {c.box >= LEARNED ? 'gelernt' : c.due <= now ? 'jetzt dran' : `wieder dran ${whenText(c.due, now)}`}
                    </small>
                  </div>
                  {c.box > 1 && (
                    <button className="btn" onClick={() => move(c, 1)} title="Zurück in Fach 1, die Karte ist gleich wieder dran">
                      In Fach 1
                    </button>
                  )}
                  <button className="btn icon" onClick={() => remove(c)} title="Aus der Lernkartei nehmen" aria-label="Aus der Lernkartei nehmen">
                    <Icon name="trash" size={15} />
                  </button>
                </div>
              ))}
            </section>
          )}
        </div>
      )}
    </PortalShell>
  );
}
