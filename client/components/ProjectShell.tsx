'use client';
/**
 * Rahmen aller Projektseiten (docs/gestaltung.md, Abschnitt 6): oben links Name und Klasse, ein Klick öffnet
 * das Seitenmenü mit Projekt, Gruppe, Phasen (Anleitung, Zustand, Link) und unten dem Tag/Nacht-Schalter.
 * Vorbild ist die Info aus /lernen in Autogra.fi. Auf breiten Bildschirmen lässt sich das Menü anheften.
 */
import { createPortal } from 'react-dom';
import { AiHelpContext, type AiHelp } from '@/lib/aiHelp';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { loadSources, watchCopy, type ClipSource, type SourceAnswer } from '@/lib/clip';
import { watchPaste, type SourceRequest } from '@/lib/sourcePaste';
import { SourceAsk } from './SourceAsk';
import { get, href, post } from '@/lib/api';
import { groupColor } from '@/lib/colors';
import { conceptOf, currentPhase, phaseDone, phaseList, phaseEarly, phasePath, toolLevel, type DocSummary, type PhaseKey } from '@/lib/phases';
import type { Me, ProjectView } from '@/lib/types';
import { ChatPanel } from './ChatPanel';
import { NotesPanel } from './NotesPanel';
import { Icon } from './Icon';
import { InfoButton, InfoPanel, type InfoSpec } from './InfoButton';
import { OutlineSide } from './OutlineSide';
import { announceSide, useSideBus } from '@/lib/sides';
import { ThemeSwitch } from './ThemeSwitch';
import sh from './shell.module.css';

const PIN_KEY = 'collegare-menu-pinned';
const SIDE_KEY = 'collegare-leiste';
const SIDE_W_KEY = 'collegare-leiste-breite';
const clampSide = (w: number) => Math.round(Math.max(280, Math.min(w, 900, innerWidth * 0.7)));
type Side = 'chat' | 'notes' | 'history' | 'outline' | 'info' | null;

/** ein Schritt im Verlauf (Bento, Pinnwand) */
export interface UndoEntry {
  label: string;
  at?: number;
}
/**
 * Rückgängig/Wiederholen der Seite (Wunsch Jo, 0.7.5): die Pfeile stehen immer rechts oben in der Kopfzeile, der
 * dritte Knopf öffnet den Verlauf als Leiste. Einträge in zeitlicher Reihenfolge; go(n) geht n Schritte zurück (n < 0)
 * oder vor (n > 0).
 */
export interface UndoSpec {
  canUndo: boolean;
  canRedo: boolean;
  entries?: { undo: UndoEntry[]; redo: UndoEntry[] } | null;
  onUndo: () => void;
  onRedo: () => void;
  onGo?: (steps: number) => void;
  /** der Verlauf wird gezeigt: die Seite holt die Einträge */
  onHistory?: () => void;
}

interface Props {
  me: Me;
  project: ProjectView;
  /** wo man gerade ist, z. B. „Mindmap“ (hebt im Seitenmenü hervor; zugleich Name des Werkzeugs in der Kopfzeile) */
  where: string;
  /** Name des Werkzeugs in der Mitte der Kopfzeile, falls anders als where (z. B. „Übung“ bei where „Material“) */
  tool?: string;
  /**
   * Titel hinter „Werkzeug:“ in der Mitte der Kopfzeile: die Gruppe bzw. der eigene Titel, meist als Auswahl
   * (Jo, 1. Januar 2027). Ohne Angabe: Name der Gruppe, in Einzelarbeit der eigene Name. group, underName und crumbs
   * sind ältere Namen für denselben Platz.
   */
  title?: React.ReactNode;
  /** Plus-Knopf rechts vor den Knöpfen der Seitenleisten (Neues anlegen oder einfügen) */
  plus?: React.ReactNode;
  /** zugehörige Phase (hervorgehoben im Menü), null = Übersicht */
  phase?: PhaseKey | null;
  /** Knöpfe rechts in der Kopfzeile */
  actions?: React.ReactNode;
  /** Stand der Abschnitte, falls die Seite ihn schon hat (sonst lädt das Menü ihn selbst) */
  docs?: DocSummary | null;
  /** volle Höhe ohne Seitenrollen (Editoren, Mindmap) */
  fill?: boolean;
  /** Erklärung hinter dem i-Knopf neben dem Titel */
  info?: InfoSpec;
  /** weitere Teile hinter „where“ in der Mitte der Kopfzeile (z. B. Titel der Präsentation und Speicherstand) */
  crumbs?: React.ReactNode;
  /** ersetzt die Überschrift „Projekt / where“ in der Mitte der Kopfzeile (Folien: Auswahl der Präsentation) */
  center?: React.ReactNode;
  /** Rückgängig/Wiederholen mit Verlauf (Folien, Pinnwand) */
  undo?: UndoSpec;
  /** Seite hat ihre eigene Gliederung am Rand (Mindmap): das Symbol oben rechts schaltet diese statt der Leiste */
  outline?: { on: boolean; toggle: () => void };
  /** steht oben links statt des Namens, z. B. die Auswahl der Notizen: eigener Name, Gruppe oder Projekt (Wunsch Jo, 10. Dezember 2026) */
  underName?: React.ReactNode;
  /** Auswahl der Gruppe (Bereich): steht in allen Werkzeugen links hinter dem Namen (Jo, 28. Dezember 2026) */
  group?: React.ReactNode;
  /** Handy: Leistenknöpfe in der Kopfzeile ausblenden, z. B. beim Üben (Jo, 25. Dezember 2026) */
  quietNarrow?: boolean;
  children: React.ReactNode;
}

export function ProjectShell({ me, project, where, tool, title, plus, phase = null, actions, docs, fill = false, info, crumbs, center, undo, outline, underName, group, quietNarrow = false, children }: Props) {
  const [open, setOpen] = useState(false);
  const [pinPref, setPinPref] = useState(false);
  const [wide, setWide] = useState(false);
  const [ownDocs, setOwnDocs] = useState<DocSummary | null>(null);
  // Chat oder Notizen als Leiste am rechten Rand (immer nur eine), je Gerät gemerkt
  const [side, setSide] = useState<Side>(null);
  // Breite der Leiste, am linken Rand ziehbar (Wunsch Jo), je Gerät gemerkt
  const [sideW, setSideW] = useState(360);
  useEffect(() => {
    try {
      const w = Number(localStorage.getItem(SIDE_W_KEY));
      if (w) setSideW(clampSide(w));
    } catch {}
  }, []);
  function dragSide(e: React.PointerEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sideW;
    let w = startW;
    const move = (ev: PointerEvent) => {
      w = clampSide(startW + startX - ev.clientX);
      setSideW(w);
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      document.body.style.cursor = '';
      try {
        localStorage.setItem(SIDE_W_KEY, String(w));
      } catch {}
    };
    document.body.style.cursor = 'col-resize';
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }
  // KI-Hilfe in den Editoren (Wunsch Jo, 10. Dezember 2026): einmal fragen, was hier freigegeben ist
  const [aiHelp, setAiHelp] = useState<AiHelp | null>(null);
  useEffect(() => {
    get<{ write: { available: boolean }; spelling: { available: boolean; fix: boolean } }>(`/api/projects/${project.id}/ki-hilfe`).then(
      (r) => setAiHelp(r.write.available || r.spelling.available ? { projectId: project.id, write: r.write.available, spelling: r.spelling.available, fix: r.spelling.fix, teacher: project.role === 'teacher' } : null),
      () => setAiHelp(null),
    );
  }, [project.id, project.role]);
  // Herkunftsmarke beim Kopieren innerhalb des Projekts (Karten-Editor, Konzept 8d.3)
  useEffect(() => watchCopy(project.id, me.name), [project.id, me.name]);
  // Text von außen nur mit Quellenangabe, in allen Eingabefeldern der Projektseiten (Wunsch Jo, 9. Dezember 2026)
  const [srcAsk, setSrcAsk] = useState<{ req: SourceRequest; done: (s: ClipSource | null) => void } | null>(null);
  const [srcToast, setSrcToast] = useState('');
  const pasteScope = project.role === 'teacher' ? `t${me.id}` : project.mode === 'single' ? `u${me.id}` : project.myGroupId ? `g${project.myGroupId}` : null;
  useEffect(() => {
    void loadSources(project.id, () => get<{ items: { text: string; answer: SourceAnswer; note: string }[] }>(`/api/projects/${project.id}/einfuegen/quellen`));
    // Lehrkräfte fügen ohne Pflicht zur Quellenangabe ein (Wunsch Jo, 13. Dezember 2026)
    if (project.role === 'teacher') return;
    return watchPaste({
      projectId: project.id,
      scope: pasteScope,
      ask: (req) => new Promise((done) => setSrcAsk({ req, done })),
      notify: (msg) => {
        setSrcToast(msg);
        setTimeout(() => setSrcToast(''), 8000);
      },
    });
  }, [project.id, pasteScope, project.role]);
  useEffect(() => {
    try {
      const v = localStorage.getItem(SIDE_KEY) ?? (localStorage.getItem('collegare-chat-offen') === '1' ? 'chat' : '');
      setSide(v === 'chat' || v === 'notes' || v === 'history' || v === 'outline' ? v : null);
    } catch {}
  }, []);
  // Knöpfe der Seitenleisten wandern beim Aufklappen aus der Kopfzeile an den linken Rand der Leiste (Jo, 25. Dezember 2026)
  const headBtnsRef = useRef<HTMLSpanElement>(null);
  const barBtnsRef = useRef<HTMLSpanElement>(null);
  const fromRect = useRef<DOMRect | null>(null);
  const toggleSide = (v: Side) => {
    // links wie rechts immer nur ein Seitenmenü: andere rechts (Gliederung der Mindmap, Pinnwand, Folien) schließen sich
    if (v && headBtnsRef.current && headBtnsRef.current.offsetParent) fromRect.current = headBtnsRef.current.getBoundingClientRect();
    if (v) announceSide('right', 'shell');
    setSide(v);
    try {
      localStorage.setItem(SIDE_KEY, v ?? '');
    } catch {}
  };
  // andere Teile öffnen ein Seitenmenü (z. B. „Material“ im Einfügemenü der Karten öffnet die Notizen)
  useEffect(() => {
    const on = (e: Event) => {
      const v = (e as CustomEvent<string>).detail;
      if (v === 'notes' || v === 'chat' || v === 'outline') toggleSide(v);
    };
    addEventListener('collegare:seite', on);
    return () => removeEventListener('collegare:seite', on);
  });
  useEffect(() => {
    if (docs === undefined) get<DocSummary>(`/api/projects/${project.id}/documents`).then(setOwnDocs, () => setOwnDocs(null));
  }, [docs, project.id]);
  // Anheften nur auf breiten Bildschirmen; am Handy bleibt es ein Menü zum Aufklappen
  const pinned = pinPref && wide;
  // Auf breiten Bildschirmen schiebt das aufgeklappte Menü den Inhalt zur Seite, statt die Kacheln zu überdecken
  // Seiten mit einer Fläche (Mindmap): das aufgeklappte Menü liegt fest darüber, damit die Fläche nicht springt (Wunsch Jo)
  const pushed = pinned || (open && wide && !fill);
  // Seiten mit einer Fläche scrollen nie als Ganzes: die Kopfzeile bleibt fest oben (Wunsch Jo, 7. Dezember 2026)
  useEffect(() => {
    if (!fill) return;
    const el = [document.documentElement, document.body];
    const prev = el.map((e) => e.style.overflow);
    el.forEach((e) => (e.style.overflow = 'hidden'));
    window.scrollTo(0, 0);
    return () => el.forEach((e, i) => (e.style.overflow = prev[i]));
  }, [fill]);

  useEffect(() => {
    try {
      setPinPref(localStorage.getItem(PIN_KEY) === '1');
    } catch {
      /* ohne Speicher nicht angeheftet */
    }
    const mq = matchMedia('(min-width: 1100px)');
    const onChange = () => setWide(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [open]);

  const pin = (v: boolean) => {
    setPinPref(v);
    setOpen(false);
    try {
      localStorage.setItem(PIN_KEY, v ? '1' : '0');
    } catch {
      /* egal */
    }
  };

  const teacher = project.role === 'teacher';
  // Link zur Übersicht im Portal über dem Projekt (Jo, 1. Januar 2027): für Lehrende immer, für Lernende nur, wenn es
  // dort außer diesem Projekt noch etwas gibt (weitere nicht archivierte Projekte). Mit Zugangscode gibt es nur eines.
  const staff = teacher || me.teacher || me.admin;
  const [morePortal, setMorePortal] = useState(false);
  useEffect(() => {
    if (staff || me.projectId) return setMorePortal(false);
    get<{ projects: { id: number }[] }>('/api/projects').then(
      (r) => setMorePortal(r.projects.some((p) => p.id !== project.id)),
      () => setMorePortal(false),
    );
  }, [staff, me.projectId, project.id]);
  const portalLink = staff || morePortal;
  // Ampel (Jo, 12. Dezember 2026): rote Oberflächen fehlen bei den Lernenden auch als Seitenleiste
  const hiddenTool = (key: string) => !teacher && toolLevel(project.settings, key) === 'hidden';
  const chatOn = (project.settings.chatAll !== false || (project.settings.chatGroups !== false && project.mode === 'group')) && !hiddenTool('chat');
  const showChat = chatOn && side === 'chat' && where !== 'Chat';
  const notesOn = !hiddenTool('notes');
  const showNotes = notesOn && side === 'notes' && where !== 'Notizen und Quellen';
  const showHistory = side === 'history' && !!undo?.onGo;
  const outlineOn = project.settings.phases.orientation?.state !== 'off' && where !== 'Gliederung' && !hiddenTool('outline');
  const showOutline = side === 'outline' && outlineOn && !outline;
  const showInfo = side === 'info' && !!info;
  const sideOpen = showChat || showNotes || showHistory || showOutline || showInfo;
  useSideBus('right', 'shell', sideOpen, () => toggleSide(null));
  useLayoutEffect(() => {
    const el = barBtnsRef.current;
    const from = fromRect.current;
    fromRect.current = null;
    if (!sideOpen || !el || !from || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const to = el.getBoundingClientRect();
    const dx = from.right - to.right;
    const dy = from.top - to.top;
    if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
    el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
  }, [sideOpen]);
  /** Schließen rechts außen: nutzt den Schließen-Knopf der Leiste selbst, damit deren eigene Schritte (z. B. „gelesen“) laufen */
  function closeSide() {
    const own = document.querySelector<HTMLButtonElement>(`.${sh.chat} button[title='Schließen']`);
    if (own) own.click();
    else toggleSide(null);
  }
  useSideBus('left', 'menu', open || pinned, () => {
    setOpen(false);
    if (pinned) pin(false);
  });
  const wantHistory = showHistory ? undo?.onHistory : undefined;
  useEffect(() => {
    wantHistory?.();
    // nur beim Öffnen der Leiste (die Seite schickt danach jede Änderung mit)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showHistory]);
  const phases = phaseList(project.settings, project.mode === 'single', Date.now(), conceptOf(project, me.id)).filter((p) => p.state !== 'off');
  const done = phaseDone(project, me.id, docs === undefined ? ownDocs : docs);
  const now = currentPhase(phases, done);
  const myGroup = project.board.groups.find((g) => g.id === project.myGroupId) ?? null;
  const groupIndex = myGroup ? project.board.groups.indexOf(myGroup) : 0;
  const mates = myGroup ? project.board.members.filter((m) => m.groupId === myGroup.id && m.userId !== me.id) : [];
  const firstName = me.name.split(' ')[0];
  // Lernende kommen in eine noch nicht freigegebene Phase nur über einen alten Link: freundlich vertrösten
  const gate = !teacher && phase ? (phases.find((p) => p.key === phase && p.state === 'upcoming' && !phaseEarly(project.settings, p.key)) ?? null) : null;

  const toolName = tool ?? where;
  // Titel hinter dem Werkzeug: von der Seite (meist eine Auswahl), sonst Gruppe bzw. eigener Name
  const titleNode = title ?? group ?? underName ?? crumbs ?? (teacher || project.werkstatt ? null : project.mode === 'single' ? me.name : (myGroup?.title ?? null));

  async function logout() {
    await post('/api/auth/logout').catch(() => {});
    location.href = href('/');
  }
  async function back() {
    await post('/api/auth/unimpersonate').catch(() => {});
    location.href = href('/verwaltung/lehrkraefte/');
  }

  // Knöpfe der Seitenleisten: in der Kopfzeile, im Vollbild rechts oben unter der farbigen Linie (Wunsch Jo, 24. Dezember 2026)
  const sideBtns = (
    <>
          {outlineOn && (
            // Gliederung als Seitenleiste; „‖“ darin führt zur Parallelansicht (Jo, 22. November 2026)
            <button
              className={`btn icon ${(outline ? outline.on : showOutline) ? 'on' : ''}`}
              onClick={() => (outline ? outline.toggle() : toggleSide(showOutline ? null : 'outline'))}
              title={(outline ? outline.on : showOutline) ? 'Gliederung ausblenden' : 'Gliederung zeigen'}
              aria-pressed={outline ? outline.on : showOutline}
              aria-label="Gliederung"
            >
              <Icon name="outline" size={16} />
            </button>
          )}
          {notesOn && where !== 'Notizen und Quellen' && (
            <button className={`btn icon ${showNotes ? 'on' : ''}`} onClick={() => toggleSide(showNotes ? null : 'notes')} title={showNotes ? 'Notizen ausblenden' : 'Notizen zeigen'} aria-pressed={showNotes} aria-label="Notizen und Quellen">
              <Icon name="notes" size={16} />
            </button>
          )}
          {chatOn && where !== 'Chat' && (
            <button className={`btn icon ${showChat ? 'on' : ''}`} onClick={() => toggleSide(showChat ? null : 'chat')} title={showChat ? 'Chat ausblenden' : 'Chat zeigen'} aria-pressed={showChat} aria-label="Chat">
              <Icon name="chat" size={16} />
            </button>
          )}
          {info && <InfoButton project={project} spec={info} open={showInfo} onOpen={() => toggleSide('info')} onClose={() => toggleSide(null)} />}
    </>
  );
  return (
    <div className={`${sh.shell} ${pinned ? sh.pinned : ''} ${pushed ? sh.pushed : ''} ${fill ? sh.fill : ''} ${showChat || showNotes || showHistory || showInfo ? sh.chatOpen : ''} ${sideOpen ? sh.sideOpen : ''} ${quietNarrow ? sh.quiet : ''}`} style={{ '--side-w': `${sideW}px` } as React.CSSProperties}>
      {/* Kopfzeile, in allen Werkzeugen gleich (Jo, 1. Januar 2027): links Menü, Lerngruppe und Projekt; in der Mitte
          „Werkzeug: Gruppe bzw. Titel“ (meist als Auswahl); rechts Plus und die Knöpfe der rechten Seitenleisten.
          Kein Verweis aufs Portal (der steht im Seitenmenü). */}
      <header className={sh.head}>
        <div className={sh.whoBox}>
          <button className={sh.who} onClick={() => (pinned ? pin(false) : (open || announceSide('left', 'menu'), setOpen((o) => !o)))} aria-expanded={open || pinned} aria-controls="seitenmenue" title="Seitenmenü" aria-label="Seitenmenü">
            <Icon name="menu" size={18} />
          </button>
          <div className={sh.context} title={`${project.course.title} · ${project.title}`}>
            {!project.werkstatt && <span className={sh.ctxCourse}>{project.course.title}</span>}
            <span className={sh.ctxProject}>{project.title}</span>
          </div>
        </div>
        <div className={`${sh.whereBox} ${center ? sh.centerBox : ''}`}>
          <div className={sh.where}>
            <strong className={sh.tool}>{toolName}</strong>
            {titleNode != null && titleNode !== false && titleNode !== '' && (
              <>
                <span className={sh.sep}>:</span>
                <span className={sh.titleSlot}>{titleNode}</span>
              </>
            )}
          </div>
          {center}
        </div>
        <div className={sh.actions}>
          {me.impersonated && (
            <button className="btn" onClick={back} title="Zurück zur Verwaltung">
              <span className="chip" style={{ background: 'var(--attr-soft)', color: 'var(--attr)' }}>Ansicht als {me.name}</span>
            </button>
          )}
          {actions}
          {undo && (
            <span className={sh.undoGroup}>
              <button className="btn icon" onClick={undo.onUndo} disabled={!undo.canUndo} title="Rückgängig (Strg+Z)" aria-label="Rückgängig">
                <Icon name="undo" size={16} />
              </button>
              <button className="btn icon" onClick={undo.onRedo} disabled={!undo.canRedo} title="Wiederholen (Strg+Y)" aria-label="Wiederholen">
                <Icon name="redo" size={16} />
              </button>
              {undo.onGo && (
                <button className={`btn icon ${showHistory ? 'on' : ''}`} onClick={() => toggleSide(showHistory ? null : 'history')} title={showHistory ? 'Verlauf ausblenden' : 'Verlauf zeigen'} aria-pressed={showHistory} aria-label="Verlauf">
                  <Icon name="history" size={16} />
                </button>
              )}
            </span>
          )}
          {plus && <span className={sh.plusSlot}>{plus}</span>}
          <span ref={headBtnsRef} className={sh.headSideBtns}>
            {sideBtns}
          </span>
          <FullscreenButton extra={sideBtns} sideOpen={sideOpen} />
        </div>
      </header>

      {open && !pushed && <div className={sh.scrim} onClick={() => setOpen(false)} />}
      <aside id="seitenmenue" className={`${sh.menu} ${open || pinned ? sh.open : ''}`} aria-label="Seitenmenü" aria-hidden={!(open || pinned)}>
        <div className={sh.menuTop}>
          <div className="grow">
            <div className={sh.hello}>Hallo {firstName}!</div>
            <div className="muted">{teacher ? 'Ansicht für die Lehrkraft' : 'Hier findest du alles zu deinem Projekt.'}</div>
          </div>
          {wide && <button className={`btn icon ${sh.pinBtn}`} onClick={() => pin(!pinned)} title={pinned ? 'Lösen' : 'Anheften'} aria-label={pinned ? 'Seitenmenü lösen' : 'Seitenmenü anheften'}>
            <Icon name="pin" size={15} />
          </button>}
          <button className={`btn icon ${sh.closeBtn}`} onClick={() => setOpen(false)} aria-label="Schließen">
            <Icon name="close" size={16} />
          </button>
        </div>

        {portalLink && (
          <a className={`${sh.overview} ${sh.portalLink}`} href={href('/')} title={staff ? 'Übersicht im Portal: alle Projekte, Werkzeuge und Materialien' : 'Übersicht im Portal: alle deine Projekte'}>
            <Icon name="back" size={16} /> Übersicht
          </a>
        )}

        <div className={sh.task}>
          <div className={sh.course}>
            <Icon name="doc" size={13} /> {project.course.title}
            {project.settings.subject ? ` · ${project.settings.subject}` : ''}
          </div>
          <div className={sh.taskTitle}>{project.title}</div>
          {project.settings.brief && <p className={sh.brief}>{project.settings.brief}</p>}
        </div>

        {!teacher && project.mode === 'group' && (
          <div className={sh.group}>
            {myGroup ? (
              <>
                <span className="dot" style={{ background: groupColor(myGroup.color, groupIndex) }} />
                <div>
                  <strong>{myGroup.title}</strong>
                  <div className="muted">{mates.length ? `mit ${mates.map((m) => m.name).join(', ')}` : 'noch allein in der Gruppe'}</div>
                </div>
              </>
            ) : (
              <span className="muted">Du bist noch in keiner Gruppe.</span>
            )}
          </div>
        )}

        {project.werkstatt ? (
          <WerkstattNav project={project} me={me} where={where} />
        ) : (
        <nav className={sh.phases} aria-label="Phasen">
          <a className={`${sh.overview} ${phase === null && where === 'Übersicht' ? sh.here : ''}`} href={href(`/projekt/?id=${project.id}`)}>
            <Icon name="grid" size={16} /> Übersicht aller Oberflächen
          </a>
          <a className={`${sh.overview} ${where === 'Material' ? sh.here : ''}`} href={href(`/projekt/material/?id=${project.id}`)}>
            <Icon name="info" size={16} /> {teacher ? 'Lernmaterial erstellen' : 'Lernmaterial'}
          </a>
          {chatOn && (
            <a className={`${sh.overview} ${where === 'Chat' ? sh.here : ''}`} href={href(`/projekt/chat/?id=${project.id}`)}>
              <Icon name="chat" size={16} /> Chat
            </a>
          )}
          {phases.map((p, i) => {
            const path = phasePath(p.key, project.settings);
            const reachable = !!path && (teacher || p.state === 'open' || p.state === 'closed' || (p.state === 'upcoming' && phaseEarly(project.settings, p.key)));
            const cls = [sh.phase, p.key === now ? sh.now : '', p.key === phase ? sh.here : '', done[p.key] ? sh.isDone : '', sh[p.state]].join(' ');
            const body = (
              <>
                <span className={sh.phaseIcon}>
                  <Icon name={p.icon} size={17} />
                </span>
                <span className={sh.phaseText}>
                  <span className={sh.phaseHead}>
                    <span className={sh.phaseNo}>{i + 1}</span> {p.title}
                    {done[p.key] && p.key !== now ? (
                      <span className={`${sh.badge} ${sh.doneBadge}`}>✓ erledigt</span>
                    ) : (
                      <span className={sh.badge}>{p.key === now && p.badge === 'offen' ? 'jetzt dran' : path || p.state === 'upcoming' ? p.badge : 'folgt'}</span>
                    )}
                  </span>
                  <span className={sh.help}>{p.help}</span>
                </span>
              </>
            );
            // Hover über einem Schritt hebt in der Übersicht die Kacheln dieses Schritts hervor
            const hover = {
              onMouseEnter: () => dispatchEvent(new CustomEvent('collegare:phase-hover', { detail: p.key })),
              onMouseLeave: () => dispatchEvent(new CustomEvent('collegare:phase-hover', { detail: null })),
            };
            return reachable ? (
              <a key={p.key} {...hover} className={cls} href={href(path!.replace('{id}', String(project.id)))}>
                {body}
              </a>
            ) : (
              <div key={p.key} {...hover} className={cls} aria-disabled="true">
                {body}
              </div>
            );
          })}
        </nav>
        )}

        <div className={sh.menuFoot}>
          <ThemeSwitch />
          <span className="grow" />
          <button className="btn" onClick={logout} title="Abmelden">
            <Icon name="logout" size={15} />
          </button>
        </div>
      </aside>

      <main className={sh.body}>
        {gate ? (
          <div className={`panel ${sh.gate}`}>
            <Icon name="clock" size={22} />
            <div>
              <strong>{gate.title} ist {gate.badge} freigegeben.</strong>
              <p className="muted">Bis dahin findest du im Seitenmenü, was gerade dran ist.</p>
            </div>
          </div>
        ) : (
          <AiHelpContext.Provider value={aiHelp}>{children}</AiHelpContext.Provider>
        )}
      </main>
      {sideOpen && (
        // Kopf der rechten Leiste liegt über der Kopfzeile: links die Knöpfe der Leisten (die gewählte hervorgehoben), rechts außen Schließen
        <div className={sh.sideBar}>
          <span ref={barBtnsRef} className={sh.sideBarBtns}>
            {sideBtns}
          </span>
          <span className="grow" />
          <FullscreenExit />
          <button className="btn icon" onClick={closeSide} title="Leiste schließen" aria-label="Leiste schließen">
            <Icon name="close" size={16} />
          </button>
        </div>
      )}
      {showChat && (
        <aside className={sh.chat} aria-label="Chat">
          <div className={sh.sideGrip} onPointerDown={dragSide} title="Breite ziehen" aria-hidden="true" />
          <ChatPanel me={me} project={project} panel onClose={() => toggleSide(null)} />
        </aside>
      )}
      {showHistory && undo && (
        <aside className={sh.chat} aria-label="Verlauf">
          <div className={sh.sideGrip} onPointerDown={dragSide} title="Breite ziehen" aria-hidden="true" />
          <HistoryPanel undo={undo} onClose={() => toggleSide(null)} />
        </aside>
      )}
      {showOutline && (
        <aside className={sh.chat} aria-label="Gliederung">
          <div className={sh.sideGrip} onPointerDown={dragSide} title="Breite ziehen" aria-hidden="true" />
          <OutlineSide me={me} project={project} onClose={() => toggleSide(null)} />
        </aside>
      )}
      {showInfo && info && (
        <aside className={sh.chat} aria-label="Erklärung">
          <div className={sh.sideGrip} onPointerDown={dragSide} title="Breite ziehen" aria-hidden="true" />
          <InfoPanel project={project} spec={info} onClose={() => toggleSide(null)} />
        </aside>
      )}
      {showNotes && (
        <aside className={sh.chat} aria-label="Notizen und Quellen">
          <div className={sh.sideGrip} onPointerDown={dragSide} title="Breite ziehen" aria-hidden="true" />
          <NotesPanel me={me} project={project} panel onClose={() => toggleSide(null)} />
        </aside>
      )}
      {srcAsk && (
        <SourceAsk
          req={srcAsk.req}
          projectId={project.id}
          onDone={(src) => {
            setSrcAsk(null);
            srcAsk.done(src);
          }}
        />
      )}
      {srcToast && (
        <div className="notice" role="status" style={{ position: 'fixed', left: '50%', bottom: 24, transform: 'translateX(-50%)', zIndex: 70, maxWidth: 'min(560px, calc(100% - 32px))', boxShadow: 'var(--shadow)' }}>
          {srcToast}
        </div>
      )}
    </div>
  );
}

function ago(at?: number) {
  if (!at) return '';
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 60) return 'gerade eben';
  if (s < 3600) return `vor ${Math.round(s / 60)} Min.`;
  return new Date(at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}

/** Verlauf der Änderungen: oben, was sich wiederholen lässt, darunter „Jetzt“ und die früheren Schritte; ein Klick springt dorthin */
function HistoryPanel({ undo, onClose }: { undo: UndoSpec; onClose: () => void }) {
  const past = undo.entries?.undo ?? [];
  const future = undo.entries?.redo ?? [];
  const n = past.length;
  const go = (steps: number) => steps && undo.onGo?.(steps);
  return (
    <div className={sh.history}>
      <div className={sh.historyBar}>
        <Icon name="history" size={16} />
        <strong className="grow">Verlauf</strong>
        <button className="btn icon" onClick={onClose} title="Schließen" aria-label="Verlauf schließen">
          <Icon name="close" size={16} />
        </button>
      </div>
      {!undo.entries ? (
        <p className="muted">Der Verlauf wird geladen …</p>
      ) : (
        <ol className={sh.historyList}>
          {future
            .map((e, j) => (
              <li key={`r${j}`}>
                <button className={`${sh.historyItem} ${sh.historyFuture}`} onClick={() => go(j + 1)} title="Bis hierher wiederholen">
                  <span className="grow">{e.label}</span>
                  <span className="muted">{ago(e.at)}</span>
                </button>
              </li>
            ))
            .reverse()}
          <li>
            <div className={sh.historyNow}>Jetzt</div>
          </li>
          {past
            .map((e, i) => (
              <li key={`u${i}`}>
                <button className={sh.historyItem} onClick={() => go(i + 1 - n)} disabled={i === n - 1} title={i === n - 1 ? 'Der aktuelle Stand' : 'Bis hierher zurück'}>
                  <span className="grow">{e.label}</span>
                  <span className="muted">{ago(e.at)}</span>
                </button>
              </li>
            ))
            .reverse()}
          <li>
            <button className={sh.historyItem} onClick={() => go(-n)} disabled={!n} title="Alle Schritte zurücknehmen">
              <span className="grow muted">Ausgangszustand</span>
            </button>
          </li>
          {!n && !future.length && <li className="muted">Noch keine Änderungen.</li>}
        </ol>
      )}
    </div>
  );
}

/**
 * Seitenmenü in der Werkstatt einer Lehrkraft (Jo, 20. November 2026): statt der Phasen die Werkzeuge und der Weg zurück
 * zu „Werkzeuge“ und „Materialien“ im Portal.
 */
function WerkstattNav({ project, me, where }: { project: ProjectView; me: Me; where: string }) {
  const tools: [string, string, string, string][] = [
    ['Mindmap', 'map', `/projekt/mindmap/?id=${project.id}&bereich=t${me.id}`, 'Mindmap'],
    ['Notizen und Quellen', 'notes', `/projekt/notizen/?id=${project.id}&bereich=t${me.id}`, 'Notizen und Quellen'],
    ['Textabschnitte', 'doc', `/projekt/ausarbeitung/?id=${project.id}&bereich=t${me.id}`, 'Ausarbeitung'],
    ['Pinnwand-Präsentation', 'present', `/projekt/pinnwand/?id=${project.id}&bereich=t${me.id}`, 'Pinnwand'],
    ['Folien-Präsentation', 'slides', `/projekt/folien/?id=${project.id}&bereich=t${me.id}`, 'Folien'],
  ];
  return (
    <nav className={sh.phases} aria-label="Werkzeuge">
      <a className={sh.overview} href={href('/werkzeuge/')}>
        <Icon name="tools" size={16} /> Alle Werkzeuge
      </a>
      <a className={`${sh.overview} ${where === 'Material' ? sh.here : ''}`} href={href('/materialien/')}>
        <Icon name="library" size={16} /> Materialien
      </a>
      {tools.map(([title, icon, path, w]) => (
        <a key={title} className={`${sh.phase} ${where === w ? sh.here : ''}`} href={href(path)}>
          <span className={sh.phaseIcon}>
            <Icon name={icon} size={17} />
          </span>
          <span className={sh.phaseText}>
            <span className={sh.phaseHead}>{title}</span>
          </span>
        </a>
      ))}
    </nav>
  );
}

/** Vollbild für die ganze Seite (Wunsch Jo, 7. Dezember 2026); Esc beendet es wie gewohnt */
function useFullscreen() {
  const [on, setOn] = useState(false);
  const [can, setCan] = useState(false);
  useEffect(() => {
    setCan(!!document.fullscreenEnabled);
    const sync = () => setOn(!!document.fullscreenElement);
    sync();
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  const toggle = () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  return { on, can, toggle };
}

/** Bei offener rechter Leiste sitzt Vollbild in deren Kopf neben Schließen; im Vollbild keine doppelten Knöpfe (Jo, 25. Dezember 2026) */
function FullscreenExit() {
  const { on, can, toggle } = useFullscreen();
  if (!can) return null;
  return (
    <button className={`btn icon ${sh.fullscreen} ${on ? 'on' : ''}`} onClick={toggle} title={on ? 'Vollbild beenden (Esc)' : 'Vollbild'} aria-pressed={on} aria-label={on ? 'Vollbild beenden' : 'Vollbild'}>
      <Icon name={on ? 'fullscreenExit' : 'fullscreen'} size={16} />
    </button>
  );
}

function FullscreenButton({ extra, sideOpen = false }: { extra?: React.ReactNode; sideOpen?: boolean }) {
  const { on, can, toggle } = useFullscreen();
  if (!can) return null;
  // Im Vollbild verschwindet die Kopfzeile; der Knopf zum Zurückkehren sitzt dann rechts unter der farbigen Linie
  // (Wunsch Jo, 24. Dezember 2026: „so soll der vollbildknopf funktionieren“)
  return (
    <>
      <button className={`btn icon ${sh.fullscreen} ${on ? 'on' : ''}`} onClick={toggle} title={on ? 'Vollbild beenden (Esc)' : 'Vollbild'} aria-pressed={on} aria-label="Vollbild">
        <Icon name={on ? 'fullscreenExit' : 'fullscreen'} size={16} />
      </button>
      {on &&
        !sideOpen &&
        createPortal(
          <div className={sh.fsExit} ref={(el) => document.documentElement.style.setProperty('--fs-pad', `${(el?.offsetWidth ?? 34) + 16}px`)}>
            {extra}
            <button className="btn icon" onClick={toggle} title="Vollbild beenden (Esc)" aria-label="Vollbild beenden">
              <Icon name="fullscreenExit" size={16} />
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}
