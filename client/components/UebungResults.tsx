'use client';
/**
 * Ergebnisse einer Übung für Lehrkräfte (Wunsch Jo, 8. Dezember 2026): Lernende mal Aufgaben, je Feld der beste
 * Versuch (Farbe), Zahl der Versuche und ob die Lösung angesehen wurde. Filter nach Gruppe, CSV, Punkte an Moodle.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { API_URL, ApiError, BASE_PATH, del, get, post } from '@/lib/api';
import * as U from '@/lib/uebung';
import { Icon } from './Icon';
import st from './uebungresults.module.css';

interface Stand {
  tries: number;
  best: number | null;
  last: { points: number; ok: boolean; at: number; helped: boolean } | null;
  helped: boolean;
}
interface Person {
  userId: number;
  name: string;
  groupId: number | null;
  tasks: Record<string, Stand>;
  points: number;
  lastAt: number | null;
  moodle: { score: number | null; error: string | null; at: number } | null;
}
interface Table {
  tasks: { id: string; n: number; type: U.TaskType; prompt: string }[];
  people: Person[];
  max: number;
  groups: { id: number; title: string }[];
  moodle: { on: boolean; available: boolean; column: boolean };
}

const fmt = (x: number) => String(Math.round(x * 100) / 100).replace('.', ',');
const when = (ms: number) => new Date(ms).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

export function UebungResults({ projectId, materialId, moodleOn, inMoodle }: { projectId: number; materialId: number; moodleOn: boolean; inMoodle: boolean }) {
  const [t, setT] = useState<Table | null>(null);
  const [error, setError] = useState('');
  const [group, setGroup] = useState<string>('alle');
  const [sort, setSort] = useState<'name' | 'points' | 'last'>('name');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const base = `/api/projects/${projectId}/materials/${materialId}`;

  const load = useCallback(() => {
    get<Table>(`${base}/ergebnisse`).then(
      (r) => (setT(r), setError('')),
      (e) => setError(e instanceof ApiError ? e.message : String(e)),
    );
  }, [base]);
  useEffect(() => {
    load();
    // Stand alle 20 Sekunden auffrischen, solange die Ansicht offen ist
    const iv = setInterval(load, 20_000);
    return () => clearInterval(iv);
  }, [load]);

  const people = useMemo(() => {
    if (!t) return [];
    const list = t.people.filter((p) => group === 'alle' || (group === 'ohne' ? p.groupId === null : String(p.groupId) === group));
    const by = { name: (a: Person, b: Person) => a.name.localeCompare(b.name, 'de'), points: (a: Person, b: Person) => b.points - a.points || a.name.localeCompare(b.name, 'de'), last: (a: Person, b: Person) => (b.lastAt ?? 0) - (a.lastAt ?? 0) };
    return [...list].sort(by[sort]);
  }, [t, group, sort]);

  async function toMoodle(force: boolean) {
    setBusy(true);
    setNote('');
    try {
      const r = await post<{ sent: number; skipped: number; failed: number; error?: string }>(`${base}/ergebnisse/moodle`, { force });
      setNote(r.error ? r.error : `${r.sent} an Moodle gesendet${r.failed ? `, ${r.failed} mit Fehler (siehe Spalte Moodle)` : ''}${r.skipped ? `, ${r.skipped} unverändert oder ohne Versuch` : ''}.`);
      load();
    } catch (e) {
      setNote(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function reset(p: Person) {
    if (!confirm(`Alle Versuche von ${p.name} in dieser Übung löschen? Das lässt sich nicht rückgängig machen.`)) return;
    await del(`${base}/ergebnisse/${p.userId}`).catch((e) => setError(String(e.message ?? e)));
    load();
  }

  if (error) return <div className="error">{error}</div>;
  if (!t) return <p className="muted">Lädt …</p>;
  const worked = people.filter((p) => p.lastAt !== null);
  const avg = worked.length ? worked.reduce((s, p) => s + p.points, 0) / worked.length : 0;
  // je Aufgabe: Anteil der Punkte unter denen, die sie versucht haben (zeigt schwierige Aufgaben)
  const taskAvg = t.tasks.map((x) => {
    const tried = people.filter((p) => p.tasks[x.id]?.tries);
    return tried.length ? tried.reduce((s, p) => s + (p.tasks[x.id].best ?? 0), 0) / tried.length : null;
  });
  return (
    <div className={st.wrap}>
      <div className={st.bar}>
        <label>
          Gruppe{' '}
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="alle">alle</option>
            {t.groups.map((g) => (
              <option key={g.id} value={String(g.id)}>
                {g.title}
              </option>
            ))}
            <option value="ohne">ohne Gruppe</option>
          </select>
        </label>
        <label>
          Sortieren{' '}
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
            <option value="name">nach Name</option>
            <option value="points">nach Punkten</option>
            <option value="last">zuletzt geübt</option>
          </select>
        </label>
        <span className="muted">
          {worked.length} von {people.length} haben geübt{worked.length ? `, im Schnitt ${fmt(avg)} von ${t.max} Punkten` : ''}
        </span>
        <span className="grow" />
        <button className="btn" onClick={load} title="Neu laden">
          <Icon name="repeat" size={15} /> Auffrischen
        </button>
        <a className="btn" href={`${API_URL}${BASE_PATH}${base}/ergebnisse.csv`} download>
          <Icon name="download" size={15} /> CSV
        </a>
        {moodleOn && (
          <>
            <button className="btn primary" onClick={() => void toMoodle(false)} disabled={busy || !t.moodle.available} title={t.moodle.available ? 'Geänderte Punkte an Moodle senden' : 'Das Projekt ist mit keiner Moodle-Aktivität mit Notendienst verbunden'}>
              An Moodle senden
            </button>
            {t.moodle.column && (
              <button className="btn" onClick={() => void toMoodle(true)} disabled={busy} title="Alle Punkte erneut senden, z. B. nach Änderungen in Moodle">
                Alle erneut senden
              </button>
            )}
          </>
        )}
      </div>
      {note && <div className={st.note}>{note}</div>}
      {moodleOn && !t.moodle.available && (
        <div className={st.note}>
          {inMoodle ? 'Moodle hat beim Start keinen Notendienst angeboten. In Moodle beim Tool „IMS LTI Assignment and Grade Services“ einschalten und Collegare einmal als Lehrkraft aus der Aktivität starten.' : 'Dieses Projekt kommt nicht aus Moodle. Punkte an Moodle gibt es nur, wenn das Projekt aus einer Moodle-Aktivität gestartet wurde.'}
        </div>
      )}
      {!t.tasks.length ? (
        <p className="muted">Die Übung hat noch keine fertige Aufgabe.</p>
      ) : (
        <div className={st.scroll}>
          <table className={st.table}>
            <thead>
              <tr>
                <th className={st.nameCol}>Name</th>
                <th>Punkte</th>
                {t.tasks.map((x, i) => (
                  <th key={x.id} title={`${U.TASK_LABEL[x.type]}: ${x.prompt}`} className={st.taskCol}>
                    A{x.n}
                    {taskAvg[i] !== null && <span className={st.avg}>{Math.round(taskAvg[i]! * 100)} %</span>}
                  </th>
                ))}
                <th>Zuletzt</th>
                {moodleOn && <th>Moodle</th>}
                <th aria-label="Zurücksetzen" />
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.userId}>
                  <th className={st.nameCol} scope="row">
                    {p.name}
                    {p.groupId !== null && <span className={st.group}>{t.groups.find((g) => g.id === p.groupId)?.title}</span>}
                  </th>
                  <td className={st.points}>{p.lastAt === null ? '' : `${fmt(p.points)} / ${t.max}`}</td>
                  {t.tasks.map((x) => {
                    const c = p.tasks[x.id];
                    if (!c?.tries && !c?.helped) return <td key={x.id} className={st.cell} />;
                    const b = c.best;
                    const cls = b === null ? st.none : b >= 1 ? st.full : b > 0 ? st.part : st.zero;
                    const label = `${b === null ? 'ohne eigenen Versuch' : `beste ${fmt(b)}`}, ${c.tries} Versuch${c.tries === 1 ? '' : 'e'}${c.helped ? ', Lösung angesehen' : ''}${c.last ? `, zuletzt ${when(c.last.at)}` : ''}`;
                    return (
                      <td key={x.id} className={`${st.cell} ${cls}`} title={label} aria-label={label}>
                        {b === null ? '–' : b >= 1 ? '✓' : fmt(b)}
                        {c.tries > 1 && <sub>{c.tries}</sub>}
                        {c.helped && <span className={st.helped}>L</span>}
                      </td>
                    );
                  })}
                  <td className={st.when}>{p.lastAt ? when(p.lastAt) : ''}</td>
                  {moodleOn && <td className={`${st.when} ${p.moodle?.error ? st.err : ''}`}>{p.moodle ? (p.moodle.error ? p.moodle.error : `${fmt(p.moodle.score ?? 0)} gesendet`) : ''}</td>}
                  <td>
                    {p.lastAt !== null && (
                      <button className={st.reset} onClick={() => void reset(p)} title={`Versuche von ${p.name} löschen`} aria-label={`Versuche von ${p.name} löschen`}>
                        <Icon name="trash" size={14} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className={st.legend}>
        <span className={`${st.key} ${st.full}`}>✓</span> ganz richtig <span className={`${st.key} ${st.part}`}>0,5</span> teilweise <span className={`${st.key} ${st.zero}`}>0</span> falsch <span className={st.keyL}>L</span> Lösung angesehen (danach zählt kein Versuch) · kleine Zahl = Versuche · Prozent im Kopf = Schnitt derer, die die Aufgabe versucht haben
      </p>
    </div>
  );
}
