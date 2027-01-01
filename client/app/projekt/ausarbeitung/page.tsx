'use client';
/**
 * Phase „Ausarbeitung“: eigener, leichter Schreibeditor statt der Office-Ansicht (Wünsche Jo, 21. und 22. November 2026).
 * Die Karten selbst stecken in components/AusarbeitungCards.tsx (stehen auch auf der Seite „Gliederung“); hier kommen
 * Kopfzeile, Gruppenwahl, Linie (Ausarbeitung oder Präsentation), Lesen/Drucken und die Gliederung links dazu.
 *
 * Alte Abschnitte aus dem Office-Editor bleiben lesbar (iframe unter /office/, AGPL-Teil, nur über die Adresse).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { ProjectShell } from '@/components/ProjectShell';
import { Topbar } from '@/components/Topbar';
import { GliederungLive } from '@/components/GliederungLive';
import { AusarbeitungCards, printArticle, type DocList } from '@/components/AusarbeitungCards';
import type { InfoSpec } from '@/components/InfoButton';
import { ApiError, BASE_PATH, get, projectSocket } from '@/lib/api';
import type { LineKind } from '@/lib/lines';
import { announceSide, useSideBus } from '@/lib/sides';
import type { ProjectView } from '@/lib/types';
import { useMe, useQuery } from '@/lib/useMe';
import p from '../projekt.module.css';
import s from './ausarbeitung.module.css';
import { HeadMenu, type HeadMenuItem } from '@/components/HeadMenu';

const INFO: InfoSpec = {
  key: 'ausarbeitung',
  title: 'Ausarbeitung',
  text: `## Panels
Jeder Punkt eurer Gliederung wird hier ein Panel; ändert ihr die Gliederung, ziehen die Panels von selbst nach. Ein Klick ins Panel, und ihr schreibt: Oben am Eintrag stehen dann die Werkzeuge. Gespeichert wird von selbst.

## Text und Rand
Links steht der Text, rechts der Rand.
- [[Auszeichnen]]: Hervorheben und [[Begriff]] (das Wort kommt mit eurer Erklärung in die Begriffe am Ende).
- [[Rand]]: [[Randnotiz]] (nummeriert), [[Bemerkung]] (ohne Nummer) und [[Bild ▾]] mit Unterschrift am Rand: aus einer Datei, der Zwischenablage oder über eine Bildadresse; Strg+V mit einem Bild fügt es direkt ein.
- [[Aufnehmen]] fotografiert ein Blatt oder eine Buchseite.

## Notizen hereinziehen [[icon:notes]]
Notizen zieht ihr aus „Notizen und Quellen“ (Symbol oben rechts) herein: in ein Panel gezogen wird die Notiz an der Stelle als Text eingesetzt, zwischen zwei Panels abgelegt entsteht ein neuer Punkt der Gliederung.

## Fassungen und Fertig
- [[⋯]] am Panel zeigt frühere Fassungen und „Fertig melden“.
- [[Zurück]] unten holt den Stand vor dem letzten Abgleich mit der Gliederung.
- Blau getönt ist der Text der Ausarbeitung, orange die Präsentation. [[Lesen]] zeigt alles so, wie es als Webseite und gedruckt aussieht.`,
};

export default function Ausarbeitung() {
  const [me] = useMe();
  const idParam = useQuery('id');
  const lineParam = useQuery('linie');
  const jumpParam = useQuery('abschnitt');
  const scopeParam = useQuery('bereich');
  const id = idParam ? Number(idParam) : NaN;
  const [project, setProject] = useState<ProjectView | null>(null);
  const [scope, setScope] = useState<string | null>(null);
  const [data, setData] = useState<DocList | null>(null);
  const [kind, setKind] = useState<LineKind>('ausarb');
  const [view, setView] = useState<'write' | 'read'>('write');
  // ?ansicht=lesen: gleich die Webseite zeigen (Link aus „Ausklammern“)
  const viewParam = useQuery('ansicht');
  useEffect(() => {
    if (viewParam === 'lesen') setView('read');
  }, [viewParam]);
  const [line, setLine] = useState(false);
  const [toast, setToast] = useState('');
  const [sock, setSock] = useState<Socket | null>(null);
  const area = useRef<HTMLDivElement>(null);

  // links wie rechts nur ein Seitenmenü: die Gliederung links schließt das Phasenmenü und umgekehrt
  useSideBus('left', 'ausarbeitung-gliederung', line, () => setLine(false));
  const toggleLine = () => {
    if (!line) announceSide('left', 'ausarbeitung-gliederung');
    setLine(!line);
  };

  const show = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 5000);
  }, []);
  const fail = useCallback((e: unknown) => show(e instanceof ApiError ? e.message : String(e)), [show]);

  useEffect(() => {
    if (me === null) location.replace(BASE_PATH + '/');
  }, [me]);
  useEffect(() => {
    if (Number.isInteger(id)) get<ProjectView>(`/api/projects/${id}`).then(setProject, fail);
  }, [id, fail]);
  useEffect(() => {
    if (lineParam === 'praes') setKind('praes');
  }, [lineParam]);
  useEffect(() => {
    if (scopeParam) setScope(scopeParam);
  }, [scopeParam]);
  // Gliederung links: auf breiten Bildschirmen von Anfang an offen
  useEffect(() => {
    setLine(matchMedia('(min-width: 1180px)').matches);
  }, []);
  useEffect(() => {
    if (!Number.isInteger(id) || !me) return;
    const so = projectSocket();
    setSock(so);
    return () => {
      so.disconnect();
      setSock(null);
    };
  }, [id, me]);

  if (!me || !project) return <Topbar me={me ?? null} />;

  const menu: HeadMenuItem[] = [];
  if (data && data.scopes.length > 1) {
    menu.push({ head: 'Gruppe' });
    data.scopes.forEach((x) => menu.push({ label: x.title, on: x.scope === data.scope, onClick: () => setScope(x.scope) }));
  }
  if (data?.hasPraes) {
    menu.push({ head: 'Linie' });
    menu.push({ label: 'Text der Ausarbeitung', on: kind === 'ausarb', onClick: () => setKind('ausarb') });
    menu.push({ label: 'Texte der Präsentation', on: kind === 'praes', onClick: () => setKind('praes') });
  }
  menu.push({ head: 'Ansicht' });
  menu.push({ label: 'Schreiben', on: view === 'write', onClick: () => setView('write') });
  menu.push({ label: 'Lesen', on: view === 'read', onClick: () => setView('read') });
  if (view === 'write' && data?.scope) menu.push({ label: 'Gliederung links zeigen', on: line, onClick: toggleLine });
  if (view === 'read') menu.push({ label: 'Drucken …', onClick: () => area.current && printArticle(area.current, project.title) });
  return (
    <ProjectShell
      me={me}
      project={project}
      where={kind === 'praes' ? 'Präsentation' : 'Ausarbeitung'}
      phase="drafting"
      docs={data}
      fill
      info={INFO}
      title={
        // Titel-Menü (Jo, 1. Januar 2027): Gruppe, Linie und Ansicht stehen hier statt als Knöpfe rechts in der Kopfzeile
        data ? <HeadMenu label={data.scopes.find((x) => x.scope === data.scope)?.title ?? (kind === 'praes' ? 'Präsentation' : 'Ausarbeitung')} title="Gruppe, Linie und Ansicht wählen" items={menu} /> : undefined
      }
    >
      <div ref={area} className={s.area}>
        {view === 'write' && line && data?.scope && (
          <aside className={s.line}>
            <GliederungLive sock={sock} project={project} scope={data.scope} meId={me.id} show={show} onClose={() => setLine(false)} side="left" prefer={kind} />
          </aside>
        )}
        <AusarbeitungCards project={project} scope={scope} me={me} sock={sock} kind={kind} show={show} view={view} jump={jumpParam ? Number(jumpParam) : null} onLoaded={setData} />
      </div>
      {toast && <div className={p.toast}>{toast}</div>}
    </ProjectShell>
  );
}
