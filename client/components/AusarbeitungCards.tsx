'use client';
/**
 * Karten der Ausarbeitung bzw. Präsentation (Wünsche Jo, 21. und 22. November 2026). Eigenständiger Baustein: steht auf
 * der Seite „Ausarbeitung“ und rechts neben der Linie auf der Seite „Gliederung“.
 *
 * - Abschnitte kommen von selbst aus der Gliederung (`kind` = Linie) und bleiben abgeglichen; vor jedem Abgleich merkt
 *   sich der Server den Stand der Texte, „Zurück“ unten holt ihn wieder.
 * - Ein Klick ins Panel schreibt sofort (WYSIWYG), die Werkzeuge stehen dann als mitlaufender Kopf über dem Eintrag.
 * - Ein zarter Farbverlauf zeigt, ob man am Text (blau) oder an der Präsentation (orange) arbeitet.
 * - Notizen lassen sich hineinziehen: zwischen zwei Panels entsteht ein neuer Punkt in der Gliederung mit der Notiz als
 *   Text, in ein Panel gezogen wird die Notiz an der Stelle als Text ausgepackt.
 * - Präsentation und Ausarbeitung sind Vorder- und Rückseite derselben Karte (Jo, 27. Dezember 2026): Gibt es beide
 *   Linien, lädt der Baustein auch die Texte der anderen Linie; Gegenstücke findet er über den Schlüssel des Punkts
 *   (`LinePoint.key`). Der farbige Punkt am Titel dreht die Karte um.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { TufteView } from './TufteView';
import { FlipDot, WriteCard, type WriteDoc } from './WriteCard';
import { termsOf } from '@/lib/tufteEdit';
import { ApiError, BASE_PATH, get, post, put } from '@/lib/api';
import { isChatDrag, readChatDrop, type ChatDrop } from '@/lib/chatDrag';
import { addItem, allPoints, copyPoint, findPoint, insertAfterRow, LINE_COLOR, linesOf, newPoint, visibleKinds, type LineKind } from '@/lib/lines';
import type { MapOp, Me, MindMap, ProjectView } from '@/lib/types';
import s from './ausarbeitung.module.css';

export interface DocList {
  role: 'teacher' | 'student';
  scopes: { scope: string; title: string; test?: boolean }[];
  scope: string | null;
  test?: boolean;
  people: { id: number; name: string }[];
  docs: WriteDoc[];
  outlineAt: number | null;
  finishLock: boolean;
  reopenBy: 'teacher' | 'group';
  line: LineKind;
  hasPraes: boolean;
  /** Ampel gelb: Lernende lesen nur */
  readOnly?: boolean;
}

const OUTSIDE = '__ohne';
const mdEsc = (t: string) => t.replace(/[\\*_`[\]{}^]/g, (c) => '\\' + c);

/** Text einer Notiz zum Auspacken: der Inhalt, sonst der Titel */
export const dropText = (d: ChatDrop) => (d.note ? d.note.text.trim() || d.note.title.trim() : d.body.trim());

/** Druck in einem eigenen Fenster: nur die Seite, mit denselben Stilen (Kopfzeile und Seitenmenü bleiben weg) */
export function printArticle(root: ParentNode, title: string) {
  const art = root.querySelector(`.${s.read} article`);
  const win = open('', '_blank');
  if (!art || !win) return print();
  const styles = [...document.querySelectorAll('style, link[rel="stylesheet"]')].map((n) => n.outerHTML).join('');
  win.document.write(
    `<!doctype html><html lang="de" data-theme="light"><head><meta charset="utf-8"><title>${title.replace(/</g, '&lt;')}</title><base href="${location.origin}">${styles}<style>@page{margin:18mm 14mm}body{margin:0;background:#fff}</style></head><body>${art.outerHTML}</body></html>`,
  );
  win.document.close();
  win.addEventListener('load', () => setTimeout(() => win.print(), 200));
}

export function AusarbeitungCards({
  project,
  scope: wanted,
  me,
  sock,
  kind = 'ausarb',
  show,
  view = 'write',
  jump,
  focus,
  onLoaded,
  pair,
  only,
  onlyCard,
}: {
  project: ProjectView;
  /** Bereich (Gruppe); null = der eigene */
  scope: string | null;
  me: Me;
  sock: Socket | null;
  kind?: LineKind;
  show: (msg: string) => void;
  view?: 'write' | 'read';
  /** zu diesem Abschnitt springen (z. B. von der Marke an einer Notiz) */
  jump?: number | null;
  /** zur Karte dieses Abschnitts springen (Klick auf einen Punkt der Linie); n zählt Klicks, damit derselbe wieder springt */
  focus?: { section: string; n: number } | null;
  onLoaded?: (d: DocList) => void;
  /** Vorder- und Rückseite zeigen (Standard: wenn das Projekt beide Linien hat) */
  pair?: boolean;
  /** nur die Karte(n) dieses Abschnitts, ohne Ablagestellen und Leisten (aufgeklappt in der Gliederung) */
  only?: string;
  /** mit only: nur das Dokument dieser Karte bzw. dieses Punkts */
  onlyCard?: string;
}) {
  const id = project.id;
  const pairOn = pair ?? visibleKinds(project.settings.outlineLines, project.role === 'teacher').length > 1;
  const other: LineKind = kind === 'praes' ? 'ausarb' : 'praes';
  const [data, setData] = useState<DocList | null>(null);
  /** Texte der anderen Linie (Rückseiten) */
  const [twins, setTwins] = useState<DocList | null>(null);
  const [mapNow, setMapNow] = useState<MindMap | null>(null);
  /** Karten, die gerade ihre andere Seite zeigen (Kennung des Dokuments auf dieser Linie) */
  const [flipped, setFlipped] = useState<Set<number>>(new Set());
  const [spin, setSpin] = useState<number | null>(null);
  const [office, setOffice] = useState<WriteDoc | null>(null);
  const [remote, setRemote] = useState<Record<number, { rev: number; by: number }>>({});
  const [bodies, setBodies] = useState<Record<number, string>>({});
  const [dragging, setDragging] = useState(false);
  const [gapOver, setGapOver] = useState<number | null>(null);
  const [flash, setFlash] = useState<number | null>(null);
  const synced = useRef<string | undefined>(undefined);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const map = useRef<MindMap | null>(null);
  const pending = useRef<Map<string, { text: string; noteId?: number }>>(new Map());
  const root = useRef<HTMLDivElement>(null);
  const showRef = useRef(show);
  showRef.current = show;
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;
  const fail = useCallback((e: unknown) => showRef.current(e instanceof ApiError ? e.message : String(e)), []);

  const writes = (d: DocList | null) => !!d?.scope && !d.readOnly && (d.role === 'student' || !!d.test);
  const scope = data?.scope ?? wanted;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const dataRef = useRef(data);
  dataRef.current = data;

  /** neue Abschnitte, die aus einer hineingezogenen Notiz entstanden sind, mit deren Text füllen */
  const fillPending = useCallback(async (docs: WriteDoc[]) => {
    for (const d of docs) {
      const p = d.cardId ? pending.current.get(d.cardId) : undefined;
      if (!p || d.body) continue;
      pending.current.delete(d.cardId!);
      try {
        await put(`/api/documents/${d.id}/text`, { body: p.text + '\n', rev: d.rev });
        if (p.noteId) await post(`/api/documents/${d.id}/notiz`, { noteId: p.noteId, snippet: p.text.slice(0, 300) });
        dispatchEvent(new Event('collegare:notiz-verbaut'));
        d.body = p.text + '\n';
        d.rev += 1;
      } catch (e) {
        fail(e);
      }
    }
  }, [fail]);

  const load = useCallback(
    (sc: string | null) =>
      Promise.all([
        get<DocList>(`/api/projects/${id}/documents?linie=${kind}${sc ? `&bereich=${encodeURIComponent(sc)}` : ''}`),
        pairOn ? get<DocList>(`/api/projects/${id}/documents?linie=${other}${sc ? `&bereich=${encodeURIComponent(sc)}` : ''}`).catch(() => null) : Promise.resolve(null),
      ]).then(async ([r, t]) => {
        if (pending.current.size) await fillPending([...r.docs, ...(t?.docs ?? [])]);
        setData(r);
        setTwins(t);
        setBodies(Object.fromEntries([...r.docs, ...(t?.docs ?? [])].map((d) => [d.id, d.body ?? ''])));
        onLoadedRef.current?.(r);
        return r;
      }, fail),
    [id, kind, other, pairOn, fail, fillPending],
  );

  /** Abschnitte mit der Gliederung abgleichen; vorher den Stand der Texte merken (für „Zurück“) */
  const autoSync = useCallback(
    async (r: DocList | void, sig: string) => {
      if (!r || !r.scope || synced.current === sig) return;
      synced.current = sig;
      try {
        if (r.outlineAt !== null || sig !== 'start') {
          // Stand merken nur, wer schreibt; den Abgleich mit der Gliederung braucht auch die lesende Lehrkraft
          if (writes(r)) await post(`/api/projects/${id}/documents/merken`, { scope: r.scope, line: kind });
          await post(`/api/projects/${id}/documents/sync`, { scope: r.scope, line: kind }).catch(() => {});
          // Rückseiten: die andere Linie gleich mit abgleichen (ohne Rechte dort schlägt das still fehl)
          if (pairOn) await post(`/api/projects/${id}/documents/sync`, { scope: r.scope, line: other }).catch(() => {});
        }
        await load(r.scope);
      } catch (e) {
        fail(e);
      }
    },
    [id, kind, other, pairOn, load, fail],
  );
  /** Stand der Gliederung, der für diese Linie zählt (ändert sich bei jeder Änderung an Punkten; mit Rückseiten beide Linien) */
  const signature = useCallback(
    (m: MindMap) => {
      const praes = (m.outline as { praes?: unknown } | null)?.praes ?? null;
      const ausarb = m.outline?.sections ?? null;
      return JSON.stringify(pairOn ? [praes, ausarb] : kind === 'praes' ? praes : ausarb);
    },
    [kind, pairOn],
  );

  useEffect(() => {
    synced.current = undefined;
    void load(wanted).then((r) => r && autoSync(r, 'start'));
    // beim Start, Wechsel der Gruppe oder der Linie
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, wanted, kind]);

  // Echtzeit: Abschnitte, Texte anderer und Änderungen an der Gliederung
  useEffect(() => {
    if (!sock) return;
    const join = () => {
      sock.emit('join', id, () => {});
      if (scopeRef.current)
        sock.emit('map:join', { projectId: id, scope: scopeRef.current }, (r: { ok: boolean; map?: MindMap }) => {
          if (r?.ok && r.map) (map.current = r.map), setMapNow(r.map);
        });
    };
    const onDocs = (m: { projectId: number; scope: string }) => m.projectId === id && m.scope === scopeRef.current && void load(scopeRef.current);
    const onText = (m: { projectId: number; scope: string; docId: number; rev: number; by: number }) => {
      if (m.projectId === id && m.scope === scopeRef.current) setRemote((x) => ({ ...x, [m.docId]: { rev: m.rev, by: m.by } }));
    };
    const onMap = (m: { projectId: number; scope: string; map: MindMap }) => {
      if (m.projectId !== id || m.scope !== scopeRef.current) return;
      map.current = m.map;
      setMapNow(m.map);
      const sig = signature(m.map);
      if (sig === synced.current) return;
      if (syncTimer.current) clearTimeout(syncTimer.current);
      syncTimer.current = setTimeout(() => void autoSync(dataRef.current ?? undefined, sig), pending.current.size ? 200 : 1200);
    };
    if (sock.connected) join();
    sock.on('connect', join);
    sock.on('docs', onDocs);
    sock.on('doctext', onText);
    sock.on('map', onMap);
    return () => {
      sock.off('connect', join);
      sock.off('docs', onDocs);
      sock.off('doctext', onText);
      sock.off('map', onMap);
    };
  }, [sock, id, load, autoSync, signature, scope]);

  // Ziehen einer Notiz irgendwo auf der Seite: Ablagestellen zwischen den Panels zeigen
  useEffect(() => {
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('application/x-collegare-chat')) return;
      depth++;
      setDragging(true);
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const end = () => {
      depth = 0;
      setDragging(false);
      setGapOver(null);
    };
    addEventListener('dragenter', enter);
    addEventListener('dragleave', leave);
    addEventListener('drop', end);
    addEventListener('dragend', end);
    return () => {
      removeEventListener('dragenter', enter);
      removeEventListener('dragleave', leave);
      removeEventListener('drop', end);
      removeEventListener('dragend', end);
    };
  }, []);

  // Sprung von der Marke an einer Notiz
  useEffect(() => {
    if (!jump || !data?.docs.some((d) => d.id === jump)) return;
    const el = root.current?.querySelector(`[data-doc="${jump}"]`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setFlash(jump);
    const t = setTimeout(() => setFlash(null), 2400);
    return () => clearTimeout(t);
  }, [jump, data]);

  // Sprung vom Punkt auf der Linie (Jo, 27. Dezember 2026)
  useEffect(() => {
    const d = focus && data?.docs.find((x) => x.sectionId === focus.section);
    if (!d) return;
    root.current?.querySelector(`[data-doc="${d.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setFlash(d.id);
    const t = setTimeout(() => setFlash(null), 2400);
    return () => clearTimeout(t);
  }, [focus, data]);

  async function act(doc: WriteDoc, what: 'done' | 'reopen') {
    if (what === 'done' && !confirm(`„${doc.title}“ fertig melden? Danach kann niemand mehr darin schreiben, bis die ${data?.reopenBy === 'group' ? 'Gruppe' : 'Lehrkraft'} es wieder öffnet.`)) return;
    try {
      await post(`/api/documents/${doc.id}/${what}`, {});
      await load(scope);
    } catch (e) {
      fail(e);
    }
  }

  async function back() {
    if (!scope) return;
    if (!confirm('Alle Texte auf den Stand vor dem letzten Abgleich mit der Gliederung zurücksetzen? Der jetzige Stand bleibt unter „Frühere Fassungen“.')) return;
    try {
      const r = await post<{ restored: number }>(`/api/projects/${id}/documents/zurueck`, { scope, line: kind });
      await load(scope);
      show(r.restored ? `${r.restored} ${r.restored === 1 ? 'Abschnitt' : 'Abschnitte'} zurückgesetzt.` : 'Die Texte sind schon auf diesem Stand.');
    } catch (e) {
      fail(e);
    }
  }

  /** Notiz zwischen zwei Panels abgelegt: neuer Punkt in der Gliederung hinter dem Abschnitt davor, Text folgt */
  async function dropBetween(before: WriteDoc | null, d: ChatDrop) {
    const m = map.current;
    if (!sock?.connected || !m || !scope) return show('Keine Verbindung zum Server. Bitte kurz warten.');
    const lines = linesOf(m);
    // die Ausarbeitung folgt der Präsentationslinie, solange sie selbst leer ist
    const live = (k: LineKind) => lines[k].points.some((p) => !p.hidden && !p.removed);
    const k: LineKind = kind === 'ausarb' && !live('ausarb') && live('praes') ? 'praes' : kind;
    if (lines.locked) return show('Die Gliederung ist gesperrt.');
    const title = (d.note?.title || dropText(d).split('\n')[0]).slice(0, 120) || 'Neuer Punkt';
    const np = newPoint(title);
    let after: string | null = null;
    if (before) {
      const top = lines[k].points.find((p) => p.card === before.sectionId || p.id === before.sectionId) ?? findPoint(lines[k].points, before.cardId ?? '')?.p;
      if (top) after = '^' + top.id;
      else after = lines[k].points.length ? '^' + lines[k].points[lines[k].points.length - 1].id : null;
    }
    let l = insertAfterRow(lines, k, after, np);
    if (d.note) l = addItem(l, k, np.id, { note: d.note.id, card: null, label: title, kind: 'note', visible: true, by: me.id });
    pending.current.set(np.id, { text: dropText(d), noteId: d.note?.id });
    const op = { type: 'lines', lines: l } as unknown as MapOp;
    sock.emit('map:op', { projectId: id, scope, op }, (r: { ok: boolean; error?: string }) => {
      if (!r.ok) {
        pending.current.delete(np.id);
        show(r.error ?? 'Neuer Punkt ließ sich nicht anlegen');
      }
    });
  }

  /** Schlüssel des Punkts, zu dem ein Dokument gehört (Karte der Mindmap oder Punkt selbst) */
  const keyOf = useCallback(
    (line: LineKind, cardId: string | null) => {
      if (!cardId || !mapNow) return null;
      return allPoints(linesOf(mapNow)[line].points).find((p) => !p.removed && (p.card === cardId || p.id === cardId))?.key ?? null;
    },
    [mapNow],
  );
  const twinOf = (d: WriteDoc): WriteDoc | null => {
    if (!twins || !d.cardId) return null;
    const k = keyOf(kind, d.cardId);
    const list = twins.docs.filter((t) => t.sectionId !== OUTSIDE);
    return (k ? list.find((t) => keyOf(other, t.cardId) === k) : null) ?? list.find((t) => t.cardId === d.cardId) ?? null;
  };
  const turn = (docId: number) => {
    setSpin(docId);
    setTimeout(() => setSpin((x) => (x === docId ? null : x)), 340);
    // die Seite wechselt in der Mitte der Drehung
    setTimeout(() => setFlipped((f) => {
      const n = new Set(f);
      if (n.has(docId)) n.delete(docId);
      else n.add(docId);
      return n;
    }), 160);
  };
  /**
   * Rückseite anlegen: Punkt in die andere Linie übernehmen (gleicher Schlüssel), der Abgleich legt den Text an.
   * Mit fill bekommt der neue Abschnitt gleich diesen Text (hineingezogene Notiz, ausgeklammerte Stelle).
   */
  function addTwin(d: WriteDoc, fill?: { text: string; noteId?: number }) {
    const m = map.current;
    if (!sock?.connected || !m || !scope) return show('Keine Verbindung zum Server. Bitte kurz warten.');
    const lines = linesOf(m);
    if (lines.locked) return show('Die Gliederung ist gesperrt.');
    const pt = allPoints(lines[kind].points).find((p) => !p.removed && (p.card === d.cardId || p.id === d.cardId));
    if (!pt) return show('Der Punkt steht nicht mehr in der Gliederung.');
    const next = copyPoint(lines, kind, pt.id);
    const np = allPoints(next[other].points).find((p) => p.key === pt.key && !p.removed);
    const pendKey = np ? (np.card && m.cards[np.card] ? np.card : np.id) : null;
    if (fill && pendKey) pending.current.set(pendKey, fill);
    const op = { type: 'lines', lines: next } as unknown as MapOp;
    sock.emit('map:op', { projectId: id, scope, op }, (r: { ok: boolean; error?: string }) => {
      if (r.ok) return;
      if (pendKey) pending.current.delete(pendKey);
      show(r.error ?? 'Ließ sich nicht übernehmen');
    });
  }

  /** Text an die andere Seite der Karte anhängen (legt sie an, wenn es sie noch nicht gibt) */
  async function toOtherSide(d: WriteDoc, text: string, noteId?: number) {
    const twin = twinOf(d);
    if (!twin) return addTwin(d, { text, noteId });
    try {
      for (let i = 0; i < 2; i++) {
        const cur = await get<{ body: string; rev: number }>(`/api/documents/${twin.id}/text`);
        const body = (cur.body.trim() ? cur.body.trimEnd() + '\n\n' : '') + text + '\n';
        const ok = await put(`/api/documents/${twin.id}/text`, { body, rev: cur.rev }).then(() => true, (e) => (e instanceof ApiError && e.status === 409 ? false : Promise.reject(e)));
        if (ok) break;
      }
      if (noteId) {
        await post(`/api/documents/${twin.id}/notiz`, { noteId, snippet: text.slice(0, 300) });
        dispatchEvent(new Event('collegare:notiz-verbaut'));
      }
      await load(scope);
    } catch (e) {
      fail(e);
    }
  }

  /** Ausklammern: Dialog mit dem Hinweis, es lieber dort zu tun, wo man die Wirkung sieht */
  const [bracketAsk, setBracketAsk] = useState<{ base: WriteDoc; side: LineKind; md: string; cut: () => void } | null>(null);
  async function bracketDo(move: boolean) {
    const a = bracketAsk;
    if (!a) return;
    setBracketAsk(null);
    // Seite der Karte, die gerade nicht zu sehen ist, liegt bei der Vorderseite in der anderen Linie
    if (a.side === kind) await toOtherSide(a.base, a.md);
    else {
      const cur = await get<{ body: string; rev: number }>(`/api/documents/${a.base.id}/text`).catch(() => null);
      if (cur) await put(`/api/documents/${a.base.id}/text`, { body: (cur.body.trim() ? cur.body.trimEnd() + '\n\n' : '') + a.md + '\n', rev: cur.rev }).then(() => load(scope), fail);
    }
    if (move) a.cut();
  }

  /** blauer Knubbel: Ausarbeitungstext, den es noch nicht gibt; eine hineingezogene Notiz wird zum Zusatztext */
  const [knobOver, setKnobOver] = useState<number | null>(null);

  const onBody = useCallback((docId: number, body: string) => setBodies((b) => (b[docId] === body ? b : { ...b, [docId]: body })), []);
  const noteUsed = useCallback(
    (docId: number, noteId: number, text: string) =>
      void post(`/api/documents/${docId}/notiz`, { noteId, snippet: text.slice(0, 300) }).then(
        () => setTimeout(() => dispatchEvent(new Event('collegare:notiz-verbaut')), 1600),
        () => {},
      ),
    [],
  );

  const sections = useMemo(() => {
    const out: { id: string; title: string; docs: WriteDoc[] }[] = [];
    for (const d of data?.docs ?? []) {
      const last = out[out.length - 1];
      if (last && last.id === d.sectionId) last.docs.push(d);
      else out.push({ id: d.sectionId, title: d.sectionTitle, docs: [d] });
    }
    if (!only) return out;
    // nur die Karte eines Punkts (aufgeklappt in der Gliederung); Unterpunkte haben eigene Karten im Abschnitt
    return out.filter((x) => x.id === only).map((x) => (onlyCard ? { ...x, docs: x.docs.filter((d) => d.cardId === onlyCard) } : x)).filter((x) => x.docs.length);
  }, [data, only, onlyCard]);

  const terms = useMemo(() => {
    const all = new Map<string, { word: string; explain: string }>();
    for (const d of data?.docs ?? [])
      for (const t of termsOf(bodies[d.id] ?? '')) {
        const k = t.word.toLocaleLowerCase('de');
        if (!t.word) continue;
        const old = all.get(k);
        if (!old || (!old.explain && t.explain)) all.set(k, t);
      }
    return [...all.values()].sort((a, b) => a.word.localeCompare(b.word, 'de'));
  }, [data, bodies]);

  const readBody = useMemo(() => {
    const parts: string[] = [];
    for (const sec of sections) {
      if (sec.id === OUTSIDE) continue;
      parts.push(`## ${mdEsc(sec.title)}`);
      for (const d of sec.docs) {
        if (sec.docs.length > 1 || d.title !== sec.title) parts.push(`### ${mdEsc(d.title)}`);
        const b = (bodies[d.id] ?? '').trim();
        if (b) parts.push(b);
      }
    }
    if (terms.length) parts.push('## Begriffe', terms.map((t) => `- **${mdEsc(t.word)}**${t.explain ? ': ' + mdEsc(t.explain) : ''}`).join('\n'));
    return parts.join('\n\n');
  }, [sections, bodies, terms]);

  const teacher = project.role === 'teacher';
  const name = (uid: number | null) => (uid === null ? null : (data?.people.find((x) => x.id === uid)?.name ?? (uid === me.id ? me.name : null)));
  const inTest = !!data?.test;
  /** Post-it der Lehrkraft für die Gruppe */
  const comment = async (docId: number, body: string) => {
    try {
      await post(`/api/documents/${docId}/kommentar`, { body });
      void load(data?.scope ?? null);
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  };
  const commentState = (docId: number, cid: number, change: { done?: boolean; remove?: boolean }) =>
    void post(`/api/documents/${docId}/kommentar/${cid}`, change).then(() => load(data?.scope ?? null), fail);
  const canEdit = (d: WriteDoc) => (!teacher || inTest) && !d.doneAt && !data?.readOnly;
  const mayFinish = (d: WriteDoc) => !!data?.finishLock && (!teacher || inTest) && !d.doneAt && !data?.readOnly && (d.ownerId === null || d.ownerId === me.id);
  const mayReopen = (d: WriteDoc) => !!d.doneAt && (teacher || data?.reopenBy === 'group');
  const groupTitle = data?.scopes.find((x) => x.scope === data.scope)?.title ?? '';
  const officeUrl = (d: WriteDoc) => `${BASE_PATH}/office/editor/?${new URLSearchParams({ new: 'docx', collab: 'cg' + d.id, name: me.name, uid: String(me.id), title: d.title, editing: '0', lang: 'de' })}`;
  const canDrop = writes(data) && !!sock && !only;

  /** Ablagestelle zwischen den Panels (neuer Punkt) */
  const gap = (before: WriteDoc | null, key: number) =>
    canDrop && (
      <div
        key={'gap' + key}
        className={`${s.gap} ${dragging ? s.gapOn : ''} ${gapOver === key ? s.gapOver : ''}`}
        onDragOver={(e) => {
          if (!isChatDrag(e)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          setGapOver(key);
        }}
        onDragLeave={() => setGapOver((g) => (g === key ? null : g))}
        onDrop={(e) => {
          const d = readChatDrop(e);
          if (!d) return;
          e.preventDefault();
          setGapOver(null);
          void dropBetween(before, d);
        }}
      >
        {dragging && <span>Hier ablegen: neuer Punkt</span>}
      </div>
    );

  let gapKey = 0;
  let lastDoc: WriteDoc | null = null;
  return (
    <div ref={root} className={`${s.col} ${only ? s.only : ''} ${kind === 'praes' ? s.praes : s.ausarb}`} style={{ '--line-color': LINE_COLOR[kind] } as React.CSSProperties}>
      {data && !data.scope && <p className="muted">{teacher ? 'Noch keine Gruppen.' : 'Du bist noch keiner Gruppe zugeordnet.'}</p>}
      {data?.scope && view === 'write' && (
        <div className={s.cards}>
          {sections.length === 0 && only && data && <p className={`muted ${s.empty}`}>Die Karte entsteht gerade …</p>}
          {sections.length === 0 && !only && (
            <p className={`muted ${s.empty}`}>
              {kind === 'praes' && !data.hasPraes ? 'Sobald die Gliederung der Präsentation einmal gespeichert ist, erscheinen hier ihre Punkte.' : data.outlineAt ? 'Die Gliederung hat noch keine Punkte.' : 'Sobald eure Gliederung Punkte hat, erscheinen hier die Karten zum Schreiben.'}
            </p>
          )}
          {sections.length === 0 && gap(null, gapKey++)}
          {sections.map((sec, si) => (
            <section key={sec.id} className={`${s.section} ${sec.id === OUTSIDE ? s.outside : ''}`}>
              {si === 0 && gap(null, gapKey++)}
              {!only && (sec.docs.length > 1 || sec.docs[0].title !== sec.title) && <h2 className={s.secTitle}>{sec.title}</h2>}
              {sec.docs.map((d) => {
                lastDoc = d;
                const twin = pairOn && sec.id !== OUTSIDE ? twinOf(d) : null;
                const back = flipped.has(d.id);
                const flip = pairOn && sec.id !== OUTSIDE ? { side: back ? other : kind, twin: !!twin, onFlip: () => turn(d.id) } : undefined;
                const wrap = `${flash === d.id ? s.flash : ''} ${spin === d.id ? s.flipping : ''}`;
                if (back && !twin)
                  return (
                    <div key={'l' + d.id} className={wrap}>
                      <article className={`${s.loneCard}`}>
                        <header className={s.loneHead}>
                          {flip && <FlipDot flip={flip} />}
                          <h3>{d.title}</h3>
                        </header>
                        <p className="muted">
                          {other === 'ausarb' ? 'Diese Karte steht nur in der Präsentation. Für die Ausarbeitung fehlt der ausführliche Text.' : 'Diese Karte steht nur in der Ausarbeitung. Für die Präsentation fehlt die knappe Fassung.'}
                        </p>
                        {writes(data) && (
                          <button className="btn" onClick={() => addTwin(d)}>
                            {other === 'ausarb' ? 'Auch in der Ausarbeitung schreiben' : 'Auch für die Präsentation schreiben'}
                          </button>
                        )}
                      </article>
                    </div>
                  );
                if (back && twin)
                  return (
                    <div key={'b' + d.id} className={wrap}>
                      <WriteCard
                        joined={!!only}
                        doc={twin}
                        meId={me.id}
                        kind={other}
                        canEdit={(!teacher || inTest) && !twin.doneAt && !twins?.readOnly}
                        owner={name(twin.ownerId)}
                        writer={name}
                        remote={remote[twin.id]}
                        mayFinish={!!data?.finishLock && (!teacher || inTest) && !twin.doneAt && !twins?.readOnly && (twin.ownerId === null || twin.ownerId === me.id)}
                        mayReopen={mayReopen(twin)}
                        onFinish={() => act(twin, 'done')}
                        onReopen={() => act(twin, 'reopen')}
                        onBody={onBody}
                        onNote={noteUsed}
                        onOffice={() => setOffice(twin)}
                        show={show}
                        commentFor={teacher && !inTest ? groupTitle || 'ohne Namen' : null}
                        onComment={comment}
                        onCommentState={commentState}
                        flip={flip}
                        onBracket={other === 'praes' && (!teacher || inTest) && !twin.doneAt && !twins?.readOnly ? (md, cut) => setBracketAsk({ base: d, side: other, md, cut }) : undefined}
                      />
                    </div>
                  );
                const backEmpty = pairOn && sec.id !== OUTSIDE && kind === 'praes' && !(twin && (bodies[twin.id] ?? twin.body ?? '').trim());
                return (
                  <div key={d.id} className={`${wrap} ${s.withKnob}`}>
                    {backEmpty && (
                      <button
                        className={`${s.knob} ${knobOver === d.id ? s.knobOver : ''}`}
                        title="Noch kein Text für die Ausarbeitung. Klicken zum Schreiben, oder eine Notiz hierher ziehen: Sie wird zum Zusatztext der Folie."
                        aria-label="Ausarbeitung schreiben"
                        onClick={() => (twin ? turn(d.id) : writes(data) && addTwin(d))}
                        onDragOver={(e) => {
                          if (!canDrop || !isChatDrag(e)) return;
                          e.preventDefault();
                          e.stopPropagation();
                          e.dataTransfer.dropEffect = 'copy';
                          setKnobOver(d.id);
                        }}
                        onDragLeave={() => setKnobOver((k) => (k === d.id ? null : k))}
                        onDrop={(e) => {
                          const dr = readChatDrop(e);
                          setKnobOver(null);
                          if (!dr) return;
                          e.preventDefault();
                          e.stopPropagation();
                          const text = dropText(dr);
                          if (text) void toOtherSide(d, text, dr.note?.id);
                        }}
                      />
                    )}
                    <WriteCard
                      joined={!!only}
                      doc={d}
                      flip={flip}
                      onBracket={kind === 'praes' && pairOn && sec.id !== OUTSIDE && canEdit(d) ? (md, cut) => setBracketAsk({ base: d, side: kind, md, cut }) : undefined}
                      meId={me.id}
                      kind={kind}
                      canEdit={canEdit(d)}
                      owner={name(d.ownerId)}
                      writer={name}
                      remote={remote[d.id]}
                      mayFinish={mayFinish(d)}
                      mayReopen={mayReopen(d)}
                      onFinish={() => act(d, 'done')}
                      onReopen={() => act(d, 'reopen')}
                      onBody={onBody}
                      onNote={noteUsed}
                      onOffice={() => setOffice(d)}
                      show={show}
                      commentFor={teacher && !inTest ? groupTitle || 'ohne Namen' : null}
                      onComment={comment}
                      onCommentState={commentState}
                    />
                  </div>
                );
              })}
              {sec.id !== OUTSIDE && gap(lastDoc, gapKey++)}
            </section>
          ))}
          {terms.length > 0 && !only && (
            <section className={`${s.section} ${s.terms}`}>
              <h2 className={s.secTitle}>Begriffe</h2>
              <dl>
                {terms.map((t) => (
                  <div key={t.word}>
                    <dt>{t.word}</dt>
                    <dd className={t.explain ? '' : s.missing}>{t.explain || 'Erklärung fehlt'}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          {writes(data) && sections.length > 0 && !only && (
            <div className={s.backBar}>
              <button className="btn" onClick={back} title="Zurück zu meinem letzten Zustand im Editor">
                ↶ Zurück
              </button>
            </div>
          )}
        </div>
      )}
      {data?.scope && view === 'read' && (
        <div className={s.read}>
          <TufteView title={project.title} subtitle={groupTitle || undefined} body={readBody} />
        </div>
      )}
      {bracketAsk && (
        <div className="modal-bg" onPointerDown={(e) => e.target === e.currentTarget && setBracketAsk(null)}>
          <div className={`modal ${s.bracketModal}`} role="dialog" aria-label="Ausklammern">
            <h2>Ausklammern</h2>
            <blockquote className={s.bracketQuote}>{bracketAsk.md.length > 280 ? bracketAsk.md.slice(0, 280) + ' …' : bracketAsk.md}</blockquote>
            <p>
              Die Stelle verschwindet von der Folie und steht danach auf der Rückseite der Karte, also in der Broschüre. Wer sehen
              will, wie die Folie danach wirkt, klammert sie besser direkt <a href={`${BASE_PATH}/projekt/folien/?id=${id}`}>in den Folien</a> aus.
            </p>
            <div className={s.bracketBtns}>
              <button className="btn primary" onClick={() => void bracketDo(true)}>
                Auf der Folie weglassen, in der Broschüre behalten
              </button>
              <button className="btn" onClick={() => setBracketAsk(null)}>
                Abbrechen
              </button>
            </div>
          </div>
        </div>
      )}
      {office && (
        <div className="modal-bg" onPointerDown={(e) => e.target === e.currentTarget && setOffice(null)}>
          <div className={`modal ${s.officeModal}`} role="dialog" aria-label="Text aus dem früheren Editor">
            <div className="row">
              <h2>Früherer Editor: {office.title}</h2>
              <span className="grow" />
              <button className="btn" onClick={() => setOffice(null)}>
                Schließen
              </button>
            </div>
            <p className="muted">Text markieren, kopieren und in die Karte einsetzen.</p>
            <div className={s.stripe} aria-hidden="true" />
            <iframe className={s.frame} src={officeUrl(office)} title={`Früherer Editor: ${office.title}`} allow="clipboard-read; clipboard-write" />
          </div>
        </div>
      )}
    </div>
  );
}
