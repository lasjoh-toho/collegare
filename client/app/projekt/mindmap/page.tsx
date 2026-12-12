'use client';
/**
 * Phase „Orientierung“: Mindmap der Gruppe mit „Gliederung übernehmen“ (Issue #7).
 * Dazu die gemeinsame Themen-Mindmap (Bereich p) vor der Gruppenbildung; eine Gruppe kann sie als Start übernehmen.
 */
import { PasteRulesContext, type PasteRules } from '@/lib/pasteRules';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { BranchMap, branchColors, type LineHook } from '@/components/BranchMap';
import { Gliederung, hoverLineTarget, LinePreview, lineTargetAt, useLineTab } from '@/components/Gliederung';
import { teacherGroup } from '@/components/TeacherAsk';
import { addCard, allPoints, cardPoint, clone, greyedCards, LINE_COLOR, linesOf, previewRows, removeCard, visibleKinds, type LineKind, type Lines } from '@/lib/lines';
import { MindMap, type Person } from '@/components/MindMap';
import { bgSrc, prepareImage, type BgHook, type BgView, type GroupItem, type MapNav } from '@/components/MapBackground';
import bgs from '@/components/mapbackground.module.css';
import { groupColor } from '@/lib/colors';
import { ProjectShell } from '@/components/ProjectShell';
import { mayWrite, toolLevel } from '@/lib/phases';
import { Topbar } from '@/components/Topbar';
import { Icon } from '@/components/Icon';
import { API_URL, BASE_PATH, get, href, post, projectSocket } from '@/lib/api';
import { announceSide, useSideBus } from '@/lib/sides';
import type { MapBg, MapCard, MapDim, MapOp, MindMap as MapData, ProjectView } from '@/lib/types';
import { useMe, useQuery } from '@/lib/useMe';
import p from '../projekt.module.css';
import s from './mindmap-page.module.css';

/** Standardwerte für Felder, die eine Karte noch nie gesetzt hatte (zum Zurücknehmen einer Änderung). */
function fieldDefault(c: MapCard, k: string): unknown {
  if (k === 'via') return [];
  if (k === 'shape') return c.kind === 'card' && !c.parent ? 'none' : 'rect';
  if (k === 'route') return c.kind === 'card' && !c.parent ? 'curve' : 'metro';
  if (k === 'bend') return 0.5;
  if (k === 'fs') return null;
  if (k === 'pick' || k === 'hideText' || k === 'free' || k === 'docked') return false;
  return null;
}

/** Gegenoperation(en) zu op auf dem Stand m, oder null, wenn sie sich nicht zurücknehmen lässt. */
function inverse(m: MapData, op: MapOp): MapOp[] | null {
  switch (op.type) {
    case 'add':
      return [{ type: 'remove', ids: [op.card.id] }];
    case 'update': {
      const c = m.cards[op.id];
      if (!c) return null;
      const prev: Record<string, unknown> = {};
      for (const k of Object.keys(op.patch)) prev[k] = (c as unknown as Record<string, unknown>)[k] ?? fieldDefault(c, k);
      return [{ type: 'update', id: op.id, patch: prev as Extract<MapOp, { type: 'update' }>['patch'] }];
    }
    case 'move': {
      const c = m.cards[op.id];
      return c ? [{ type: 'move', id: op.id, x: c.x, y: c.y, parent: c.parent }] : null;
    }
    case 'remove': {
      const gone = op.ids.map((id) => m.cards[id]).filter(Boolean);
      const strip = ({ children: _c, ...rest }: MapCard) => rest;
      // erst Cluster, dann Karten, dann zurückgelöste Karten wieder hinein, dann Pfeile
      const adds: MapOp[] = [...gone.filter((c) => c.kind === 'cluster'), ...gone.filter((c) => c.kind === 'card')].map((c) => ({ type: 'add', card: strip(c) }));
      const moves: MapOp[] = gone.flatMap((c) =>
        c.children.filter((ch) => !op.ids.includes(ch) && m.cards[ch]).map((ch): MapOp => ({ type: 'move', id: ch, x: m.cards[ch].x, y: m.cards[ch].y, parent: c.id })),
      );
      const links: MapOp[] = m.links.filter((l) => op.ids.includes(l.from) || op.ids.includes(l.to)).map((l) => ({ type: 'link', id: l.id, from: l.from, to: l.to }));
      return [...adds, ...moves, ...links];
    }
    case 'link':
      return [{ type: 'unlink', id: op.id }];
    case 'lines':
      return [{ type: 'lines', lines: linesOf(m) }];
    case 'bg':
      return [{ type: 'bg', bg: m.bg ?? null }];
    case 'center':
      return [{ type: 'center', center: m.center ?? null }];
    case 'group': {
      const c = m.cards[op.id];
      if (!c) return null;
      const prev = Object.values(m.cards).find((o) => o.id !== op.id && op.group != null && o.group === op.group);
      return [{ type: 'group', id: op.id, group: c.group ?? null }, ...(prev ? [{ type: 'group' as const, id: prev.id, group: op.group }] : [])];
    }
    case 'unlink': {
      const l = m.links.find((x) => x.id === op.id);
      return l ? [{ type: 'link', id: l.id, from: l.from, to: l.to }] : null;
    }
    default:
      return null;
  }
}

interface JoinAck {
  ok: boolean;
  error?: string;
  role?: 'teacher' | 'student';
  scopes?: { scope: string; title: string; readOnly?: boolean }[];
  scope?: string | null;
  readOnly?: boolean;
  people?: Person[];
  map?: MapData;
  version?: number;
}

export default function MindmapPage() {
  const [me] = useMe();
  const idParam = useQuery('id');
  // erst nach dem Lesen der Adresse gültig (statischer Export)
  const id = idParam ? Number(idParam) : NaN;
  const wanted = useQuery('bereich');
  const outlineParam = useQuery('gliederung');
  const [project, setProject] = useState<ProjectView | null>(null);
  const [join, setJoin] = useState<JoinAck | null>(null);
  const [map, setMap] = useState<MapData | null>(null);
  const [scope, setScope] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [groupNote, setGroupNote] = useState<{ text: string; join?: { id: string; group: number } } | null>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Hinweis zur Gruppe zeigen; ohne Knopf verschwindet er nach 6 s, mit Knopf bleibt er bis zur Antwort oder ✕ */
  const noteGroup = (n: { text: string; join?: { id: string; group: number } } | null) => {
    if (noteTimer.current) clearTimeout(noteTimer.current);
    setGroupNote(n);
    if (n && !n.join) noteTimer.current = setTimeout(() => setGroupNote(null), 6000);
  };
  const [outlineOpen, setOutlineOpen] = useState(false);
  // Bildoptionen offen: nur dann lässt sich das Hintergrundbild verschieben und vergrößern (Wunsch Jo)
  const [bgEdit, setBgEdit] = useState(false);
  // Vorschau beim Zoomen des Bilds (Regler), gespeichert wird beim Loslassen
  const [bgPreview, setBgPreview] = useState<MapBg | null>(null);
  const nav = useRef<MapNav | null>(null);
  // Lehrkraft: an jedem Knoten zeigen, wer ihn angelegt hat (Wunsch Jo)
  const [showNames, setShowNames] = useState(false);
  // Hervorheben: alles kräftig, oder Übernommenes bzw. noch Offenes ausgrauen (Wunsch Jo, 13. November 2026)
  const [dim, setDim] = useState<MapDim>('none');
  // Ast oder Cluster in die Gliederung: Rückfrage, was mitkommt
  const [take, setTake] = useState<{ card: MapCard; kind: LineKind; build: (o: TakeOpts) => Lines; after?: () => void } | null>(null);
  // Ast bzw. Cluster vorübergehend als Gliederung zeigen
  const [preview, setPreview] = useState<string | null>(null);
  // Ansicht: Äste (wie eine klassische Mindmap) oder Karten-Fläche (brausa); gleiche Daten, Wahl je Gerät
  const [view, setView] = useState<'aeste' | 'karten'>('aeste');
  // Kacheln „Mindmap“ und „Cluster“ geben die Ansicht in der Adresse vor, sonst gilt die zuletzt gewählte
  const viewParam = useQuery('ansicht');
  useEffect(() => {
    if (viewParam === 'karten' || viewParam === 'aeste') return switchView(viewParam);
    try {
      if (localStorage.getItem('collegare-mindmap-ansicht') === 'karten') setView('karten');
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewParam]);
  const switchView = (v: 'aeste' | 'karten') => {
    setView(v);
    try {
      localStorage.setItem('collegare-mindmap-ansicht', v);
    } catch {}
  };
  // Ampel: eine rote Ansicht (Mindmap oder Cluster) bekommen Lernende nicht zu sehen
  const viewHidden = (v: 'aeste' | 'karten') => !!project && project.role !== 'teacher' && toolLevel(project.settings, v === 'karten' ? 'cluster' : 'map') === 'hidden';
  useEffect(() => {
    const other = view === 'karten' ? 'aeste' : 'karten';
    if (viewHidden(view) && !viewHidden(other)) setView(other);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, view]);
  const sock = useRef<Socket | null>(null);
  const version = useRef(0);
  const scopeRef = useRef<string | null>(null);
  scopeRef.current = scope;
  const mapRef = useRef<MapData | null>(null);
  mapRef.current = map;
  // Rückgängig/Wiederholen: je Schritt die Gegenoperationen (nur eigene Änderungen, nur in dieser Sitzung)
  const undoStack = useRef<MapOp[][]>([]);
  const redoStack = useRef<MapOp[][]>([]);
  const [hist, setHist] = useState({ u: 0, r: 0 });
  const syncHist = () => setHist({ u: undoStack.current.length, r: redoStack.current.length });
  const kinds = visibleKinds(project?.settings.outlineLines, project?.role === 'teacher');
  const [lineTab, setLineTab] = useLineTab(kinds);
  // geschlossene Erklärblase: gemerkt wird ihr Text, damit ein neuer Text der Lehrkraft wieder erscheint


  useEffect(() => {
    if (me === null) location.replace(href('/'));
  }, [me]);
  // Kachel „Gliederung“ öffnet die Mindmap mit aufgeklappter Gliederung
  useEffect(() => {
    if (outlineParam) setOutlineOpen(true);
    else
      try {
        // die Gliederung steht neben der Mindmap (Wunsch Jo); auf breiten Bildschirmen offen, sonst wie zuletzt gewählt
        const v = localStorage.getItem('collegare-mindmap-gliederung');
        setOutlineOpen(v ? v === '1' : window.innerWidth >= 1100);
      } catch {}
  }, [outlineParam]);
  // rechts immer nur ein Seitenmenü: Chat, Notizen usw. schließen die Gliederung und umgekehrt
  useSideBus('right', 'mindmap-outline', outlineOpen, () => setOutlineOpen(false));
  const toggleOutline = () =>
    setOutlineOpen((o) => {
      if (!o) announceSide('right', 'mindmap-outline');
      try {
        localStorage.setItem('collegare-mindmap-gliederung', o ? '0' : '1');
      } catch {}
      return !o;
    });

  useEffect(() => {
    if (Number.isInteger(id)) get<ProjectView>(`/api/projects/${id}`).then(setProject, (e) => setToast(String(e.message ?? e)));
  }, [id]);

  const show = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  };

  const doJoin = useCallback(
    (sc: string | null) => {
      sock.current?.emit('map:join', { projectId: id, scope: sc ?? undefined }, (r: JoinAck) => {
        if (!r.ok) return show(r.error ?? 'Kein Zugriff');
        setJoin(r);
        if ((r.scope ?? null) !== scopeRef.current) {
          undoStack.current = [];
          redoStack.current = [];
          syncHist();
        }
        setScope(r.scope ?? null);
        if (r.map) {
          version.current = r.version ?? 0;
          setMap(r.map);
        } else setMap(null);
      });
    },
    [id],
  );

  useEffect(() => {
    if (!Number.isInteger(id) || !me) return;
    const so = projectSocket();
    sock.current = so;
    so.on('connect', () => doJoin(scopeRef.current ?? wanted));
    so.on('map', (msg: { projectId: number; scope: string; map: MapData; version: number }) => {
      if (msg.projectId !== id || msg.scope !== scopeRef.current || msg.version <= version.current) return;
      version.current = msg.version;
      setMap(msg.map);
    });
    so.on('connect_error', (e) => show('Verbindung: ' + e.message));
    return () => {
      so.disconnect();
      sock.current = null;
    };
  }, [id, me, doJoin, wanted]);

  const raw = useCallback(
    (op: MapOp) =>
      new Promise<boolean>((resolve) => {
        if (!sock.current?.connected) {
          show('Keine Verbindung zum Server. Bitte kurz warten.');
          return resolve(false);
        }
        sock.current.emit('map:op', { projectId: id, scope: scopeRef.current, op }, (r: { ok: boolean; error?: string; version?: number; note?: string }) => {
          if (!r.ok) show(r.error ?? 'Änderung fehlgeschlagen');
          else if (r.note) show(r.note);
          resolve(r.ok);
        });
      }),
    [id],
  );

  const send = useCallback(
    // join: gehört zum vorigen Schritt (z. B. Abzweigungen nachführen), ein Strg+Z nimmt beides zurück
    async (op: MapOp, join = false) => {
      const inv = mapRef.current ? inverse(mapRef.current, op) : null;
      const ok = await raw(op);
      const last = undoStack.current[undoStack.current.length - 1];
      if (ok && inv && join && last) {
        undoStack.current[undoStack.current.length - 1] = [...inv, ...last];
        redoStack.current = [];
        syncHist();
      } else if (ok && inv) {
        undoStack.current.push(inv);
        if (undoStack.current.length > 100) undoStack.current.shift();
        redoStack.current = [];
        syncHist();
      }
      return ok;
    },
    [raw],
  );

  /** Einen Schritt zurück (oder wieder vor): Gegenoperationen senden und deren Gegenteil auf den anderen Stapel legen */
  const step = useCallback(
    async (from: React.MutableRefObject<MapOp[][]>, to: React.MutableRefObject<MapOp[][]>) => {
      const ops = from.current.pop();
      syncHist();
      if (!ops) return;
      const back: MapOp[][] = [];
      for (const op of ops) {
        const inv = mapRef.current ? inverse(mapRef.current, op) : null;
        if (!(await raw(op))) break;
        if (inv) back.unshift(inv);
        // warten, bis der neue Stand da ist, damit die nächste Gegenoperation vom richtigen Stand ausgeht
        await new Promise((r) => setTimeout(r, 60));
      }
      if (back.length) to.current.push(back.flat());
      syncHist();
    },
    [raw],
  );
  const undo = useCallback(() => void step(undoStack, redoStack), [step]);
  const redo = useCallback(() => void step(redoStack, undoStack), [step]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) (e.preventDefault(), undo());
      else if ((k === 'z' && e.shiftKey) || k === 'y') (e.preventDefault(), redo());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  function seedFromTopic() {
    if (!confirm('Die Themen-Mindmap als Start für diese Mindmap übernehmen? Danach arbeitet ihr an eurer eigenen Kopie weiter.')) return;
    sock.current?.emit('map:seed', { projectId: id, scope: scopeRef.current }, (r: { ok: boolean; error?: string }) =>
      show(r.ok ? 'Themen-Mindmap übernommen' : (r.error ?? 'Übernehmen fehlgeschlagen')),
    );
  }

  /** Hintergrundbild hochladen und hinter die Mindmap legen (ersetzt ein vorhandenes, Lage bleibt dann) */
  async function chooseBg(f: Blob) {
    const sc = scopeRef.current;
    if (!sc) return;
    try {
      const { blob, ratio } = await prepareImage(f instanceof File ? f : new File([f], 'bild', { type: f.type }));
      const res = await fetch(`${API_URL}${BASE_PATH}/api/projects/${id}/mindmap/bild?scope=${encodeURIComponent(sc)}`, { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/octet-stream' }, body: blob });
      const j = (await res.json().catch(() => ({}))) as { file?: string; error?: string };
      if (!res.ok || !j.file) throw new Error(j.error ?? `Fehler ${res.status}`);
      const old = mapRef.current?.bg;
      const W = 900;
      const place = (p?: { x: number; y: number; w: number }, cx = 0, cy = 0) => p ?? { x: Math.round(cx - W / 2), y: Math.round(cy - W / ratio / 2), w: W };
      const bg = { file: j.file, ratio, opacity: old?.opacity ?? 0.6, aeste: place(old?.aeste), karten: place(old?.karten, 500, 300) };
      if (await send({ type: 'bg', bg })) setBgEdit(true);
    } catch (e) {
      show('Hintergrundbild: ' + (e instanceof Error ? e.message : String(e)));
    }
  }

  /** Bild von einer Adresse: der Server holt es (CORS-Umweg, nur öffentliche Adressen), dann wie hochgeladen */
  async function bgFromUrl(url: string) {
    const u = url.trim();
    if (!/^https?:\/\//i.test(u)) return show('Bitte eine Adresse mit http:// oder https:// eingeben.');
    try {
      const res = await fetch(`${API_URL}${BASE_PATH}/api/bild-holen?url=${encodeURIComponent(u)}`, { credentials: 'include' });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Fehler ${res.status}`);
      await chooseBg(await res.blob());
    } catch (e) {
      show('Hintergrundbild: ' + (e instanceof Error ? e.message : String(e)));
    }
  }

  /** Einfügen: Bild aus der Zwischenablage oder eine kopierte Bildadresse */
  async function bgFromClipboard() {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) return void (await chooseBg(await item.getType(type)));
        if (item.types.includes('text/plain')) {
          const t = await (await item.getType('text/plain')).text();
          if (/^https?:\/\//i.test(t.trim())) return void (await bgFromUrl(t));
        }
      }
      show('In der Zwischenablage liegt kein Bild. Tipp: Bild kopieren und hier Strg+V drücken.');
    } catch {
      show('Der Browser gibt die Zwischenablage nicht frei. Drücke Strg+V (am Mac ⌘+V), solange die Bildoptionen offen sind.');
    }
  }

  if (!me || !project) return <Topbar me={me ?? null} />;
  const teacher = project.role === 'teacher';
  const people = join?.people ?? [];
  const name = (uid: number) => people.find((x) => x.id === uid)?.name ?? 'unbekannt';
  const isTopic = scope === 'p';
  // Ampel (Jo, 12. Dezember 2026): Mindmap (Äste) und Cluster (Karten) je eigene Farbe, die Gliederung ihre eigene
  const canEdit = !join?.readOnly && mayWrite(project, view === 'karten' ? 'cluster' : 'map');
  const canOutline = !join?.readOnly && mayWrite(project, 'outline');
  const hasTopic = !!join?.scopes?.some((x) => x.scope === 'p');
  const empty = !!map && Object.keys(map.cards).length === 0;
  // Erklärung hinter dem i-Knopf (früher eine Blase über der Fläche); Text anpassbar durch die Lehrkraft
  const settings = project.settings;
  // Erklärung mit Abschnitten und Bildern der Knöpfe (Wunsch Jo, 7. Dezember 2026)
  const outlineHelp = `

## Gliederung [[icon:outline]]
Das Symbol oben rechts in der Kopfzeile öffnet zwei Linien: rot für die Präsentation, blau für die Ausarbeitung, mit „beides“ nebeneinander.
- Äste, Ideen oder Cluster auf einen Punkt ziehen hängt sie dort an; direkt auf die Linie gezogen entsteht ein neuer Punkt.
- Große Kreise sind Abschnitte, kleine Kreise Unterpunkte; mit [[icon:indent]] und [[icon:outdent]] rückt ihr ein oder aus.
- Gestrichelt: nur in der Gliederung. Grau in der Mindmap: dort ausgeblendet oder entfernt.
- [[icon:lock]] hält die Gliederung fest.`;
  const viewHelp = `

## Ansicht und Werkzeuge [[icon:plus]]
Das Plus am Ende der Leiste unten öffnet nach oben:
- [[icon:map|Mindmap]] und [[icon:grid|Cluster]] wechseln die Ansicht.
- [[icon:search]] Zoom, Einpassen und 100 %.
- [[icon:image]] Hintergrundbild aus Datei, Zwischenablage oder Bildadresse; verschieben lässt es sich nur, solange diese Optionen offen sind.${isTopic ? '' : '\n- [[icon:eye]] hebt Offenes oder schon Übernommenes hervor.'}${teacher ? '\n- [[icon:tag]] zeigt (nur für dich), wer welchen Knoten angelegt hat.' : ''}`;
  const branchHelp = `## Ideen anlegen
- [[+ Idee]] (oder Tab) legt eine Idee am Zentrum an, [[+ Abschnitt]] einen Hauptast für die Gliederung.
- [[+ Frei]] stellt einen Knoten ohne Ast auf die Fläche. Anbinden: einen Ast aus einem Plus (am Zentrum oder am gewählten Knoten) auf ihn ziehen.
- Gibt es eine Idee schon (auch leicht anders geschrieben), fragt Collegare nach, bevor sie doppelt entsteht.${isTopic ? '\n- [[icon:users]] fügt Gruppen des Projekts als Knoten ein. Wer sich in einem Unterast einer Gruppe als zuständig einträgt, kommt in diese Gruppe.' : ''}

## Gewählter Knoten
Ein Klick wählt einen Knoten; rechts erscheinen seine Einstellungen:
- **Inhalt**: Umbenennen, Text, + Unterast
- **Aussehen**: Form, Schriftgröße (Schieberegler), Farbe
- **Ast**: Linie, Knick, Zwischenstopps
- **Einordnen**, **Gliederung**, **Personen** und Löschen
- Auch der zentrale Knoten lässt sich wählen: Form, Schriftgröße und Farbe.${isTopic ? '\n- [[icon:users|Zur Gruppe machen]] legt aus der Idee eine Gruppe an. Gibt es die Gruppe schon, bietet Collegare an, den Knoten mit ihr zu verbinden.' : ''}

## Äste formen
- Doppelklick auf einen Ast setzt einen Zwischenstopp; ein Klick auf einen Stopp legt dort eine Abzweigung an.
- Langer Druck auf einen Knoten packt seinen Ansatz: an einem anderen Knoten loslassen bindet ihn dort an, weit weg loslassen stellt ihn frei.
- [[icon:undo]] oder Strg+Z nimmt zurück.`;
  const clusterHelp = `## Karten und Cluster
- [[+ Karte]] oder Doppelklick auf die Fläche legt eine Karte an; Doppelklick auf eine Karte schreibt direkt darin.
- [[+ Cluster]] legt einen Rahmen an; Zusammengehöriges hineinziehen, Karten auch in Karten.
- Eine Karte an den oberen oder unteren Rand einer Karte im Cluster ziehen fügt sie dazwischen ein; ein Strich zeigt die Stelle.
- [[icon:textOff|Text aus]] blendet alle Texte aus.

## Andocken
Eine Karte direkt unter den Rand eines Clusters gezogen dockt an eine Linie an: Die Punkte stehen untereinander und sind zugeklappt. Klick auf die Titelleiste klappt auf, Klick auf den Anschlusspunkt links löst die Karte wieder.`;
  const helpText = isTopic
    ? canEdit
      ? `## Themen-Mindmap für alle\nHier umreißt ihr gemeinsam das Thema, noch vor den Gruppen. Jede Gruppe macht später mit ihrem eigenen Knoten als Zentrum weiter und bekommt dessen Unteräste mit.\n\n${view === 'karten' ? clusterHelp : branchHelp}${viewHelp}`
      : '## Themen-Mindmap\nHier umreißt deine Lehrkraft das Thema. Du kannst sie ansehen.' + viewHelp
    : canEdit
      ? (view === 'karten' ? clusterHelp : branchHelp) + viewHelp + outlineHelp
      : '## Mindmap der Gruppe\nHier seht ihr die Mindmap der Gruppe.' + viewHelp;
  const info = isTopic ? { key: 'mindmap-topic', title: 'Themen-Mindmap', text: helpText, start: true } : { key: 'mindmap', title: 'Mindmap der Gruppe', text: helpText, start: true };
  // Gruppen, die noch nicht als Knoten (gleicher Titel) in der Mindmap stehen
  const linkedGroups = new Set(Object.values(map?.cards ?? {}).flatMap((c) => (c.group != null ? [c.group] : [])));
  const titles = new Set(Object.values(map?.cards ?? {}).map((c) => c.title.trim().toLowerCase()));
  const allGroups: GroupItem[] = project.mode === 'group' ? project.board.groups.map((g, i) => ({ id: g.id, title: g.title.trim() || `Gruppe ${i + 1}`, color: groupColor(g.color, i) })) : [];
  // nur in der Themen-Mindmap, die so heißt wie das Projekt (Wunsch Jo)
  const groupHook = canEdit && isTopic && allGroups.length ? { missing: allGroups.filter((g) => !linkedGroups.has(g.id) && !titles.has(g.title.toLowerCase())), total: allGroups.length } : undefined;
  const names = new Map<number, string>([...project.board.members.map((x) => [x.userId, x.name] as const), ...people.map((x) => [x.id, x.name] as const), [me.id, me.name]]);
  const byName = teacher && showNames ? (uid: number) => names.get(uid) ?? 'Lehrkraft' : undefined;
  const shownBg = bgPreview ?? map?.bg ?? null;
  const bgHook: BgHook | undefined = shownBg ? { bg: shownBg, src: bgSrc(project.id, shownBg.file), edit: bgEdit && canEdit } : undefined;
  const center = isTopic ? project.title : join?.scopes?.find((x) => x.scope === scope)?.title || project.title;
  // Ansicht und Werkzeuge (früher oben rechts): als Drop-up hinter dem „+“ in der Leiste unten (Wunsch Jo, 7. Dezember 2026)
  const dock = map ? (
    <DockMore>

              {teacher && (
                <button className={`btn icon ${showNames ? 'on' : ''}`} onClick={() => setShowNames((v) => !v)} aria-pressed={showNames} title={showNames ? 'Namen ausblenden' : 'Mit Namen anzeigen: wer welchen Knoten angelegt hat'} aria-label="Mit Namen anzeigen">
                  <Icon name="tag" size={15} />
                </button>
              )}
              <NavButton nav={nav} />
              {canEdit && (
                <BgButton
                  bg={shownBg}
                  view={view}
                  open={bgEdit}
                  onOpen={setBgEdit}
                  onFile={(f) => void chooseBg(f)}
                  onUrl={(u) => void bgFromUrl(u)}
                  onPaste={() => void bgFromClipboard()}
                  onPreview={setBgPreview}
                  onChange={(bg) => void send({ type: 'bg', bg }).then(() => setBgPreview(null))}
                />
              )}
              {!isTopic && <DimButton dim={dim} onDim={setDim} />}
              <span className="seg" role="group" aria-label="Ansicht">
                {!viewHidden('aeste') && <button className={`btn ${view === 'aeste' ? 'on' : ''}`} onClick={() => switchView('aeste')} aria-pressed={view === 'aeste'} title="Mindmap: Thema in der Mitte, Äste">
                  <Icon name="map" size={14} /> <span className={s.long}>Mindmap</span>
                </button>}
                {!viewHidden('karten') && <button className={`btn ${view === 'karten' ? 'on' : ''}`} onClick={() => switchView('karten')} aria-pressed={view === 'karten'} title="Cluster: Karten frei auf der Fläche">
                  <Icon name="grid" size={14} /> <span className={s.long}>Cluster</span>
                </button>}
              </span>
            
    </DockMore>
  ) : null;

  // Themen-Mindmap: aus einer Idee eine Gruppe machen (Wunsch Jo), nur die Lehrkraft
  const toGroup =
    isTopic && teacher && project.mode === 'group'
      ? async (title: string, cardId: string) => {
          const same = project.board.groups.find((g) => g.title.trim().toLowerCase() === title.toLowerCase());
          if (same) {
            const other = map ? Object.values(map.cards).find((c) => c.group === same.id && c.id !== cardId) : undefined;
            return noteGroup({
              text: other ? `Die Gruppe „${title}“ gibt es schon und hängt an einem anderen Knoten. Beim Verbinden wechselt sie zu diesem Knoten.` : `Die Gruppe „${title}“ gibt es schon.`,
              join: { id: cardId, group: same.id },
            });
          }
          try {
            await post(`/api/projects/${project.id}/groups/viele`, { titles: [title] });
            noteGroup({ text: `Gruppe „${title}“ angelegt. Die Lernenden ordnest du auf dem Gruppen-Board zu.` });
          } catch (e) {
            noteGroup({ text: e instanceof Error ? e.message : 'Gruppe konnte nicht angelegt werden' });
          }
        }
      : undefined;

  // Gliederung neben der Mindmap (Konzept 8h): Umschalten und Ablegen wirken auf die gerade gezeigte Linie
  const lines = map ? linesOf(map) : null;
  /**
   * Ast oder Cluster in die Gliederung (Jo, 22. November 2026): erst fragen, was mitkommt (Titel, Personen, Farbe; alles
   * angehakt). Einzelne Karten kommen ohne Frage.
   */
  function askTake(c: MapCard, kind: LineKind, build: (o: TakeOpts) => Lines, after?: () => void) {
    const branch = c.kind === 'cluster' || !c.parent;
    if (!branch) {
      void send({ type: 'lines', lines: build(TAKE_ALL) });
      return after?.();
    }
    setTake({ card: c, kind, build, after });
  }
  function doTake(o: TakeOpts) {
    if (!take || !map) return;
    const { card: c, kind, build, after } = take;
    setTake(null);
    const next = clone(build(o));
    const pt = allPoints(next[kind].points).find((p) => p.card === c.id && !p.removed);
    if (pt) {
      if (!o.title) {
        // eigener Punkt mit eigenem Titel, nicht mehr mit der Karte verbunden
        pt.card = null;
        pt.title = 'Neuer Punkt';
      }
      if (!o.people) (pt.noOwners = true), (pt.owner = null);
      else if (pt.owner == null && c.owner != null) pt.owner = c.owner;
      pt.color = o.color ? (branchColors(map).get(c.id) ?? c.color ?? null) : null;
    }
    void send({ type: 'lines', lines: next });
    after?.();
  }
  const lineHook: LineHook | undefined =
    map && lines && !isTopic
      ? {
          has: (cid) => !!cardPoint(lines, lineTab, cid),
          greyed: greyedCards(lines),
          hover: (x, y) => hoverLineTarget(x, y),
          preview: (cid) => setPreview(cid),
          toggle: (c, whole) => {
            if (!canOutline) return;
            if (lines.locked) return show('Die Gliederung ist gesperrt. Zum Ändern das Schloss in der Gliederung öffnen.');
            if (cardPoint(lines, lineTab, c.id) && !whole) {
              void send({ type: 'lines', lines: removeCard(lines, lineTab, c.id) });
              return;
            }
            askTake(c, lineTab, (o) => addCard(map, lines, lineTab, c, { whole }), () => !outlineOpen && setOutlineOpen(true));
          },
          drop: (cid, x, y) => {
            const t = lineTargetAt(x, y);
            const c = map.cards[cid];
            if (!t || !c || !canOutline) return false;
            if (lines.locked) {
              show('Die Gliederung ist gesperrt. Zum Ändern das Schloss öffnen.');
              return true;
            }
            askTake(c, t.kind, () => addCard(map, lines, t.kind, c, { whole: true, target: t.point, after: 'after' in t ? t.after : undefined }));
            if (t.kind !== lineTab && kinds.length > 1) setLineTab(t.kind);
            return true;
          },
        }
      : undefined;
  const takeDialog = take && (
    <TakeDialog title={take.card.title || 'Ohne Titel'} color={(map && branchColors(map).get(take.card.id)) ?? take.card.color ?? null} onTake={doTake} onCancel={() => setTake(null)} />
  );
  const pasteRules: PasteRules | null = scope && !isTopic ? { projectId: project.id, scope, outside: settings.pasteOutside, threshold: settings.pasteThreshold, logAll: settings.pasteLogAll !== false } : null;

  return (
    <PasteRulesContext.Provider value={pasteRules}>
      <ProjectShell
        me={me}
        project={project}
        where={outlineOpen ? 'Mindmap und Gliederung' : 'Mindmap'}
        phase={isTopic ? 'topic' : 'orientation'}
        fill
        outline={isTopic ? undefined : { on: outlineOpen, toggle: toggleOutline }}
        info={info}
        center={
          join?.scopes && join.scopes.length > 1 ? (
            <select className={s.scopeCenter} value={scope ?? ''} onChange={(e) => doJoin(e.target.value)} title="Welche Mindmap?" aria-label="Welche Mindmap?">
              {join.scopes.map((x) => (
                <option key={x.scope} value={x.scope}>
                  {x.title}
                </option>
              ))}
            </select>
          ) : undefined
        }
      >
        <div className={s.area}>
          <div className={s.map}>
          {join && !scope && (
            <div className={`panel ${s.notice}`}>
              {teacher ? 'Noch keine Gruppen. Bilde zuerst die Gruppen auf dem Board.' : 'Du bist noch keiner Gruppe zugeordnet. Sobald die Gruppen stehen, erscheint hier eure Mindmap.'}
            </div>
          )}
          <div className={s.notes}>
            {groupNote && (
              <div className={`panel ${s.banner}`} role="status">
                <span>{groupNote.text}</span>
                <span className={s.bannerBtns}>
                  {groupNote.join && (
                    <button
                      className="btn primary"
                      onClick={async () => {
                        const j = groupNote.join!;
                        if (await send({ type: 'group', id: j.id, group: j.group })) noteGroup({ text: 'Knoten mit der Gruppe verbunden.' });
                      }}
                    >
                      <Icon name="users" size={14} /> Mit dieser Gruppe verbinden
                    </button>
                  )}
                  <button className="btn" onClick={() => noteGroup(null)} aria-label="Hinweis schließen">
                    {groupNote.join ? 'Abbrechen' : 'Schließen'}
                  </button>
                </span>
              </div>
            )}
            {!isTopic && empty && hasTopic && canEdit && (
              <div className={`panel ${s.banner}`}>
                Eure Mindmap ist noch leer.
                <button className="btn primary" onClick={seedFromTopic}>
                  Mit der Themen-Mindmap beginnen
                </button>
              </div>
            )}
          </div>
          {map && canEdit && (
            <div className={s.history}>
              <button className="btn icon" onClick={undo} disabled={!hist.u} title="Rückgängig (Strg+Z)" aria-label="Rückgängig">
                ↶
              </button>
              <button className="btn icon" onClick={redo} disabled={!hist.r} title="Wiederholen (Strg+Y)" aria-label="Wiederholen">
                ↷
              </button>
            </div>
          )}
          {map && view === 'karten' && <MindMap key={scope} map={map} people={people} canEdit={canEdit} send={send} dim={isTopic ? 'none' : dim} onToGroup={toGroup} line={lineHook} groups={groupHook} bg={bgHook} nav={nav} byName={byName} dock={dock} />}
          {map && view === 'aeste' && <BranchMap key={scope} map={map} topic={center} people={people} canEdit={canEdit} send={send} dim={isTopic ? 'none' : dim} onToGroup={toGroup} line={lineHook} groups={groupHook} bg={bgHook} nav={nav} byName={byName} dock={dock} />}
            {map && lines && preview && map.cards[preview] && (
              <LinePreview
                rows={previewRows(map, preview)}
                color={LINE_COLOR[lineTab]}
                onClose={() => setPreview(null)}
                taken={!!cardPoint(lines, lineTab, preview)}
                onTake={canOutline && !lines.locked ? () => lineHook?.toggle(map.cards[preview], true) : undefined}
              />
            )}
          </div>
          {map && outlineOpen && !isTopic && (
            <aside className={s.outline} aria-label="Gliederung">
              <Gliederung map={map} send={send} people={people} canEdit={canOutline} meId={me.id} kinds={kinds} tab={lineTab} onTab={setLineTab} show={show} onClose={toggleOutline} bothHref={href(`/projekt/gliederung/?id=${project.id}&bereich=${scope}`)} teacher={teacherGroup({ role: project.role, scope, scopes: join?.scopes, sock: sock.current, projectId: project.id })} />
            </aside>
          )}
        </div>
        {toast && <div className={p.toast}>{toast}</div>}
        {takeDialog}
      </ProjectShell>
    </PasteRulesContext.Provider>
  );
}

/**
 * Hintergrundbild (Wunsch Jo, 7. Dezember 2026): Solange die Bildoptionen offen sind, lässt sich das Bild ziehen und an der
 * Ecke vergrößern; dazu Zoom-Regler, Deckkraft, Datei, Adresse, Einfügen (auch Strg+V) und Entfernen.
 */
function BgButton({
  bg,
  view,
  open,
  onOpen,
  onFile,
  onUrl,
  onPaste,
  onPreview,
  onChange,
}: {
  bg: MapBg | null;
  view: BgView;
  open: boolean;
  onOpen: (on: boolean) => void;
  onFile: (f: Blob) => void;
  onUrl: (url: string) => void;
  onPaste: () => void;
  onPreview: (bg: MapBg | null) => void;
  onChange: (bg: MapBg | null) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState('');
  // Strg+V, solange die Bildoptionen offen sind: Bild oder Bildadresse aus der Zwischenablage
  useEffect(() => {
    if (!open) return;
    const onPasteEv = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable="true"]')) return;
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'));
      const t = e.clipboardData?.getData('text/plain')?.trim() ?? '';
      if (f) (e.preventDefault(), onFile(f));
      else if (/^https?:\/\//i.test(t)) (e.preventDefault(), onUrl(t));
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onOpen(false);
    window.addEventListener('paste', onPasteEv);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('paste', onPasteEv);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onFile, onUrl, onOpen]);
  const p = bg?.[view];
  // Zoom in Prozent einer Grundbreite von 900; die Mitte des Bilds bleibt stehen
  const zoomed = (pct: number): MapBg | null => {
    if (!bg || !p) return null;
    const w = Math.round((900 * pct) / 100);
    const cx = p.x + p.w / 2;
    const cy = p.y + p.w / bg.ratio / 2;
    return { ...bg, [view]: { x: Math.round(cx - w / 2), y: Math.round(cy - w / bg.ratio / 2), w } };
  };
  const commitZoom = (v: string) => {
    const next = zoomed(Number(v));
    if (next) onChange(next);
  };
  return (
    <span className={bgs.wrap}>
      <button className={`btn icon ${open ? 'on' : ''}`} aria-expanded={open} aria-haspopup="menu" onClick={() => onOpen(!open)} title="Hintergrundbild" aria-label="Hintergrundbild">
        <Icon name="image" size={15} />
      </button>
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onFile(f);
        }}
      />
      {open && (
        <span className={bgs.menu} role="menu" data-bgmenu>
          {bg && p && (
            <>
              <span className={bgs.hint}>Bild ziehen verschiebt es, die Ecke unten rechts vergrößert.</span>
              <label className={bgs.range}>
                Zoom
                <input
                  type="range"
                  min={10}
                  max={600}
                  step={5}
                  value={Math.round((p.w / 900) * 100)}
                  onChange={(e) => onPreview(zoomed(Number(e.currentTarget.value)))}
                  onPointerUp={(e) => commitZoom(e.currentTarget.value)}
                  onKeyUp={(e) => commitZoom(e.currentTarget.value)}
                />
                <span className={bgs.val}>{Math.round((p.w / 900) * 100)} %</span>
              </label>
              <label className={bgs.range}>
                Deckkraft
                <input type="range" min={10} max={100} defaultValue={Math.round(bg.opacity * 100)} key={bg.file + bg.opacity} onPointerUp={(e) => onChange({ ...bg, opacity: Number(e.currentTarget.value) / 100 })} onKeyUp={(e) => onChange({ ...bg, opacity: Number(e.currentTarget.value) / 100 })} />
              </label>
            </>
          )}
          <button role="menuitem" className="btn" onClick={() => file.current?.click()}>
            <Icon name="upload" size={14} /> {bg ? 'Andere Datei …' : 'Bilddatei hinter die Mindmap legen …'}
          </button>
          <button role="menuitem" className="btn" onClick={onPaste} title="Bild oder Bildadresse aus der Zwischenablage (auch Strg+V)">
            <Icon name="clip" size={14} /> Einfügen
          </button>
          <form
            className={bgs.url}
            onSubmit={(e) => {
              e.preventDefault();
              if (url.trim()) onUrl(url), setUrl('');
            }}
          >
            <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Bildadresse (https://…)" aria-label="Bildadresse" />
            <button className="btn" type="submit" disabled={!url.trim()}>
              Laden
            </button>
          </form>
          <span className={bgs.foot}>
            {bg && (
              <button role="menuitem" className="btn" onClick={() => (onOpen(false), onChange(null))}>
                <Icon name="trash" size={14} /> Entfernen
              </button>
            )}
            <button className="btn primary" onClick={() => onOpen(false)}>
              Fertig
            </button>
          </span>
        </span>
      )}
    </span>
  );
}

/** Navigation der Fläche (Wunsch Jo): dezent in einem Knopf, Zoom-Regler, Vergrößern, Verkleinern, Einpassen, 100 % */
/** „+“ in der Leiste unten: öffnet Ansicht und Werkzeuge nach oben; bleibt offen, bis man es wieder schließt */
function DockMore({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [open]);
  return (
    <span className={s.more}>
      <button className={`btn icon ${s.moreBtn} ${open ? 'on' : ''}`} onClick={() => setOpen((o) => !o)} aria-expanded={open} title={open ? 'Ansicht und Werkzeuge schließen' : 'Ansicht und Werkzeuge: Mindmap oder Cluster, Zoom, Hintergrundbild, Hervorheben'} aria-label="Ansicht und Werkzeuge">
        <Icon name={open ? 'close' : 'plus'} size={15} />
      </button>
      {open && (
        <span className={s.moreMenu} role="toolbar" aria-label="Ansicht und Werkzeuge">
          {children}
        </span>
      )}
    </span>
  );
}

function NavButton({ nav }: { nav: React.MutableRefObject<MapNav | null> }) {
  const [open, setOpen] = useState(false);
  const [, tick] = useState(0);
  const k = nav.current?.k ?? 1;
  const act = (f: (n: MapNav) => void) => () => {
    if (nav.current) f(nav.current);
    setTimeout(() => tick((x) => x + 1), 30);
  };
  return (
    <span className={bgs.wrap}>
      <button className={`btn icon ${open ? 'on' : ''}`} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)} title="Navigation: Zoom und Einpassen" aria-label="Navigation">
        <Icon name="search" size={15} />
      </button>
      {open && (
        <>
          <span className={bgs.back} onClick={() => setOpen(false)} />
          <span className={bgs.menu} role="menu">
            <span className={bgs.navRow}>
              <button className="btn icon" onClick={act((n) => n.zoom(1 / 1.25))} title="Verkleinern" aria-label="Verkleinern">
                −
              </button>
              <input type="range" min={20} max={250} step={5} value={Math.round(k * 100)} onChange={(e) => act((n) => n.scale(Number(e.currentTarget.value) / 100))()} aria-label="Zoom" />
              <button className="btn icon" onClick={act((n) => n.zoom(1.25))} title="Vergrößern" aria-label="Vergrößern">
                +
              </button>
              <span className={bgs.val}>{Math.round(k * 100)} %</span>
            </span>
            <button role="menuitem" className="btn" onClick={act((n) => n.fit())} title="Alles zeigen (Taste 0 in der Cluster-Ansicht)">
              Einpassen
            </button>
            <button role="menuitem" className="btn" onClick={act((n) => n.scale(1))}>
              Zoom 100 %
            </button>
          </span>
        </>
      )}
    </span>
  );
}

/** Auge oben rechts: was kräftig erscheint (alles, Offenes oder schon Übernommenes) */
function DimButton({ dim, onDim }: { dim: MapDim; onDim: (d: MapDim) => void }) {
  const [open, setOpen] = useState(false);
  const opts: { key: MapDim; label: string }[] = [
    { key: 'none', label: 'Alles kräftig' },
    { key: 'picked', label: 'Offenes hervorheben' },
    { key: 'open', label: 'Übernommenes hervorheben' },
  ];
  return (
    <span className={s.dimWrap}>
      <button className={`btn icon ${dim !== 'none' ? 'on' : ''}`} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)} title={`Hervorheben: ${opts.find((o) => o.key === dim)?.label}`} aria-label="Hervorheben">
        <Icon name="eye" size={15} />
      </button>
      {open && (
        <>
          <span className={s.dimBack} onClick={() => setOpen(false)} />
          <span className={s.dimMenu} role="menu">
            {opts.map((o) => (
              <button key={o.key} role="menuitemradio" aria-checked={dim === o.key} className={`btn ${dim === o.key ? 'on' : ''}`} onClick={() => (onDim(o.key), setOpen(false))}>
                {o.label}
              </button>
            ))}
          </span>
        </>
      )}
    </span>
  );
}

interface TakeOpts {
  title: boolean;
  people: boolean;
  color: boolean;
}
const TAKE_ALL: TakeOpts = { title: true, people: true, color: true };

/** Rückfrage beim Übernehmen eines Asts oder Clusters in die Gliederung (Standard: alles angehakt) */
function TakeDialog({ title, color, onTake, onCancel }: { title: string; color: string | null; onTake: (o: TakeOpts) => void; onCancel: () => void }) {
  const [o, setO] = useState<TakeOpts>(TAKE_ALL);
  const box = (k: keyof TakeOpts, label: React.ReactNode) => (
    <label className={s.takeRow}>
      <input type="checkbox" checked={o[k]} onChange={(e) => setO({ ...o, [k]: e.target.checked })} /> {label}
    </label>
  );
  return (
    <div className={s.takeBack} onClick={onCancel}>
      <div className={`panel ${s.take}`} role="dialog" aria-label="In die Gliederung übernehmen" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
        <h3 className={s.takeTitle}>In die Gliederung übernehmen</h3>
        {box('title', <>Titel „{title}“</>)}
        {box('people', 'Personen (wer zuständig ist)')}
        {box(
          'color',
          <>
            Farbe <span className={s.takeSwatch} style={{ background: color ?? 'var(--fg-faint)' }} />
          </>,
        )}
        <div className={s.takeBtns}>
          <button className="btn" onClick={onCancel}>
            Abbrechen
          </button>
          <button className="btn primary" autoFocus onClick={() => onTake(o)}>
            Übernehmen
          </button>
        </div>
      </div>
    </div>
  );
}
