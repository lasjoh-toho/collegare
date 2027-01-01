'use client';
/**
 * Pinnwand als Modul für die Präsentation (Konzept 8d.5): mod_pinnwand läuft unverändert im iframe
 * (public/pinnwand/index.html) und speichert über Collegare je Gruppe. Gemeinsam bearbeiten: Ändert jemand anderes
 * etwas, meldet die Seite das an die Pinnwand im iframe, und diese lädt nach, sobald man gerade nichts in der Hand hat
 * (mod_pinnwand ab 0.170.0). Ältere Stände der Pinnwand bekommen stattdessen den Hinweis „Neu laden“. Oben steht, wer
 * die Pinnwand gerade noch offen hat.
 */
import { useEffect, useRef, useState } from 'react';
import { ProjectShell, type UndoEntry } from '@/components/ProjectShell';
import { Topbar } from '@/components/Topbar';
import { HeadMenu, type HeadMenuItem } from '@/components/HeadMenu';
import { Icon } from '@/components/Icon';
import { BASE_PATH, get, href, post, projectSocket } from '@/lib/api';
import { mayWrite } from '@/lib/phases';
import type { ProjectView } from '@/lib/types';
import { useMe, useQuery } from '@/lib/useMe';
import s from './pinnwand.module.css';

/** Stand der Pinnwand für die Kopfzeile (mod_pinnwand ab 0.182.0, transport.header) */
interface PinHead {
  step: string;
  adding: boolean;
  boards: { id: number; name: string; sub?: string }[];
  current: number;
  canNew: boolean;
  canClone: boolean;
  canModerate: boolean;
  study: boolean;
  labels: Record<string, string>;
}

interface Scopes {
  role: 'teacher' | 'student';
  scopes: { scope: string; title: string }[];
}

export default function PinnwandPage() {
  const [me] = useMe();
  const idParam = useQuery('id');
  const id = idParam ? Number(idParam) : NaN;
  const wanted = useQuery('bereich');
  const [project, setProject] = useState<ProjectView | null>(null);
  const [list, setList] = useState<Scopes | null>(null);
  const [scope, setScope] = useState<string | null>(null);
  const [stale, setStale] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [info, setInfo] = useState('');
  useEffect(() => {
    if (!info) return;
    const t = setTimeout(() => setInfo(''), 6000);
    return () => clearTimeout(t);
  }, [info]);
  const frame = useRef<HTMLIFrameElement>(null);
  // Pinnwand im iframe lädt Änderungen selbst nach (meldet sich mit collegare:pinnwand-live)
  const live = useRef(false);
  const [people, setPeople] = useState<{ id: number; name: string }[]>([]);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === 'collegare:pinnwand-live') live.current = true;
      // Rückgängig/Wiederholen in der Kopfzeile (0.7.5): die Pinnwand meldet ihren Stand und Verlauf
      if (e.data?.type === 'collegare:pinnwand-undo') setPinUndo({ canUndo: !!e.data.canUndo, canRedo: !!e.data.canRedo, entries: e.data.entries ?? null });
      // Kopfzeile (Jo, 1. Januar 2027): Pinnwände und Ansichten stehen im Titel-Menü statt in einer zweiten Leiste
      if (e.data?.type === 'collegare:pinnwand-header' && e.data.state && Array.isArray(e.data.state.boards)) setPinHead(e.data.state as PinHead);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);
  useEffect(() => {
    live.current = false;
    setPinUndo(null);
    setPinHead(null);
  }, [scope, reload]);
  const [pinUndo, setPinUndo] = useState<{ canUndo: boolean; canRedo: boolean; entries: { undo: UndoEntry[]; redo: UndoEntry[] } | null } | null>(null);
  const [pinHead, setPinHead] = useState<PinHead | null>(null);
  const toHead = (m: Record<string, unknown>) => frame.current?.contentWindow?.postMessage({ type: 'collegare:pinnwand-header-do', ...m }, location.origin);
  const toPin = (m: Record<string, unknown>) => frame.current?.contentWindow?.postMessage({ type: 'collegare:pinnwand-undo-do', ...m }, location.origin);

  useEffect(() => {
    if (me === null) location.replace(href('/'));
  }, [me]);
  useEffect(() => {
    if (!Number.isInteger(id)) return;
    get<ProjectView>(`/api/projects/${id}`).then(setProject, () => setProject(null));
    get<Scopes>(`/api/projects/${id}/pinnwand`).then(
      (r) => {
        setList(r);
        setScope((cur) => cur ?? (wanted && r.scopes.some((x) => x.scope === wanted) ? wanted : (r.scopes[0]?.scope ?? null)));
      },
      () => setList({ role: 'student', scopes: [] }),
    );
  }, [id, wanted]);

  // Änderungen anderer an dieser Pinnwand
  useEffect(() => {
    if (!scope || !me || !Number.isInteger(id)) return;
    const so = projectSocket();
    const join = () => so.emit('pinnwand:join', { projectId: id, scope });
    so.on('connect', join);
    so.on('pinnwand', (e: { projectId: number; scope: string; by: number }) => {
      if (e.projectId !== id || e.scope !== scope || e.by === me.id) return;
      if (live.current) frame.current?.contentWindow?.postMessage({ type: 'collegare:pinnwand-changed', by: e.by }, location.origin);
      else setStale('Jemand aus der Gruppe hat die Pinnwand geändert.');
    });
    so.on('pinnwand:presence', (e: { projectId: number; scope: string; people: { id: number; name: string }[] }) => {
      if (e.projectId === id && e.scope === scope) setPeople(e.people.filter((x) => x.id !== me.id));
    });
    return () => {
      so.disconnect();
      setPeople([]);
    };
  }, [id, scope, me]);

  async function fromMap() {
    if (!scope) return;
    try {
      const r = await post<{ frames: number; notes: number }>(`/api/projects/${id}/pinnwand/${encodeURIComponent(scope)}/aus-mindmap`);
      setStale(null);
      setReload((n) => n + 1);
      setInfo(r.frames + r.notes ? `Aus der Mindmap: ${r.frames} Rahmen im Roten Faden, ${r.notes} Zettel.` : 'Alles aus der Gliederung ist schon auf der Pinnwand.');
    } catch (e) {
      setInfo(e instanceof Error ? e.message : String(e));
    }
  }

  function chooseScope(v: string) {
    setScope(v);
    setStale(null);
  }
  /** Titel-Menü: Gruppe (Lehrkraft), Pinnwände der Gruppe mit Neu/Klonen/Umbenennen, Ansichten, Übernehmen */
  function headItems(h: PinHead): HeadMenuItem[] {
    const L = h.labels;
    const cur = h.boards.find((b) => b.id === h.current);
    const items: HeadMenuItem[] = [];
    if (list && list.scopes.length > 1) {
      items.push({ head: 'Gruppe' });
      list.scopes.forEach((x) => items.push({ label: x.title, on: x.scope === scope, onClick: () => x.scope !== scope && chooseScope(x.scope) }));
    }
    items.push({ head: 'Pinnwände' });
    h.boards.forEach((b) => items.push({ label: b.name, note: b.sub || undefined, on: b.id === h.current && h.step === 'arrange', onClick: () => toHead({ action: 'board', id: b.id }) }));
    if (writable) {
      if (h.canNew) items.push({ label: `+ ${L.newboard || 'Neue Pinnwand'}`, onClick: () => toHead({ action: 'new' }) });
      if (h.canClone) items.push({ label: L.cloneboard || 'Pinnwand klonen', onClick: () => confirm(L.cloneconfirm || 'Diese Pinnwand klonen?') && toHead({ action: 'clone' }) });
      if (cur) items.push({ rename: cur.name, label: 'Umbenennen …', onRename: (name) => toHead({ action: 'rename', name }) });
    }
    items.push({ head: 'Ansicht' });
    items.push({ label: L.pinboard || 'Pinnwand', on: h.step === 'arrange', onClick: () => toHead({ action: 'view', step: 'arrange' }) });
    items.push({ label: L.mygallery || 'Meine Bilder', on: h.step === 'home', onClick: () => toHead({ action: 'view', step: 'home' }) });
    if (h.canModerate) items.push({ label: L.moderate || 'Klassenansicht', on: h.step === 'moderate', onClick: () => toHead({ action: 'view', step: 'moderate' }) });
    if (h.study) items.push({ label: L.study || 'Bilder untersuchen', onClick: () => toHead({ action: 'study' }) });
    if (scope && writable) {
      items.push({ head: 'Übernehmen' });
      items.push({ label: 'Gliederung aus der Mindmap', onClick: () => void fromMap() });
    }
    return items;
  }

  if (!me || !project) return <Topbar me={me ?? null} />;
  // Ampel (Jo, 12. Dezember 2026): gelb = Lernende sehen nur; Änderungen lehnt der Server ab
  const writable = mayWrite(project, 'pinnwand');
  const src = scope ? `${BASE_PATH}/pinnwand/?id=${id}&bereich=${encodeURIComponent(scope)}` : null;
  return (
    <ProjectShell
      me={me}
      project={project}
      where="Pinnwand"
      info={{ key: 'pinnwand', title: 'Pinnwand', text: `## Pinnwand der Gruppe\nKarten, Bilder, Links und Medien frei anordnen. Änderungen der anderen erscheinen von selbst.\n\n- [[icon:undo]] und [[icon:redo]] oben nehmen zurück oder wiederholen; [[icon:history]] zeigt den Verlauf.` }}
      phase="presentation"
      fill
      undo={
        pinUndo
          ? {
              ...pinUndo,
              onUndo: () => toPin({ action: 'undo' }),
              onRedo: () => toPin({ action: 'redo' }),
              onGo: (steps) => toPin({ action: 'go', steps }),
            }
          : undefined
      }
      title={
        pinHead ? (
          <HeadMenu label={pinHead.boards.find((b) => b.id === pinHead.current)?.name ?? 'Pinnwand'} title="Pinnwand wählen, neu anlegen oder klonen" items={headItems(pinHead)} />
        ) : (
          list &&
          list.scopes.length > 1 && (
            <select value={scope ?? ''} onChange={(e) => chooseScope(e.target.value)} title="Pinnwand welcher Gruppe?">
              {list.scopes.map((x) => (
                <option key={x.scope} value={x.scope}>
                  {x.title}
                </option>
              ))}
            </select>
          )
        )
      }
      plus={
        pinHead && writable ? (
          <button className={`btn icon ${pinHead.adding ? 'on' : ''}`} onClick={() => toHead({ action: 'add' })} title={pinHead.labels.addphoto || 'Hinzufügen'} aria-label={pinHead.labels.addphoto || 'Hinzufügen'}>
            <Icon name="plusCircle" size={16} />
          </button>
        ) : undefined
      }
      actions={
        <>
          {people.length > 0 && (
            <span className={s.people} title={'Gerade auch auf dieser Pinnwand: ' + people.map((x) => x.name).join(', ')}>
              {people.slice(0, 4).map((x) => (
                <span key={x.id} className={s.person}>
                  {x.name
                    .split(/\s+/)
                    .map((w) => w[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase()}
                </span>
              ))}
              {people.length > 4 && <span className={s.person}>+{people.length - 4}</span>}
            </span>
          )}
          {!writable && (
            <span className={s.viewOnly} title="Deine Lehrkraft hat die Pinnwand nur zum Ansehen freigegeben">
              nur ansehen
            </span>
          )}
          {scope && writable && !pinHead && (
            <button
              className="btn"
              onClick={() => void fromMap()}
              title="Gliederung aus der Mindmap übernehmen"
            >
              Aus der Mindmap
            </button>
          )}
        </>
      }
    >
      <div className={s.area}>
        {list && !scope ? (
          <div className={`panel ${s.notice}`}>{list.role === 'teacher' ? 'Noch keine Gruppen.' : 'Du bist noch keiner Gruppe zugeordnet.'}</div>
        ) : (
          src && (
            <iframe key={`${scope}-${reload}`} ref={frame} className={s.frame} src={src} title="Pinnwand" allow="camera; microphone; fullscreen; clipboard-read; clipboard-write" allowFullScreen />
          )
        )}
        {info && (
          <div className={`panel ${s.stale}`} role="status">
            <span>{info}</span>
          </div>
        )}
        {stale && (
          <div className={`panel ${s.stale}`} role="status">
            <span>{stale}</span>
            <button
              className="btn primary"
              onClick={() => {
                setStale(null);
                setReload((n) => n + 1);
              }}
            >
              Neu laden
            </button>
            <button className="btn icon" onClick={() => setStale(null)} aria-label="Hinweis schließen" title="Später">
              ×
            </button>
          </div>
        )}
      </div>
    </ProjectShell>
  );
}
