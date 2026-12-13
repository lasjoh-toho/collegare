export interface Me {
  id: number;
  name: string;
  admin: boolean;
  teacher: boolean;
  projectId: number | null;
  impersonated: boolean;
}

export interface ProjectListItem {
  id: number;
  title: string;
  mode: 'group' | 'single';
  contextId: number;
  role: 'teacher' | 'student';
  createdAt: number;
  /** Kennzahlen für das Portal, nur bei eigenen Projekten als Lehrkraft */
  summary?: ProjectSummary | null;
}

export interface ProjectSummary {
  subject: string | null;
  phases: ProjectSettings['phases'];
  students: number;
  unassigned: number;
  groups: number;
  docs: number;
  done: number;
  /** Fertig-Meldungen seit dem letzten Besuch im Portal */
  newDone: number;
}

export interface Course {
  id: number;
  title: string;
  moodle: boolean;
}

export interface BoardGroup {
  id: number;
  title: string;
  position: number;
  color: string | null;
}

export interface BoardMember {
  userId: number;
  name: string;
  groupId: number | null;
  position: number;
  roleLabel: string | null;
}

export interface Board {
  projectId: number;
  mode: 'group' | 'single';
  groups: BoardGroup[];
  members: BoardMember[];
}

export type GroupFormation = 'teacher' | 'choice' | 'open';

export interface PhaseSetting {
  /** release: Start nach Konzept und Freigabe (je Gruppe, siehe conceptReleased) */
  state: 'on' | 'closed' | 'scheduled' | 'off' | 'release';
  from: number | null;
  /** ab hier kommentiert die Lehrkraft (zweiter Block im Zeitplan); to = Bearbeitung gesperrt, null = kein Ende */
  comment?: number | null;
  to: number | null;
}

/** Vorführtermin (Schritt Präsentation): who = Gruppe bzw. bei Einzelarbeit Person */
export interface Showing {
  id: string;
  at: number;
  min: number;
  who: number | null;
  label: string;
}

export interface MapCenter {
  shape?: MapShape;
  fs?: number | null;
  color?: string | null;
}

export interface StepGrade {
  on: boolean;
  who: 'group' | 'single';
  share: number;
}

export interface ProjectSettings {
  brief: string;
  subject: string | null;
  groupFormation: GroupFormation;
  groupMin: number;
  groupMax: number;
  choiceDeadline: number | null;
  studentsSetTopic: boolean;
  topicMapEdit: 'teacher' | 'all';
  mapHelp: boolean;
  mapHelpText: string;
  chatGroups: boolean;
  chatAll: boolean;
  roles: string[];
  freeRoles: boolean;
  phases: Record<string, PhaseSetting>;
  /** Benotung je Schritt: benotet, Gruppe oder einzeln, Anteil (Gewicht) */
  grading?: Record<string, StepGrade>;
  docTypes: Record<string, boolean>;
  importTypes: Record<string, boolean>;
  exportFormats: Record<string, boolean>;
  maxFileMb: number;
  formulaTransform: boolean;
  formulaCalc: boolean;
  finishLock: boolean;
  reopenBy: 'teacher' | 'group';
  pasteThreshold: number;
  pasteOutside: 'allow' | 'ask' | 'limit';
  /** jedes Einsetzen von außen protokollieren (Standard), sonst erst ab pasteThreshold */
  pasteLogAll: boolean;
  notesAudio: boolean;
  notesVideo: boolean;
  notesMediaMb: number;
  /** Medienformate der Notizen: Foto (Dokumentenscanner) und Bilder vom Gerät oder aus dem Netz */
  notesPhoto: boolean;
  notesImages: boolean;
  /** Texterkennung für aufgenommene Bilder in den Notizen */
  notesOcr: boolean;
  logbookRequired: boolean;
  /** Sprachrichtigkeit mit KI für Lernende (braucht Rahmen aiSpelling), mit Verbesserung oder nur Hinweis, Prüfungen je Tag */
  aiSpelling: boolean;
  aiSpellingFix: boolean;
  aiSpellingDaily: number;
  aiFeedback: boolean;
  aiDailyLimit: number;
  slidesImportStudents: boolean;
  /** Lernende dürfen Bilder aus dem Netz direkt auf Folien ziehen (sonst erst über Notizen und Quellen) */
  imagesDirect: boolean;
  /** welche Gliederungs-Linien Lernende sehen (Konzept 8h) */
  outlineLines?: 'both' | 'praes' | 'ausarb';
  folienDemo: number[];
  infos: Record<string, { text: string; start: boolean }>;
  /** Ampel je Oberfläche (Kachel-Schlüssel): true/fehlt grün = bearbeiten, 'view' gelb = nur sehen, false rot = unsichtbar */
  tools?: Record<string, boolean | 'view'>;
  /** Umstellung der Ampel gegen den Zeitplan, gilt solange der Schritt in diesem Zustand ist (Jo, 13. Dezember 2026) */
  toolOverride?: Record<string, { level: 'edit' | 'view' | 'hidden'; when: 'upcoming' | 'closed' }>;
  /** Gruppen bzw. Personen mit freigegebenem Konzept */
  conceptReleased?: number[];
  showings?: Showing[];
}

export interface ProjectView {
  id: number;
  title: string;
  mode: 'group' | 'single';
  settings: ProjectSettings;
  course: { id: number; title: string; moodle: boolean };
  role: 'teacher' | 'student';
  myGroupId: number | null;
  board: Board;
  /** Werkstatt der Lehrkraft: Werkzeuge ausprobieren und Materialien sammeln, ohne Lernende */
  werkstatt?: boolean;
  codesValidUntil?: Record<number, number>;
  /** Personen, deren Codes „solange das Projekt freigegeben ist“ gelten */
  codesFollowRelease?: number[];
}

export interface Frame {
  docTypes: Record<string, boolean>;
  importTypes: Record<string, boolean>;
  exportFormats: Record<string, boolean>;
  maxFileMb: number;
  ai: boolean;
  typingHints: 'off' | 'students' | 'students_teachers';
  openOffice: boolean;
  notesAudio: boolean;
  notesVideo: boolean;
  notesMediaMb: number;
  /** größte Datei je Medienformat (MB) und Datenmenge je Person und Projekt (MB, 0 = ohne Grenze) */
  mediaMb: { foto: number; bild: number; ton: number; video: number };
  quotaMb: number;
  /** Texterkennung (Bild aufnehmen) überhaupt erlauben */
  ocr: boolean;
  /** KI-Hilfe für Lehrkräfte beim Erstellen und Überarbeiten; Sprachrichtigkeit für Lernende freigeben dürfen */
  aiWrite: boolean;
  aiSpelling: boolean;
}

/** Mindmap (Phase Orientierung), wie vom Server verteilt (server/src/projects/maps.ts). */
export interface MapCard {
  id: string;
  kind: 'card' | 'cluster';
  title: string;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string | null;
  parent: string | null;
  owner: number | null;
  shape?: MapShape;
  route?: MapRoute;
  bend?: number;
  bx?: number | null;
  by?: number | null;
  start?: MapStart | null;
  /** Abzweigung am Zwischenstopp i eines Geschwister-Asts */
  fork?: MapFork | null;
  /** Ast-Ansicht: hängt an dieser Karte (gleicher Cluster), statt direkt am Cluster */
  under?: string | null;
  /** aktiv in die Gliederung übernommen */
  pick?: boolean;
  /** folgt dieser Notiz aus „Notizen und Quellen“ */
  noteId?: number | null;
  /** Karten-Ansicht: Text ausgeblendet */
  hideText?: boolean;
  /** Ast-Ansicht: freier Knoten ohne Ast zum Thema */
  free?: boolean;
  /** Karten-Ansicht: als Punkt an der Linie oben im Cluster angedockt */
  docked?: boolean;
  /** Ast-Ansicht: Schriftgröße als Faktor (1 = normal) */
  fs?: number | null;
  /** wer die Karte angelegt hat (setzt der Server) */
  author?: number;
  /** Themen-Mindmap: Knoten steht für diese Gruppe (setzt der Server) */
  group?: number;
  /** Zwischenstopps: x, y, optional Bézier-Griff hx, hy */
  via?: MapVia[];
  children: string[];
}
export type MapVia = [number, number] | [number, number, number, number];
export interface MapFork {
  from: string;
  i: number;
}
export interface MapStart {
  side: 't' | 'r' | 'b' | 'l';
  t: number;
}
export type MapRoute = 'metro' | 'ortho' | 'curve' | 'straight';
export type MapShape = 'none' | 'rect' | 'oval' | 'diamond' | 'para';
export interface MapLink {
  id: string;
  from: string;
  to: string;
}
export interface OutlineSection {
  id: string;
  title: string;
  cards: string[];
  owners: number[];
  /** Farbe des Asts bzw. Clusters, falls in die Gliederung übernommen */
  color?: string;
  subs?: { id: string; title: string; level: number }[];
}
export interface MindMap {
  v: 1;
  cards: Record<string, MapCard>;
  roots: string[];
  links: MapLink[];
  /** praes: Abschnitte der Präsentationslinie (sections folgt der führenden Linie) */
  outline: { sections: OutlineSection[]; praes?: OutlineSection[]; at: number; by: number } | null;
  /** Gliederung als zwei U-Bahn-Linien (Konzept 8h), siehe lib/lines.ts */
  lines?: import('./lines').Lines;
  /** Hintergrundbild hinter der Mindmap (Wunsch Jo, 7. Dezember 2026) */
  bg?: MapBg | null;
  /** Aussehen des zentralen Knotens */
  center?: MapCenter | null;
}
/** Lage des Hintergrundbilds in einer Ansicht: linke obere Ecke und Breite */
export interface MapBgPlace {
  x: number;
  y: number;
  w: number;
}
export interface MapBg {
  file: string;
  /** Breite / Höhe */
  ratio: number;
  opacity: number;
  aeste: MapBgPlace;
  karten: MapBgPlace;
}
export type MapOp =
  | { type: 'add'; card: Omit<MapCard, 'children'> }
  | { type: 'update'; id: string; patch: Partial<Pick<MapCard, 'title' | 'text' | 'color' | 'owner' | 'w' | 'h' | 'shape' | 'route' | 'bend' | 'bx' | 'by' | 'start' | 'fork' | 'under' | 'pick' | 'hideText' | 'free' | 'docked' | 'fs' | 'via'>> }
  | { type: 'move'; id: string; x: number; y: number; parent: string | null }
  | { type: 'remove'; ids: string[] }
  | { type: 'link'; id: string; from: string; to: string }
  | { type: 'unlink'; id: string }
  | { type: 'outline' }
  | { type: 'lines'; lines: import('./lines').Lines }
  | { type: 'bg'; bg: MapBg | null }
  | { type: 'group'; id: string; group: number | null }
  | { type: 'center'; center: MapCenter | null };

/** Hervorheben in der Mindmap: alles kräftig, oder Übernommenes bzw. noch Offenes ausgrauen */
export type MapDim = 'none' | 'open' | 'picked';

/** In der Gliederung ist nur, was aktiv übernommen wurde; ein Ast zählt auch, wenn eine seiner Karten übernommen ist (wie im Server). */
export function isPicked(m: MindMap, c: MapCard): boolean {
  return !!c.pick || (c.kind === 'cluster' && c.children.some((id) => m.cards[id]?.pick));
}

/** grau, weil gerade das andere hervorgehoben ist; lose Ideen ohne Ast zählen als offen */
export function isDimmed(m: MindMap, c: MapCard, dim: MapDim): boolean {
  if (dim === 'none') return false;
  const p = isPicked(m, c);
  return dim === 'open' ? !p : p;
}

/**
 * Schritte für „In die Gliederung“ (ein Rückgängig-Schritt): Karte übernehmen bringt ihren Ast mit, Ast herausnehmen
 * nimmt seine Karten mit heraus, „ganzer Ast“ übernimmt den Ast samt allen Karten.
 */
export function pickOps(m: MindMap, c: MapCard, whole = false): MapOp[] {
  const set = (id: string, pick: boolean): MapOp => ({ type: 'update', id, patch: { pick } });
  if (whole) return [c.id, ...c.children].filter((id) => !m.cards[id]?.pick).map((id) => set(id, true));
  const on = !isPicked(m, c);
  const ops = [set(c.id, on)];
  const p = c.parent ? m.cards[c.parent] : null;
  if (on && p && !p.pick) ops.push(set(p.id, true));
  if (!on) for (const id of c.children) if (m.cards[id]?.pick) ops.push(set(id, false));
  return ops;
}
