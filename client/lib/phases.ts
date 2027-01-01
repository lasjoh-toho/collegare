/**
 * Phasen und Oberflächen der Schülerplattform (docs/gestaltung.md, Abschnitte 6 und 7):
 * Seitenmenü und Kacheln lesen beide von hier, damit Reihenfolge, Anleitung und Zustand überall gleich sind.
 */
import type { PhaseSetting, ProjectSettings, ProjectView } from './types';

export type PhaseKey = 'topic' | 'groups' | 'orientation' | 'research' | 'drafting' | 'presentation';
export type PhaseState = 'open' | 'upcoming' | 'closed' | 'off';

export interface PhaseInfo {
  key: PhaseKey;
  title: string;
  icon: string;
  state: PhaseState;
  /** kurzer Zustand für Abzeichen, z. B. „ab Mo., 10.11.“ */
  badge: string;
  /** Handlungsanleitung für Lernende */
  help: string;
  /** zweiter Block des Zeitplans läuft: die Lehrkraft kommentiert (Jo, 25. November 2026) */
  commenting?: boolean;
  /** Bearbeitung gesperrt; der Bereich bleibt zum Lesen und Exportieren offen */
  locked?: boolean;
}

export const PHASE_ORDER: { key: PhaseKey; title: string; icon: string }[] = [
  { key: 'topic', title: 'Thema', icon: 'map' },
  { key: 'groups', title: 'Gruppen', icon: 'users' },
  { key: 'orientation', title: 'Orientierung', icon: 'map' },
  { key: 'research', title: 'Recherche', icon: 'search' },
  { key: 'drafting', title: 'Ausarbeitung', icon: 'doc' },
  { key: 'presentation', title: 'Präsentation', icon: 'present' },
];

export const fmtDay = (ms: number) => new Date(ms).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
export const fmtDayTime = (ms: number) =>
  new Date(ms).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function help(key: PhaseKey, s: ProjectSettings, single: boolean): string {
  switch (key) {
    case 'topic':
      return s.topicMapEdit === 'teacher'
        ? 'In der gemeinsamen Mindmap umreißt deine Lehrkraft das Thema. Schau sie dir an, bevor die Gruppen entstehen.'
        : 'Sammelt gemeinsam in der Themen-Mindmap, was zum Thema gehört. Daraus entstehen später die Gruppen; jede Gruppe kann die Mindmap als Start übernehmen.';
    case 'groups':
      if (single) return 'Ihr arbeitet einzeln. Hier siehst du, wer im Projekt ist.';
      if (s.groupFormation === 'teacher') return 'Deine Lehrkraft teilt die Gruppen ein. Auf dem Board siehst du, mit wem du zusammenarbeitest.';
      return (
        `Zieh deine Karte in die Gruppe, in der du arbeiten möchtest (${s.groupMin}–${s.groupMax} Personen)` +
        (s.groupFormation === 'open' ? '. Ihr dürft auch eine neue Gruppe anlegen' : '') +
        (s.choiceDeadline ? `. Wählen bis ${fmtDayTime(s.choiceDeadline)}.` : '.')
      );
    case 'orientation':
      return 'Sammelt in der Mindmap Ideen und Fragen als Karten und legt Zusammengehöriges in Cluster. Was in die Arbeit soll, nehmt ihr aktiv „In die Gliederung“ auf, nicht alles muss hinein. Dann „Gliederung übernehmen“: Jeder übernommene Ast wird ein Abschnitt.';
    case 'research':
      return 'Haltet in „Notizen und Quellen“ Absprachen, Fragen und Quellen mit Fundstelle fest und ordnet sie euren Abschnitten zu.';
    case 'drafting':
      return s.finishLock
        ? 'Jede Person schreibt ihre Abschnitte im Texteditor. Ist dein Abschnitt fertig, meldest du ihn „fertig“; danach ist er gesperrt.'
        : 'Jede Person schreibt ihre Abschnitte im Texteditor. Ihr könnt alle Abschnitte eurer Gruppe lesen.';
    case 'presentation': {
      const dt = s.docTypes ?? {};
      const parts = [dt.slides && 'die Präsentation', dt.handout && 'ein Handout', dt.brochure && 'euren Teil der gemeinsamen Broschüre'].filter(Boolean) as string[];
      return parts.length ? `Macht aus euren Abschnitten ${parts.join(parts.length > 2 ? ', ' : ' und ').replace(/, ([^,]*)$/, ' und $1')}.` : 'Bereitet die Vorstellung eurer Ergebnisse vor.';
    }
  }
}

/**
 * Zustand aller Phasen. concept: Gruppe (bei Einzelarbeit Person), für die „Start nach Konzept und Freigabe“ gilt;
 * undefined = Sicht der Lehrkraft (offen, sobald mindestens ein Konzept freigegeben ist).
 */
export function phaseList(s: ProjectSettings, single: boolean, now = Date.now(), concept?: number | null): PhaseInfo[] {
  const released = s.conceptReleased ?? [];
  return PHASE_ORDER.map(({ key, title, icon }) => {
    const ph = s.phases[key] ?? { state: 'on', from: null, to: null };
    let state: PhaseState = 'open';
    let badge = 'offen';
    if (ph.state === 'release') {
      const ok = concept === undefined ? released.length > 0 : concept !== null && released.includes(concept);
      if (ph.to && now > ph.to) {
        state = 'closed';
        badge = 'gesperrt';
      } else if (!ok) {
        state = 'upcoming';
        badge = 'nach Freigabe';
      } else badge = concept === undefined ? `${released.length} freigegeben` : ph.to ? `bis ${fmtDay(ph.to)}` : 'freigegeben';
    } else if (ph.state === 'off') {
      state = 'off';
      badge = 'nicht vorgesehen';
    } else if (ph.state === 'closed') {
      state = 'closed';
      badge = 'geschlossen';
    } else if (ph.state === 'scheduled') {
      if (ph.from && now < ph.from) {
        state = 'upcoming';
        badge = `ab ${fmtDay(ph.from)}`;
      } else if (ph.to && now > ph.to) {
        state = 'closed';
        badge = 'gesperrt';
      } else if (ph.to) badge = `bis ${fmtDay(ph.to)}`;
    }
    const live = state === 'open' && (ph.state === 'scheduled' || ph.state === 'release');
    const commenting = live && !!ph.comment && now >= ph.comment;
    if (commenting) badge = ph.to ? `Rückmeldung, bis ${fmtDay(ph.to)}` : 'Rückmeldung';
    let text = help(key, s, single);
    if (live && ph.comment && now < ph.comment) text += ` Ab ${fmtDay(ph.comment)} kommentiert deine Lehrkraft.`;
    else if (commenting) text += ' Deine Lehrkraft kommentiert jetzt; du kannst noch überarbeiten.';
    if (state === 'open' && ph.to && (ph.state === 'scheduled' || ph.state === 'release')) text += ` Ab ${fmtDay(ph.to + 60_000)} ist die Bearbeitung gesperrt, lesen und exportieren geht weiter.`;
    if (ph.state === 'scheduled' && ph.to && now > ph.to) text = 'Die Bearbeitung ist gesperrt. Du kannst alles weiter lesen und exportieren.';
    if (key === 'presentation') {
      const mine = (s.showings ?? []).filter((x) => concept === undefined || (concept !== null && x.who === concept)).sort((a, b) => a.at - b.at);
      if (mine.length && concept !== undefined) text += ` Vorführtermin: ${mine.map((x) => fmtDayTime(x.at)).join(', ')}.`;
    }
    return { key, title, icon, state, badge, help: text, commenting, locked: ph.state === 'closed' || state === 'closed' };
  });
}

/**
 * Die Phase, an der gerade gearbeitet wird: die erste freigegebene, deren Oberfläche es gibt und die noch nicht
 * erledigt ist (Gruppe gefunden, Gliederung übernommen, alle eigenen Abschnitte fertig). Sonst die letzte offene.
 */
export function currentPhase(list: PhaseInfo[], done: Partial<Record<PhaseKey, boolean>> = {}): PhaseKey | null {
  // Die Themen-Mindmap ist ein Vorlauf und bleibt offen; als „aktuelle“ Phase gilt sie nur, wenn sonst nichts offen ist
  const open = list.filter((p) => p.state === 'open' && phasePath(p.key) && p.key !== 'topic');
  if (!open.length) return list.find((p) => p.key === 'topic' && p.state === 'open') ? 'topic' : null;
  return open.find((p) => !done[p.key])?.key ?? open[open.length - 1]?.key ?? null;
}

export interface DocSummary {
  outlineAt: number | null;
  docs: { ownerId: number | null; doneAt: number | null }[];
}

/** Erledigt-Zeichen je Phase aus Projekt und Abschnitten. */
export function phaseDone(p: ProjectView, meId: number, docs: DocSummary | null): Partial<Record<PhaseKey, boolean>> {
  const teacher = p.role === 'teacher';
  const mine = (docs?.docs ?? []).filter((d) => teacher || d.ownerId === meId || d.ownerId === null);
  return {
    groups: p.mode === 'single' || (teacher ? p.board.members.length > 0 && p.board.members.every((m) => m.groupId !== null) : p.myGroupId !== null),
    orientation: !!docs?.outlineAt,
    drafting: mine.length > 0 && mine.every((d) => d.doneAt),
  };
}

export type Office = 'word' | 'slide' | 'cell';

export interface TileDef {
  key: string;
  phase: PhaseKey | null;
  title: string;
  icon: string;
  office?: Office;
  /** Pfad mit Platzhalter {id}; fehlt er, ist die Oberfläche noch nicht gebaut */
  path?: string;
  /** nur zeigen, wenn diese Dokumentart in den Einstellungen erlaubt ist */
  docType?: string;
  sub: string;
}

/**
 * Kacheln in der Reihenfolge der Übersicht (Jo, 22. November 2026): Mindmap, Cluster, Gruppen und Gliederung in einer
 * Zeile; die Themen-Mindmap ist keine eigene Kachel, „Mindmap“ öffnet sie, solange es noch keine Gruppe gibt.
 */
export const TILES: TileDef[] = [
  { key: 'material', phase: null, title: 'Material', icon: 'info', path: '/projekt/material/?id={id}', sub: 'Zum Einarbeiten: Texte, Videos, Webseiten' },
  { key: 'chat', phase: null, title: 'Chat', icon: 'chat', path: '/projekt/chat/?id={id}', sub: 'Mit der Gruppe und mit allen schreiben' },
  { key: 'map', phase: 'orientation', title: 'Mindmap', icon: 'map', path: '/projekt/mindmap/?id={id}&ansicht=aeste', sub: 'Ideen sammeln und ordnen' },
  { key: 'cluster', phase: 'orientation', title: 'Cluster', icon: 'grid', path: '/projekt/mindmap/?id={id}&ansicht=karten', sub: 'Karten frei auf der Fläche, Zusammengehöriges in Cluster' },
  { key: 'groups', phase: 'groups', title: 'Gruppen', icon: 'users', path: '/projekt/gruppen/?id={id}', sub: 'Board der Gruppenbildung' },
  { key: 'outline', phase: 'orientation', title: 'Gliederung', icon: 'outline', path: '/projekt/gliederung/?id={id}', sub: 'Präsentation und Ausarbeitung nebeneinander' },
  { key: 'notes', phase: 'research', title: 'Notizen und Quellen', icon: 'notes', path: '/projekt/notizen/?id={id}', sub: 'Absprachen, Fragen, Literatur und Fundstellen der Gruppe' },
  { key: 'sections', phase: 'drafting', title: 'Textabschnitte', icon: 'doc', office: 'word', docType: 'section', path: '/projekt/ausarbeitung/?id={id}', sub: 'Texteditor je Abschnitt' },
  { key: 'pastes', phase: 'research', title: 'Arbeitsprozess', icon: 'clip', path: '/projekt/einfuegen/?id={id}', sub: 'Herkunft von Texten: woher eingesetzte Texte von außen stammen' },
  { key: 'sheet', phase: 'research', title: 'Tabelle', icon: 'grid', office: 'cell', docType: 'sheet', sub: 'Daten auswerten' },
  { key: 'geogebra', phase: 'research', title: 'GeoGebra', icon: 'geogebra', path: '/projekt/geogebra/?id={id}', sub: 'Konstruktionen und Funktionsgraphen der Gruppe' },
  { key: 'mmmusik', phase: 'research', title: 'mmmusik', icon: 'music', path: '/projekt/mmmusik/?id={id}', sub: 'Klavier, Rhythmus und Noten, mit Songs und Patterns der Lehrkraft' },
  { key: 'pinnwand', phase: 'presentation', title: 'Pinnwand-Präsentation', icon: 'pinnwand', path: '/projekt/pinnwand/?id={id}', sub: 'Bilder, Texte und Roter Faden, gezoomt wie Prezi' },
  { key: 'slides', phase: 'presentation', title: 'Folien-Präsentation', icon: 'slides', office: 'slide', docType: 'slides', path: '/projekt/folien/?id={id}', sub: 'Klassisch Folie für Folie, wie PowerPoint' },
  { key: 'brochure', phase: 'presentation', title: 'Broschüre', icon: 'booklet', office: 'word', docType: 'brochure', sub: 'Gemeinsames Heft aller Gruppen' },
  { key: 'handout', phase: 'presentation', title: 'Handout', icon: 'doc', office: 'word', docType: 'handout', sub: 'Zusammenfassung für die Klasse' },
];

/** Abschnitte der Übersicht: die ersten drei Phasen stehen in einer Zeile (Jo, 22. November 2026) */
export const OVERVIEW_SECTIONS: { no: string; title: string; phases: PhaseKey[] }[] = [
  { no: '1–3', title: 'Thema, Gruppen und Gliederung', phases: ['topic', 'groups', 'orientation'] },
  { no: '4', title: 'Recherche und Ausarbeitung', phases: ['research', 'drafting'] },
  { no: '5', title: 'Präsentation und Publikation', phases: ['presentation'] },
];

export const TOPIC_MAP_PATH = '/projekt/mindmap/?id={id}&bereich=p';

export const OFFICE_VAR: Record<Office, string> = { word: 'var(--office-word)', slide: 'var(--office-slide)', cell: 'var(--office-cell)' };

/** Hauptoberfläche einer Phase (Link im Seitenmenü). */
export function phasePath(key: PhaseKey, s?: ProjectSettings): string | null {
  if (key === 'topic') return TOPIC_MAP_PATH;
  const all = TILES.filter((t) => t.phase === key && t.path);
  return (s ? all.find((t) => toolOn(s, t)) : undefined)?.path ?? all[0]?.path ?? null;
}

/** Wessen Konzept für „Start nach Konzept und Freigabe“ zählt: Gruppe, bei Einzelarbeit die Person; Lehrkraft undefined. */
export function conceptOf(project: Pick<ProjectView, 'role' | 'mode' | 'myGroupId'>, userId: number): number | null | undefined {
  if (project.role === 'teacher') return undefined;
  return project.mode === 'single' ? userId : project.myGroupId;
}

/**
 * Ampel (Jo, 12. Dezember 2026): grün = Lernende bearbeiten, gelb = Lernende sehen nur, rot = für Lernende unsichtbar.
 * Wie im Server (server/src/projects/settings.ts, toolLevel). Oberflächen mit Dokumentart sind rot, wenn die
 * Dokumentart aus ist. Seit 13. Dezember 2026 (Jo) folgt die Ampel dem Zeitplan: vor dem Zeitraum des Schritts rot,
 * danach oder bei „zu“ gelb; eine Umstellung der Lehrkraft gilt als Vorgriff oder Verlängerung, solange der Zeitplan
 * in demselben Zustand ist (toolOverride).
 */
export type ToolLevel = 'edit' | 'view' | 'hidden';
type LevelSettings = Pick<ProjectSettings, 'docTypes' | 'tools'> & Partial<Pick<ProjectSettings, 'phases' | 'toolOverride'>>;
const RANK: Record<ToolLevel, number> = { hidden: 0, view: 1, edit: 2 };

/**
 * Oberflächen, die erst da sind, wenn die Lehrkraft sie einschaltet (fehlt der Schlüssel, ist die Ampel rot), damit
 * neue Werkzeuge nicht plötzlich in laufenden Projekten erscheinen. Wie im Server (TOOLS_OFF_BY_DEFAULT).
 */
export const TOOLS_OFF_BY_DEFAULT = new Set(['geogebra', 'mmmusik']);

/** die von der Lehrkraft gesetzte Farbe ohne Zeitplan */
export function manualLevel(s: Pick<ProjectSettings, 'docTypes' | 'tools'>, tile: TileDef | string): ToolLevel {
  const t = typeof tile === 'string' ? TILES.find((x) => x.key === tile) : tile;
  const key = typeof tile === 'string' ? tile : tile.key;
  if (t?.docType && !s.docTypes?.[t.docType]) return 'hidden';
  const v = s.tools?.[key];
  if (v === undefined && TOOLS_OFF_BY_DEFAULT.has(key)) return 'hidden';
  return v === false ? 'hidden' : v === 'view' ? 'view' : 'edit';
}

/** Zustand des Zeitplans für eine Oberfläche: vor dem Zeitraum, danach (oder „zu“), sonst null. Wie im Server. */
export function calendarState(s: LevelSettings, tile: TileDef | string, now = Date.now()): 'upcoming' | 'closed' | null {
  const t = typeof tile === 'string' ? TILES.find((x) => x.key === tile) : tile;
  const key = typeof tile === 'string' ? tile : tile.key;
  let k = t?.phase ?? null;
  if (!k || !s.phases) return null;
  const st = (ph: PhaseSetting | undefined) => {
    if (!ph || ph.state === 'off' || ph.state === 'on') return null;
    if (ph.state === 'closed') return 'closed' as const;
    if (ph.state === 'scheduled' && ph.from && now < ph.from) return 'upcoming' as const;
    if ((ph.state === 'scheduled' || ph.state === 'release') && ph.to && now > ph.to) return 'closed' as const;
    return null;
  };
  // Mindmap und Cluster sind vor der Orientierung die Themen-Mindmap
  if ((key === 'map' || key === 'cluster') && st(s.phases.orientation) === 'upcoming' && s.phases.topic?.state !== 'off') k = 'topic';
  return st(s.phases[k]);
}

/** Farbe, die der Zeitplan allein vorgibt (strenger als die eigene Farbe zählt er nur, wenn er strenger ist) */
function byCalendar(s: LevelSettings, tile: TileDef | string, now: number): ToolLevel {
  const own = manualLevel(s, tile);
  const cal = calendarState(s, tile, now);
  if (!cal) return own;
  const c: ToolLevel = cal === 'upcoming' ? 'hidden' : 'view';
  return RANK[c] < RANK[own] ? c : own;
}

/** wirksame Ampel für Lernende */
export function toolLevel(s: LevelSettings, tile: TileDef | string, now = Date.now()): ToolLevel {
  const key = typeof tile === 'string' ? tile : tile.key;
  const cal = calendarState(s, tile, now);
  const ov = cal ? s.toolOverride?.[key] : undefined;
  if (ov && ov.when === cal) return ov.level;
  return byCalendar(s, tile, now);
}

/** Stellt die Lehrkraft gerade gegen den Zeitplan um (Vorgriff oder Verlängerung)? */
export function overridden(s: LevelSettings, tile: TileDef, now = Date.now()): boolean {
  const cal = calendarState(s, tile, now);
  const ov = cal ? s.toolOverride?.[tile.key] : undefined;
  return !!ov && ov.when === cal && ov.level !== byCalendar(s, tile, now);
}

/** Hat die Lehrkraft eine Oberfläche dieses noch nicht begonnenen Schritts vorgezogen (Ampel gelb oder grün)? */
export function phaseEarly(s: LevelSettings, key: PhaseKey, now = Date.now()): boolean {
  return TILES.some((t) => t.phase === key && calendarState(s, t, now) === 'upcoming' && toolLevel(s, t, now) !== 'hidden');
}

/** Ist die Oberfläche als Alternative ihres Schritts eingeschaltet (Jo, 22. November 2026)? Grün oder gelb. */
export function toolOn(s: LevelSettings, tile: TileDef): boolean {
  return toolLevel(s, tile) !== 'hidden';
}

/** Dürfen Lernende in mindestens einer der Oberflächen schreiben? Lehrkräfte immer. */
export function mayWrite(p: { role: string; settings: LevelSettings }, ...keys: string[]): boolean {
  return p.role === 'teacher' || keys.some((k) => toolLevel(p.settings, k) === 'edit');
}

/**
 * Teil der Einstellungen, der eine Oberfläche auf die gewählte Ampelfarbe setzt. Gibt der Zeitplan gerade eine Farbe vor
 * (vor oder nach dem Zeitraum), merkt sich die Umstellung nur diesen Zustand; sonst wird die eigene Farbe gesetzt.
 */
export function toolPatch(s: LevelSettings, tile: TileDef, level: ToolLevel, now = Date.now()): Partial<ProjectSettings> {
  const cal = calendarState(s, tile, now);
  const over = { ...(s.toolOverride ?? {}) };
  delete over[tile.key];
  if (cal) {
    if (level !== byCalendar(s, tile, now)) over[tile.key] = { level, when: cal };
    return { toolOverride: over };
  }
  const tools = { ...(s.tools ?? {}) };
  if (tile.docType) {
    // die Dokumentart bleibt der Schalter für rot; gelb/grün merkt sich tools
    if (level === 'edit') delete tools[tile.key];
    else if (level === 'view') tools[tile.key] = 'view';
    return { docTypes: { ...s.docTypes, [tile.docType]: level !== 'hidden' }, tools, toolOverride: over };
  }
  if (level === 'edit') {
    if (TOOLS_OFF_BY_DEFAULT.has(tile.key)) tools[tile.key] = true;
    else delete tools[tile.key];
  } else tools[tile.key] = level === 'view' ? 'view' : false;
  return { tools, toolOverride: over };
}

export const LEVEL_TEXT: Record<ToolLevel, string> = {
  edit: 'Grün: Lernende bearbeiten',
  view: 'Gelb: Lernende sehen nur',
  hidden: 'Rot: für Lernende unsichtbar',
};

/** Oberflächen eines Schritts, zwischen denen die Lehrkraft wählt (nur die gebauten und die mit Dokumentart). */
export function phaseTools(key: PhaseKey): TileDef[] {
  return TILES.filter((t) => t.phase === key && (t.path || t.docType));
}
