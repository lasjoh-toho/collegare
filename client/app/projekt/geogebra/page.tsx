'use client';
/**
 * GeoGebra als Projektwerkzeug (Wunsch Jo vom 22. Dezember 2026), eingebettet wie die Pinnwand: je Gruppe (im
 * Einzelmodus je Person, für Lehrkräfte dazu „Test / Demo“) mehrere Konstruktionen. GeoGebra läuft im iframe vom eigenen
 * Server (public/geogebra/editor.html) und meldet jede Änderung; die Seite speichert sie mit Version. Ändert jemand aus
 * der Gruppe dieselbe Konstruktion, lädt die Seite sie nach, wenn man selbst gerade nichts geändert hat.
 * Ampel und Zeitplan gelten wie überall: gelb oder außerhalb des Zeitraums nur ansehen.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ProjectShell } from '@/components/ProjectShell';
import { Topbar } from '@/components/Topbar';
import { ApiError, BASE_PATH, del, get, href, patch, post, projectSocket, put } from '@/lib/api';
import type { ProjectView } from '@/lib/types';
import { useMe, useQuery } from '@/lib/useMe';
import { Icon } from '@/components/Icon';
import { GGB_APP_TITLE, GGB_APP_SUB, type GgbApp, type GgbItem, type GgbList } from '@/lib/geogebra';
import s from './geogebra.module.css';

type Save = 'saved' | 'saving' | 'error' | 'idle';

export default function GeogebraPage() {
  const [me] = useMe();
  const idParam = useQuery('id');
  const id = idParam ? Number(idParam) : NaN;
  const wantedScope = useQuery('bereich');
  const wantedItem = useQuery('k');
  const [project, setProject] = useState<ProjectView | null>(null);
  const [list, setList] = useState<GgbList | null>(null);
  const [scope, setScope] = useState<string | null>(null);
  const [itemId, setItemId] = useState<number | null>(wantedItem ? Number(wantedItem) : null);
  const [loaded, setLoaded] = useState<{ id: number; data: string; version: number; write: boolean; app: GgbApp } | null>(null);
  const [reload, setReload] = useState(0);
  const [save, setSave] = useState<Save>('idle');
  const [stale, setStale] = useState<string | null>(null);
  const [info, setInfo] = useState('');
  const [error, setError] = useState('');
  const [picking, setPicking] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const version = useRef(0);
  const lastLocal = useRef(0);
  const queue = useRef<{ data: string; png: string } | null>(null);
  const saving = useRef(false);

  useEffect(() => {
    if (me === null) location.replace(href('/'));
  }, [me]);
  useEffect(() => {
    if (!info) return;
    const t = setTimeout(() => setInfo(''), 6000);
    return () => clearTimeout(t);
  }, [info]);

  const loadList = useCallback(
    () =>
      get<GgbList>(`/api/projects/${id}/geogebra`).then(
        (r) => {
          setList(r);
          setScope((cur) => cur ?? (wantedScope && r.scopes.some((x) => x.scope === wantedScope) ? wantedScope : (r.scopes[0]?.scope ?? null)));
        },
        (e) => setError(e instanceof Error ? e.message : String(e)),
      ),
    [id, wantedScope],
  );
  useEffect(() => {
    if (!Number.isInteger(id) || !me) return;
    get<ProjectView>(`/api/projects/${id}`).then(setProject, () => setProject(null));
    void loadList();
  }, [id, me, loadList]);

  const current = list?.scopes.find((x) => x.scope === scope) ?? null;
  // ohne Wahl: die zuletzt geänderte Konstruktion des Bereichs
  useEffect(() => {
    if (!current) return;
    if (itemId !== null && current.items.some((x) => x.id === itemId)) return;
    const last = [...current.items].sort((a, b) => b.updatedAt - a.updatedAt)[0];
    setItemId(last?.id ?? null);
  }, [current, itemId]);

  // Stand der gewählten Konstruktion holen
  useEffect(() => {
    if (!scope || itemId === null || !current?.items.some((x) => x.id === itemId)) {
      setLoaded(null);
      return;
    }
    let off = false;
    get<{ item: GgbItem; data: string; write: boolean }>(`/api/projects/${id}/geogebra/${encodeURIComponent(scope)}/${itemId}`).then(
      (r) => {
        if (off) return;
        version.current = r.item.version;
        queue.current = null;
        setLoaded({ id: r.item.id, data: r.data, version: r.item.version, write: r.write, app: r.item.app });
        setSave(r.item.version ? 'saved' : 'idle');
        setStale(null);
        const u = new URL(location.href);
        u.searchParams.set('bereich', scope);
        u.searchParams.set('k', String(r.item.id));
        history.replaceState(null, '', u);
      },
      (e) => !off && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      off = true;
    };
    // current ändert sich bei jeder Liste; geladen wird nur bei anderem Bereich, anderer Konstruktion oder Neu laden
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, scope, itemId, reload]);

  /** Speichern der Reihe nach: eine Anfrage zur Zeit, nur der neueste Stand wartet */
  const flush = useCallback(async () => {
    if (saving.current || !queue.current || !loaded || !scope) return;
    const next = queue.current;
    queue.current = null;
    saving.current = true;
    setSave('saving');
    try {
      const r = await put<{ version: number }>(`/api/projects/${id}/geogebra/${encodeURIComponent(scope)}/${loaded.id}`, { ...next, version: version.current });
      version.current = r.version;
      setSave('saved');
      setList((l) =>
        l && {
          ...l,
          scopes: l.scopes.map((x) => (x.scope !== scope ? x : { ...x, items: x.items.map((it) => (it.id === loaded.id ? { ...it, version: r.version, hasImage: !!next.png, updatedAt: Date.now(), by: me?.name ?? it.by } : it)) })),
        },
      );
    } catch (e) {
      setSave('error');
      if (e instanceof ApiError && e.status === 409) setStale('Jemand aus der Gruppe hat diese Konstruktion inzwischen gespeichert. Deine letzte Änderung ist nicht gespeichert.');
      else setInfo(e instanceof Error ? e.message : String(e));
    } finally {
      saving.current = false;
      if (queue.current) void flush();
    }
  }, [id, scope, loaded, me]);

  // Nachrichten aus dem GeoGebra-iframe
  useEffect(() => {
    if (!loaded) return;
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== frame.current?.contentWindow) return;
      const m = e.data as { geogebra?: string; base64?: string; png?: string; changed?: boolean; message?: string };
      if (m?.geogebra === 'ready') {
        frame.current?.contentWindow?.postMessage({ geogebra: 'init', app: loaded.app, base64: loaded.data, readOnly: !loaded.write, lang: 'de' }, location.origin);
      } else if (m?.geogebra === 'state' && m.changed && loaded.write && m.base64) {
        lastLocal.current = Date.now();
        queue.current = { data: m.base64, png: m.png ?? '' };
        void flush();
      } else if (m?.geogebra === 'error' && m.message) setError(m.message);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [loaded, flush]);

  // Änderungen anderer: Liste auffrischen; an der offenen Konstruktion nachladen, wenn man gerade nichts ändert
  useEffect(() => {
    if (!scope || !me || !Number.isInteger(id)) return;
    const so = projectSocket();
    const join = () => so.emit('geogebra:join', { projectId: id, scope });
    so.on('connect', join);
    so.on('geogebra', (e: { projectId: number; scope: string; id: number; by: number; version: number; gone: boolean }) => {
      if (e.projectId !== id || e.scope !== scope || e.by === me.id) return;
      void loadList();
      if (!loaded || e.id !== loaded.id || e.version <= version.current) return;
      if (e.gone) return setStale('Diese Konstruktion wurde gerade gelöscht.');
      if (Date.now() - lastLocal.current > 5000 && !queue.current && !saving.current) {
        setReload((n) => n + 1);
        setInfo('Jemand aus der Gruppe hat die Konstruktion geändert; du siehst den neuen Stand.');
      } else setStale('Jemand aus der Gruppe hat die Konstruktion gleichzeitig geändert.');
    });
    return () => {
      so.disconnect();
    };
  }, [id, scope, me, loaded, loadList]);

  async function create(app: GgbApp) {
    if (!scope) return;
    setPicking(false);
    try {
      const r = await post<{ id: number }>(`/api/projects/${id}/geogebra/${encodeURIComponent(scope)}`, { app });
      await loadList();
      setItemId(r.id);
    } catch (e) {
      setInfo(e instanceof Error ? e.message : String(e));
    }
  }
  async function rename(title: string) {
    setRenaming(null);
    if (!scope || itemId === null || !title.trim()) return;
    try {
      await patch(`/api/projects/${id}/geogebra/${encodeURIComponent(scope)}/${itemId}`, { title: title.trim() });
      await loadList();
    } catch (e) {
      setInfo(e instanceof Error ? e.message : String(e));
    }
  }
  async function remove() {
    const it = current?.items.find((x) => x.id === itemId);
    if (!scope || !it || !confirm(`„${it.title}“ löschen? Das lässt sich nicht rückgängig machen.`)) return;
    try {
      await del(`/api/projects/${id}/geogebra/${encodeURIComponent(scope)}/${it.id}`);
      setItemId(null);
      await loadList();
    } catch (e) {
      setInfo(e instanceof Error ? e.message : String(e));
    }
  }

  if (!me || !project) return <Topbar me={me ?? null} />;
  const write = !!list?.write;
  const item = current?.items.find((x) => x.id === itemId) ?? null;
  const picker = (
    <div className={s.apps}>
      {(Object.keys(GGB_APP_TITLE) as GgbApp[]).map((a) => (
        <button key={a} className={s.app} onClick={() => void create(a)}>
          <b>{GGB_APP_TITLE[a]}</b>
          <span>{GGB_APP_SUB[a]}</span>
        </button>
      ))}
    </div>
  );
  return (
    <ProjectShell
      me={me}
      project={project}
      where="GeoGebra"
      phase="research"
      fill
      info={{
        key: 'geogebra',
        title: 'GeoGebra',
        text: '## GeoGebra der Gruppe\nKonstruktionen und Funktionsgraphen, die alle in der Gruppe sehen und bearbeiten. Jede Änderung wird von selbst gespeichert.\n\n- Mit „Neu“ legt ihr weitere Konstruktionen an, z. B. eine je Aufgabe.\n- In der Folien-Präsentation fügt ihr eine Konstruktion als Bild ein; ein Doppelklick darauf holt den neuesten Stand.\n- GeoGebra läuft auf dem Schulserver, nichts geht an geogebra.org.',
      }}
      group={list && list.scopes.length > 1 && (
            <select
              className={s.select}
              value={scope ?? ''}
              onChange={(e) => {
                setScope(e.target.value);
                setItemId(null);
              }}
              title="GeoGebra welcher Gruppe?"
            >
              {list.scopes.map((x) => (
                <option key={x.scope} value={x.scope}>
                  {x.title}
                </option>
              ))}
            </select>
          )}
      actions={
        <>
          {item && loaded?.write && (
            <span className={s.save} title={save === 'error' ? 'Nicht gespeichert' : 'Wird von selbst gespeichert'}>
              {save === 'saving' ? 'speichert …' : save === 'saved' ? 'gespeichert ✓' : save === 'error' ? 'nicht gespeichert' : ''}
            </span>
          )}
          {!write && list && <span className={s.viewOnly} title="GeoGebra ist gerade nur zum Ansehen freigegeben">nur ansehen</span>}
          {current && current.items.length > 0 && (
            <select className={s.select} value={itemId ?? ''} onChange={(e) => setItemId(Number(e.target.value))} title="Konstruktion wählen">
              {current.items.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </select>
          )}
          {item && write && (
            <>
              <button className="btn icon" onClick={() => setRenaming(item.title)} title="Umbenennen" aria-label="Umbenennen">
                <Icon name="pen" size={15} />
              </button>
              <button className="btn icon" onClick={() => void remove()} title="Löschen" aria-label="Löschen">
                <Icon name="trash" size={15} />
              </button>
            </>
          )}
          {current && current.items.length > 0 && write && (
            <button className={`btn ${picking ? 'on' : ''}`} onClick={() => setPicking((v) => !v)} title="Weitere Konstruktion anlegen">
              Neu
            </button>
          )}
        </>
      }
    >
      <div className={s.area}>
        {error ? (
          <div className={`panel ${s.notice}`}>{error}</div>
        ) : list && !current ? (
          <div className={`panel ${s.notice}`}>{list.role === 'teacher' ? 'Noch keine Gruppen.' : 'Du bist noch keiner Gruppe zugeordnet.'}</div>
        ) : current && current.items.length === 0 ? (
          <div className={`panel ${s.notice} ${s.start}`}>
            {write ? (
              <>
                <h2>Erste Konstruktion anlegen</h2>
                <p className="muted">Womit wollt ihr arbeiten? Weitere Konstruktionen legt ihr später mit „Neu“ an.</p>
                {picker}
              </>
            ) : (
              <p>Hier gibt es noch keine Konstruktion.</p>
            )}
          </div>
        ) : (
          loaded && (
            <iframe
              key={`${loaded.id}-${reload}`}
              ref={frame}
              className={s.frame}
              src={`${BASE_PATH}/geogebra/editor.html`}
              title={item?.title ?? 'GeoGebra'}
              allow="fullscreen; clipboard-read; clipboard-write"
              allowFullScreen
            />
          )
        )}
        {picking && (
          <div className={s.back} onClick={(e) => e.target === e.currentTarget && setPicking(false)}>
            <div className={`panel ${s.dialog}`} role="dialog" aria-label="Neue Konstruktion">
              <h2>Neue Konstruktion</h2>
              {picker}
            </div>
          </div>
        )}
        {renaming !== null && (
          <div className={s.back} onClick={(e) => e.target === e.currentTarget && setRenaming(null)}>
            <form
              className={`panel ${s.dialog}`}
              onSubmit={(e) => {
                e.preventDefault();
                void rename(renaming);
              }}
            >
              <h2>Umbenennen</h2>
              <input className={s.input} autoFocus maxLength={200} value={renaming} onChange={(e) => setRenaming(e.target.value)} />
              <div className={s.row}>
                <button type="button" className="btn" onClick={() => setRenaming(null)}>
                  Abbrechen
                </button>
                <button className="btn primary">Speichern</button>
              </div>
            </form>
          </div>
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
                void loadList();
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
