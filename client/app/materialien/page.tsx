'use client';
/**
 * Materialien im Portal (Jo, 20. November 2026): eigene Sammlung einer Lehrkraft, unabhängig von Projekten. Sortieren
 * (eigene Reihenfolge, Titel, neueste, Art), Schlagworte vergeben und danach filtern, und in Projekte übernehmen: als
 * Kopie, für alle Lernenden, bestimmte Gruppen oder Einzelne, zum Beispiel als einführendes Material.
 * Gespeichert in der Werkstatt der Lehrkraft (siehe /werkzeuge).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { AddForm, CopyDialog, MaterialBody, OpenButtons, TagEditor, kindLabel, loadTargets, type Material, type Target } from '@/components/Materials';
import { PortalHead, PortalShell } from '@/components/PortalShell';
import { ApiError, del, get, href, patch, post } from '@/lib/api';
import { blankDoc } from '@/lib/blatt';
import { useMe, useQuery } from '@/lib/useMe';
import m from '../projekt/material/material.module.css';

/** Arbeitsblatt zur Auswahl für „Arbeitsblatt erstellen“ aus Autogra.fi */
interface AgSheet {
  pid: number;
  project: string;
  id: number;
  title: string;
  createdAt: number;
  body: string;
  ag: number | null;
}

type Sort = 'own' | 'title' | 'new' | 'kind';
const SORT_KEY = 'collegare-materialien-sortierung';

export default function Materialien() {
  const [me] = useMe();
  const neu = useQuery('neu');
  // Aus Autogra.fi „Arbeitsblatt erstellen“ (Wunsch Jo, 10. Dezember 2026): ?neu=blatt&autografi=<Aufgabe>&titel=…
  const agParam = useQuery('autografi');
  const agTitle = useQuery('titel');
  const agOrig = useQuery('original');
  const agOrigTitle = useQuery('original_titel');
  const [agBusy, setAgBusy] = useState(false);
  const agDone = useRef(false);
  const [agSheets, setAgSheets] = useState<AgSheet[] | null>(null);
  const [agPick, setAgPick] = useState('neu');
  const [w, setW] = useState<number | null>(null);
  const [maxMb, setMaxMb] = useState(50);
  const [list, setList] = useState<Material[] | null>(null);
  const [targets, setTargets] = useState<Target[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ text: string; projectId: number } | null>(null);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [adding, setAdding] = useState(false);
  const [sort, setSort] = useState<Sort>('own');
  const [tag, setTag] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [sharing, setSharing] = useState<Material | null>(null);

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : String(e));
  const load = async (id = w) => {
    if (id !== null) await get<{ materials: Material[] }>(`/api/projects/${id}/materials`).then((r) => setList(r.materials), fail);
  };

  useEffect(() => {
    try {
      const s = localStorage.getItem(SORT_KEY) as Sort | null;
      if (s) setSort(s);
    } catch {}
  }, []);
  useEffect(() => setAdding(!!neu && !agParam), [neu, agParam]);
  useEffect(() => {
    if (me === null) location.replace(href('/'));
    if (!me) return;
    get<{ projectId: number }>('/api/werkstatt').then((r) => {
      setW(r.projectId);
      void load(r.projectId);
      get<{ settings: { maxFileMb: number } }>(`/api/projects/${r.projectId}`).then((p) => setMaxMb(p.settings.maxFileMb), () => {});
    }, fail);
    loadTargets().then(setTargets, () => {});
  }, [me]);

  /**
   * „Arbeitsblatt erstellen“ aus Autogra.fi (Wunsch Jo, 10. Dezember 2026): Auswahl „Neues Blatt“ oder „Vorhandenes
   * Blatt verwenden“ (alle Blätter aus den Materialien und den Projekten der Lehrkraft), danach öffnet der Editor.
   * Vorausgewählt: das schon mit der Aufgabe verbundene Blatt, in einer Nachschrift (&original=…) das Blatt der
   * Originalklausur (verbunden über doc.ag, ersatzweise gleicher Titel), sonst „Neu“.
   */
  useEffect(() => {
    const aid = Number(agParam);
    if (!aid || neu !== 'blatt' || w === null || !list || agDone.current) return;
    agDone.current = true;
    setAgBusy(true);
    const sheets = async (pid: number, ptitle: string, mats: Material[]): Promise<AgSheet[]> => {
      const blatts = mats.filter((x) => x.kind === 'blatt');
      const pages = await Promise.all(blatts.map((x) => get<{ page: { id: number; title: string; body: string } }>(`/api/projects/${pid}/materials/${x.id}`).then((r) => r.page, () => null)));
      return pages.flatMap((p, i) => {
        if (!p) return [];
        try {
          return [{ pid, project: ptitle, id: p.id, title: p.title, createdAt: blatts[i].createdAt, body: p.body, ag: (JSON.parse(p.body || '{}') as { ag?: { assessment?: number } }).ag?.assessment ?? null }];
        } catch {
          return [];
        }
      });
    };
    void (async () => {
      try {
        let all = await sheets(w, '', list);
        for (const t of targets.length ? targets : await loadTargets().catch(() => [] as Target[])) {
          if (t.id === w) continue;
          const mats = await get<{ materials: Material[] }>(`/api/projects/${t.id}/materials`).then((r) => r.materials, () => [] as Material[]);
          all = all.concat(await sheets(t.id, t.title, mats));
        }
        all.sort((a, b) => b.createdAt - a.createdAt);
        const orig = Number(agOrig) || 0;
        const origTitle = (agOrigTitle ?? '').trim();
        const pre =
          all.find((x) => x.ag === aid) ??
          (orig ? all.find((x) => x.ag === orig) ?? (origTitle ? all.find((x) => x.title.trim() === origTitle) : undefined) : undefined);
        setAgSheets(all);
        setAgPick(pre ? `${pre.pid}:${pre.id}` : 'neu');
        setAgBusy(false);
      } catch (e) {
        setAgBusy(false);
        fail(e);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agParam, neu, w, list]);

  /** Auswahl ausführen: neues Blatt, verbundenes öffnen, unverbundenes verbinden (nicht in der Nachschrift) oder kopieren. */
  async function agOpen() {
    const aid = Number(agParam);
    if (!aid || w === null || !agSheets) return;
    setAgBusy(true);
    const open = (pid: number, mid: number) => location.replace(href(`/projekt/material/blatt/?id=${pid}&m=${mid}`));
    try {
      const title = (agTitle ?? '').trim().slice(0, 200) || 'Arbeitsblatt';
      const src = agSheets.find((x) => `${x.pid}:${x.id}` === agPick);
      if (src && src.ag === aid) return open(src.pid, src.id);
      if (src && src.ag === null && !agOrig) {
        // eigener Entwurf ohne Verbindung: diesen verbinden, keine Kopie
        const doc = { ...(JSON.parse(src.body || '{}') as object), ag: { assessment: aid, title } };
        await patch(`/api/projects/${src.pid}/materials/${src.id}`, { body: JSON.stringify(doc) });
        return open(src.pid, src.id);
      }
      let body: string;
      if (src) body = JSON.stringify({ ...(JSON.parse(src.body || '{}') as object), ag: { assessment: aid, title } });
      else {
        const doc = blankDoc(title);
        doc.ag = { assessment: aid, title };
        doc.page.header.qr = 'first';
        body = JSON.stringify(doc);
      }
      const pid = src?.pid ?? w;
      const note = src ? `Kopie von „${src.title}“ für ${agOrig ? 'die Nachschrift' : 'eine Aufgabe'} in Autogra.fi` : 'Zur Aufgabe in Autogra.fi';
      const r = await post<{ id: number }>(`/api/projects/${pid}/materials/page`, { kind: 'blatt', title, note, visible: pid === w, body });
      open(pid, r.id);
    } catch (e) {
      setAgBusy(false);
      fail(e);
    }
  }

  const allTags = useMemo(() => [...new Set((list ?? []).flatMap((x) => x.tags))].sort((a, b) => a.localeCompare(b, 'de')), [list]);
  const shown = useMemo(() => {
    let l = [...(list ?? [])];
    if (tag) l = l.filter((x) => x.tags.includes(tag));
    const needle = q.trim().toLowerCase();
    if (needle) l = l.filter((x) => (x.title + ' ' + x.note + ' ' + x.tags.join(' ')).toLowerCase().includes(needle));
    if (sort === 'title') l.sort((a, b) => a.title.localeCompare(b.title, 'de'));
    if (sort === 'new') l.sort((a, b) => b.createdAt - a.createdAt);
    if (sort === 'kind') l.sort((a, b) => kindLabel(a).localeCompare(kindLabel(b), 'de') || a.title.localeCompare(b.title, 'de'));
    return l;
  }, [list, tag, q, sort]);
  const canMove = sort === 'own' && !tag && !q.trim();

  function pickSort(s: Sort) {
    setSort(s);
    try {
      localStorage.setItem(SORT_KEY, s);
    } catch {}
  }

  async function move(i: number, d: -1 | 1) {
    if (!list || w === null) return;
    const next = [...list];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    setList(next);
    await patch(`/api/projects/${w}/materials/${x.id}`, { order: next.map((y) => y.id) }).catch(fail);
  }

  async function setTags(x: Material, tags: string[]) {
    if (w === null) return;
    setList((l) => l?.map((y) => (y.id === x.id ? { ...y, tags } : y)) ?? l);
    await patch(`/api/projects/${w}/materials/${x.id}`, { tags }).catch(fail);
  }

  async function rename(x: Material) {
    const title = prompt('Titel', x.title);
    if (title === null || w === null) return;
    const note = prompt('Hinweis für die Lernenden (optional)', x.note);
    await patch(`/api/projects/${w}/materials/${x.id}`, { title, note: note ?? x.note }).then(() => load(), fail);
  }

  async function remove(x: Material) {
    if (w === null || !confirm(`„${x.title}“ aus deinen Materialien löschen? Kopien in Projekten bleiben erhalten.`)) return;
    await del(`/api/projects/${w}/materials/${x.id}`).then(() => load(), fail);
  }

  const toggle = (id: number) => setOpen((o) => (o.has(id) ? new Set([...o].filter((y) => y !== id)) : new Set([...o, id])));

  if (!me) return null;
  return (
    <PortalShell me={me} active="materials">
      <PortalHead icon="library" title="Materialien" sub="Deine Sammlung für den Unterricht: einmal anlegen, sortieren und verschlagworten, dann in beliebig viele Projekte übernehmen.">
        <button className={`btn ${adding ? 'on' : 'primary'}`} onClick={() => setAdding((a) => !a)}>
          <Icon name="pen" size={15} /> Neues Material
        </button>
      </PortalHead>
      <div className={m.wrap} style={{ maxWidth: 980, margin: 0, padding: 0 }}>
        {error && <div className="error">{error}</div>}
        {agBusy && <div className="notice">Arbeitsblatt zu „{agTitle || 'Aufgabe aus Autogra.fi'}“ wird vorbereitet …</div>}
        {agSheets && !agBusy && (
          <div className="modal-bg" onPointerDown={(e) => e.target === e.currentTarget && setAgSheets(null)}>
            <div className="modal" role="dialog" aria-label="Arbeitsblatt für Autogra.fi">
              <h2>{agOrig ? 'Arbeitsblatt der Nachschrift' : 'Arbeitsblatt erstellen'}</h2>
              <p className="muted">
                Für „{agTitle || 'Aufgabe aus Autogra.fi'}“. Das Blatt wird mit dieser Aufgabe verbunden: Punkte gehen beim Speichern in ihre Bewertung, der Druckdialog wählt sie aus.
              </p>
              <label className="row" style={{ gap: 8 }}>
                <input type="radio" checked={agPick === 'neu'} onChange={() => setAgPick('neu')} /> Neues Blatt anlegen
              </label>
              <label className="row" style={{ gap: 8, alignItems: 'center' }}>
                <input type="radio" checked={agPick !== 'neu'} disabled={!agSheets.length} onChange={() => agSheets[0] && setAgPick(`${agSheets[0].pid}:${agSheets[0].id}`)} /> {agOrig ? 'Blatt kopieren:' : 'Vorhandenes Blatt verwenden:'}
                <select className="input" style={{ flex: 1, minWidth: 0 }} value={agPick === 'neu' ? '' : agPick} disabled={!agSheets.length} onChange={(e) => setAgPick(e.target.value || 'neu')}>
                  {agPick === 'neu' && <option value="">{agSheets.length ? '– Blatt wählen –' : 'noch keine Blätter'}</option>}
                  {agSheets.map((x) => (
                    <option key={`${x.pid}:${x.id}`} value={`${x.pid}:${x.id}`}>
                      {x.title || 'Ohne Titel'}
                      {x.project ? ` (${x.project})` : ''}
                      {x.ag === Number(agParam) ? ' · schon verbunden' : x.ag !== null && x.ag === Number(agOrig) ? ' · Originalklausur' : ''}
                    </option>
                  ))}
                </select>
              </label>
              {(() => {
                const src = agSheets.find((x) => `${x.pid}:${x.id}` === agPick);
                const what = !src ? 'Ein leeres Blatt mit QR-Code wird angelegt.' : src.ag === Number(agParam) ? 'Dieses Blatt ist schon verbunden und wird geöffnet.' : src.ag === null && !agOrig ? 'Dieses Blatt wird verbunden und geöffnet.' : 'Eine Kopie wird angelegt und verbunden; das gewählte Blatt bleibt unverändert.';
                return <p className="muted">{what}</p>;
              })()}
              <div className="row">
                <span className="grow" />
                <button className="btn" onClick={() => setAgSheets(null)}>
                  Abbrechen
                </button>
                <button className="btn primary" onClick={() => void agOpen()}>
                  Editor öffnen
                </button>
              </div>
            </div>
          </div>
        )}
        {notice && (
          <div className="notice">
            {notice.text}{' '}
            <a href={href(`/projekt/material/?id=${notice.projectId}`)}>
              <strong>Im Projekt ansehen</strong>
            </a>
          </div>
        )}
        {adding && w !== null && <AddForm projectId={w} maxMb={maxMb} library initial={neu === 'blatt' || neu === 'uebung' || neu === 'audio' ? neu : neu === 'zine' || neu === 'broschuere' || neu === 'poster' || neu === 'flyer' || neu === 'layout' ? 'layout' : 'page'} initialLayout={neu === 'zine' || neu === 'broschuere' || neu === 'flyer' ? neu : 'poster'} onAdded={() => (setError(''), setAdding(false), void load())} onError={fail} />}

        {list && list.length > 0 && (
          <div className={m.toolbar}>
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Suchen in Titel, Hinweis, Schlagworten" aria-label="Suchen" />
            <div className="seg" role="group" aria-label="Sortierung">
              {(
                [
                  ['own', 'Eigene Reihenfolge'],
                  ['title', 'Titel'],
                  ['new', 'Neueste'],
                  ['kind', 'Art'],
                ] as const
              ).map(([k, l]) => (
                <button key={k} className={`btn ${sort === k ? 'on' : ''}`} onClick={() => pickSort(k)}>
                  {l}
                </button>
              ))}
            </div>
          </div>
        )}
        {allTags.length > 0 && (
          <div className={m.tags}>
            <Icon name="tag" size={14} />
            <button className={`${m.tag} ${tag === null ? m.on : ''}`} onClick={() => setTag(null)}>
              alle
            </button>
            {allTags.map((x) => (
              <button key={x} className={`${m.tag} ${tag === x ? m.on : ''}`} onClick={() => setTag(tag === x ? null : x)}>
                {x}
              </button>
            ))}
          </div>
        )}

        {list && list.length === 0 && !adding && (
          <p className="muted">
            Noch kein Material. Leg mit „Neues Material“ eine Lernseite an, verlinke eine Webseite oder ein Video oder lade eine Datei hoch. Die Werkzeuge zum Ausprobieren
            findest du unter <a href={href('/werkzeuge/')}>Werkzeuge</a>.
          </p>
        )}
        {list && list.length > 0 && shown.length === 0 && <p className="muted">Nichts gefunden.</p>}
        <ol className={m.list}>
          {w !== null &&
            shown.map((x) => {
              const i = list!.indexOf(x);
              return (
                <li key={x.id} className={`panel ${m.item}`}>
                  <div className={m.row}>
                    <span className={m.kind}>{kindLabel(x)}</span>
                    <strong className={m.title}>{x.title}</strong>
                    <span className="grow" />
                    <OpenButtons projectId={w} x={x} canEdit open={open.has(x.id)} onToggle={() => toggle(x.id)} />
                    <button className="btn primary" onClick={() => setSharing(x)} title="Als Kopie in ein Projekt übernehmen, für alle, bestimmte Gruppen oder Einzelne">
                      <Icon name="share" size={14} /> In Projekt übernehmen
                    </button>
                    <span className={m.tools}>
                      {canMove && (
                        <>
                          <button className="btn icon" disabled={i === 0} onClick={() => move(i, -1)} title="Nach oben" aria-label="Nach oben">
                            ↑
                          </button>
                          <button className="btn icon" disabled={i === list!.length - 1} onClick={() => move(i, 1)} title="Nach unten" aria-label="Nach unten">
                            ↓
                          </button>
                        </>
                      )}
                      <button className="btn icon" onClick={() => rename(x)} title="Titel und Hinweis ändern" aria-label="Bearbeiten">
                        <Icon name="pen" size={14} />
                      </button>
                      <button className="btn icon" onClick={() => remove(x)} title="Löschen" aria-label="Löschen">
                        <Icon name="close" size={14} />
                      </button>
                    </span>
                  </div>
                  <TagEditor tags={x.tags} all={allTags} onChange={(tags) => setTags(x, tags)} />
                  <MaterialBody projectId={w} x={x} open={open.has(x.id)} />
                </li>
              );
            })}
        </ol>
      </div>
      {sharing && w !== null && (
        <CopyDialog
          werkstatt={w}
          item={sharing}
          targets={targets}
          onClose={() => setSharing(null)}
          onDone={(text, projectId) => (setSharing(null), setNotice({ text, projectId }))}
          onError={fail}
        />
      )}
    </PortalShell>
  );
}
