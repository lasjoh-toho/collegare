/**
 * Projekt-Einstellungen (Konzept Abschnitt 4, „Projekt-Einstellungen“) und der Rahmen der Administration.
 *
 * Gespeichert als JSON in projects.settings. Unbekannte oder fehlende Felder werden beim Lesen mit den
 * Standardwerten aufgefüllt, damit neue Einstellungen ohne Migration dazukommen können.
 */
import { z } from 'zod';
import type { Db } from '../db/index.js';

/** brochure: gemeinsame Broschüre aller Gruppen (Wunsch Jo, 11. November 2026) */
export const DOC_TYPES = ['section', 'slides', 'handout', 'brochure', 'sheet', 'pdf', 'formula'] as const;
export type DocType = (typeof DOC_TYPES)[number];

/** Import-Gruppen und die zugehörigen Dateiendungen. */
export const IMPORT_TYPES = {
  text: ['docx', 'odt', 'rtf', 'txt', 'md'],
  slides: ['pptx', 'odp', 'ppt'],
  sheets: ['xlsx', 'ods', 'csv'],
  pdf: ['pdf'],
  images: ['jpg', 'jpeg', 'png', 'heic', 'webp'],
  bib: ['bib', 'ris'],
} as const;
export type ImportType = keyof typeof IMPORT_TYPES;
const IMPORT_KEYS = Object.keys(IMPORT_TYPES) as [ImportType, ...ImportType[]];

export const EXPORT_FORMATS = ['docx', 'pdf', 'pptx', 'bento', 'quarto'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const PHASES = ['topic', 'groups', 'orientation', 'research', 'drafting', 'presentation'] as const;
const PhaseSchema = z.object({
  /**
   * on: offen, closed: von der Lehrkraft geschlossen, scheduled: Zeitraum from–to, off: nicht vorgesehen,
   * release: „Start nach Konzept und Freigabe“ (Jo, 22. November 2026): öffnet für eine Gruppe, sobald die Lehrkraft ihr
   * Konzept freigegeben hat (conceptReleased); to gilt als Ende wie beim Zeitraum.
   */
  state: z.enum(['on', 'closed', 'scheduled', 'off', 'release']),
  from: z.number().int().nullable().default(null),
  /**
   * Zwei verbundene Blöcke je Schritt (Jo, 25. November 2026): ab comment kommentiert die Lehrkraft, ab to ist die
   * Bearbeitung gesperrt. to null = kein Ende. Der Bereich bleibt auch danach zum Lesen und Exportieren offen.
   */
  comment: z.number().int().nullable().default(null),
  to: z.number().int().nullable().default(null),
});

/**
 * Benotung je Schritt (Wunsch Jo, 7. Dezember 2026): ob der Schritt benotet wird, als Leistung der Gruppe oder jeder
 * Person einzeln, und sein Anteil an der Gesamtnote (Gewicht; die Korrektur rechnet mit den Anteilen der benoteten Schritte).
 */
const StepGradeSchema = z.object({ on: z.boolean(), who: z.enum(['group', 'single']), share: z.number().int().min(0).max(100) });
export type StepGrade = z.infer<typeof StepGradeSchema>;

/** Vorführtermin einer Gruppe (bei Einzelarbeit einer Person) im Schritt Präsentation (Jo, 25. November 2026) */
const ShowingSchema = z.object({
  id: z.string().min(1).max(40),
  at: z.number().int(),
  /** Dauer in Minuten */
  min: z.number().int().min(5).max(240),
  /** Gruppe bzw. Person; null = noch niemand zugeordnet */
  who: z.number().int().nullable(),
  label: z.string().max(80),
});

/** Höchstdauer für Zugangscodes „solange freigegeben“, wenn eine Phase ohne Ende offen ist; beim Speichern neu gesetzt. */
export const RELEASE_OPEN_DAYS = 180;

/**
 * Ende der Zugangscodes „solange das Projekt freigegeben ist“ (Wunsch Jo, 21. November 2026, wie in Autogra.fi):
 * das späteste Ende aller freigegebenen Phasen. Ist eine Phase „offen“ oder hat ihr Zeitraum kein Ende, gilt der
 * Code 180 Tage ab jetzt. Geschlossene und nicht vorgesehene Phasen zählen nicht; sind alle zu, ist das Ende jetzt.
 * Der Beginn zählt nicht: Lernende dürfen sich vorher anmelden, die Phasen zeigen dann „ab …“.
 */
export function releaseEnd(phases: Record<string, { state: string; to: number | null }>, now: number): number {
  const live = Object.values(phases).filter((p) => p.state === 'on' || p.state === 'scheduled' || p.state === 'release');
  if (!live.length) return now;
  if (live.some((p) => p.state === 'on' || p.to == null)) return now + RELEASE_OPEN_DAYS * 86_400_000;
  return Math.max(...live.map((p) => p.to!));
}

const flags = <T extends readonly string[]>(keys: T) =>
  z.object(Object.fromEntries(keys.map((k) => [k, z.boolean()])) as { [K in T[number]]: z.ZodBoolean });

export const SettingsSchema = z.object({
  /** Leitfrage bzw. Aufgabenstellung, für Lernende sichtbar */
  brief: z.string().max(5000),
  subject: z.string().max(60).nullable(),
  /** teacher: Lehrkraft teilt ein; choice: Lernende wählen eine Säule; open: Lernende dürfen auch Säulen anlegen */
  groupFormation: z.enum(['teacher', 'choice', 'open']),
  groupMin: z.number().int().min(1).max(30),
  groupMax: z.number().int().min(1).max(30),
  /** Bis wann Lernende selbst wählen dürfen (ms); danach entscheidet die Lehrkraft */
  choiceDeadline: z.number().int().nullable(),
  studentsSetTopic: z.boolean(),
  /** Gemeinsame Themen-Mindmap vor der Gruppenbildung: wer darf daran arbeiten (Wunsch Jo, 11. November 2026) */
  topicMapEdit: z.enum(['teacher', 'all']),
  /** Erklärblase in der Mindmap: an/aus und eigener Text der Lehrkraft (leer = Standardtext) */
  mapHelp: z.boolean(),
  mapHelpText: z.string().max(1000),
  /** Chat je Gruppe und Chat für alle im Projekt */
  chatGroups: z.boolean(),
  chatAll: z.boolean(),
  roles: z.array(z.string().min(1).max(60)).max(20),
  freeRoles: z.boolean(),
  phases: z.object(Object.fromEntries(PHASES.map((p) => [p, PhaseSchema])) as { [K in (typeof PHASES)[number]]: typeof PhaseSchema }),
  docTypes: flags(DOC_TYPES),
  importTypes: flags(IMPORT_KEYS),
  exportFormats: flags(EXPORT_FORMATS),
  maxFileMb: z.number().min(1).max(500),
  formulaTransform: z.boolean(),
  formulaCalc: z.boolean(),
  finishLock: z.boolean(),
  reopenBy: z.enum(['teacher', 'group']),
  pasteThreshold: z.number().int().min(20).max(100_000),
  /** Einsetzen von außen (Konzept 8d.3): erlauben, nach der Herkunft fragen, nur bis pasteThreshold Zeichen */
  pasteOutside: z.enum(['allow', 'ask', 'limit']),
  /** jedes Einsetzen von außen protokollieren, nicht erst ab pasteThreshold (Wunsch Jo, 20. November 2026: Standard an) */
  pasteLogAll: z.boolean(),
  /**
   * Ton und Video in den Notizen (aufnehmen und hochladen, Wunsch Jo, 20. November 2026): datenintensiv, daher von
   * Lehrkraft und Administration erlaubt und begrenzt. Video-Links bleiben immer möglich.
   */
  notesAudio: z.boolean(),
  notesVideo: z.boolean(),
  notesMediaMb: z.number().min(1).max(200),
  /**
   * Medienformate der Notizen (Wunsch Jo, 9. Dezember 2026): Die Lehrkraft legt fest, was zur Verfügung steht; ohne
   * Einstellung nur Fotos. Foto = mit dem Dokumentenscanner aufgenommen; Bild = Bilddatei vom Gerät oder aus dem Netz.
   */
  notesPhoto: z.boolean(),
  notesImages: z.boolean(),
  /** Texterkennung für aufgenommene Bilder in den Notizen (Wunsch Jo, 24. November 2026), braucht eine KI-Modellkarte */
  notesOcr: z.boolean(),
  logbookRequired: z.boolean(),
  /**
   * Sprachrichtigkeit mit KI für Lernende (Wunsch Jo, 10. Dezember 2026): nur mit Erlaubnis der Administration
   * (Rahmen aiSpelling) und einer Karte „Sprachrichtigkeit“. aiSpellingFix: Lernende sehen die Verbesserung, sonst nur
   * Fehlerart und Hinweis. aiSpellingDaily: Prüfungen je Person und Tag.
   */
  aiSpelling: z.boolean(),
  aiSpellingFix: z.boolean(),
  aiSpellingDaily: z.number().int().min(1).max(200),
  aiFeedback: z.boolean(),
  aiDailyLimit: z.number().int().min(0).max(100),
  /** Folien: Lernende dürfen PowerPoint, Bento-Dateien und JSON importieren (Wunsch Jo: standardmäßig aus) */
  slidesImportStudents: z.boolean(),
  /**
   * Bilder aus dem Netz (Wunsch Jo, 17. November 2026): Lernende dürfen Bilder fremder Seiten direkt auf Folien
   * ziehen oder einfügen. Aus: erst in „Notizen und Quellen“ ablegen (mit Urheber, Lizenz, Ursprungsseite), von dort
   * auf die Folie ziehen. Lehrkräfte dürfen immer.
   */
  imagesDirect: z.boolean(),
  /** Gliederung (Konzept 8h): welche Linien die Lernenden sehen, Präsentation, Ausarbeitung oder beide */
  outlineLines: z.enum(['both', 'praes', 'ausarb']),
  /**
   * Erklärungen hinter den i-Knöpfen der Seiten (Wunsch Jo, 14. November 2026): je Schlüssel eigener Text der
   * Lehrkraft (leer = Standardtext) und ob die Erklärung beim ersten Öffnen von selbst aufgeht.
   */
  /** Folien: Lehrkräfte (ids), deren Präsentation aus „Test / Demo“ die Lernenden lesend sehen */
  folienDemo: z.array(z.number().int()).max(50),
  infos: z.record(z.string().max(40), z.object({ text: z.string().max(2000), start: z.boolean() })),
  /**
   * Alternativen je Schritt (Jo, 22. November 2026): Oberflächen (Kachel-Schlüssel wie mindmap, cluster, pinnwand),
   * die die Lehrkraft für die Lernenden abgeschaltet hat. Fehlt ein Schlüssel, ist die Oberfläche da. Oberflächen mit
   * eigener Dokumentart (Folien, Handout …) schalten weiter über docTypes.
   * Ampel (Jo, 12. Dezember 2026): true/fehlt = grün (Lernende bearbeiten), 'view' = gelb (Lernende sehen nur),
   * false = rot (für Lernende unsichtbar).
   */
  tools: z.record(z.string().max(40), z.union([z.boolean(), z.literal('view')])),
  /**
   * Ampel folgt dem Zeitplan (Jo, 13. Dezember 2026): vor dem Zeitraum eines Schritts ist seine Oberfläche rot, danach
   * (oder „zu“) gelb. Stellt die Lehrkraft die Ampel trotzdem um, gilt die Farbe als Vorgriff oder Verlängerung, solange
   * der Zeitplan in demselben Zustand ist (when); springt er weiter, gilt wieder die Farbe aus tools und dem Zeitplan.
   */
  toolOverride: z.record(z.string().max(40), z.object({ level: z.enum(['edit', 'view', 'hidden']), when: z.enum(['upcoming', 'closed']) })),
  /** Gruppen (bei Einzelarbeit Personen), deren Konzept die Lehrkraft freigegeben hat: öffnet Schritte mit state release */
  conceptReleased: z.array(z.number().int()).max(500),
  /** Vorführtermine, im Fenster „Schritte für die Lernenden“ im gezoomten Zeitstrahl gesetzt */
  showings: z.array(ShowingSchema).max(200),
  grading: z.object(Object.fromEntries(PHASES.map((p) => [p, StepGradeSchema])) as { [K in (typeof PHASES)[number]]: typeof StepGradeSchema }),
});
export type ProjectSettings = z.infer<typeof SettingsSchema>;

const phase = (state: 'on' | 'off') => ({ state, from: null, comment: null, to: null });

export const DEFAULT_SETTINGS: ProjectSettings = {
  brief: '',
  subject: null,
  groupFormation: 'teacher',
  groupMin: 2,
  groupMax: 4,
  choiceDeadline: null,
  studentsSetTopic: true,
  topicMapEdit: 'all',
  mapHelp: true,
  mapHelpText: '',
  chatGroups: true,
  chatAll: true,
  roles: ['Zeitwächter:in', 'Quellenverantwortliche:r', 'Layout', 'Moderation'],
  freeRoles: true,
  phases: { topic: phase('on'), groups: phase('on'), orientation: phase('on'), research: phase('on'), drafting: phase('on'), presentation: phase('on') },
  docTypes: { section: true, slides: true, handout: true, brochure: false, sheet: false, pdf: true, formula: false },
  importTypes: { text: true, slides: true, sheets: false, pdf: true, images: true, bib: true },
  exportFormats: { docx: true, pdf: true, pptx: true, bento: true, quarto: false },
  maxFileMb: 25,
  formulaTransform: false,
  formulaCalc: false,
  finishLock: true,
  reopenBy: 'teacher',
  pasteThreshold: 200,
  pasteOutside: 'allow',
  pasteLogAll: true,
  notesAudio: false,
  notesVideo: false,
  notesMediaMb: 25,
  notesPhoto: true,
  notesImages: false,
  notesOcr: true,
  logbookRequired: true,
  aiSpelling: false,
  aiSpellingFix: false,
  aiSpellingDaily: 20,
  aiFeedback: false,
  aiDailyLimit: 5,
  slidesImportStudents: false,
  imagesDirect: false,
  outlineLines: 'both',
  folienDemo: [],
  infos: {},
  tools: {},
  toolOverride: {},
  conceptReleased: [],
  showings: [],
  grading: {
    topic: { on: false, who: 'single', share: 0 },
    groups: { on: false, who: 'single', share: 0 },
    orientation: { on: false, who: 'single', share: 0 },
    research: { on: true, who: 'group', share: 20 },
    drafting: { on: true, who: 'single', share: 50 },
    presentation: { on: true, who: 'group', share: 30 },
  },
};

/** Voreinstellungen der Leiste oben auf der Einstellungsseite: setzen nur die genannten Felder. */
export const PRESETS: Record<string, { title: string; patch: Partial<ProjectSettings> }> = {
  referat: {
    title: 'Gruppenreferat',
    patch: { groupFormation: 'choice', docTypes: { ...DEFAULT_SETTINGS.docTypes, slides: true, handout: true }, logbookRequired: true, aiFeedback: true, pasteOutside: 'allow' },
  },
  seminar: {
    title: 'Seminararbeit in Gruppen',
    patch: { groupFormation: 'teacher', docTypes: { ...DEFAULT_SETTINGS.docTypes, section: true, slides: true }, exportFormats: { ...DEFAULT_SETTINGS.exportFormats, quarto: true }, aiFeedback: true },
  },
  facharbeit: {
    title: 'Facharbeit (einzeln)',
    patch: { groupFormation: 'teacher', studentsSetTopic: true, docTypes: { ...DEFAULT_SETTINGS.docTypes, slides: false, handout: false }, exportFormats: { ...DEFAULT_SETTINGS.exportFormats, quarto: true }, aiFeedback: true },
  },
  pruefung: {
    title: 'Präsentationsprüfung',
    patch: { groupFormation: 'teacher', aiFeedback: false, pasteOutside: 'ask', pasteThreshold: 50, logbookRequired: true, reopenBy: 'teacher' },
  },
};

/** Rahmen der Administration: Was Lehrkräfte überhaupt einschalten dürfen. */
export const FrameSchema = z.object({
  docTypes: flags(DOC_TYPES),
  importTypes: flags(IMPORT_KEYS),
  exportFormats: flags(EXPORT_FORMATS),
  maxFileMb: z.number().min(1).max(500),
  ai: z.boolean(),
  /** Tippfluss-Hinweise (Entscheidung 10.5): aus, nur Lernende, Lernende und Lehrkraft */
  typingHints: z.enum(['off', 'students', 'students_teachers']),
  openOffice: z.boolean(),
  /** Ton und Video in den Notizen überhaupt erlauben, und bis zu welcher Größe */
  notesAudio: z.boolean(),
  notesVideo: z.boolean(),
  notesMediaMb: z.number().min(1).max(200),
  /**
   * Größte Datei je Medienformat in MB (Wunsch Jo, 9. Dezember 2026) und Datenmenge je Person und Projekt
   * (Summe ihrer Notiz-Dateien, 0 = ohne Grenze). Lehrkräfte zählen nicht mit.
   */
  mediaMb: z.object({ foto: z.number().min(1).max(200), bild: z.number().min(1).max(200), ton: z.number().min(1).max(200), video: z.number().min(1).max(200) }),
  quotaMb: z.number().int().min(0).max(100_000),
  /** Texterkennung (Bild aufnehmen in den Notizen) überhaupt erlauben */
  ocr: z.boolean(),
  /** KI-Hilfe für Lehrkräfte beim Erstellen und Überarbeiten von Inhalten (Wunsch Jo, 10. Dezember 2026) */
  aiWrite: z.boolean(),
  /** Lehrkräfte dürfen Lernenden die Prüfung der Sprachrichtigkeit mit KI freigeben */
  aiSpelling: z.boolean(),
});
export type Frame = z.infer<typeof FrameSchema>;

export const DEFAULT_FRAME: Frame = {
  docTypes: { section: true, slides: true, handout: true, brochure: true, sheet: true, pdf: true, formula: true },
  importTypes: { text: true, slides: true, sheets: true, pdf: true, images: true, bib: true },
  exportFormats: { docx: true, pdf: true, pptx: true, bento: true, quarto: true },
  maxFileMb: 50,
  ai: true,
  typingHints: 'off',
  openOffice: false,
  // Ton und Video nur nach ausdrücklicher Freigabe durch Administration und Lehrkraft (Wunsch Jo, 27. Dezember 2026)
  notesAudio: false,
  notesVideo: false,
  notesMediaMb: 100,
  mediaMb: { foto: 10, bild: 10, ton: 50, video: 100 },
  quotaMb: 200,
  ocr: true,
  aiWrite: false,
  aiSpelling: false,
};

/** Liest gespeichertes JSON robust ein: Standardwerte für Fehlendes, Ungültiges fällt auf den Standard zurück. */
export type ToolLevel = 'edit' | 'view' | 'hidden';

/** Kachel-Schlüssel mit eigener Dokumentart: Rot schaltet dort die Dokumentart ab (wie im Client, lib/phases.ts) */
export const TOOL_DOC_TYPES: Record<string, DocType> = { sections: 'section', sheet: 'sheet', slides: 'slides', brochure: 'brochure', handout: 'handout' };

/** Schritt, zu dem eine Oberfläche gehört (wie TILES im Client, lib/phases.ts); Material und Chat gehören zu keinem */
export const TOOL_PHASE: Record<string, (typeof PHASES)[number]> = {
  map: 'orientation',
  cluster: 'orientation',
  outline: 'orientation',
  groups: 'groups',
  notes: 'research',
  pastes: 'research',
  sheet: 'research',
  geogebra: 'research',
  mmmusik: 'research',
  sections: 'drafting',
  pinnwand: 'presentation',
  slides: 'presentation',
  brochure: 'presentation',
  handout: 'presentation',
};

type LevelSettings = Pick<ProjectSettings, 'tools' | 'docTypes'> & Partial<Pick<ProjectSettings, 'phases' | 'toolOverride'>>;

/**
 * Zustand des Zeitplans für eine Oberfläche: 'upcoming' vor dem Zeitraum, 'closed' danach oder bei „zu“, sonst null.
 * „Nach Freigabe“ hängt an der Gruppe und bleibt hier außen vor (nur das Ende zählt). Mindmap und Cluster folgen der
 * Themen-Mindmap, solange die Orientierung noch nicht begonnen hat.
 */
export function calendarState(s: LevelSettings, key: string, now = Date.now()): 'upcoming' | 'closed' | null {
  let k = TOOL_PHASE[key];
  if (!k || !s.phases) return null;
  const st = (ph: z.infer<typeof PhaseSchema> | undefined) => {
    if (!ph || ph.state === 'off' || ph.state === 'on') return null;
    if (ph.state === 'closed') return 'closed' as const;
    if (ph.state === 'scheduled' && ph.from && now < ph.from) return 'upcoming' as const;
    if ((ph.state === 'scheduled' || ph.state === 'release') && ph.to && now > ph.to) return 'closed' as const;
    return null;
  };
  if ((key === 'map' || key === 'cluster') && st(s.phases.orientation) === 'upcoming' && s.phases.topic?.state !== 'off') k = 'topic';
  return st(s.phases[k]);
}

const RANK: Record<ToolLevel, number> = { hidden: 0, view: 1, edit: 2 };

/**
 * Ampel einer Oberfläche für Lernende: grün bearbeiten, gelb nur sehen, rot unsichtbar (Jo, 12. Dezember 2026).
 * Seit 13. Dezember 2026 mit Zeitplan: vor dem Zeitraum rot, danach gelb (die strengere Farbe gilt), außer die
 * Lehrkraft hat für genau diesen Zustand umgestellt (toolOverride).
 */
export function toolLevel(s: LevelSettings, key: string, now = Date.now()): ToolLevel {
  const own = manualLevel(s, key);
  const cal = calendarState(s, key, now);
  if (!cal) return own;
  const ov = s.toolOverride?.[key];
  if (ov && ov.when === cal) return ov.level;
  const byCal: ToolLevel = cal === 'upcoming' ? 'hidden' : 'view';
  return RANK[byCal] < RANK[own] ? byCal : own;
}

/**
 * Oberflächen, die erst da sind, wenn die Lehrkraft sie einschaltet (fehlt der Schlüssel, ist die Ampel rot): neue
 * Werkzeuge erscheinen so nicht plötzlich in laufenden Projekten (wie im Client, lib/phases.ts)
 */
export const TOOLS_OFF_BY_DEFAULT = new Set(['geogebra', 'mmmusik']);

/** die von der Lehrkraft gesetzte Farbe ohne Zeitplan */
export function manualLevel(s: Pick<ProjectSettings, 'tools' | 'docTypes'>, key: string): ToolLevel {
  const dt = TOOL_DOC_TYPES[key];
  if (dt && !s.docTypes?.[dt]) return 'hidden';
  const v = s.tools?.[key];
  if (v === undefined && TOOLS_OFF_BY_DEFAULT.has(key)) return 'hidden';
  return v === false ? 'hidden' : v === 'view' ? 'view' : 'edit';
}

/** Dürfen Lernende in einer der Oberflächen schreiben? Lehrkräfte immer. */
export function studentMayWrite(role: string, s: LevelSettings | undefined | null, ...keys: string[]): boolean {
  if (role === 'teacher' || !s) return true;
  return keys.some((k) => toolLevel(s, k) === 'edit');
}

export function parseSettings(json: string | null | undefined): ProjectSettings & { revision: number } {
  let raw: Record<string, unknown> = {};
  try {
    raw = json ? (JSON.parse(json) as Record<string, unknown>) : {};
  } catch {
    raw = {};
  }
  // bis 0.6.1 hieß „nach der Herkunft fragen“ pasteExplain
  if (!('pasteOutside' in raw) && raw.pasteExplain === true) raw.pasteOutside = 'ask';
  // bis 0.7.0 hatte nur die Mindmap eine Erklärblase (mapHelp, mapHelpText)
  if (!('infos' in raw) && (raw.mapHelp === false || (typeof raw.mapHelpText === 'string' && raw.mapHelpText.trim()))) {
    raw.infos = { mindmap: { text: typeof raw.mapHelpText === 'string' ? raw.mapHelpText.slice(0, 2000) : '', start: raw.mapHelp !== false } };
  }
  // bis 0.7.52 gab es keine Wahl der Medienformate: Bilder waren immer erlaubt, also in alten Projekten weiter an
  if (Object.keys(raw).length && 'notesAudio' in raw && !('notesImages' in raw)) raw.notesImages = true;
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
    if (!(k in raw)) continue;
    const merged = def && typeof def === 'object' && !Array.isArray(def) ? { ...def, ...(raw[k] as object) } : raw[k];
    const ok = SettingsSchema.shape[k as keyof ProjectSettings].safeParse(merged);
    if (ok.success) out[k] = ok.data;
  }
  return { ...(out as ProjectSettings), revision: typeof raw.revision === 'number' ? raw.revision : 0 };
}

/** Was der Rahmen nicht zulässt, wird abgeschaltet (die Oberfläche zeigt es grau). */
export function clampToFrame(s: ProjectSettings, f: Frame): ProjectSettings {
  const and = <T extends Record<string, boolean>>(a: T, b: T): T => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v && b[k] !== false])) as T;
  return {
    ...s,
    docTypes: and(s.docTypes, f.docTypes),
    importTypes: and(s.importTypes, f.importTypes),
    exportFormats: and(s.exportFormats, f.exportFormats),
    maxFileMb: Math.min(s.maxFileMb, f.maxFileMb),
    aiFeedback: s.aiFeedback && f.ai,
    notesAudio: s.notesAudio && f.notesAudio,
    notesVideo: s.notesVideo && f.notesVideo,
    notesMediaMb: Math.min(s.notesMediaMb, Math.max(f.mediaMb.ton, f.mediaMb.video)),
    notesOcr: s.notesOcr && f.ocr,
    aiSpelling: s.aiSpelling && f.aiSpelling,
  };
}

/** Erlaubte Dateiendungen für Importe in einem Projekt. */
export function allowedExtensions(s: ProjectSettings): string[] {
  return (Object.keys(IMPORT_TYPES) as ImportType[]).filter((k) => s.importTypes[k]).flatMap((k) => [...IMPORT_TYPES[k]]);
}

const FRAME_KEY = 'instance_frame';

export class FrameStore {
  constructor(private db: Db) {}

  async get(): Promise<Frame> {
    const row = await this.db.selectFrom('kv').select('v').where('k', '=', FRAME_KEY).executeTakeFirst();
    if (!row) return DEFAULT_FRAME;
    const raw = JSON.parse(row.v) as Record<string, unknown>;
    // bis 0.7.52 eine Grenze für Ton und Video zusammen (notesMediaMb)
    if (raw && typeof raw === 'object' && !raw.mediaMb && typeof raw.notesMediaMb === 'number') {
      const mb = Math.max(1, Math.min(200, raw.notesMediaMb));
      raw.mediaMb = { ...DEFAULT_FRAME.mediaMb, ton: mb, video: mb };
    }
    // bis 0.7.83 waren Ton und Video im Rahmen von sich aus an: gilt nur noch, wenn die Administration seitdem gespeichert hat
    if (raw && typeof raw === 'object' && !('notesMediaSet' in raw)) {
      raw.notesAudio = false;
      raw.notesVideo = false;
    }
    const parsed = FrameSchema.partial().safeParse(raw);
    return parsed.success ? { ...DEFAULT_FRAME, ...parsed.data } : DEFAULT_FRAME;
  }

  async set(f: Frame): Promise<void> {
    const v = JSON.stringify({ ...f, notesMediaSet: true });
    const has = await this.db.selectFrom('kv').select('k').where('k', '=', FRAME_KEY).executeTakeFirst();
    if (has) await this.db.updateTable('kv').set({ v }).where('k', '=', FRAME_KEY).execute();
    else await this.db.insertInto('kv').values({ k: FRAME_KEY, v }).execute();
  }
}
