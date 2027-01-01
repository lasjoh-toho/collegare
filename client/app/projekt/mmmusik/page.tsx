'use client';
/**
 * mmmusik im Projekt (Wunsch Jo, 1. Januar 2027): mmmusik läuft im iframe vom eigenen Server (public/mmmusik/<stand>/)
 * und zeigt mit ?collegare=1 im rechten Seitenmenü den Reiter „Collegare“. Dort stehen die Songs und Patterns, die die
 * Lehrkraft im Projekt abgelegt hat; Lernende laden sie, die Lehrkraft legt ab, benennt um, löscht, übernimmt aus ihrer
 * Werkstatt und stellt ein Startlied ein, das mmmusik beim Öffnen gleich lädt.
 *
 * Nachrichten (postMessage, nur gleicher Ursprung), Schlüssel `mmmusik`:
 *   iframe → Seite: ready · load {req,id,from?} · save {req,kind,title,data,replace?} · rename {id,title} · preset {id,on} · delete {id} · copy {req,id}
 *   Seite → iframe: init {teacher,werkstatt,project,items,fromWerkstatt,preset} · list {items,fromWerkstatt} · item {req,item,data} · done {req,id?} · error {req?,message}
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ProjectShell } from '@/components/ProjectShell';
import { Topbar } from '@/components/Topbar';
import { BASE_PATH, del, get, href, patch, post } from '@/lib/api';
import type { ProjectView } from '@/lib/types';
import { useMe, useQuery } from '@/lib/useMe';
import s from './mmmusik.module.css';

type Item = { id: number; kind: 'song' | 'drum' | 'bass'; title: string; preset: boolean; updatedAt: number; size: number };
type List = { role: 'teacher' | 'student'; write: boolean; werkstatt: boolean; items: Item[] };
type Msg = { mmmusik?: string; req?: number; id?: number; from?: 'werkstatt'; kind?: Item['kind']; title?: string; data?: unknown; replace?: number; on?: boolean };

export default function MmmusikPage() {
  const [me] = useMe();
  const idParam = useQuery('id');
  const id = idParam ? Number(idParam) : NaN;
  const [project, setProject] = useState<ProjectView | null>(null);
  const [error, setError] = useState('');
  const frame = useRef<HTMLIFrameElement>(null);
  const list = useRef<List | null>(null);
  const shop = useRef<{ id: number; items: Item[] } | null>(null);

  useEffect(() => {
    if (me === null) location.replace(href('/'));
  }, [me]);
  useEffect(() => {
    if (!Number.isInteger(id) || !me) return;
    get<ProjectView>(`/api/projects/${id}`).then(setProject, () => setProject(null));
  }, [id, me]);

  const send = useCallback((m: Record<string, unknown>) => frame.current?.contentWindow?.postMessage(m, location.origin), []);

  /** Liste des Projekts und (für Lehrkräfte in einem Klassenprojekt) der eigenen Werkstatt holen */
  const refresh = useCallback(async () => {
    list.current = await get<List>(`/api/projects/${id}/mmmusik`);
    shop.current = null;
    if (list.current.write && !list.current.werkstatt) {
      try {
        const w = await get<{ projectId: number }>('/api/werkstatt');
        if (w.projectId !== id) shop.current = { id: w.projectId, items: (await get<List>(`/api/projects/${w.projectId}/mmmusik`)).items };
      } catch {
        /* ohne Werkstatt geht es auch */
      }
    }
    return list.current;
  }, [id]);
  const sendList = useCallback(() => send({ mmmusik: 'list', items: list.current?.items ?? [], fromWerkstatt: shop.current?.items ?? [] }), [send]);

  useEffect(() => {
    if (!project) return;
    const onMsg = async (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== frame.current?.contentWindow) return;
      const m = e.data as Msg;
      if (!m || typeof m.mmmusik !== 'string') return;
      const fail = (err: unknown) => send({ mmmusik: 'error', req: m.req, message: err instanceof Error ? err.message : String(err) });
      try {
        if (m.mmmusik === 'ready') {
          const l = await refresh();
          const p = l.items.find((x) => x.kind === 'song' && x.preset);
          const preset = p ? await get<{ item: Item; data: unknown }>(`/api/projects/${id}/mmmusik/${p.id}`).catch(() => null) : null;
          send({ mmmusik: 'init', teacher: l.write, werkstatt: l.werkstatt, project: project.title, items: l.items, fromWerkstatt: shop.current?.items ?? [], preset });
        } else if (m.mmmusik === 'load' && m.id) {
          const pid = m.from === 'werkstatt' && shop.current ? shop.current.id : id;
          const r = await get<{ item: Item; data: unknown }>(`/api/projects/${pid}/mmmusik/${m.id}`);
          send({ mmmusik: 'item', req: m.req, item: r.item, data: r.data });
        } else if (!list.current?.write) {
          return;
        } else if (m.mmmusik === 'save' && m.kind && m.title && m.data) {
          let nid = m.replace;
          if (nid) await patch(`/api/projects/${id}/mmmusik/${nid}`, { title: m.title, data: m.data });
          else nid = (await post<{ id: number }>(`/api/projects/${id}/mmmusik`, { kind: m.kind, title: m.title, data: m.data })).id;
          await refresh();
          send({ mmmusik: 'done', req: m.req, id: nid });
          sendList();
        } else if (m.mmmusik === 'copy' && m.id && shop.current) {
          const r = await get<{ item: Item; data: unknown }>(`/api/projects/${shop.current.id}/mmmusik/${m.id}`);
          const nid = (await post<{ id: number }>(`/api/projects/${id}/mmmusik`, { kind: r.item.kind, title: r.item.title, data: r.data })).id;
          await refresh();
          send({ mmmusik: 'done', req: m.req, id: nid });
          sendList();
        } else if (m.mmmusik === 'rename' && m.id && m.title) {
          await patch(`/api/projects/${id}/mmmusik/${m.id}`, { title: m.title });
          await refresh();
          sendList();
        } else if (m.mmmusik === 'preset' && m.id) {
          await patch(`/api/projects/${id}/mmmusik/${m.id}`, { preset: !!m.on });
          await refresh();
          sendList();
        } else if (m.mmmusik === 'delete' && m.id) {
          await del(`/api/projects/${id}/mmmusik/${m.id}`);
          await refresh();
          sendList();
        }
      } catch (err) {
        if (m.mmmusik === 'ready') setError(err instanceof Error ? err.message : String(err));
        else fail(err);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [project, id, refresh, send, sendList]);

  if (!me || !project) return <Topbar me={me ?? null} />;
  const teacher = project.role === 'teacher';
  return (
    <ProjectShell
      me={me}
      project={project}
      where="mmmusik"
      phase="research"
      fill
      info={{
        key: 'mmmusik',
        title: 'mmmusik',
        text: teacher
          ? '## mmmusik im Projekt\nKlavier, Noten, Rhythmus und Aufnahmen, vom Schulserver.\n\n- Im Seitenmenü von mmmusik (Bibliothek) steht der Reiter **Collegare**. Dort legst du den gerade geladenen Song oder ein eigenes Schlagzeug- oder Bass-Pattern im Projekt ab.\n- Mit dem Stern stellst du einen Song als **Startlied** ein: mmmusik lädt ihn für alle gleich beim Öffnen.\n- Was du in deiner Werkstatt (Werkzeuge → mmmusik) abgelegt hast, übernimmst du dort mit einem Klick.\n- Lernende laden Songs und Patterns, sobald die Ampel gelb oder grün ist. Was sie selbst aufnehmen, bleibt in ihrem Browser.'
          : '## mmmusik\nKlavier, Noten, Rhythmus und Aufnahmen.\n\n- Im Seitenmenü von mmmusik (Bibliothek) findest du im Reiter **Collegare** die Songs und Patterns deiner Lehrkraft.\n- Was du aufnimmst oder änderst, bleibt in diesem Browser.',
      }}
    >
      <div className={s.area}>
        {error ? (
          <div className={`panel ${s.notice}`}>{error}</div>
        ) : (
          <iframe
            ref={frame}
            className={s.frame}
            src={`${BASE_PATH}/mmmusik/?collegare=1`}
            title="mmmusik"
            allow="midi; microphone; camera; autoplay; fullscreen"
            allowFullScreen
          />
        )}
      </div>
    </ProjectShell>
  );
}
