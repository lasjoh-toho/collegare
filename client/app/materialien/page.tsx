'use client';
/**
 * Materialien im Portal (Jo, 20. November 2026): eigene Sammlung einer Lehrkraft, unabhängig von Projekten. Sortieren
 * (eigene Reihenfolge, Titel, neueste, Art), Schlagworte vergeben und danach filtern, und in Projekte übernehmen: als
 * Kopie, für alle Lernenden, bestimmte Gruppen oder Einzelne, zum Beispiel als einführendes Material.
 * Gespeichert in der Werkstatt der Lehrkraft (siehe /werkzeuge).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { AddForm, CopyDialog, KINDS, KindIcon, TagEditor, fileUrl, kindKey, kindLabel, loadTargets, mb, type KindKey, type Material, type Target } from '@/components/Materials';
import { PortalHead, PortalShell } from '@/components/PortalShell';
import { ApiError, del, get, href, patch, post } from '@/lib/api';
import { blankDoc } from '@/lib/blatt';
import { useMe, useQuery } from '@/lib/useMe';
import m from '../projekt/material/material.module.css';
import o from './materialien.module.css';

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
type Since = 'all' | 'week' | 'month' | 'half' | 'year';
const SINCE: [Since, string, number][] = [
  ['all', 'Jederzeit', 0],
  ['week', 'Letzte 7 Tage', 7],
  ['month', 'Letzte 30 Tage', 30],
  ['half', 'Letztes halbes Jahr', 182],
  ['year', 'Letztes Jahr', 365],
];
const DAY = 24 * 60 * 60 * 1000;
/** Seiten zu 40 Einträgen (Jo, 26. Dezember 2026); Suche und Filter gehen über alle Einträge */
const PAGE = 40;
// neuer Schlüssel: Standard ist seit 26. Dezember 2026 „Neueste“ (Jo), alte gespeicherte „Eigene Reihenfolge“ gilt nicht mehr
const SORT_KEY = 'collegare-materialien-sortierung-2';

/** Material aus der eigenen Sammlung (project null) oder aus einem Projekt, in dem die Person Lehrkraft ist */
type Row = Material & { projectId: number; project: string | null; mine: boolean };
type Scope = 'all' | 'with' | 'without';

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
  const [list, setList] = useState<Row[] | null>(null);
  const [targets, setTargets] = useState<Target[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ text: string; projectId: number } | null>(null);
  const [adding, setAdding] = useState(false);
  const [sort, setSort] = useState<Sort>('new');
  const [tag, setTag] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [sharing, setSharing] = useState<Row | null>(null);
  // Materialübersicht (Jo, 25. Dezember 2026): Klick auf eine Zeile öffnet die Auswahl, Stift bearbeitet Titel und Kommentar
  const [chosen, setChosen] = useState<Row | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [deep, setDeep] = useState(false);
  const [deepIds, setDeepIds] = useState<number[] | null>(null);
  // Filter (Jo, 26. Dezember 2026): mit Projekt, ohne Projekt, eigene, für Lernende freigegeben
  const [scope, setScope] = useState<Scope>('all');
  const [onlyMine, setOnlyMine] = useState(false);
  const [onlyVisible, setOnlyVisible] = useState(false);
  const [kinds, setKinds] = useState<Set<KindKey>>(new Set());
  const [since, setSince] = useState<Since>('all');
  const [copies, setCopies] = useState<{ sourceId: number; projectId: number; title: string }[]>([]);
  const [drag, setDrag] = useState<number | null>(null);
  const [page, setPage] = useState(0);

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : String(e));
  /** Eigene Sammlung und das Material aller eigenen Projekte (Jo, 26. Dezember 2026: auch Übungen aus Projekten finden) */
  const load = async (_id?: number) => {
    await get<{ materials: Row[] }>('/api/werkstatt/alle').then((r) => setList(r.materials), fail);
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
    loadCopies();
  }, [me]);

  const loadCopies = () => void get<{ copies: { sourceId: number; projectId: number; title: string }[] }>('/api/werkstatt/uebernommen').then((r) => setCopies(r.copies), () => {});

  /** Suche im Inhalt erst, wenn angehakt (Jo: zuerst Schlagworte und Kommentare, dann Wörter in den Materialien) */
  useEffect(() => {
    const needle = q.trim();
    if (!deep || !needle || w === null) return setDeepIds(null);
    const pids = [...new Set((list ?? []).map((x) => x.projectId))];
    const t = setTimeout(
      () =>
        void Promise.all(pids.map((pid) => get<{ ids: number[] }>(`/api/projects/${pid}/materials/suche?q=${encodeURIComponent(needle)}`).then((r) => r.ids, () => [] as number[]))).then(
          (r) => setDeepIds(r.flat()),
          fail,
        ),
      250,
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deep, q, w, list]);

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
        let all = await sheets(w, '', list.filter((x) => x.projectId === w));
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
  const sharedIn = useMemo(() => {
    const by = new Map<number, string[]>();
    for (const c of copies) by.set(c.sourceId, [...new Set([...(by.get(c.sourceId) ?? []), c.title])]);
    return by;
  }, [copies]);
  const subjects = useMemo(() => [...new Set((list ?? []).map((x) => (x.subject ?? '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de')), [list]);
  const presentKinds = useMemo(() => (Object.keys(KINDS) as KindKey[]).filter((k) => (list ?? []).some((x) => kindKey(x) === k)), [list]);
  /**
   * Suche (Jo, 25. Dezember 2026): zuerst Treffer in Schlagworten und Kommentaren, dann im Titel, mit Haken
   * „auch im Inhalt“ zuletzt Materialien, in deren Text die Wörter vorkommen.
   */
  const { shown, deepFrom } = useMemo(() => {
    let l = [...(list ?? [])];
    if (tag) l = l.filter((x) => x.tags.includes(tag));
    if (scope === 'with') l = l.filter((x) => x.project !== null);
    if (scope === 'without') l = l.filter((x) => x.project === null);
    if (onlyMine) l = l.filter((x) => x.mine);
    if (onlyVisible) l = l.filter((x) => x.project !== null && x.visible);
    if (kinds.size) l = l.filter((x) => kinds.has(kindKey(x)));
    const days = SINCE.find((s) => s[0] === since)?.[2] ?? 0;
    if (days) l = l.filter((x) => x.createdAt >= Date.now() - days * DAY);
    if (sort === 'title') l.sort((a, b) => a.title.localeCompare(b.title, 'de'));
    if (sort === 'new') l.sort((a, b) => b.createdAt - a.createdAt);
    if (sort === 'kind') l.sort((a, b) => kindLabel(a).localeCompare(kindLabel(b), 'de') || a.title.localeCompare(b.title, 'de'));
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return { shown: l, deepFrom: -1 };
    const has = (text: string) => words.every((wd) => text.toLowerCase().includes(wd));
    const meta = l.filter((x) => has(x.tags.join(' ') + ' ' + x.note + ' ' + (x.subject ?? '') + ' ' + (x.grade ?? '')));
    const titled = l.filter((x) => !meta.includes(x) && has(x.title + ' ' + x.tags.join(' ') + ' ' + x.note + ' ' + (x.subject ?? '') + ' ' + (x.grade ?? '')));
    const inner = deep && deepIds ? l.filter((x) => deepIds.includes(x.id) && !meta.includes(x) && !titled.includes(x)) : [];
    return { shown: [...meta, ...titled, ...inner], deepFrom: inner.length ? meta.length + titled.length : -1 };
  }, [list, tag, q, sort, scope, onlyMine, onlyVisible, kinds, since, deep, deepIds]);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const pageNo = Math.min(page, pages - 1);
  const visible = shown.slice(pageNo * PAGE, pageNo * PAGE + PAGE);
  // neue Suche oder neuer Filter: zurück auf Seite 1
  useEffect(() => setPage(0), [tag, q, sort, scope, onlyMine, onlyVisible, kinds, since, deep]);
  const filtered = !!(tag || q.trim() || scope !== 'all' || onlyMine || onlyVisible || kinds.size || since !== 'all');
  const canMove = sort === 'own' && !filtered;

  function pickSort(s: Sort) {
    setSort(s);
    try {
      localStorage.setItem(SORT_KEY, s);
    } catch {}
  }

  /** Eigene Reihenfolge durch Ziehen einer Zeile (ersetzt die Pfeile, die Zeile hat nur noch Stift und ×) */
  async function moveTo(from: number, to: number) {
    if (!list || from === to || list[from].projectId !== list[to].projectId) return;
    const next = [...list];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    setList(next);
    await patch(`/api/projects/${x.projectId}/materials/${x.id}`, { order: next.filter((y) => y.projectId === x.projectId).map((y) => y.id) }).catch(fail);
  }

  async function setTags(x: Row, tags: string[]) {
    setList((l) => l?.map((y) => (y.id === x.id ? { ...y, tags } : y)) ?? l);
    await patch(`/api/projects/${x.projectId}/materials/${x.id}`, { tags }).catch(fail);
  }

  async function saveText(x: Row, title: string, note: string) {
    setEditing(null);
    title = title.trim() || x.title;
    if (title === x.title && note === x.note) return;
    setList((l) => l?.map((y) => (y.id === x.id ? { ...y, title, note } : y)) ?? l);
    await patch(`/api/projects/${x.projectId}/materials/${x.id}`, { title, note }).catch(fail);
  }

  /** Einstellungen aus dem Fenster der Karte speichern */
  async function saveFields(x: Row, f: Fields) {
    const next = { ...f, title: f.title.trim() || x.title, subject: f.subject.trim(), grade: f.grade.trim() };
    setList((l) => l?.map((y) => (y.id === x.id ? { ...y, ...next } : y)) ?? l);
    await patch(`/api/projects/${x.projectId}/materials/${x.id}`, next).catch(fail);
  }

  async function remove(x: Row) {
    const ask = x.project ? `„${x.title}“ aus dem Projekt „${x.project}“ löschen? Lernende sehen es dann dort nicht mehr.` : `„${x.title}“ aus deinen Materialien löschen? Kopien in Projekten bleiben erhalten.`;
    if (!confirm(ask)) return;
    await del(`/api/projects/${x.projectId}/materials/${x.id}`).then(() => (load(), loadCopies()), fail);
  }

  /** „Kopie bearbeiten“: Kopie in den eigenen Materialien anlegen und gleich im Editor öffnen */
  async function editCopy(x: Row) {
    const pid = x.projectId;
    try {
      // die Kopie bleibt, wo das Original liegt; im Projekt zuerst unsichtbar für Lernende
      const r = await post<{ id: number }>(`/api/projects/${pid}/materials/${x.id}/kopieren`, { to: pid, visible: pid === w, audience: x.audience });
      await patch(`/api/projects/${pid}/materials/${r.id}`, { title: `${x.title} (Kopie)`.slice(0, 200) });
      const url = editUrl(pid, { ...x, id: r.id });
      if (url) location.href = url;
      else {
        setChosen(null);
        await load();
        setEditing(r.id);
      }
    } catch (e) {
      fail(e);
    }
  }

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
          <div className={o.filters}>
            <div className={o.searchRow}>
              <span className={o.search}>
                <Icon name="search" size={15} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Schlagworte, Kommentare, Titel" aria-label="Suchen" />
              </span>
              <label className={m.check} title="Zusätzlich Wörter im Text der Lernseiten, Blätter, Übungen und Layouts suchen">
                <input type="checkbox" checked={deep} onChange={(e) => setDeep(e.target.checked)} /> auch im Inhalt
              </label>
              <span className="grow" />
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
            <div className={o.filterRow} role="group" aria-label="Filter">
              <div className="seg" role="group" aria-label="Projekt">
                {(
                  [
                    ['all', 'Alle', 'Deine Sammlung und das Material deiner Projekte'],
                    ['with', 'Mit Projekt', 'Material, das in einem deiner Projekte liegt'],
                    ['without', 'Ohne Projekt', 'Nur deine eigene Sammlung'],
                  ] as const
                ).map(([k, l, t]) => (
                  <button key={k} className={`btn ${scope === k ? 'on' : ''}`} onClick={() => setScope(k)} title={t}>
                    {l}
                  </button>
                ))}
              </div>
              <button className={`${o.chip} ${onlyMine ? o.on : ''}`} onClick={() => setOnlyMine((v) => !v)} aria-pressed={onlyMine} title="Nur Material, das du selbst angelegt hast">
                <Icon name="pen" size={13} /> Eigene
              </button>
              <button className={`${o.chip} ${onlyVisible ? o.on : ''}`} onClick={() => setOnlyVisible((v) => !v)} aria-pressed={onlyVisible} title="Nur Material in Projekten, das die Lernenden dort sehen">
                <Icon name="eye" size={13} /> Für Lernende freigegeben
              </button>
              <span className={o.sep} />
              {presentKinds.map((k) => (
                <button key={k} className={`${o.chip} ${kinds.has(k) ? o.on : ''}`} onClick={() => setKinds((s) => (s.has(k) ? new Set([...s].filter((y) => y !== k)) : new Set([...s, k])))} aria-pressed={kinds.has(k)}>
                  <KindIcon k={k} size={16} /> {KINDS[k].label}
                </button>
              ))}
              <span className={o.sep} />
              <select className={o.since} value={since} onChange={(e) => setSince(e.target.value as Since)} aria-label="Zeitraum">
                {SINCE.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
              {allTags.length > 0 && <span className={o.sep} />}
              {allTags.map((x) => (
                <button key={x} className={`${m.tag} ${tag === x ? m.on : ''}`} onClick={() => setTag(tag === x ? null : x)}>
                  {x}
                </button>
              ))}
              {filtered && (
                <button className={o.reset} onClick={() => (setTag(null), setQ(''), setScope('all'), setOnlyMine(false), setOnlyVisible(false), setKinds(new Set()), setSince('all'))}>
                  Filter zurücksetzen
                </button>
              )}
            </div>
          </div>
        )}

        {list && list.length === 0 && !adding && (
          <p className="muted">
            Noch kein Material. Leg mit „Neues Material“ eine Lernseite an, verlinke eine Webseite oder ein Video oder lade eine Datei hoch. Die Werkzeuge zum Ausprobieren
            findest du unter <a href={href('/werkzeuge/')}>Werkzeuge</a>.
          </p>
        )}
        {list && list.length > 0 && shown.length === 0 && <p className="muted">Nichts gefunden.{q.trim() && !deep ? ' Mit „auch im Inhalt“ wird auch im Text der Materialien gesucht.' : ''}</p>}
        <ol className={o.list}>
          {w !== null &&
            visible.map((x, k0) => {
              const n = pageNo * PAGE + k0;
              const i = list!.indexOf(x);
              const k = kindKey(x);
              const ed = editing === x.id;
              return (
                <li
                  key={x.id}
                  className={`${o.item} ${drag === i ? o.dragging : ''}`}
                  style={{ ['--k' as string]: KINDS[k].color }}
                  data-first-deep={n === deepFrom || undefined}
                  role={ed ? undefined : 'button'}
                  tabIndex={ed ? undefined : 0}
                  onClick={(e) => !ed && !(e.target as HTMLElement).closest('button, input, a, textarea') && setChosen(x)}
                  onKeyDown={(e) => !ed && e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setChosen(x))}
                  draggable={canMove && !ed}
                  onDragStart={() => setDrag(i)}
                  onDragEnd={() => setDrag(null)}
                  onDragOver={(e) => canMove && drag !== null && list![drag].projectId === x.projectId && e.preventDefault()}
                  onDrop={() => (drag !== null && void moveTo(drag, i), setDrag(null))}
                >
                  {n === deepFrom && <span className={o.deepLabel}>Im Inhalt gefunden</span>}
                  <div className={o.line}>
                    <KindIcon k={k} />
                    {ed ? (
                      <EditText x={x} onSave={(t, c) => void saveText(x, t, c)} onCancel={() => setEditing(null)} />
                    ) : (
                      <>
                        <strong className={o.title}>{x.title || 'Ohne Titel'}</strong>
                        <button className={o.pen} onClick={() => setEditing(x.id)} title="Titel und Kommentar ändern" aria-label="Titel und Kommentar ändern">
                          <Icon name="pen" size={14} />
                        </button>
                      </>
                    )}
                    {!ed && <span className="grow" />}
                    {x.project !== null && (
                      <span className={`${o.project} ${x.visible ? '' : o.hiddenProject}`} title={x.visible ? `Im Projekt „${x.project}“, für Lernende freigegeben` : `Im Projekt „${x.project}“, für Lernende noch unsichtbar`}>
                        <Icon name={x.visible ? 'eye' : 'eyeOff'} size={13} /> {x.project}
                      </span>
                    )}
                    <button className={o.del} onClick={() => remove(x)} title="Löschen" aria-label="Löschen">
                      <Icon name="close" size={14} />
                    </button>
                  </div>
                  {!ed && (
                    <div className={o.meta}>
                      <TagEditor compact tags={x.tags} all={allTags} onChange={(tags) => setTags(x, tags)} />
                      {x.note && <span className={o.comment}>{x.note}</span>}
                    </div>
                  )}
                </li>
              );
            })}
        </ol>
        {pages > 1 && (
          <nav className={o.pager} aria-label="Seiten">
            <button className="btn" disabled={pageNo === 0} onClick={() => (setPage(pageNo - 1), scrollTo({ top: 0 }))} aria-label="Vorige Seite">
              ‹
            </button>
            {Array.from({ length: pages }, (_, i) => i)
              .filter((i) => i === 0 || i === pages - 1 || Math.abs(i - pageNo) <= 2)
              .map((i, j, arr) => (
                <span key={i} className={o.pageGroup}>
                  {j > 0 && i - arr[j - 1] > 1 && <span className="muted">…</span>}
                  <button className={`btn ${i === pageNo ? 'on' : ''}`} aria-current={i === pageNo ? 'page' : undefined} onClick={() => (setPage(i), scrollTo({ top: 0 }))}>
                    {i + 1}
                  </button>
                </span>
              ))}
            <button className="btn" disabled={pageNo === pages - 1} onClick={() => (setPage(pageNo + 1), scrollTo({ top: 0 }))} aria-label="Nächste Seite">
              ›
            </button>
            <span className="muted">
              {pageNo * PAGE + 1}–{Math.min(shown.length, pageNo * PAGE + PAGE)} von {shown.length}
            </span>
          </nav>
        )}
      </div>
      {sharing && (
        <CopyDialog
          werkstatt={sharing.projectId}
          item={sharing}
          targets={targets}
          onClose={() => setSharing(null)}
          onDone={(text, projectId) => (setSharing(null), setNotice({ text, projectId }), loadCopies(), void load())}
          onError={fail}
        />
      )}
      {chosen && (
        <ChoiceModal
          w={chosen.projectId}
          x={chosen}
          sharedIn={sharedIn.get(chosen.id) ?? []}
          onClose={() => setChosen(null)}
          onCopy={() => void editCopy(chosen)}
          allTags={allTags}
          subjects={subjects}
          onShare={() => (setSharing(chosen), setChosen(null))}
          onSave={(f) => void saveFields(chosen, f)}
        />
      )}
    </PortalShell>
  );
}

/** Adresse des Editors, falls das Material einen hat */
function editUrl(w: number, x: Material): string | null {
  if (x.kind === 'page') return href(`/projekt/material/seite/?id=${w}&m=${x.id}&bearbeiten=1`);
  if (x.kind === 'blatt') return href(`/projekt/material/blatt/?id=${w}&m=${x.id}`);
  if (x.kind === 'layout') return href(`/projekt/material/layout/?id=${w}&m=${x.id}`);
  if (x.kind === 'roh' || x.kind === 'entwurf') return href(`/projekt/material/roh/?id=${w}&m=${x.id}`);
  if (x.kind === 'uebung') return href(`/projekt/material/uebung/?id=${w}&m=${x.id}`);
  if ((x.mime ?? '').startsWith('audio/')) return href(`/projekt/material/audio/?id=${w}&m=${x.id}`);
  return null;
}

/** Ansehen ohne zu bearbeiten: Lesen, Ausprobieren, Webseite öffnen, Datei ansehen oder laden */
function viewLink(w: number, x: Material): { href: string; label: string; external?: boolean } | null {
  if (x.kind === 'page') return { href: href(`/projekt/material/seite/?id=${w}&m=${x.id}`), label: 'Lesen' };
  if (x.kind === 'uebung') return { href: href(`/projekt/material/uebung/?id=${w}&m=${x.id}&ausprobieren=1`), label: 'Ausprobieren' };
  if ((x.kind === 'link' || x.kind === 'video') && x.url) return { href: x.url, label: x.kind === 'video' ? 'Video öffnen' : 'Webseite öffnen', external: true };
  if (x.fileName) {
    const viewable = (x.mime ?? '').match(/^(image|video|audio)\//) || x.mime === 'application/pdf';
    return { href: fileUrl(w, x.id, !viewable), label: viewable ? 'Ansehen' : `Herunterladen (${mb(x.size)})`, external: !!viewable };
  }
  return null;
}

/** Titel und Kommentar in der Zeile ändern: Enter speichert, Escape bricht ab */
function EditText({ x, onSave, onCancel }: { x: Material; onSave: (title: string, note: string) => void; onCancel: () => void }) {
  const [title, setTitle] = useState(x.title);
  const [note, setNote] = useState(x.note);
  const key = (e: { key: string }) => {
    if (e.key === 'Enter') onSave(title, note);
    if (e.key === 'Escape') onCancel();
  };
  return (
    <span className={o.edit}>
      <input className="input" autoFocus value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} onKeyDown={key} aria-label="Titel" />
      <input className="input" value={note} maxLength={5000} onChange={(e) => setNote(e.target.value)} onKeyDown={key} placeholder="Kommentar" aria-label="Kommentar" />
      <button className="btn primary" onClick={() => onSave(title, note)}>
        Speichern
      </button>
      <button className="btn" onClick={onCancel}>
        Abbrechen
      </button>
    </span>
  );
}

/**
 * Fenster nach Klick auf eine Karte (Jo, 25./26. Dezember 2026): oben nebeneinander Bearbeiten, Kopie bearbeiten,
 * In Projekt übernehmen; darunter Titel, Schlagworte, Hinweis, Fach und Jahrgang einstellen. Arbeitsblätter bieten
 * beim Kopieren die drei Wege aus dem Blatt-Editor (mit Autogra.fi verbunden).
 */
type Fields = { title: string; note: string; tags: string[]; subject: string; grade: string };
const GRADES = ['5', '6', '7', '8', '9', '10', '11', '12', '13', 'E', 'Q1', 'Q2'];
function ChoiceModal({
  w,
  x,
  sharedIn,
  allTags,
  subjects,
  onClose,
  onCopy,
  onShare,
  onSave,
}: {
  w: number;
  x: Row;
  sharedIn: string[];
  allTags: string[];
  subjects: string[];
  onClose: () => void;
  onCopy: () => void;
  onShare: () => void;
  onSave: (f: Fields) => void;
}) {
  const [copyOpen, setCopyOpen] = useState(false);
  const [f, setF] = useState<Fields>({ title: x.title, note: x.note, tags: x.tags, subject: x.subject ?? '', grade: x.grade ?? '' });
  const edit = editUrl(w, x);
  const view = viewLink(w, x);
  const k = kindKey(x);
  const changed = f.title !== x.title || f.note !== x.note || f.subject !== (x.subject ?? '') || f.grade !== (x.grade ?? '') || f.tags.join(',') !== x.tags.join(',');
  // Schließen speichert, was geändert wurde (auch beim Wechsel in den Editor)
  const close = () => (changed && onSave(f), onClose());
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  });
  const sheetCopy = (c: string) => href(`/projekt/material/blatt/?id=${w}&m=${x.id}&kopie=${c}`);
  const go = () => changed && onSave(f);
  return (
    <div className="modal-bg" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className={`modal ${o.choice}`} role="dialog" aria-label={x.title}>
        <div className={o.choiceHead}>
          <KindIcon k={k} size={30} />
          <div>
            <h2>{f.title || 'Ohne Titel'}</h2>
            <small className="muted">
              {KINDS[k].label}
              {x.project ? ` · im Projekt „${x.project}“${x.visible ? ', für Lernende freigegeben' : ''}` : sharedIn.length > 0 ? ` · schon in ${sharedIn.join(', ')}` : ''}
            </small>
          </div>
        </div>
        <div className={o.actions}>
          {edit ? (
            <a className={o.action} href={edit} onClick={go}>
              <Icon name="pen" size={18} />
              <strong>Bearbeiten</strong>
            </a>
          ) : view ? (
            <a className={o.action} href={view.href} target={view.external ? '_blank' : undefined} rel={view.external ? 'noopener noreferrer' : undefined}>
              <Icon name="eye" size={18} />
              <strong>{view.label}</strong>
            </a>
          ) : null}
          <button className={`${o.action} ${copyOpen ? o.open : ''}`} onClick={() => (x.kind === 'blatt' ? setCopyOpen((v) => !v) : (go(), onCopy()))} aria-expanded={x.kind === 'blatt' ? copyOpen : undefined}>
            <Icon name="copy" size={18} />
            <strong>{edit ? 'Kopie bearbeiten' : 'Kopie anlegen'}</strong>
          </button>
          <button className={`${o.action} ${o.primary}`} onClick={() => (go(), onShare())}>
            <Icon name="share" size={18} />
            <strong>{x.project ? 'In anderes Projekt' : 'In Projekt übernehmen'}</strong>
          </button>
        </div>
        {copyOpen && (
          <div className={o.sub}>
            <a href={sheetCopy('blatt')} onClick={go}>
              Arbeitsblatt kopieren<small>gleicher Inhalt, z. B. für Gruppe B</small>
            </a>
            <a href={sheetCopy('nachschreiben')} onClick={go}>
              Für Nachschreibeklausur kopieren<small>mit der Ersatzklausur in Autogra.fi verbunden</small>
            </a>
            <a href={sheetCopy('klausur')} onClick={go}>
              Für neue Klausur kopieren<small>mit neuer Aufgabe in Autogra.fi</small>
            </a>
          </div>
        )}
        <div className={o.form}>
          <label className={o.wide}>
            <span>Titel</span>
            <input className="input" value={f.title} maxLength={200} onChange={(e) => setF({ ...f, title: e.target.value })} />
          </label>
          <label className={o.wide}>
            <span>Hinweis für die Lernenden</span>
            <textarea className="input" rows={2} value={f.note} maxLength={5000} onChange={(e) => setF({ ...f, note: e.target.value })} />
          </label>
          <label>
            <span>Fach</span>
            <input className="input" value={f.subject} maxLength={60} list="material-faecher" onChange={(e) => setF({ ...f, subject: e.target.value })} />
            <datalist id="material-faecher">
              {subjects.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </label>
          <label>
            <span>Jahrgang</span>
            <input className="input" value={f.grade} maxLength={30} list="material-jahrgaenge" onChange={(e) => setF({ ...f, grade: e.target.value })} />
            <datalist id="material-jahrgaenge">
              {GRADES.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </label>
          <div className={o.wide}>
            <span className={o.formLabel}>Schlagworte</span>
            <TagEditor compact tags={f.tags} all={allTags} onChange={(tags) => setF({ ...f, tags })} />
          </div>
        </div>
        <div className="row">
          {edit && view && (
            <a className="btn" href={view.href} target={view.external ? '_blank' : undefined} rel={view.external ? 'noopener noreferrer' : undefined} onClick={go}>
              {view.label}
              {view.external ? ' ↗' : ''}
            </a>
          )}
          <span className="grow" />
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn primary" onClick={close}>
            {changed ? 'Speichern' : 'Schließen'}
          </button>
        </div>
      </div>
    </div>
  );
}
