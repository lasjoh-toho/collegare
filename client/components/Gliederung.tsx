'use client';
/**
 * Gliederung als U-Bahn-Linie (Konzept 8h, Wünsche von Jo vom 20. November 2026). Erscheint neben der Mindmap und
 * neben „Notizen und Quellen“. Zwei Linien: Präsentation (rot) und Ausarbeitung (blau), darüber zwei große Reiter und
 * dazwischen der Schalter „beides“ für die Vollbild-Ansicht mit beiden Linien nebeneinander.
 *
 * - Stationen (weiße Kreise) sind Punkte der Gliederung, Unterpunkte kleiner. Punkte ohne Karte in der Mindmap sind
 *   gestrichelt, ausgeblendete blass; entfernte stehen unten zum Zurückholen.
 * - Auf Punkte zieht man Objekte (Notizen aus dem Thread, Karten aus der Mindmap). Objekte lassen sich
 *   untereinander sortieren und ineinander legen; dann wandern sie gemeinsam. Jedes Objekt hat ein Auge.
 * - Das Schloss sperrt die Gliederung (auch gegen Änderungen aus der Mindmap), sobald sie mit Karten überarbeitet ist.
 *
 * Gesendet wird die ganze Gliederung als Map-Op `lines`; der Server leitet daraus `pick` und `outline` ab.
 */
import { createPortal } from 'react-dom';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { API_URL, BASE_PATH, get, post, put as putApi } from '@/lib/api';
import { TakeSource, TakeTarget, allOf, type TakeMark } from './TakeOver';
import { isChatDrag, readChatDrop, setChatDrag } from '@/lib/chatDrag';
import {
  addItem,
  allPoints,
  flatPoints,
  pointFromCard,
  indentPoint,
  insertAfterRow,
  MAX_LEVELS,
  alignRows,
  alignPoint,
  movePointAfter,
  movePointInto,
  clone,
  copyPoint,
  deletePoint,
  dropItem,
  LINE_COLOR,
  LINE_LABEL,
  linesOf,
  moveItem,
  movePoint,
  newPoint,
  patchItem,
  patchPoint,
  sharedKeys,
  type LineItem,
  type LineKind,
  type LinePoint,
  type Lines,
  joinWithPrev,
} from '@/lib/lines';
import type { Socket } from 'socket.io-client';
import type { MapOp, MindMap } from '@/lib/types';
import { Icon } from './Icon';
import { useTeacherAsk, type TeacherGroup } from './TeacherAsk';
import g from './gliederung.module.css';

const ITEM_MIME = 'application/x-collegare-lineitem';
/** ein Punkt der Gliederung wird gezogen: {kind, id} */
const POINT_MIME = 'application/x-collegare-linepoint';
const TAB_KEY = 'collegare-gliederung-linie';
const KIND: Record<string, string> = { note: 'Notiz', source: 'Quelle', link: 'Link', image: 'Bild', data: 'Daten', video: 'Video', audio: 'Audio', hand: 'Handschrift', card: 'Karte', cluster: 'Ast', chat: 'Chat' };

export interface GliederungProps {
  map: MindMap;
  send: (op: MapOp, join?: boolean) => Promise<boolean>;
  people: { id: number; name: string }[];
  canEdit: boolean;
  meId: number;
  kinds: LineKind[];
  tab: LineKind;
  onTab: (k: LineKind) => void;
  /** Klick auf einen bestehenden Punkt: seine Karte mit ihrem Zubehör öffnen (Jo, 27. Dezember 2026) */
  onOpen?: (k: LineKind, section: string, key: string) => void;
  /** Karte eines Abschnitts zum Aufklappen in der Ansicht mit beiden Linien (liefert die Seite) */
  cardsOf?: (k: LineKind, section: string, card?: string) => React.ReactNode;
  /** aktueller Titel und Art einer Notiz (sonst gilt der Schnappschuss im Objekt) */
  noteInfo?: (id: number) => { label: string; kind: string } | undefined;
  show?: (msg: string) => void;
  onClose?: () => void;
  /** rechts (vor der Gliederung: Mindmap, Cluster, Notizen) oder links (beim Schreiben) */
  side?: 'left' | 'right';
  /** „beides“ öffnet die Seite Gliederung (sonst ein Vollbild über der Seite) */
  bothHref?: string;
  /** Projekt und Bereich: für „Texte vergleichen“ in der Parallelansicht */
  docs?: { project: number; scope: string | null };
  /** Lehrkraft in einer Gruppe: vor dem Ändern nachfragen (Nachricht an die Gruppe oder trotzdem ändern) */
  teacher?: TeacherGroup;
  /** eingezogene Notizen aufklappen und bearbeiten (Jo, 9. Dezember 2026) */
  notes?: NoteAccess;
  /** Plus zwischen zwei Punkten selbst behandeln (Rohmaterial: Texte verbinden), sonst joinWithPrev */
  onJoin?: (id: string) => void;
}

/** Zugriff auf einzelne Notizen aus der Gliederung heraus */
export interface NoteAccess {
  one: (id: number) => Promise<{ title: string; body: string; canEdit: boolean } | null>;
  /** null = gespeichert, sonst Fehlermeldung */
  patch: (id: number, patch: { title: string; body: string }) => Promise<string | null>;
}
export function noteAccess(sock: Socket | null, projectId: number): NoteAccess | undefined {
  if (!sock) return undefined;
  return {
    one: (id) =>
      new Promise((res) =>
        sock.emit('notes:one', { projectId, id }, (r: { ok: boolean; note?: { title: string; body: string }; canEdit?: boolean }) =>
          res(r?.ok && r.note ? { title: r.note.title ?? '', body: r.note.body ?? '', canEdit: !!r.canEdit } : null),
        ),
      ),
    patch: (id, patch) =>
      new Promise((res) => sock.emit('notes:patch', { projectId, id, patch }, (r: { ok: boolean; error?: string }) => res(r?.ok ? null : (r?.error ?? 'Speichern fehlgeschlagen')))),
  };
}

/** Ziel eines Ablegens aus der Mindmap (Zeiger, kein HTML-Ziehen): steht als data-line-drop an Punkten und am Ende */
export interface LineDropTarget {
  kind: LineKind;
  point: string | null;
  /** abgelegt direkt auf der Linie: neuer Punkt unter dieser Zeile (null = ganz oben) */
  after?: string | null;
}
/**
 * Stelle auf der Linie unter dem Zeiger: die letzte Station, deren Mitte darüber liegt. y ist die Höhe im Schienen-
 * Element (für den Geisterkreis).
 */
export function railSpot(rail: HTMLElement, clientY: number): { after: string | null; y: number } {
  const track = rail.parentElement!;
  let after: string | null = null;
  for (const h of track.querySelectorAll<HTMLElement>('[data-row]')) {
    const r = h.getBoundingClientRect();
    if (r.top + r.height / 2 < clientY) after = h.dataset.row!;
  }
  return { after, y: clientY - rail.getBoundingClientRect().top };
}
export function lineTargetAt(x: number, y: number): LineDropTarget | null {
  for (const n of document.elementsFromPoint(x, y)) {
    const el = (n as HTMLElement).closest?.('[data-line-drop]') as HTMLElement | null;
    const raw = el?.getAttribute('data-line-drop');
    if (raw) {
      try {
        const t = JSON.parse(raw) as LineDropTarget;
        if (el!.hasAttribute('data-line-rail')) t.after = railSpot(el!, y).after ?? t.after ?? null;
        return t;
      } catch {
        return null;
      }
    }
  }
  return null;
}
/** Hervorheben des Ziels, während eine Karte aus der Mindmap gezogen wird */
export function hoverLineTarget(x: number | null, y = 0) {
  document.querySelectorAll('[data-line-over]').forEach((n) => n.removeAttribute('data-line-over'));
  if (x === null) return;
  for (const n of document.elementsFromPoint(x, y)) {
    const t = (n as HTMLElement).closest?.('[data-line-drop]') as HTMLElement | null;
    if (t) {
      if (t.hasAttribute('data-line-rail')) t.style.setProperty('--gy', railSpot(t, y).y + 'px');
      return void t.setAttribute('data-line-over', '1');
    }
  }
}

/** Seite der Gliederung: rechts bei Mindmap und Cluster, links beim Schreiben; beim Wechsel gleitet die Seite hinüber */
const SIDE_KEY = 'collegare-gliederung-seite';
function useSideSlide(side: 'left' | 'right') {
  useEffect(() => {
    let prev: string | null = null;
    try {
      prev = sessionStorage.getItem(SIDE_KEY);
      sessionStorage.setItem(SIDE_KEY, side);
    } catch {}
    if (!prev || prev === side) return;
    const b = document.body;
    b.dataset.gSlide = side;
    const t = window.setTimeout(() => delete b.dataset.gSlide, 700);
    return () => window.clearTimeout(t);
  }, [side]);
}

/** prefer: auf Schreibseiten die passende Linie vorwählen (Ausarbeitung bzw. Präsentation), statt der zuletzt gewählten */
export function useLineTab(kinds: LineKind[], prefer?: LineKind): [LineKind, (k: LineKind) => void] {
  const [tab, setTab] = useState<LineKind>(prefer && kinds.includes(prefer) ? prefer : (kinds[0] ?? 'ausarb'));
  useEffect(() => {
    if (prefer && kinds.includes(prefer)) return;
    try {
      const t = localStorage.getItem(TAB_KEY) as LineKind | null;
      if (t && kinds.includes(t)) setTab(t);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kinds.join()]);
  useEffect(() => {
    if (!kinds.includes(tab) && kinds[0]) setTab(kinds[0]);
  }, [kinds, tab]);
  return [
    tab,
    (k: LineKind) => {
      setTab(k);
      try {
        localStorage.setItem(TAB_KEY, k);
      } catch {}
    },
  ];
}

export function Gliederung(props0: GliederungProps) {
  const ask = useTeacherAsk(props0.teacher, props0.send);
  const props = { ...props0, send: ask.guarded };
  const { map, send, kinds, tab, onTab, onClose, side = 'right' } = props;
  const lines = linesOf(map);
  useSideSlide(side);
  const [both, setBoth] = useState(false);
  const [mine, setMine] = useState(false);
  const { folded, fold } = useFold();
  const hasItems = (['praes', 'ausarb'] as const).some((k) => flatPoints(lines[k].points).some((r) => r.p.items.length));
  const editable = props.canEdit && !lines.locked;
  const put = (next: Lines) => send({ type: 'lines', lines: next });
  const color = LINE_COLOR[tab];

  return (
    <div className={`${g.wrap} ${side === 'left' ? g.fromLeft : g.fromRight}`} style={{ ['--metro' as string]: color }}>
      <div className={g.top}>
        {kinds.length > 1 ? (
          <div className={g.tabs} role="tablist" aria-label="Gliederung">
            <button role="tab" aria-selected={tab === 'praes'} className={`${g.tab} ${tab === 'praes' ? g.on : ''}`} style={{ ['--t' as string]: LINE_COLOR.praes }} onClick={() => onTab('praes')}>
              Präsentation
            </button>
            <button className={g.both} onClick={() => (props.bothHref ? (location.href = props.bothHref) : setBoth(true))} title="Beide Linien nebeneinander (Vollbild)" aria-label="Beide Linien nebeneinander">
              <Icon name="parallel" size={16} />
              <span>beides</span>
            </button>
            <button role="tab" aria-selected={tab === 'ausarb'} className={`${g.tab} ${tab === 'ausarb' ? g.on : ''}`} style={{ ['--t' as string]: LINE_COLOR.ausarb }} onClick={() => onTab('ausarb')}>
              Ausarbeitung
            </button>
          </div>
        ) : (
          <h3 className={g.single}>Gliederung · {LINE_LABEL[tab]}</h3>
        )}
        <div className={g.tools}>
          {(hasItems || lines.locked) && props.canEdit && (
            <button
              className={`btn icon ${lines.locked ? 'on' : ''}`}
              aria-pressed={lines.locked}
              onClick={() => void put({ ...clone(lines), locked: !lines.locked })}
              title={lines.locked ? 'Gesperrt: Die Gliederung ändert sich nicht, auch nicht aus der Mindmap. Klicken zum Öffnen.' : 'Gliederung sperren, damit die Überarbeitung mit Karten erhalten bleibt'}
              aria-label={lines.locked ? 'Gliederung entsperren' : 'Gliederung sperren'}
            >
              <Icon name={lines.locked ? 'lock' : 'unlock'} size={15} />
            </button>
          )}
          <label className={g.mine} title="Nur Objekte zeigen, die du angehängt hast">
            <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> nur meine
          </label>
          {onClose && (
            <button className="btn icon" onClick={onClose} title="Schließen" aria-label="Gliederung schließen">
              <Icon name="close" size={15} />
            </button>
          )}
        </div>
      </div>
      <Line {...props} kind={tab} lines={lines} editable={editable} put={put} mine={mine} folded={folded} fold={fold} />
      {both && (
        <div className={g.full} role="dialog" aria-label="Präsentation und Ausarbeitung nebeneinander">
          <div className={g.fullHead}>
            <span className={g.fullTitle} style={{ color: LINE_COLOR.praes }}>
              Präsentation
            </span>
            <Icon name="parallel" size={18} />
            <span className={g.fullTitle} style={{ color: LINE_COLOR.ausarb }}>
              Ausarbeitung
            </span>
            <span className="grow" />
            <label className={g.mine}>
              <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> nur meine
            </label>
            <button className="btn" onClick={() => setBoth(false)}>
              <Icon name="close" size={14} /> Schließen
            </button>
          </div>
          <Parallel {...props} lines={lines} editable={editable} put={put} mine={mine} folded={folded} fold={fold} />
        </div>
      )}
      {ask.dialog}
    </div>
  );
}

interface LineCtx extends GliederungProps {
  lines: Lines;
  editable: boolean;
  put: (l: Lines) => Promise<boolean>;
  mine: boolean;
  /** Parallelansicht: Texte der Abschnitte zum Vergleich ausklappen */
  compare?: boolean;
  /** eingeklappte Punkte (Schlüssel, gilt in beiden Linien): ihre Unterpunkte sind verborgen */
  folded: Set<string>;
  fold: (key: string) => void;
}

/** Texte der Abschnitte beider Linien (für „Texte vergleichen“), nach Abschnitt; lädt alle 15 Sekunden neu */
function useSectionTexts(docs: GliederungProps['docs'], on: boolean) {
  const [texts, setTexts] = useState<Record<LineKind, Record<string, string>> | null>(null);
  const project = docs?.project;
  const scope = docs?.scope ?? null;
  useEffect(() => {
    if (!on || !project) return;
    let live = true;
    const group = (r: { docs: { sectionId: string; body: string | null }[] }) => {
      const out: Record<string, string> = {};
      for (const d of r.docs) if (d.body?.trim()) out[d.sectionId] = (out[d.sectionId] ? out[d.sectionId] + '\n\n' : '') + d.body.trim();
      return out;
    };
    const load = () =>
      Promise.all((['praes', 'ausarb'] as const).map((k) => get<{ docs: { sectionId: string; body: string | null }[] }>(`/api/projects/${project}/documents?linie=${k}${scope ? `&bereich=${encodeURIComponent(scope)}` : ''}`))).then(
        ([a, b]) => live && setTexts({ praes: group(a), ausarb: group(b) }),
        () => {},
      );
    void load();
    const t = setInterval(load, 15000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [on, project, scope]);
  return texts;
}

/** Text eines Abschnitts schlicht lesbar: Überschriften fett, Auszeichnungen und Escapes weg */
function SectionText({ body }: { body: string | undefined }) {
  if (!body) return <p className={g.noText}>noch kein Text</p>;
  return (
    <div className={g.text}>
      {body.split('\n').map((line, i) => {
        const h = /^#{1,6}\s+/.test(line);
        const t = line.replace(/^#{1,6}\s+/, '').replace(/\\([\\*_`[\]{}^])/g, '$1').replace(/(\*\*|__)(.+?)\1/g, '$2');
        return h ? <b key={i}>{t}</b> : t.trim() ? <p key={i}>{t}</p> : null;
      })}
    </div>
  );
}

function useDrops(ctx: LineCtx, kind: LineKind) {
  const { lines, put, meId, editable } = ctx;
  const [over, setOver] = useState<string | null>(null);
  const accept = (e: React.DragEvent) => editable && (isChatDrag(e) || e.dataTransfer.types.includes(ITEM_MIME) || e.dataTransfer.types.includes(POINT_MIME));
  /**
   * point: Ziel-Punkt (null = neuer Punkt am Ende), into: in dieses Objekt legen, before: vor dieses Objekt,
   * after: abgelegt auf der Linie, neuer Punkt unter dieser Zeile (null = ganz oben)
   */
  const drop = (e: React.DragEvent, point: string | null, into: string | null = null, before: string | null = null, after?: string | null) => {
    const fresh = (l0: Lines, title: string) => {
      const np = newPoint(title);
      const l = after !== undefined ? insertAfterRow(l0, kind, after, np) : clone(l0);
      if (after === undefined) l[kind].points.push(np);
      return { l, id: np.id };
    };
    if (!accept(e)) return;
    e.preventDefault();
    e.stopPropagation();
    setOver(null);
    const pointRaw = e.dataTransfer.getData(POINT_MIME);
    if (pointRaw) {
      // Punkt auf die Linie gezogen: dort einsetzen; auf einen Punkt gezogen: dahinter; ans Ende: ans Ende
      const pm = JSON.parse(pointRaw) as { kind: LineKind; id: string };
      // auf einen anderen Punkt derselben Linie: wird sein Unterpunkt (Jo, 28. Dezember 2026); dazwischen = auf die Linie
      if (point && after === undefined && pm.kind === kind && pm.id !== point) {
        const into = movePointInto(lines, kind, pm.id, point);
        if (into !== lines) return void put(into);
      }
      const rows = flatPoints(lines[kind].points);
      const at = after !== undefined ? after : point ? point : rows.length ? '^' + lines[kind].points[lines[kind].points.length - 1].id : null;
      if (at === pm.id || at === '^' + pm.id) return;
      return void put(movePointAfter(lines, kind, pm.kind, pm.id, at));
    }
    const moving = e.dataTransfer.getData(ITEM_MIME);
    if (moving) {
      if (moving === into || moving === before) return;
      let l = lines;
      let target = point;
      if (!target) {
        const f = fresh(l, shortTitle(findItemLabel(lines, moving) ?? 'Neuer Punkt'));
        l = f.l;
        target = f.id;
      }
      return void put(moveItem(l, moving, { kind, point: target, into, before }));
    }
    const d = readChatDrop(e);
    if (!d) return;
    const label = (d.note?.title || d.body.split('\n')[0] || 'Beitrag').slice(0, 200);
    const it = { note: d.note?.id ?? null, card: null, label, kind: d.note ? 'note' : 'chat', visible: true, by: meId };
    if (!point) {
      // neuer Punkt: kurzer Titel aus den ersten Wörtern, der ganze Text bleibt in der Notiz darunter
      const f = fresh(lines, shortTitle(label));
      return void put(addItem(f.l, kind, f.id, it));
    }
    let l = addItem(lines, kind, point, it, into);
    if (before) {
      // neues Objekt landet am Ende; vor das Ziel schieben
      const found = flatPoints(l[kind].points).find((r) => r.p.id === point)?.p;
      const last = found ? lastItem(found.items, into) : null;
      if (last) l = moveItem(l, last.id, { kind, point, before });
    }
    void put(l);
  };
  const allow = (key: string) => (e: React.DragEvent) => {
    if (!accept(e)) return;
    e.preventDefault();
    e.stopPropagation();
    // Punkt aus der anderen Linie: wird verdoppelt (Kopiecursor)
    const fromOther = e.dataTransfer.types.includes(POINT_MIME + '-' + (kind === 'praes' ? 'ausarb' : 'praes'));
    e.dataTransfer.dropEffect = !fromOther && (e.dataTransfer.types.includes(ITEM_MIME) || e.dataTransfer.types.includes(POINT_MIME)) ? 'move' : 'copy';
    if (over !== key) setOver(key);
  };
  return { over, setOver, drop, allow };
}
/** Titel für einen Punkt aus einem Objekt: erster Satz bzw. höchstens etwa 50 Zeichen, an einer Wortgrenze gekürzt */
function shortTitle(text: string, max = 50): string {
  const t = text.replace(/\s+/g, ' ').trim();
  const sentence = t.match(/^.{12,}?[^\d\s][.!?](?=\s+[A-ZÄÖÜ]|$)/)?.[0];
  if (sentence && sentence.length <= max) return sentence.replace(/[.]$/, '');
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.5 ? cut.slice(0, sp) : cut).replace(/[\s,;:–-]+$/, '') + '\u00a0…';
}
function findItemLabel(l: Lines, id: string): string | null {
  for (const k of ['praes', 'ausarb'] as const)
    for (const r of flatPoints(l[k].points)) {
      const f = findIn(r.p.items, id);
      if (f) return f.label;
    }
  return null;
}
const findIn = (items: LineItem[], id: string): LineItem | null => {
  for (const it of items) {
    if (it.id === id) return it;
    const f = findIn(it.items, id);
    if (f) return f;
  }
  return null;
};
function lastItem(items: LineItem[], into: string | null): LineItem | null {
  if (!into) return items[items.length - 1] ?? null;
  for (const it of items) {
    if (it.id === into) return it.items[it.items.length - 1] ?? null;
    const f = lastItem(it.items, into);
    if (f) return f;
  }
  return null;
}

/**
 * Schiene über der Linie: Objekte direkt auf die Linie legen erzeugt dort einen neuen Punkt. Ein Klick auf die Linie
 * öffnet an der Stelle die Eingabe, die zugleich sucht (Jo, 22. November 2026).
 */
function Rail({ ctx, kind, dz, fallback = null }: { ctx: LineCtx; kind: LineKind; dz: ReturnType<typeof useDrops>; fallback?: string | null }) {
  const [at, setAt] = useState<{ after: string | null; y: number } | null>(null);
  return (
    <>
    <div
      className={`${g.rail} ${dz.over === 'rail' || at ? g.railOver : ''}`}
      style={at ? { ['--gy' as string]: at.y + 'px' } : undefined}
      onClick={(e) => {
        const spot = railSpot(e.currentTarget, e.clientY);
        setAt({ after: spot.after ?? fallback, y: spot.y });
      }}
      data-line-drop={JSON.stringify({ kind, point: null, after: fallback })}
      data-line-rail=""
      onDragOver={(e) => {
        dz.allow('rail')(e);
        e.currentTarget.style.setProperty('--gy', railSpot(e.currentTarget, e.clientY).y + 'px');
      }}
      onDragLeave={() => dz.setOver(null)}
      onDrop={(e) => dz.drop(e, null, null, null, railSpot(e.currentTarget, e.clientY).after ?? fallback)}
      title="Klicken: neuer Punkt an dieser Stelle (oder suchen). Hierher ziehen: neuer Punkt mit dem Objekt"
    />
    {at && (
      <div className={g.railInput} style={{ top: at.y }}>
        <PointSearch ctx={ctx} kind={kind} after={at.after} onDone={() => setAt(null)} />
      </div>
    )}
    </>
  );
}

/**
 * Eingabe für einen neuen Punkt, die zugleich sucht: Karten und Äste der Mindmap, Punkte der anderen Linie (werden
 * verdoppelt) und entfernte Punkte (kommen zurück). Enter ohne Auswahl legt einen neuen Punkt mit dem Text an.
 * after: Zeile, hinter der eingesetzt wird (null = ganz oben, undefined = am Ende).
 */
type Hit = { kind: 'card' | 'other' | 'gone'; id: string; title: string; note: string };
function PointSearch({ ctx, kind, after, onDone }: { ctx: LineCtx; kind: LineKind; after: string | null | undefined; onDone: () => void }) {
  const { lines, map, put } = ctx;
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(-1);
  const other: LineKind = kind === 'praes' ? 'ausarb' : 'praes';
  const hits = useMemo((): Hit[] => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    const here = allPoints(lines[kind].points).filter((p) => !p.removed);
    const cardsHere = new Set(here.map((p) => p.card).filter(Boolean));
    const keysHere = new Set(here.map((p) => p.key));
    const out: Hit[] = [];
    const has = (s: string) => s.toLowerCase().includes(t);
    for (const p of allPoints(lines[kind].points)) if (p.removed && has(titleOf(map, p))) out.push({ kind: 'gone', id: p.id, title: titleOf(map, p), note: 'entfernt, zurückholen' });
    if (ctx.kinds.length > 1)
      for (const p of allPoints(lines[other].points))
        if (!p.removed && !keysHere.has(p.key) && has(titleOf(map, p))) out.push({ kind: 'other', id: p.id, title: titleOf(map, p), note: `aus der ${LINE_LABEL[other]}` });
    for (const c of Object.values(map.cards))
      if (c.title && !cardsHere.has(c.id) && !keysHere.has(c.id) && has(c.title)) out.push({ kind: 'card', id: c.id, title: c.title, note: c.kind === 'cluster' ? 'Ast aus der Mindmap' : 'Karte aus der Mindmap' });
    return out.slice(0, 7);
  }, [q, lines, map, kind, other, ctx.kinds.length]);
  const endAt = () => {
    const pts = lines[kind].points.filter((p) => !p.removed);
    return pts.length ? '^' + pts[pts.length - 1].id : null;
  };
  const place = (l: Lines, p: LinePoint) => {
    if (after !== undefined) return insertAfterRow(l, kind, after, p);
    const n = clone(l);
    n[kind].points.push(p);
    return n;
  };
  function pick(i: number) {
    const h = hits[i];
    const at = after === undefined ? endAt() : after;
    if (!h) {
      const t = q.trim();
      if (t) void put(place(lines, newPoint(t.slice(0, 200))));
    } else if (h.kind === 'card') {
      void put(place(lines, pointFromCard(map, map.cards[h.id], true)));
    } else if (h.kind === 'other') {
      void put(movePointAfter(lines, kind, other, h.id, at));
    } else {
      const l = patchPoint(lines, kind, h.id, (x) => (x.removed = false));
      void put(at === h.id || at === '^' + h.id ? l : movePointAfter(l, kind, kind, h.id, at));
    }
    onDone();
  }
  return (
    <form
      className={g.search}
      onSubmit={(e) => {
        e.preventDefault();
        pick(sel);
      }}
    >
      <input
        autoFocus
        value={q}
        onChange={(e) => (setQ(e.target.value), setSel(-1))}
        onBlur={() => !q.trim() && setTimeout(onDone, 150)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onDone();
          if (e.key === 'ArrowDown') (e.preventDefault(), setSel((i) => Math.min(hits.length - 1, i + 1)));
          if (e.key === 'ArrowUp') (e.preventDefault(), setSel((i) => Math.max(-1, i - 1)));
        }}
        placeholder="Neuer Punkt oder suchen …"
        maxLength={200}
        aria-label="Neuer Punkt oder suchen"
      />
      {q.trim() && (
        <ul className={g.hits} role="listbox">
          <li role="option" aria-selected={sel === -1} className={sel === -1 ? g.hitOn : ''} onMouseDown={(e) => (e.preventDefault(), pick(-1))}>
            <Icon name="plus" size={12} /> <b>{q.trim()}</b> <span>neuer Punkt</span>
          </li>
          {hits.map((h, i) => (
            <li key={h.kind + h.id} role="option" aria-selected={sel === i} className={sel === i ? g.hitOn : ''} onMouseDown={(e) => (e.preventDefault(), pick(i))}>
              <b>{h.title}</b> <span>{h.note}</span>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

/** Ebenen ein- und ausklappen (Jo, 28. Dezember 2026); gilt für den Punkt in beiden Linien */
function useFold() {
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const fold = (key: string) =>
    setFolded((f) => {
      const n = new Set(f);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  return { folded, fold };
}

/** Punkte unter eingeklappten Punkten (ids) */
function foldedAway(points: LinePoint[], folded: Set<string>): Set<string> {
  const out = new Set<string>();
  const walk = (list: LinePoint[], gone: boolean) => list.forEach((p) => (gone && out.add(p.id), walk(p.sub, gone || folded.has(p.key))));
  walk(points, false);
  return out;
}

function Line(ctx: LineCtx & { kind: LineKind }) {
  const { kind, lines, editable, put } = ctx;
  const pts = lines[kind].points;
  const rows = useMemo(() => flatPoints(pts), [pts]);
  const gone = useMemo(() => allRemoved(pts), [pts]);
  const away = useMemo(() => foldedAway(pts, ctx.folded), [pts, ctx.folded]);
  const dz = useDrops(ctx, kind);
  // Punkt mit Unterpunkten beim Darüberfahren leicht herausgehoben (Jo, 28. Dezember 2026)
  const track = useRef<HTMLOListElement>(null);
  const [lift, setLift] = useState<{ id: string; top: number; height: number } | null>(null);
  function hover(e: React.MouseEvent) {
    const head = (e.target as HTMLElement).closest<HTMLElement>('[data-row]');
    const id = head?.dataset.row;
    if (!id || !track.current) return;
    if (lift?.id === id) return;
    const vis = rows.filter((r) => !away.has(r.p.id));
    const i = vis.findIndex((r) => r.p.id === id);
    let j = i;
    while (j + 1 < vis.length && vis[j + 1].level > vis[i].level) j++;
    if (i < 0 || j === i) return setLift(null);
    const a = head!.closest('li');
    const b = track.current.querySelector(`[data-row="${CSS.escape(vis[j].p.id)}"]`)?.closest('li');
    if (!a || !b) return setLift(null);
    const top = (a as HTMLElement).offsetTop;
    setLift({ id, top, height: (b as HTMLElement).offsetTop + (b as HTMLElement).offsetHeight - top });
  }

  return (
    <div className={g.line}>
      {!rows.length && <p className={`muted ${g.hint}`}>{lines.locked ? 'Die Gliederung ist gesperrt.' : 'Noch leer.'}</p>}
      <ol className={g.track} ref={track} onMouseOver={hover} onMouseLeave={() => setLift(null)}>
        {lift && <li className={g.lift} style={{ top: lift.top - 3, height: lift.height + 6 }} aria-hidden role="presentation" />}
        {editable && <Rail ctx={ctx} kind={kind} dz={dz} />}
        {rows.map((r, i) =>
          away.has(r.p.id) ? null : <PointView key={r.p.id} ctx={ctx} kind={kind} p={r.p} level={r.level} rows={rows} index={i} dz={dz} />,
        )}
        {editable && <EndPlus ctx={ctx} kind={kind} dz={dz} />}
      </ol>
      {gone.length > 0 && (
        <details className={g.gone}>
          <summary>Entfernt ({gone.length})</summary>
          {gone.map((p) => (
            <div key={p.id} className={g.goneRow}>
              <span className={g.goneTitle}>{titleOf(ctx.map, p)}</span>
              {editable && (
                <>
                  <button className="btn" onClick={() => void put(patchPoint(lines, kind, p.id, (x) => (x.removed = false)))}>
                    Zurückholen
                  </button>
                  <button className="btn icon" onClick={() => void put(deletePoint(lines, kind, p.id))} title="Endgültig löschen" aria-label="Endgültig löschen">
                    <Icon name="close" size={14} />
                  </button>
                </>
              )}
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

/** Plus im Kreis am Ende der Linie (Jo, 22. November 2026): neuer Punkt; auch Ziel zum Ablegen am Ende */
function EndPlus({ ctx, kind, dz }: { ctx: LineCtx; kind: LineKind; dz: ReturnType<typeof useDrops> }) {
  const [adding, setAdding] = useState(false);
  return (
    <li
      className={`${g.end} ${dz.over === 'end' ? g.over : ''}`}
      data-line-drop={JSON.stringify({ kind, point: null })}
      onDragOver={dz.allow('end')}
      onDragLeave={() => dz.setOver(null)}
      onDrop={(e) => dz.drop(e, null)}
    >
      <button className={g.plusStop} onClick={() => setAdding(true)} title="Neuer Punkt am Ende der Linie" aria-label="Neuer Punkt">
        <Icon name="plus" size={14} />
      </button>
      {adding ? (
        <div className={g.addForm}>
          <PointSearch ctx={ctx} kind={kind} after={undefined} onDone={() => setAdding(false)} />
        </div>
      ) : (
        <button type="button" className={g.endLabel} onClick={() => setAdding(true)}>
          neuer Punkt
        </button>
      )}
    </li>
  );
}

function allRemoved(pts: LinePoint[], out: LinePoint[] = []): LinePoint[] {
  for (const p of pts) {
    if (p.removed) out.push(p);
    else allRemoved(p.sub, out);
  }
  return out;
}

const titleOf = (m: MindMap, p: LinePoint) => (p.card && m.cards[p.card]?.title) || p.title || 'Ohne Titel';
const depthBelow = (p: LinePoint): number => (p.sub.length ? 1 + Math.max(...p.sub.map(depthBelow)) : 0);

/** Eine Station; alle Ebenen sitzen auf derselben Linie (groß, mittel, Punkt in der Linie, Strich) */
function PointView({ ctx, kind, p, level, rows, index, dz }: { ctx: LineCtx; kind: LineKind; p: LinePoint; level: number; rows: { p: LinePoint; level: number }[]; index: number; dz: ReturnType<typeof useDrops> }) {
  const { lines, editable, put, map, people } = ctx;
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState('');
  const [flip, setFlip] = useState(false);
  // aktiver Punkt (Jo, 9. Dezember 2026): Titel in Bearbeitung oder ein Objekt aufgeklappt → gelb gefüllt, Schatten
  const [itemOpen, setItemOpen] = useState(false);
  const active = edit || itemOpen;
  const card = p.card ? map.cards[p.card] : null;
  const ownerId = p.noOwners ? p.owner : (card?.owner ?? p.owner);
  const owner = ownerId != null ? people.find((x) => x.id === ownerId)?.name : null;
  const key = 'p:' + p.id;
  const shared = ctx.kinds.length > 1 && sharedKeys(lines).has('k' + p.key);
  const other: LineKind = kind === 'praes' ? 'ausarb' : 'praes';
  // Geschwister für oben/unten
  const sib = rows.filter((r, i) => r.level === level && sameParent(rows, i, index));
  const pos = sib.findIndex((r) => r.p.id === p.id);
  const prevSame = rows.slice(0, index).reverse().find((r) => r.level <= level);
  const canIndent = !!prevSame && prevSame.level === level && level + depthBelow(p) < MAX_LEVELS - 1;
  const kids = allPoints(p.sub).filter((x) => !x.removed).length;
  const isFolded = ctx.folded.has(p.key);
  const clickT = useRef<number | undefined>(undefined);
  const openCard = () => ctx.onOpen?.(kind, p.card && map.cards[p.card] ? p.card : p.id, p.key);
  const startRename = () => editable && (setDraft(titleOf(map, p)), setEdit(true));

  async function rename() {
    setEdit(false);
    const t = draft.trim();
    if (!t || t === titleOf(map, p)) return;
    // Punkte aus der Mindmap: der Titel gehört der Karte, damit beide gleich bleiben
    if (card) await ctx.send({ type: 'update', id: card.id, patch: { title: t.slice(0, 200) } });
    else await put(patchPoint(lines, kind, p.id, (x) => (x.title = t.slice(0, 200))));
  }

  // Plus zwischen diesem und dem Punkt darüber: verbinden (Jo, 28. Dezember 2026)
  const prevSib = pos > 0 ? sib[pos - 1] : null;
  const joinBtn = editable && prevSib && !lines.locked && (
    <button
      type="button"
      className={g.joinPlus}
      onClick={() => (ctx.onJoin ? ctx.onJoin(p.id) : void put(joinWithPrev(lines, kind, p.id)))}
      title={`„${titleOf(map, p)}“ mit „${titleOf(map, prevSib.p)}“ verbinden: Objekte und Unterpunkte wandern nach oben, der Punkt kommt unter „Entfernt“`}
      aria-label="Mit dem Punkt darüber verbinden"
    >
      +
    </button>
  );
  return (
    <li className={`${g.point} ${g['l' + level]} ${active ? g.active : ''} ${p.card ? '' : g.dashed} ${p.hidden ? g.hiddenPt : ''} ${p.color ? g.colored : ''} ${kids > 0 && isFolded ? g.foldedPt : ''}`} style={p.color ? { ['--pc' as string]: p.color } : undefined}>
      {joinBtn}
      <div
        className={`${g.head} ${dz.over === key ? g.over : ''}`}
        data-row={p.id}
        draggable={editable && !edit}
        onDragStart={(e) => {
          // Punkt samt Unterpunkten ziehen: auf die Linie (dazwischen einsetzen) oder auf einen anderen Punkt (dahinter)
          if ((e.target as HTMLElement).closest('button, select, input')) return e.preventDefault();
          e.dataTransfer.setData(POINT_MIME, JSON.stringify({ kind, id: p.id }));
          e.dataTransfer.setData(POINT_MIME + '-' + kind, '1');
          e.dataTransfer.setData('text/plain', titleOf(map, p));
          e.dataTransfer.effectAllowed = 'move';
        }}
        data-line-drop={JSON.stringify({ kind, point: p.id })}
        onDragOver={dz.allow(key)}
        onDragLeave={() => dz.setOver(null)}
        onDrop={(e) => dz.drop(e, p.id)}
      >
        {ctx.onOpen ? (
          <button
            type="button"
            className={`${g.stop} ${g.stopOpen}`}
            data-stop
            onClick={() => (kids > 0 ? ctx.fold(p.key) : openCard())}
            aria-expanded={kids > 0 ? !isFolded : undefined}
            title={kids > 0 ? (isFolded ? `${kids} Unterpunkte ausklappen` : 'Unterpunkte einklappen') : `Karte „${titleOf(map, p)}“ öffnen`}
            aria-label={kids > 0 ? (isFolded ? 'Unterpunkte ausklappen' : 'Unterpunkte einklappen') : `Karte „${titleOf(map, p)}“ öffnen`}
          />
        ) : (
          <span className={g.stop} data-stop aria-hidden />
        )}
        {kids > 0 && !ctx.onOpen && (
          <button
            type="button"
            className={`${g.fold} ${isFolded ? g.folded : ''}`}
            onClick={() => ctx.fold(p.key)}
            aria-expanded={!isFolded}
            title={isFolded ? `${kids} Unterpunkte ausklappen` : 'Unterpunkte einklappen'}
            aria-label={isFolded ? 'Unterpunkte ausklappen' : 'Unterpunkte einklappen'}
          >
            <Icon name="chevronDown" size={12} />
          </button>
        )}
        {edit ? (
          <textarea
            className={g.titleInput}
            autoFocus
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value.replace(/\n/g, ' '))}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={() => void rename()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                (e.target as HTMLTextAreaElement).blur();
              }
              if (e.key === 'Escape') setEdit(false);
            }}
            maxLength={200}
            aria-label="Titel des Punkts"
          />
        ) : (
          <>
          {/* Ein- und Ausrücken direkt neben dem Titel, nur beim Darüberfahren (Jo, 28. Dezember 2026) */}
          {editable && level > 0 && (
            <button type="button" className={`btn icon ${g.levelBtn}`} onClick={() => void put(indentPoint(lines, kind, p.id, -1))} title="Ausrücken: eine Ebene höher" aria-label="Ausrücken">
              <Icon name="outdent" size={13} />
            </button>
          )}
          <span
            className={`${g.title} ${editable ? g.editableTitle : ''}`}
            onClick={() => {
              if (!ctx.onOpen) return startRename();
              // Wort öffnet die Karte, Doppelklick benennt um (Jo, 28. Dezember 2026); der Kreis klappt Ebenen
              clearTimeout(clickT.current);
              clickT.current = window.setTimeout(openCard, 230);
            }}
            onDoubleClick={() => ctx.onOpen && (clearTimeout(clickT.current), startRename())}
            title={`${titleOf(map, p)}\n${p.card ? 'aus der Mindmap' : 'nur in der Gliederung (nicht in der Mindmap)'}${ctx.onOpen ? ' · Klicken: Karte öffnen' + (editable ? ' · Doppelklick: umbenennen' : '') : editable ? ' · Klicken zum Bearbeiten' : ''}`}
          >
            {titleOf(map, p)}
          </span>
          {editable && canIndent && (
            <button type="button" className={`btn icon ${g.levelBtn}`} onClick={() => void put(indentPoint(lines, kind, p.id, 1))} title="Einrücken: Unterpunkt des Punkts davor" aria-label="Einrücken">
              <Icon name="indent" size={13} />
            </button>
          )}
          </>
        )}
        {/* Rückseite: der Name als farblose Pille dreht die Karte um, kein Punkt in der Gegenfarbe (Jo, 27. Dezember 2026) */}
        {shared ? (
          <button
            type="button"
            className={`${g.owner} ${g.ownerFlip} ${owner ? '' : g.flipOnly} ${flip ? g.sharedOn : ''}`}
            onClick={() => setFlip((f) => !f)}
            aria-pressed={flip}
            title={`Auch in der ${LINE_LABEL[other]}: Karte umdrehen und die Rückseite zeigen`}
            aria-label={`${owner ? owner + ', ' : ''}Rückseite: ${LINE_LABEL[other]}`}
          >
            {owner ?? 'Rückseite'}
          </button>
        ) : (
          owner && <span className={g.owner}>{owner}</span>
        )}
        {editable && (
          <span className={g.actions}>
            {!card && level === 0 && people.length > 0 && (
              <select
                className={g.ownerSel}
                value={p.owner ?? ''}
                onChange={(e) => void put(patchPoint(lines, kind, p.id, (x) => (x.owner = e.target.value ? Number(e.target.value) : null)))}
                title="Wer ist zuständig?"
                aria-label="Zuständig"
              >
                <option value="">niemand</option>
                {people.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            )}
            {ctx.kinds.length > 1 && !shared && (
              <button className="btn icon" onClick={() => void put(copyPoint(lines, kind, p.id))} title={`Auch in die ${LINE_LABEL[other]} übernehmen`} aria-label={`In die ${LINE_LABEL[other]}`}>
                <Icon name="copy" size={13} />
              </button>
            )}
            <button className="btn icon" disabled={pos <= 0} onClick={() => void put(movePoint(lines, kind, p.id, -1))} title="Nach oben" aria-label="Nach oben">
              <Icon name="up" size={13} />
            </button>
            <button className="btn icon" disabled={pos < 0 || pos >= sib.length - 1} onClick={() => void put(movePoint(lines, kind, p.id, 1))} title="Nach unten" aria-label="Nach unten">
              <Icon name="down" size={13} />
            </button>
            <button
              className="btn icon"
              onClick={() => void put(patchPoint(lines, kind, p.id, (x) => (x.hidden = !x.hidden)))}
              title={p.hidden ? 'Ausgeblendet: zählt nicht für Ausarbeitung und Folien. Klicken zum Einblenden.' : 'Ausblenden (bleibt in der Gliederung, erscheint in der Mindmap grau)'}
              aria-label={p.hidden ? 'Einblenden' : 'Ausblenden'}
            >
              <Icon name={p.hidden ? 'eyeOff' : 'eye'} size={13} />
            </button>
            <button className="btn icon" onClick={() => void put(patchPoint(lines, kind, p.id, (x) => (x.removed = true)))} title="Aus der Gliederung nehmen (in der Mindmap grau)" aria-label="Entfernen">
              <Icon name="close" size={13} />
            </button>
          </span>
        )}
      </div>
      {flip && shared && <Backside ctx={ctx} kind={kind} p={p} onClose={() => setFlip(false)} />}
      {p.items.length > 0 && <Items ctx={ctx} kind={kind} point={p.id} items={p.items} dz={dz} depth={0} onActive={setItemOpen} />}
    </li>
  );
}

/**
 * Rückseite eines Punkts (Jo, 22. November 2026): derselbe Punkt in der anderen Linie, wie die Rückseite einer Karte.
 * Unterschiede sind markiert: Unterpunkte nur dort (+) oder nur hier (−), anderer Titel, ausgeblendet, Objekte.
 */
function Backside({ ctx, kind, p, onClose }: { ctx: LineCtx; kind: LineKind; p: LinePoint; onClose: () => void }) {
  const { lines, map } = ctx;
  const other: LineKind = kind === 'praes' ? 'ausarb' : 'praes';
  const twin = allPoints(lines[other].points).find((x) => x.key === p.key && !x.removed);
  if (!twin) return null;
  const subsOf = (x: LinePoint) => flatPoints(x.sub).map((r) => ({ key: r.p.key, title: titleOf(map, r.p), level: r.level }));
  const front = subsOf(p);
  const back = subsOf(twin);
  const frontKeys = new Set(front.map((r) => r.key));
  const backKeys = new Set(back.map((r) => r.key));
  const onlyHere = front.filter((r) => !backKeys.has(r.key));
  const diffTitle = titleOf(map, twin) !== titleOf(map, p);
  const count = (items: LineItem[]): number => items.reduce((n, it) => n + 1 + count(it.items), 0);
  const same = !diffTitle && !onlyHere.length && back.every((r) => frontKeys.has(r.key)) && twin.hidden === p.hidden && count(twin.items) === count(p.items);
  return (
    <div className={g.back} style={{ ['--o' as string]: LINE_COLOR[other] }} role="region" aria-label={`Rückseite: ${LINE_LABEL[other]}`}>
      <div className={g.backHead}>
        <span className={g.backKind}>Rückseite · {LINE_LABEL[other]}</span>
        <span className="grow" />
        {ctx.kinds.length > 1 && (
          <button className={g.backGo} onClick={() => ctx.onTab(other)} title={`Zur ${LINE_LABEL[other]} wechseln`}>
            zur {LINE_LABEL[other]}
          </button>
        )}
        <button className="btn icon" onClick={onClose} title="Karte zurückdrehen" aria-label="Rückseite schließen">
          <Icon name="close" size={12} />
        </button>
      </div>
      <div className={`${g.backTitle} ${diffTitle ? g.diff : ''}`}>{titleOf(map, twin)}</div>
      {twin.hidden && <div className={g.backNote}>dort ausgeblendet</div>}
      {back.length > 0 && (
        <ul className={g.backSubs}>
          {back.map((r) => (
            <li key={'b' + r.key} className={frontKeys.has(r.key) ? '' : g.onlyThere} style={{ paddingInlineStart: r.level * 12 }} title={frontKeys.has(r.key) ? 'auf beiden Seiten' : `nur in der ${LINE_LABEL[other]}`}>
              {frontKeys.has(r.key) ? '·' : '+'} {r.title}
            </li>
          ))}
          {onlyHere.map((r) => (
            <li key={'f' + r.key} className={g.onlyHere} title={`nur in der ${LINE_LABEL[kind]}`}>
              − {r.title}
            </li>
          ))}
        </ul>
      )}
      {!back.length && onlyHere.length > 0 && (
        <ul className={g.backSubs}>
          {onlyHere.map((r) => (
            <li key={'f' + r.key} className={g.onlyHere} title={`nur in der ${LINE_LABEL[kind]}`}>
              − {r.title}
            </li>
          ))}
        </ul>
      )}
      {count(twin.items) > 0 && (
        <div className={g.backNote}>
          {count(twin.items)} {count(twin.items) === 1 ? 'Objekt' : 'Objekte'}: {twin.items.map((it) => it.label).join(', ')}
        </div>
      )}
      {same && <div className={g.backNote}>Beide Seiten stimmen überein.</div>}
    </div>
  );
}
/** Haben die Zeilen i und j (gleiche Ebene) denselben Elternpunkt? Kein flacherer Punkt dazwischen. */
function sameParent(rows: { level: number }[], i: number, j: number): boolean {
  const lv = rows[j].level;
  const [a, b] = i < j ? [i, j] : [j, i];
  for (let k = a + 1; k < b; k++) if (rows[k].level < lv) return false;
  return true;
}

function Items({ ctx, kind, point, items, dz, depth, onActive }: { ctx: LineCtx; kind: LineKind; point: string; items: LineItem[]; dz: ReturnType<typeof useDrops>; depth: number; onActive?: (on: boolean) => void }) {
  const { lines, editable, put, mine, meId, map } = ctx;
  const [open, setOpen] = useState<string | null>(null);
  const [subOpen, setSubOpen] = useState(false);
  useEffect(() => {
    onActive?.(open !== null || subOpen);
  }, [open, subOpen, onActive]);
  const shared = ctx.kinds.length > 1 ? sharedKeys(lines) : new Set<string>();
  return (
    <ul className={g.items}>
      {items
        .filter((it) => !mine || it.by === meId || it.items.some((x) => x.by === meId))
        .map((it) => {
          const key = 'i:' + it.id;
          const info = it.note ? ctx.noteInfo?.(it.note) : undefined;
          const label = (info ? info.label : it.card ? map.cards[it.card]?.title : undefined) || it.label || 'Objekt';
          const kindLabel = KIND[info?.kind ?? it.kind] ?? it.kind;
          const both = (it.note && shared.has('n' + it.note)) || (it.card && shared.has('c' + it.card));
          return (
            <li
              key={it.id}
              className={`${g.item} ${it.visible ? '' : g.hiddenItem} ${dz.over === key ? g.over : ''} ${dz.over === 'b:' + it.id ? g.before : ''}`}
              style={{ ['--lvl' as string]: depth }}
              draggable={editable && open !== it.id}
              onDragStart={(e) => {
                e.stopPropagation();
                e.dataTransfer.setData(ITEM_MIME, it.id);
                e.dataTransfer.setData('text/plain', label);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => {
                // obere Kante: davor einsortieren, sonst hineinlegen
                const r = e.currentTarget.getBoundingClientRect();
                const top = e.clientY - r.top < Math.min(14, r.height * 0.3);
                dz.allow(top ? 'b:' + it.id : key)(e);
              }}
              onDragLeave={() => dz.setOver(null)}
              onDrop={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                const top = e.clientY - r.top < Math.min(14, r.height * 0.3);
                dz.drop(e, point, top ? null : it.id, top ? it.id : null);
              }}
            >
              <div className={g.itemHead}>
                <span className={g.kind}>{kindLabel}</span>
                <button
                  type="button"
                  className={g.itemTitle}
                  onClick={() => setOpen((o) => (o === it.id ? null : it.id))}
                  aria-expanded={open === it.id}
                  title={open === it.id ? 'Zuklappen' : it.note ? 'Aufklappen: ganzen Text lesen und bearbeiten' : 'Aufklappen und bearbeiten'}
                >
                  {label}
                </button>
                {both && <span className={g.bothTag}>in beiden</span>}
                {editable && (
                  <>
                    <button
                      className="btn icon"
                      onClick={() => void put(patchItem(lines, it.id, (x) => (x.visible = !x.visible)))}
                      title={it.visible ? 'Sichtbar: erscheint auf derselben Folie bzw. im selben Absatz. Klicken zum Ausblenden.' : 'Ausgeblendet: bleibt als Beleg dabei. Klicken zum Einblenden.'}
                      aria-label={it.visible ? 'Ausblenden' : 'Einblenden'}
                      aria-pressed={it.visible}
                    >
                      <Icon name={it.visible ? 'eye' : 'eyeOff'} size={13} />
                    </button>
                    <button className="btn icon" onClick={() => void put(dropItem(lines, it.id))} title="Abhängen (die Notiz bleibt)" aria-label="Abhängen">
                      <Icon name="close" size={13} />
                    </button>
                  </>
                )}
              </div>
              {open === it.id && <ItemEditor ctx={ctx} it={it} label={label} onClose={() => setOpen(null)} />}
              {it.items.length > 0 && <Items ctx={ctx} kind={kind} point={point} items={it.items} dz={dz} depth={depth + 1} onActive={setSubOpen} />}
            </li>
          );
        })}
    </ul>
  );
}

/**
 * Aufgeklapptes Objekt (Jo, 9. Dezember 2026): eine Notiz zeigt Titel und ganzen Text und lässt sich hier ändern
 * (eigene Notiz oder Lehrkraft; der Server prüft). Die Änderung gilt für die Notiz selbst, also auch im Thread und in
 * der Mindmap. Ein Chat-Beitrag ohne Notiz hat nur seine Beschriftung in der Gliederung.
 */
function ItemEditor({ ctx, it, label, onClose }: { ctx: LineCtx; it: LineItem; label: string; onClose: () => void }) {
  const { lines, editable, put } = ctx;
  const [state, setState] = useState<'load' | 'ok' | 'none'>(it.note ? 'load' : 'ok');
  const [can, setCan] = useState(!it.note && editable);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState(it.note ? '' : it.label);
  const [orig, setOrig] = useState({ title: '', body: it.note ? '' : it.label });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!it.note) return;
    let live = true;
    void (ctx.notes?.one(it.note) ?? Promise.resolve(null)).then((n) => {
      if (!live) return;
      if (!n) return setState('none');
      setTitle(n.title);
      setBody(n.body);
      setOrig({ title: n.title, body: n.body });
      setCan(n.canEdit);
      setState('ok');
    });
    return () => {
      live = false;
    };
    // nur beim Aufklappen laden: ctx.notes ist bei jedem Rendern ein neues Objekt
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [it.note]);
  const dirty = title !== orig.title || body !== orig.body;
  async function save() {
    if (!dirty || busy) return;
    setBusy(true);
    setErr(null);
    if (it.note && ctx.notes) {
      const e = await ctx.notes.patch(it.note, { title: title.trim(), body });
      if (e) {
        setBusy(false);
        return setErr(e);
      }
      // Schnappschuss in der Gliederung nachziehen (die Seite „Gliederung“ kennt die Notizen nicht)
      const nl = (title.trim() || body.split('\n')[0] || label).slice(0, 200);
      if (editable && nl !== it.label) await put(patchItem(lines, it.id, (x) => (x.label = nl)));
    } else {
      const nl = body.replace(/\s+/g, ' ').trim().slice(0, 200);
      if (nl) await put(patchItem(lines, it.id, (x) => (x.label = nl)));
    }
    setBusy(false);
    setOrig({ title, body });
    onClose();
  }
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void save();
    }
  };
  if (state === 'load') return <div className={g.itemBody}>Lädt …</div>;
  if (state === 'none') return <div className={g.itemBody}>Diese Notiz gibt es nicht mehr oder du kannst sie nicht sehen.</div>;
  if (!can)
    return (
      <div className={g.itemBody}>
        {title && <div className={g.itemReadTitle}>{title}</div>}
        <div className={g.itemRead}>{body || label}</div>
      </div>
    );
  return (
    <div className={g.itemBody} onKeyDown={keys}>
      {it.note && <input className={g.itemField} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Titel (frei lassen: erste Zeile)" aria-label="Titel der Notiz" />}
      <textarea className={`${g.itemField} ${g.itemText}`} autoFocus value={body} onChange={(e) => setBody(e.target.value)} maxLength={it.note ? 10000 : 200} aria-label={it.note ? 'Text der Notiz' : 'Beschriftung'} />
      {err && <div className={g.itemErr}>{err}</div>}
      <div className={g.itemBtns}>
        {it.note && <span className={g.itemHint}>Ändert die Notiz überall</span>}
        <span className="grow" />
        <button className="btn" onClick={onClose}>
          Abbrechen
        </button>
        <button className="btn primary" disabled={!dirty || busy} onClick={() => void save()} title="Speichern (Strg+Enter)">
          Speichern
        </button>
      </div>
    </div>
  );
}

/**
 * Beide Linien nebeneinander (Jo, 22. November 2026): gleiche Punkte auf einer Höhe, verbunden durch eine hellgraue
 * Linie. Stehen gleiche Punkte vertauscht, verbindet sie eine graue Linie mit zwei Bögen; ein Klick darauf stellt den
 * Punkt der Präsentation seinem Gegenstück gegenüber. Am Ende jeder Linie ein Plus für einen neuen Punkt.
 */
function Parallel(ctx: LineCtx) {
  const { lines, editable, put, map } = ctx;
  const texts = useSectionTexts(ctx.docs, !!ctx.compare);
  const [shut, setShut] = useState<Set<string>>(new Set());
  /** aufgeklappte Karten (Schlüssel der Punkte): beide Seiten nebeneinander unter der Zeile (Jo, 27. Dezember 2026) */
  const [unfolded, setUnfolded] = useState<Set<string>>(new Set());
  const vctx: LineCtx = ctx.cardsOf
    ? {
        ...ctx,
        onOpen: (_k, _s, key) =>
          setUnfolded((u) => {
            const n = new Set(u);
            if (n.has(key)) n.delete(key);
            else n.add(key);
            return n;
          }),
      }
    : ctx;
  const sectionOf = (p: LinePoint) => (p.card && map.cards[p.card] ? p.card : p.id);
  // Unterpunkte haben keine eigene Karte, sie sind Überschriften in der Karte ihres obersten Punkts
  const topOf = (k: LineKind, p: LinePoint) => lines[k].points.find((t) => t.id === p.id || allPoints(t.sub).some((x) => x.id === p.id)) ?? p;
  // jede Ebene bekommt ihre eigene Zeile (Jo, 27. Dezember 2026): Unterpunkte stehen neben ihrem Zwilling und klappen auf
  const rows = alignRows(
    flatPoints(lines.praes.points.filter((p) => !p.removed)).map((r) => r.p),
    flatPoints(lines.ausarb.points.filter((p) => !p.removed)).map((r) => r.p),
  );
  // eingeklappte Ebenen ausblenden; aufgeklappte Punkte mit Unterpunkten rahmen ihre Gruppe ein (Jo, 28. Dezember 2026)
  const awayL = useMemo(() => foldedAway(lines.praes.points, ctx.folded), [lines.praes.points, ctx.folded]);
  const awayR = useMemo(() => foldedAway(lines.ausarb.points, ctx.folded), [lines.ausarb.points, ctx.folded]);
  const frames = useMemo(() => {
    const out: Record<'L' | 'R', ({ top: boolean; end: boolean } | undefined)[]> = { L: [], R: [] };
    for (const sd of ['L', 'R'] as const) {
      const at = (j: number) => (sd === 'L' ? rows[j].left : rows[j].right);
      const away = sd === 'L' ? awayL : awayR;
      for (let i = 0; i < rows.length; i++) {
        const p = at(i);
        if (!p || out[sd][i] || !unfolded.has(p.key) || ctx.folded.has(p.key) || away.has(p.id)) continue;
        const kids = new Set(allPoints(p.sub).filter((x) => !x.removed).map((x) => x.id));
        if (!kids.size) continue;
        let last = i;
        for (let j = i + 1; j < rows.length; j++) if (at(j) && kids.has(at(j)!.id)) last = j;
        if (last === i) continue;
        for (let j = i; j <= last; j++) out[sd][j] = { top: j === i, end: j === last };
      }
    }
    return out;
  }, [rows, unfolded, ctx.folded, awayL, awayR]);
  const dzA = useDrops(ctx, 'praes');
  const dzB = useDrops(ctx, 'ausarb');
  /** Übernahme über den Knubbel: Ziel-Linie, Zwilling, Text der bestehenden Seite, Markierungen */
  const [taking, setTaking] = useState<{ key: string; kind: LineKind; twin: LinePoint; body: string | null; marks: TakeMark[] } | null>(null);
  const docsUrl = (k: LineKind) => `/api/projects/${ctx.docs?.project}/documents?linie=${k}${ctx.docs?.scope ? `&bereich=${encodeURIComponent(ctx.docs.scope)}` : ''}`;
  const startTaking = (kind: LineKind, twin: LinePoint) => {
    setTaking({ key: twin.key, kind, twin, body: null, marks: [] });
    setUnfolded((u) => new Set(u).add(twin.key));
    const from: LineKind = kind === 'praes' ? 'ausarb' : 'praes';
    if (!ctx.docs?.project) return setTaking((t) => t && { ...t, body: '' });
    get<{ docs: { sectionId: string; body: string | null }[] }>(docsUrl(from))
      .then((r) => r.docs.filter((d) => d.sectionId === sectionOf(twin) && d.body?.trim()).map((d) => d.body!.trim()).join('\n\n'))
      .catch(() => '')
      .then((body) => setTaking((t) => (t && t.key === twin.key ? { ...t, body } : t)));
  };
  const stopTaking = () => {
    if (taking) setUnfolded((u) => {
      const n = new Set(u);
      n.delete(taking.key);
      return n;
    });
    setTaking(null);
  };
  // Hauptpunkt vor der Zeile i in einer Linie (für Ablegen auf der Linie in einer Lücke oder über dem ersten Punkt)
  const prevOf = (side: 'left' | 'right', i: number) => {
    for (let k = i - 1; k >= 0; k--) if (rows[k][side]) return '^' + rows[k][side]!.id;
    return null;
  };
  // vertauschte Paare: links nur in Zeile i, rechts nur in Zeile j, gleicher Schlüssel
  const swaps = rows.flatMap((r, i) => {
    if (!r.left || r.right) return [];
    const j = rows.findIndex((x) => !x.left && x.right?.key === r.left!.key);
    return j >= 0 ? [{ i, j, id: r.left.id }] : [];
  });
  const box = useRef<HTMLDivElement>(null);
  const [arcs, setArcs] = useState<{ id: string; d: string }[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const on = () => setTick((t) => t + 1);
    addEventListener('resize', on);
    return () => removeEventListener('resize', on);
  }, []);
  useLayoutEffect(() => {
    const b = box.current?.getBoundingClientRect();
    if (!b || !box.current) return;
    const stop = (i: number, side: string) => {
      const el = box.current!.querySelector<HTMLElement>(`[data-prow="${i}"] [data-side="${side}"] [data-stop]`);
      const r = el?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2 - b.left + box.current!.scrollLeft, y: r.top + r.height / 2 - b.top + box.current!.scrollTop } : null;
    };
    const next = swaps.flatMap((s) => {
      const a = stop(s.i, 'left');
      const z = stop(s.j, 'right');
      if (!a || !z) return [];
      const mx = (a.x + z.x) / 2;
      return [{ id: s.id, d: `M${a.x} ${a.y} C${mx} ${a.y} ${mx} ${z.y} ${z.x} ${z.y}` }];
    });
    if (JSON.stringify(next) !== JSON.stringify(arcs)) setArcs(next);
  });
  void tick;
  /** Punkt in die andere Linie übernehmen, auf Wunsch mit Text für die neue Seite */
  const takeOver = async (kind: LineKind, twin: LinePoint, text: string | null) => {
    const from: LineKind = kind === 'praes' ? 'ausarb' : 'praes';
    const l = copyPoint(lines, from, twin.id);
    const np = allPoints(l[kind].points).find((x) => x.key === twin.key && !x.removed);
    if (!(await put(l)) || !np || !text?.trim() || !ctx.docs?.project) return;
    const { project, scope } = ctx.docs;
    type D = { id: number; sectionId: string; body: string | null; rev: number };
    try {
      await post(`/api/projects/${project}/documents/sync`, { scope, line: kind });
      const target = (await get<{ docs: D[] }>(docsUrl(kind))).docs.find((d) => d.sectionId === sectionOf(np));
      if (target && !target.body?.trim()) await putApi(`/api/documents/${target.id}/text`, { body: text.trim() + '\n', rev: target.rev });
    } catch {
      ctx.show?.('Der Punkt ist übernommen, der Text aber nicht. Bitte noch einmal über die Karte versuchen.');
    }
  };
  /**
   * Knubbel (Jo, 27. Dezember 2026): steht ein Punkt nur in der anderen Linie, liegt hier auf der Linie ein kleiner,
   * blasser Kreis; beim Darüberfahren zeigt eine Linie den Zwilling. Klick klappt die bestehende Seite auf, auf dieser
   * Seite fragt ein Feld, was übernommen wird (Markieren drüben, „Alles“, „Nur Titel und Überschriften“). Eine
   * hineingezogene Notiz kommt gleich als Objekt an den neuen Punkt.
   */
  const knob = (kind: LineKind, twin: LinePoint) => {
    const from: LineKind = kind === 'praes' ? 'ausarb' : 'praes';
    const take = () => {
      const l = copyPoint(lines, from, twin.id);
      return { l, id: allPoints(l[kind].points).find((x) => x.key === twin.key && !x.removed)?.id ?? null };
    };
    const key = 'knob' + twin.id;
    const open = taking?.key === twin.key;
    return (
      <li className={`${g.point} ${g.knobPt}`}>
        <div
          className={`${g.head} ${dzOf(kind).over === key ? g.over : ''}`}
          onDragOver={(e) => {
            if (!editable || !isChatDrag(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            if (dzOf(kind).over !== key) dzOf(kind).setOver(key);
          }}
          onDragLeave={() => dzOf(kind).setOver(null)}
          onDrop={(e) => {
            const d = readChatDrop(e);
            dzOf(kind).setOver(null);
            if (!editable || !d) return;
            e.preventDefault();
            const { l, id } = take();
            const label = (d.note?.title || d.body.split('\n')[0] || 'Beitrag').slice(0, 200);
            void put(id ? addItem(l, kind, id, { note: d.note?.id ?? null, card: null, label, kind: d.note ? 'note' : 'chat', visible: true, by: ctx.meId }) : l);
          }}
        >
          <button
            type="button"
            className={`${g.stop} ${g.knobStop}`}
            disabled={!editable}
            onClick={() => (open ? stopTaking() : startTaking(kind, twin))}
            title={kind === 'praes' ? 'Noch nicht in der Präsentation' : 'Noch nicht in der Ausarbeitung'}
            aria-label={kind === 'praes' ? 'In die Präsentation übernehmen' : 'In die Ausarbeitung übernehmen'}
            aria-expanded={open}
          />
        </div>
      </li>
    );
  };
  const dzOf = (k: LineKind) => (k === 'praes' ? dzA : dzB);
  const cell = (kind: LineKind, p: LinePoint | null, dz: ReturnType<typeof useDrops>, i: number, twin: LinePoint | null = null) => {
    // Ebenen (Jo, 27. Dezember 2026): Geschwister und Einrücken aus der ganzen Linie bestimmen; je Zeile nur ein Punkt
    const full = flatPoints(lines[kind].points.filter((x) => !x.removed));
    const at = p ? full.findIndex((r) => r.p.id === p.id) : -1;
    const flat = p && at >= 0 ? [full[at]] : [];
    return (
      <ol className={`${g.track} ${g.pTrack}`} style={{ ['--metro' as string]: LINE_COLOR[kind] }}>
        {editable && <Rail ctx={ctx} kind={kind} dz={dz} fallback={prevOf(kind === 'praes' ? 'left' : 'right', i)} />}
        {flat.map((r, i) => (
          <PointView key={r.p.id} ctx={vctx} kind={kind} p={r.p} level={r.level} rows={full} index={at + i} dz={dz} />
        ))}
        {!p && (twin ? knob(kind, twin) : <li className={g.gap} />)}
      </ol>
    );
  };
  return (
    <div className={g.parallel} ref={box} data-parallel>
      <svg className={g.arcs} aria-hidden={!arcs.length}>
        {arcs.map((a) => (
          <g key={a.id} className={editable ? g.arcLive : ''} onClick={() => editable && void put(alignPoint(lines, 'praes', a.id, rows))}>
            <title>Vertauscht: klicken, damit beide Punkte einander gegenüberstehen</title>
            <path className={g.arcHit} d={a.d} />
            <path className={g.arc} d={a.d} />
          </g>
        ))}
      </svg>
      {rows.map((r, i) => {
        const rk = (r.left?.id ?? '') + (r.right?.id ?? '');
        const open = !shut.has(rk);
        if ((!r.left || awayL.has(r.left.id)) && (!r.right || awayR.has(r.right.id))) return null;
        // eingeklappt nur auf einer Seite: dort eine Lücke, kein Knubbel
        const hideL = !!r.left && awayL.has(r.left.id);
        const hideR = !!r.right && awayR.has(r.right.id);
        const cardOpen = !!ctx.cardsOf && unfolded.has((r.left ?? r.right)!.key);
        const fr = (card: boolean) =>
          (['L', 'R'] as const)
            .map((sd) => {
              const f = frames[sd][i];
              if (!f) return '';
              // oben nur an der Zeile des Punkts, unten an der letzten sichtbaren Zeile der Gruppe
              const top = f.top && !card;
              const end = f.end && (card || !cardOpen);
              return `${g['fr' + sd]} ${top ? g['fr' + sd + 'Top'] : ''} ${end ? g['fr' + sd + 'End'] : ''}`;
            })
            .join(' ');
        return (
        <Fragment key={rk}>
        <div
          className={`${fr(false)} ${g.row} ${ctx.cardsOf && unfolded.has((r.left ?? r.right)!.key) && !(taking && taking.key === (r.left ?? r.right)!.key) ? `${r.left ? g.openL : ''} ${r.right ? g.openR : ''}` : ''}`}
          data-prow={i}
        >
          <div className={`${g.left} ${g.mirror}`} data-side="left">
            {cell('praes', hideL ? null : r.left, dzA, i, hideL ? null : r.right)}
          </div>
          <div className={g.bridge} aria-hidden data-bridge>
            {/* Verbindung = Schalter: Ausarbeitung als Zusatzmaterial der Folie freigeben (Jo, 27. Dezember 2026) */}
            {r.left && r.right && !hideL && !hideR && (
              <button
                type="button"
                className={`${g.connector} ${g.extraLink} ${r.left.extra ? g.extraOn : ''}`}
                disabled={!editable}
                aria-pressed={!!r.left.extra}
                onClick={() => void put(patchPoint(lines, 'praes', r.left!.id, (x) => (x.extra = !x.extra || undefined)))}
                title={r.left.extra ? 'Die Ausarbeitung ist Zusatzmaterial der Folie. Klicken: Freigabe zurücknehmen' : 'Klicken: die Ausarbeitung als Zusatzmaterial der Folie freigeben'}
                aria-label="Ausarbeitung als Zusatzmaterial der Folie"
              />
            )}
            {!!r.left !== !!r.right && <span className={`${g.connector} ${g.knobLink}`} />}
          </div>
          <div className={g.right} data-side="right">
            {cell('ausarb', hideR ? null : r.right, dzB, i, hideR ? null : r.left)}
          </div>
        </div>
        {ctx.cardsOf && unfolded.has((r.left ?? r.right)!.key) && (
          <div className={`${fr(true)} ${g.row} ${g.textRow} ${g.cardRow}`}>
            {(['praes', 'ausarb'] as const).map((k) => {
              const p = k === 'praes' ? r.left : r.right;
              const twin = k === 'praes' ? r.right : r.left;
              const tk = taking && taking.key === (r.left ?? r.right)!.key ? taking : null;
              const bridgeEl = (
                <div key="b" className={g.bridge}>
                  {tk && <span className={`${g.takeArrow} ${tk.kind === 'praes' ? g.toLeft : ''}`} style={{ ['--metro' as string]: LINE_COLOR[tk.kind] }} aria-label={`Kopieren in die ${LINE_LABEL[tk.kind]}`} />}
                </div>
              );
              if (tk && p && k !== tk.kind)
                return [
                  <div key={k} className={`${k === 'praes' ? g.left : g.right} ${g.textCell}`} style={{ ['--metro' as string]: LINE_COLOR[k] }}>
                    {tk.body === null ? <p className="muted">Lädt …</p> : <TakeSource body={tk.body} title={titleOf(map, p)} marks={tk.marks} onMarks={(marks) => setTaking({ ...tk, marks })} />}
                  </div>,
                  ...(k === 'praes' ? [bridgeEl] : []),
                ];
              if (tk && !p)
                return [
                  <div key={k} className={`${k === 'praes' ? g.left : g.right} ${g.textCell}`} style={{ ['--metro' as string]: LINE_COLOR[k] }}>
                    <TakeTarget
                      kind={k}
                      body={tk.body ?? ''}
                      marks={tk.marks}
                      onMarks={(marks) => setTaking({ ...tk, marks })}
                      allMarks={() => allOf(tk.body ?? '')}
                      onTitles={() => (setTaking(null), void takeOver(k, tk.twin, null))}
                      onTake={(text) => (setTaking(null), void takeOver(k, tk.twin, text))}
                      onCancel={stopTaking}
                    />
                  </div>,
                  ...(k === 'praes' ? [bridgeEl] : []),
                ];
              const cellEl = (
                <div key={k} className={`${k === 'praes' ? g.left : g.right} ${g.textCell}`} style={{ ['--metro' as string]: LINE_COLOR[k] }}>
                  {p ? (
                    <CardTabs ctx={ctx} kind={k} points={[p, twin]}>
                      {ctx.cardsOf!(k, sectionOf(topOf(k, p)), sectionOf(p))}
                    </CardTabs>
                  ) : (
                    <div className={g.cardMissing}>
                      <span>Noch nicht in der {LINE_LABEL[k]}.</span>
                      {editable && twin && (
                        <button type="button" className="btn" onClick={() => startTaking(k, twin)}>
                          Übernehmen …
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
              return k === 'praes' ? [cellEl, bridgeEl] : cellEl;
            })}
          </div>
        )}
        {ctx.compare && (
          <div className={`${g.row} ${g.textRow} ${open ? '' : g.textShut}`}>
            <div className={`${g.left} ${g.textCell}`} style={{ ['--metro' as string]: LINE_COLOR.praes }}>
              {open && r.left && <SectionText body={texts?.praes[sectionOf(r.left)]} />}
            </div>
            <div className={g.bridge}>
              <button
                className={g.textToggle}
                onClick={() => setShut((s0) => {
                  const n = new Set(s0);
                  if (n.has(rk)) n.delete(rk);
                  else n.add(rk);
                  return n;
                })}
                aria-expanded={open}
                title={open ? 'Texte einklappen' : 'Texte ausklappen'}
                aria-label={open ? 'Texte einklappen' : 'Texte ausklappen'}
              >
                <Icon name={open ? 'up' : 'down'} size={12} />
              </button>
            </div>
            <div className={`${g.right} ${g.textCell}`} style={{ ['--metro' as string]: LINE_COLOR.ausarb }}>
              {open && r.right && <SectionText body={texts?.ausarb[sectionOf(r.right)]} />}
            </div>
          </div>
        )}
        </Fragment>
        );
      })}
      {editable && (
        <div className={g.row}>
          <div className={`${g.left} ${g.mirror}`} data-side="left">
            <ol className={`${g.track} ${g.endTrack}`} style={{ ['--metro' as string]: LINE_COLOR.praes }}>
              <EndPlus ctx={ctx} kind="praes" dz={dzA} />
            </ol>
          </div>
          <div className={g.bridge} aria-hidden />
          <div className={g.right} data-side="right">
            <ol className={`${g.track} ${g.endTrack}`} style={{ ['--metro' as string]: LINE_COLOR.ausarb }}>
              <EndPlus ctx={ctx} kind="ausarb" dz={dzB} />
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Seite „Gliederung“ (Jo, 22. November 2026): beide Linien nebeneinander oder eine Linie links (die Seite zeigt daneben
 * die Ausarbeitung bzw. die Präsentation). Sperre und „nur meine“ stehen oben rechts über der Fläche.
 */
export function GliederungBoard(props0: GliederungProps & { mode: 'both' | LineKind; toolsSlot?: HTMLElement | null }) {
  const ask = useTeacherAsk(props0.teacher, props0.send);
  const props = { ...props0, send: ask.guarded };
  const { map, send, mode } = props;
  const lines = linesOf(map);
  const [mine, setMine] = useState(false);
  const [compare, setCompare] = useState(false);
  const editable = props.canEdit && !lines.locked;
  const put = (next: Lines) => send({ type: 'lines', lines: next });
  const hasItems = (['praes', 'ausarb'] as const).some((k) => flatPoints(lines[k].points).some((r) => r.p.items.length));
  const { folded, fold } = useFold();
  const ctx: LineCtx = { ...props, lines, editable, put, mine, compare, folded, fold };
  // neue Notiz aus dem Plus einer Karte: an den Punkt hängen
  const latest = useRef({ lines, put, meId: props.meId });
  latest.current = { lines, put, meId: props.meId };
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ note?: { id: number; title: string; kind: string }; attach?: NoteAttach }>).detail;
      if (!d?.note || !d.attach) return;
      const { lines: l, put: send, meId } = latest.current;
      void send(addItem(l, d.attach.kind, d.attach.point, { note: d.note.id, card: null, label: (d.note.title || 'Notiz').slice(0, 200), kind: d.note.kind, visible: true, by: meId }));
    };
    addEventListener('collegare:notiz-angelegt', on);
    return () => removeEventListener('collegare:notiz-angelegt', on);
  }, []);
  // Sperre und Filter: im Kopf der Seite, wenn sie einen Platz dafür gibt (Jo, 9. Dezember 2026), sonst über der Fläche
  const tools = (
    <div className={`${g.boardTools} ${props.toolsSlot ? g.inHeader : ''}`}>
        {(hasItems || lines.locked) && props.canEdit && (
          <button
            className={`btn icon ${lines.locked ? 'on' : ''}`}
            aria-pressed={lines.locked}
            onClick={() => void put({ ...clone(lines), locked: !lines.locked })}
            title={lines.locked ? 'Gesperrt: Die Gliederung ändert sich nicht, auch nicht aus der Mindmap. Klicken zum Öffnen.' : 'Gliederung sperren, damit die Überarbeitung mit Karten erhalten bleibt'}
            aria-label={lines.locked ? 'Gliederung entsperren' : 'Gliederung sperren'}
          >
            <Icon name={lines.locked ? 'lock' : 'unlock'} size={15} />
          </button>
        )}
        {mode === 'both' && props.docs && (
          <label className={g.mine} title="Unter jedem Punkt die Texte aus Präsentation und Ausarbeitung nebeneinander, auf gleicher Höhe">
            <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} /> Texte vergleichen
          </label>
        )}
        <label className={g.mine} title="Nur Objekte zeigen, die du angehängt hast">
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> nur meine
        </label>
      </div>
  );
  return (
    <div className={`${g.board} ${mode === 'both' ? '' : g.boardSingle}`} style={{ ['--metro' as string]: LINE_COLOR[mode === 'both' ? 'ausarb' : mode] }}>
      {props.toolsSlot ? createPortal(tools, props.toolsSlot) : tools}
      {mode === 'both' ? <Parallel {...ctx} /> : <Line {...ctx} kind={mode} />}
      {ask.dialog}
    </div>
  );
}

/** Vorübergehende Ansicht eines Asts oder Clusters als Linie (Wunsch Jo, 21. November 2026); nichts wird gespeichert */
export function LinePreview({ rows, color, onClose, onTake, taken }: { rows: { id: string; title: string; level: number }[]; color: string; onClose: () => void; onTake?: () => void; taken?: boolean }) {
  return (
    <div className={g.preview} style={{ ['--metro' as string]: color }} role="dialog" aria-label="Als Gliederung" data-ui onPointerDown={(e) => e.stopPropagation()}>
      <div className={g.previewHead}>
        <span className={g.previewTitle}>Als Gliederung</span>
        <span className="grow" />
        {onTake && (
          <button className={`btn ${taken ? 'on' : ''}`} onClick={onTake} disabled={taken} title="In die Gliederung übernehmen">
            {taken ? <><Icon name="check" size={13} /> In der Gliederung</> : 'Übernehmen'}
          </button>
        )}
        <button className="btn icon" onClick={onClose} title="Schließen" aria-label="Schließen">
          <Icon name="close" size={14} />
        </button>
      </div>
      <ol className={g.track}>
        {rows.map((r) => (
          <li key={r.id} className={`${g.point} ${g['l' + r.level]}`}>
            <div className={g.head}>
              <span className={g.stop} aria-hidden />
              <span className={g.title}>{r.title}</span>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * Material über das Plus an der Karte (Jo, 27. Dezember 2026): dasselbe Fenster wie beim Anlegen einer Notiz, die
 * Notiz ist dann für die Gruppe sichtbar und hängt an der Karte. Die Notizen hören auf „collegare:notiz-neu“ und
 * melden mit „collegare:notiz-angelegt“ zurück ({ note: { id, title, kind }, attach }).
 */
export interface NoteAttach {
  kind: LineKind;
  point: string;
}
function newNoteFor(kind: LineKind, point: string) {
  dispatchEvent(new CustomEvent('collegare:seite', { detail: 'notes' }));
  // die Seitenleiste braucht einen Augenblick, bis die Notizen hören
  setTimeout(() => dispatchEvent(new CustomEvent('collegare:notiz-neu', { detail: { visibility: 'group', attach: { kind, point } satisfies NoteAttach } })), 60);
}

/** Notiz-Arten mit Datei, die sich als Bild zeigen lassen */
const PICTURE = new Set(['image', 'photo', 'hand', 'scan']);

/**
 * Karte mit zwei Schaltern „Text“ und „Material“, die sich den unteren Rand teilen; ohne Material nur ein Plus (Jo, 27. Dezember 2026): Bilder und andere Materialien, die an einem der
 * beiden Punkte hängen, gehören zur ganzen Karte und stehen auf Vorder- und Rückseite zur Verfügung. Aus dem Zubehör
 * lassen sie sich in den Text ziehen.
 */
function CardTabs({ ctx, kind, points, children }: { ctx: LineCtx; kind: LineKind; points: (LinePoint | null)[]; children: React.ReactNode }) {
  const self = points[0];
  const [tab, setTab] = useState<'text' | 'kit'>('text');
  const seen = new Set<string>();
  const kit: LineItem[] = [];
  const walk = (items: LineItem[]) => {
    for (const it of items) {
      const k = it.note ? 'n' + it.note : it.card ? 'c' + it.card : 'i' + it.id;
      if (!seen.has(k)) (seen.add(k), kit.push(it));
      walk(it.items);
    }
  };
  for (const p of points) if (p) walk(p.items);
  const project = ctx.docs?.project;
  return (
    <div className={g.cardTabs}>
      <div hidden={tab !== 'text'}>{children}</div>
      {tab === 'kit' && (
        <div className={g.kit} role="tabpanel">
          
          {kit.map((it) => {
            const label = (it.card ? ctx.map.cards[it.card]?.title : undefined) || it.label || 'Objekt';
            const pic = it.note && project && PICTURE.has(it.kind);
            return (
              <figure
                key={it.id}
                className={`${g.kitItem} ${pic ? g.kitPic : ''}`}
                draggable={!!it.note}
                onDragStart={(e) => it.note && setChatDrag(e, { name: '', body: label, note: { id: it.note, title: label, text: label } })}
                title={`${KIND[it.kind] ?? it.kind}: ${label}${it.note ? ' · in den Text ziehen' : ''}`}
              >
                {pic ? <img src={`${API_URL}${BASE_PATH}/api/projects/${project}/notizen/${it.note}/datei`} alt={label} loading="lazy" /> : <span className={g.kitKind}>{KIND[it.kind] ?? it.kind}</span>}
                <figcaption>{label}</figcaption>
              </figure>
            );
          })}
        </div>
      )}
      {/* Plus unten rechts: Material hinzufügen (Jo, 27. Dezember 2026); mit Schaltern sitzt es in deren Zeile */}
      {ctx.editable && self && !kit.length && (
        <button
          type="button"
          className={`btn icon ${g.cardAdd}`}
          onClick={() => newNoteFor(kind, self.id)}
          title="Material hinzufügen: neue Notiz für die Gruppe, sie hängt danach an dieser Karte"
          aria-label="Material hinzufügen"
        >
          <Icon name="plus" size={14} />
        </button>
      )}
      {/* Pfeil nach unten unten in der Mitte der Karte; der nach oben sitzt oben in der Mitte (Jo, 27. Dezember 2026) */}
      {ctx.editable && self && (
        <button
          type="button"
          className={`btn icon ${g.cardDown}`}
          onClick={() => void ctx.put(movePoint(ctx.lines, kind, self.id, 1))}
          title="Nach unten"
          aria-label="Karte nach unten"
        >
          <Icon name="down" size={13} />
        </button>
      )}
      {/* „Material“ erst, wenn es welches gibt; sonst nur ein Plus (Jo, 27. Dezember 2026) */}
      {kit.length ? (
        <div className={g.cardTabRow} role="tablist" aria-label="Seite der Karte" style={{ ['--metro' as string]: LINE_COLOR[kind] }}>
          <button type="button" role="tab" aria-selected={tab === 'text'} className={`${g.cardTab} ${tab === 'text' ? g.on : ''}`} onClick={() => setTab('text')}>
            Text
          </button>
          <button type="button" role="tab" aria-selected={tab === 'kit'} className={`${g.cardTab} ${tab === 'kit' ? g.on : ''}`} onClick={() => setTab('kit')}>
            Material · {kit.length}
          </button>
          {ctx.editable && self && (
            <button type="button" className={`${g.cardTab} ${g.cardTabAdd}`} onClick={() => newNoteFor(kind, self.id)} title="Material hinzufügen: neue Notiz für die Gruppe, sie hängt danach an dieser Karte" aria-label="Material hinzufügen">
              <Icon name="plus" size={14} />
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}


/**
 * Gliederung ohne Mindmap (Jo, 28. Dezember 2026: „was spricht gegen die Ansicht aus der Gliederung?“): dieselbe Linie
 * mit Haltestellen, Ein- und Ausrücken, Ziehen, Plus zum Verbinden und Ausblenden, nur im Browser. Gebraucht beim
 * Ordnen von Rohmaterial; `onLines` bekommt jede neue Fassung, `onOpen` den angeklickten Punkt.
 */
export function LocalOutline({ lines, meId, onLines, onOpen, onJoin, title }: { lines: Lines; meId: number; onLines: (l: Lines) => void; onOpen: (id: string) => void; onJoin: (id: string) => void; title?: string }) {
  const { folded, fold } = useFold();
  const map = useMemo<MindMap>(() => ({ v: 1, cards: {}, roots: [], links: [], outline: null, lines } as MindMap), [lines]);
  const send = async (op: MapOp) => {
    if (op.type === 'lines') onLines(op.lines);
    return true;
  };
  const put = (l: Lines) => send({ type: 'lines', lines: l });
  return (
    <div className={g.local} style={{ ['--metro' as string]: LINE_COLOR.ausarb }}>
      {title && <h3 className={g.single}>{title}</h3>}
      <Line
        map={map}
        send={send}
        people={[]}
        canEdit
        meId={meId}
        kinds={['ausarb']}
        tab="ausarb"
        onTab={() => {}}
        onOpen={(_k, section) => onOpen(section)}
        onJoin={onJoin}
        kind="ausarb"
        lines={lines}
        editable
        put={put}
        mine={false}
        folded={folded}
        fold={fold}
      />
    </div>
  );
}
