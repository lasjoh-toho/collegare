'use client';
/**
 * Gliederung als eigene Seite (Jo, 22. November 2026, Konzept 8h.10): in der Mitte des Kopfs „Präsentation ‖ Ausarbeitung“
 * genau über den beiden Linien. Ohne Wahl stehen beide Linien nebeneinander (synchrone Gliederung). Ein Klick auf
 * „Präsentation“ oder „Ausarbeitung“ lässt diese Linie nach links rutschen; daneben erscheint die Ausarbeitung als
 * Text bzw. als Präsentation. Erreichbar über die Kachel in der Übersicht und das Symbol oben rechts neben Notizen und Chat.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { AusarbeitungCards } from '@/components/AusarbeitungCards';
import { GliederungBoard, noteAccess } from '@/components/Gliederung';
import { teacherGroup } from '@/components/TeacherAsk';
import { Icon } from '@/components/Icon';
import { ProjectShell } from '@/components/ProjectShell';
import { mayWrite } from '@/lib/phases';
import { Topbar } from '@/components/Topbar';
import { get, href, projectSocket } from '@/lib/api';
import { LINE_COLOR, visibleKinds, type LineKind } from '@/lib/lines';
import type { MapOp, MindMap, ProjectView } from '@/lib/types';
import { useMe, useQuery } from '@/lib/useMe';
import p from '../projekt.module.css';
import s from './page.module.css';

interface JoinAck {
  ok: boolean;
  error?: string;
  scopes?: { scope: string; title: string; readOnly?: boolean }[];
  scope?: string | null;
  readOnly?: boolean;
  people?: { id: number; name: string }[];
  map?: MindMap;
  version?: number;
}

export default function GliederungPage() {
  const [me] = useMe();
  const idParam = useQuery('id');
  const id = idParam ? Number(idParam) : NaN;
  const wanted = useQuery('bereich');
  const lineParam = useQuery('linie');
  const [project, setProject] = useState<ProjectView | null>(null);
  const [join, setJoin] = useState<JoinAck | null>(null);
  const [map, setMap] = useState<MindMap | null>(null);
  const [scope, setScope] = useState<string | null>(null);
  const [mode, setMode] = useState<'both' | LineKind>('both');
  const [focus, setFocus] = useState<{ section: string; n: number } | null>(null);
  const [toast, setToast] = useState('');
  const [sock, setSock] = useState<Socket | null>(null);
  // Platz im Kopf für Sperre und Filter der Gliederung (Jo, 9. Dezember 2026: oben über der Fläche störten sie)
  const [toolsEl, setToolsEl] = useState<HTMLSpanElement | null>(null);
  // Überlappung vermeiden (Jo, 28. Dezember 2026): reicht der Platz rechts neben den Linienschaltern nicht, wandern
  // „Texte vergleichen“ und „nur meine“ aus der Kopfzeile über die Fläche
  const switchRef = useRef<HTMLDivElement | null>(null);
  const [toolsInHead, setToolsInHead] = useState(true);
  const toolsW = useRef(0);
  useEffect(() => {
    const check = () => {
      const sw = switchRef.current?.getBoundingClientRect();
      const bar = toolsEl?.parentElement?.getBoundingClientRect();
      if (!sw || !bar || !toolsEl) return;
      setToolsInHead((inHead) => {
        if (inHead) {
          toolsW.current = toolsEl.getBoundingClientRect().width;
          return bar.left - sw.right >= 12;
        }
        return bar.left - sw.right - toolsW.current >= 28;
      });
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(document.body);
    if (switchRef.current) ro.observe(switchRef.current);
    return () => ro.disconnect();
  }, [toolsEl, toolsInHead]);
  const version = useRef(0);
  // Präsentation und Ausarbeitung im Kopf genau über ihren Linien, auch wenn ein Seitenmenü die Fläche verschiebt
  // (Jo, 22. November 2026): die Linie beginnt direkt unter dem Knopf und berührt ihn
  const [pos, setPos] = useState<{ red: number; blue: number; w: number } | null>(null);
  const [, setTick] = useState(0);
  useEffect(() => {
    const on = () => setTick((t) => t + 1);
    addEventListener('resize', on);
    const ro = new ResizeObserver(on);
    const watch = () => document.querySelectorAll('main, [data-parallel]').forEach((n) => ro.observe(n));
    watch();
    const mo = new MutationObserver(watch);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      removeEventListener('resize', on);
      ro.disconnect();
      mo.disconnect();
    };
  }, []);
  useLayoutEffect(() => {
    const L = document.querySelector<HTMLElement>('[data-parallel] [data-side="left"] ol');
    const R = document.querySelector<HTMLElement>('[data-parallel] [data-side="right"] ol');
    const next = L && R ? { red: Math.round(L.getBoundingClientRect().right - 15), blue: Math.round(R.getBoundingClientRect().left + 15), w: document.documentElement.clientWidth } : null;
    if (JSON.stringify(next) !== JSON.stringify(pos)) setPos(next);
  });
  const scopeRef = useRef<string | null>(null);
  scopeRef.current = scope;

  useEffect(() => {
    if (me === null) location.replace(href('/'));
  }, [me]);
  useEffect(() => {
    if (Number.isInteger(id)) get<ProjectView>(`/api/projects/${id}`).then(setProject, (e) => setToast(String(e.message ?? e)));
  }, [id]);
  useEffect(() => {
    if (lineParam === 'praes' || lineParam === 'ausarb') setMode(lineParam);
  }, [lineParam]);

  const show = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  }, []);

  const doJoin = useCallback(
    (so: Socket, sc: string | null) =>
      so.emit('map:join', { projectId: id, scope: sc ?? undefined }, (r: JoinAck) => {
        if (!r.ok) return show(r.error ?? 'Kein Zugriff');
        setJoin(r);
        setScope(r.scope ?? null);
        version.current = r.version ?? 0;
        setMap(r.map ?? null);
      }),
    [id, show],
  );

  useEffect(() => {
    if (!Number.isInteger(id) || !me) return;
    const so = projectSocket();
    setSock(so);
    so.on('connect', () => doJoin(so, scopeRef.current ?? wanted));
    so.on('map', (msg: { projectId: number; scope: string; map: MindMap; version: number }) => {
      if (msg.projectId !== id || msg.scope !== scopeRef.current || msg.version <= version.current) return;
      version.current = msg.version;
      setMap(msg.map);
    });
    return () => {
      so.disconnect();
      setSock(null);
    };
  }, [id, me, doJoin, wanted]);

  const send = useCallback(
    (op: MapOp) =>
      new Promise<boolean>((resolve) => {
        if (!sock?.connected) {
          show('Keine Verbindung zum Server. Bitte kurz warten.');
          return resolve(false);
        }
        sock.emit('map:op', { projectId: id, scope: scopeRef.current, op }, (r: { ok: boolean; error?: string }) => {
          if (!r.ok) show(r.error ?? 'Änderung fehlgeschlagen');
          resolve(r.ok);
        });
      }),
    [sock, id, show],
  );

  if (!me || !project) return <Topbar me={me ?? null} />;
  const kinds = visibleKinds(project.settings.outlineLines, project.role === 'teacher');
  const both = kinds.length > 1;
  const shown: 'both' | LineKind = both ? mode : kinds[0];
  const choose = (k: 'both' | LineKind, keep = false) => {
    const next = k === mode && !keep ? 'both' : k;
    setMode(next);
    try {
      const u = new URL(location.href);
      if (next === 'both') u.searchParams.delete('linie');
      else u.searchParams.set('linie', next);
      history.replaceState(null, '', u);
    } catch {}
  };
  const lineBtn = (k: LineKind, label: string) => (
    <button className={`${s.lineBtn} ${shown === k ? s.on : ''}`} style={{ ['--t' as string]: LINE_COLOR[k] }} onClick={() => choose(k)} aria-pressed={shown === k} title={shown === k ? 'Zurück zu beiden Linien' : `${label}: Linie nach links, daneben schreiben`}>
      {label}
    </button>
  );
  const info = {
    key: 'gliederung',
    title: 'Gliederung',
    text: 'Links die Präsentation (rot), rechts die Ausarbeitung (blau). Gleiche Punkte stehen auf einer Höhe und sind hellgrau verbunden; stehen sie vertauscht, verbindet sie eine graue Linie mit zwei Bögen, ein Klick darauf stellt sie wieder einander gegenüber. Punkte zieht ihr mit der Maus an eine andere Stelle der Linie, auch von einer Linie in die andere (dort entsteht eine Kopie). Notizen und Karten legt ihr auf einen Punkt oder direkt auf die Linie. Das Plus am Ende legt einen neuen Punkt an. Oben rutscht mit „Präsentation“ oder „Ausarbeitung“ diese Linie nach links, daneben schreibt ihr; ein zweiter Klick darauf holt beide Linien zurück. Jede Karte hat zwei Seiten: vorne den knappen Text für die Präsentation, hinten den ausführlichen für die Ausarbeitung. Der farbige Punkt am Titel dreht die Karte um. Geschrieben wird direkt in der Karte; ein Doppelklick zeigt, was sich einfügen lässt, markierter Text zeigt die Formate.',
  };

  return (
    <ProjectShell
      me={me}
      project={project}
      where="Gliederung"
      phase="orientation"
      fill
      info={info}
      center={
        both ? (
          <div ref={switchRef} className={`${s.switch} ${pos && shown === 'both' ? s.pinned : ''}`} role="group" aria-label="Welche Gliederung?" style={pos && shown === 'both' ? ({ '--red': pos.red + 'px', '--blue': pos.blue + 'px', '--vw': pos.w + 'px' } as React.CSSProperties) : undefined}>
            {/* Knopf „beides“ nur, solange eine Linie mit ihren Karten offen ist (Jo, 27. Dezember 2026); bei beiden Linien
                braucht es ihn nicht, ein zweiter Klick auf die aktive Linie holt beide ebenfalls zurück */}
            {lineBtn('praes', 'Präsentation')}
            {shown !== 'both' && (
              <button className={s.mid} onClick={() => choose('both')} title="Beide Linien nebeneinander" aria-label="Beide Linien nebeneinander">
                <Icon name="parallel" size={16} />
              </button>
            )}
            {lineBtn('ausarb', 'Ausarbeitung')}
          </div>
        ) : undefined
      }
      group={join?.scopes && join.scopes.length > 1 ? (
          <select className={s.scope} value={scope ?? ''} onChange={(e) => sock && doJoin(sock, e.target.value)} title="Welche Gruppe?" aria-label="Welche Gruppe?">
            {join.scopes
              .filter((x) => x.scope !== 'p')
              .map((x) => (
                <option key={x.scope} value={x.scope}>
                  {x.title}
                </option>
              ))}
          </select>
        ) : null}
      actions={
        <>
        <span ref={setToolsEl} className={s.tools} />
        </>
      }
    >
      {join && !scope && <div className={`panel ${s.notice}`}>{project.role === 'teacher' ? 'Noch keine Gruppen. Bilde zuerst die Gruppen auf dem Board.' : 'Du bist noch keiner Gruppe zugeordnet. Sobald die Gruppen stehen, erscheint hier eure Gliederung.'}</div>}
      {map && scope && (
        <div className={shown === 'both' ? `${s.both} ${pos ? s.bothPinned : ''}` : s.split} key={shown}>
          <div className={shown === 'both' ? s.bothCol : s.lineCol}>
            <GliederungBoard map={map} send={send} people={join?.people ?? []} canEdit={!join?.readOnly && mayWrite(project, 'outline')} meId={me.id} kinds={kinds} tab={shown === 'both' ? 'ausarb' : shown} onTab={() => {}} onOpen={(k, section) => (choose(k, true), setFocus((f) => ({ section, n: (f?.n ?? 0) + 1 })))} cardsOf={(k, section, card) => <AusarbeitungCards project={project} scope={scope} me={me} sock={sock} kind={k} show={show} only={section} onlyCard={card} pair={false} />} show={show} mode={shown} toolsSlot={toolsInHead ? toolsEl : null} docs={{ project: id, scope }} teacher={teacherGroup({ role: project.role, scope, scopes: join?.scopes, sock, projectId: id })} notes={noteAccess(sock, id)} />
          </div>
          {shown !== 'both' && (
            <div className={s.work}>
              <AusarbeitungCards project={project} scope={scope} me={me} sock={sock} kind={shown} show={show} focus={focus} />
            </div>
          )}
        </div>
      )}
      {toast && <div className={p.toast}>{toast}</div>}
    </ProjectShell>
  );
}
