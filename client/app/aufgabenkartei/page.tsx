'use client';
/**
 * Aufgabenkartei der Lehrkräfte (Wunsch Jo, 26. Dezember 2026): alle Aufgaben aus den eigenen Übungen als einzelne
 * Bausteine, dazu die von anderen Lehrkräften frei gegebenen. Suchen, ansehen, ausprobieren, Schlagworte, Fach, Jahrgang
 * und Freigabe je Baustein ändern, und aus einer Auswahl eine neue Übungsreihe anlegen. Einsetzen in eine bestehende Übung
 * geht im Übungseditor unter „Einfügen“ → „Aus der Kartei“.
 */
import { useEffect, useMemo, useState } from 'react';
import { applyFilter, BausteinList, emptyFilter, FilterBar, fetchTasks, loadBausteine, Preview, saveMeta, type Baustein, type Filter } from '@/components/Aufgabenkartei';
import { Icon } from '@/components/Icon';
import { PortalHead, PortalShell } from '@/components/PortalShell';
import { ApiError, del, get, href, post } from '@/lib/api';
import * as U from '@/lib/uebung';
import { useMe } from '@/lib/useMe';
import k from '@/components/aufgabenkartei.module.css';

export default function Aufgabenkartei() {
  const [me] = useMe();
  const [list, setList] = useState<Baustein[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [f, setF] = useState<Filter>(emptyFilter);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [current, setCurrent] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : String(e));

  useEffect(() => {
    if (me === null) location.replace(href('/'));
    if (!me) return;
    loadBausteine().then((r) => {
      setList(r.bausteine);
      if (r.collected?.added) setNotice(`${r.collected.added} ${r.collected.added === 1 ? 'Aufgabe' : 'Aufgaben'} aus deinen bisherigen Übungen eingesammelt.`);
    }, fail);
  }, [me]);

  const shown = useMemo(() => (list ? applyFilter(list, f) : []), [list, f]);
  const allTags = useMemo(() => [...new Set((list ?? []).flatMap((b) => b.tags))].sort((a, b) => a.localeCompare(b, 'de')), [list]);
  const subjects = useMemo(() => [...new Set((list ?? []).map((b) => b.subject).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de')), [list]);
  const grades = useMemo(() => [...new Set((list ?? []).map((b) => b.grade).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de', { numeric: true })), [list]);
  const cur = list?.find((b) => b.id === current) ?? null;
  const toggle = (id: number) => setSelected((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  const setL = (fn: (l: Baustein[]) => Baustein[]) => setList((l) => (l ? fn(l) : l));
  const mineSel = (list ?? []).filter((b) => selected.has(b.id) && b.mine);

  async function collectAgain() {
    setBusy(true);
    try {
      const r = await post<{ added: number; updated: number }>('/api/aufgabenkartei/sammeln', {});
      setList((await loadBausteine()).bausteine);
      setNotice(r.added || r.updated ? `${r.added} neu, ${r.updated} erneuert.` : 'Alles schon in der Kartei.');
      setError('');
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  }
  /** „Übung erstellen“ (Jo, 26. Dezember 2026): leere Übung in den eigenen Materialien, gleich im Übungseditor */
  async function blankNew() {
    setBusy(true);
    try {
      const { projectId } = await get<{ projectId: number }>('/api/werkstatt');
      const { id } = await post<{ id: number }>(`/api/projects/${projectId}/materials/page`, { kind: 'uebung', title: 'Neue Übung', body: JSON.stringify(U.blankUebung()), visible: true });
      location.href = href(`/projekt/material/uebung/?id=${projectId}&m=${id}`);
    } catch (e) {
      fail(e);
      setBusy(false);
    }
  }
  /** neue Übungsreihe in den eigenen Materialien aus der Auswahl (Kopien mit neuen Kennungen), dann im Editor öffnen */
  async function newUebung() {
    setBusy(true);
    try {
      const order = (list ?? []).filter((b) => selected.has(b.id));
      const tasks = (await fetchTasks(order.map((b) => b.id), true)).map((g) => U.freshTask(g.task));
      // Stempel der neuen Übung: gemeinsame Schlagworte, Fach und Jahrgang der Auswahl, nicht frei
      const common = order.length ? order[0].tags.filter((t) => order.every((b) => b.tags.includes(t))) : [];
      const same = (key: 'subject' | 'grade') => (order.length && order.every((b) => b[key] === order[0][key]) ? order[0][key] : '');
      const doc: U.UebungDoc = { ...U.blankUebung(), tasks, kartei: { tags: common, subject: same('subject'), grade: same('grade'), shared: false } };
      const { projectId } = await get<{ projectId: number }>('/api/werkstatt');
      const { id } = await post<{ id: number }>(`/api/projects/${projectId}/materials/page`, { kind: 'uebung', title: 'Neue Übungsreihe', body: JSON.stringify(doc), visible: true });
      location.href = href(`/projekt/material/uebung/?id=${projectId}&m=${id}`);
    } catch (e) {
      fail(e);
      setBusy(false);
    }
  }
  async function removeSelected() {
    if (!mineSel.length || !confirm(`${mineSel.length === 1 ? 'Diesen Baustein' : `Diese ${mineSel.length} Bausteine`} aus der Aufgabenkartei nehmen? Die Übungen bleiben, wie sie sind.`)) return;
    try {
      for (const b of mineSel) await del(`/api/aufgabenkartei/${b.id}`);
      const gone = new Set(mineSel.map((b) => b.id));
      setL((l) => l.filter((b) => !gone.has(b.id)));
      setSelected(new Set());
      if (current !== null && gone.has(current)) setCurrent(null);
    } catch (e) {
      fail(e);
    }
  }
  async function shareSelected(shared: boolean) {
    try {
      for (const b of mineSel) await saveMeta(b, { shared }, setL);
    } catch (e) {
      fail(e);
    }
  }

  if (!me) return null;
  return (
    <PortalShell me={me} active="aufgaben">
      <PortalHead
        icon="puzzle"
        title="Aufgabenkartei"
        sub="Jede Aufgabe deiner Übungen liegt hier auch einzeln: suchen, ausprobieren und in andere Übungen einsetzen. Dazu kommen Aufgaben, die andere Lehrkräfte frei gegeben haben. Lernende sehen die Aufgabenkartei nicht."
      >
        <button className="btn primary" disabled={busy} onClick={() => void blankNew()} title="Leere Übung anlegen und im Übungseditor öffnen">
          <Icon name="plus" size={15} /> Übung erstellen
        </button>
        <button className="btn" disabled={busy} onClick={() => void collectAgain()} title="Alle deine Übungen noch einmal durchgehen und neue oder geänderte Aufgaben aufnehmen">
          <Icon name="repeat" size={15} /> Aus meinen Übungen einsammeln
        </button>
      </PortalHead>
      {error && <div className="error">{error}</div>}
      {notice && <div className="notice">{notice}</div>}
      {list && !list.length && (
        <div style={{ maxWidth: 680 }}>
          <p>Die Aufgabenkartei ist noch leer.</p>
          <p className="muted">
            Erstelle oben eine Übung. Jede fertige Aufgabe kommt beim Speichern von selbst hierher, mit dem Stempel der Übung (Schlagworte, Fach, Jahrgang, frei oder nicht).
          </p>
        </div>
      )}
      {list && list.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 1200 }}>
          <FilterBar list={list} f={f} set={setF} />
          <div className={k.filterRow}>
            <span className="muted" style={{ fontSize: 13 }}>
              {shown.length === list.length ? `${list.length} Bausteine` : `${shown.length} von ${list.length} Bausteinen`}
              {selected.size > 0 && ` · ${selected.size} ausgewählt`}
            </span>
            <span className="grow" />
            {shown.length > 0 && (
              <button className="btn" onClick={() => setSelected(shown.every((b) => selected.has(b.id)) ? new Set() : new Set(shown.map((b) => b.id)))}>
                {shown.every((b) => selected.has(b.id)) ? 'Auswahl aufheben' : 'Alle gezeigten auswählen'}
              </button>
            )}
            {mineSel.length > 0 && (
              <>
                <button className="btn" onClick={() => void shareSelected(true)} title="Alle Lehrkräfte dieses Collegare sehen die Bausteine und können sie als Kopie einsetzen">
                  <Icon name="share" size={14} /> Frei geben
                </button>
                <button className="btn" onClick={() => void shareSelected(false)}>
                  <Icon name="lock" size={14} /> Nur für mich
                </button>
                <button className="btn" onClick={() => void removeSelected()}>
                  <Icon name="trash" size={14} /> Aus der Kartei nehmen
                </button>
              </>
            )}
            <button className="btn primary" disabled={!selected.size || busy} onClick={() => void newUebung()} title="Neue Übungsreihe in deinen Materialien mit Kopien der ausgewählten Aufgaben, geöffnet im Übungseditor">
              <Icon name="plus" size={14} /> Neue Übungsreihe
            </button>
          </div>
          <div className={k.split}>
            <div className={k.left}>
              {!shown.length && <p className="muted">Nichts gefunden.</p>}
              <BausteinList list={shown} selected={selected} toggle={toggle} current={current} open={setCurrent} />
            </div>
            <div className={k.right}>
              {cur ? (
                <Preview b={cur} all={allTags} subjects={subjects} grades={grades} onMeta={(p) => void saveMeta(cur, p, setL).catch(fail)} />
              ) : (
                <p className="muted">Eine Zeile anklicken, um die Aufgabe so zu sehen und auszuprobieren, wie Lernende sie sehen. Bei eigenen Bausteinen änderst du dort Schlagworte, Fach, Jahrgang und Freigabe.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </PortalShell>
  );
}
