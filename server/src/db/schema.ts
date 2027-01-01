import type { Generated } from 'kysely';

/** Zeitstempel werden als Millisekunden (Zahl) gespeichert, damit SQLite und MariaDB gleich funktionieren. */
type Ms = number;

export interface ContextsTable {
  id: Generated<number>;
  /** werkstatt: eigener Kontext einer Lehrkraft für ihre Werkstatt (ohne Elternkontext, auch die Administration sieht ihn nicht) */
  kind: 'system' | 'school' | 'course' | 'werkstatt';
  parent_id: number | null;
  title: string;
  lti_platform_id: number | null;
  lti_context_id: string | null;
  nrps_url: string | null;
  created_at: Ms;
}

export interface UsersTable {
  id: Generated<number>;
  issuer: string;
  subject: string;
  name: string;
  email: string | null;
  created_at: Ms;
}

export interface MembershipsTable {
  user_id: number;
  context_id: number;
  role: 'admin' | 'teacher' | 'student';
  created_at: Ms;
}

export interface LocalAccountsTable {
  user_id: number;
  login: string;
  password_hash: string;
  failed_count: number;
  created_at: Ms;
}

export interface SessionsTable {
  token_hash: string;
  user_id: number;
  /** Sitzung gilt nur für ein Projekt (Zugang per QR/Code) oder überall (null). */
  project_id: number | null;
  impersonator_id: number | null;
  expires_at: Ms;
  created_at: Ms;
}

export interface AccessCodesTable {
  id: Generated<number>;
  project_id: number;
  user_id: number;
  secret_hash: string;
  code_hash: string;
  expires_at: Ms;
  revoked_at: Ms | null;
  redeem_count: number;
  /** 1: Ende folgt den Freigaben der Phasen, beim Speichern der Einstellungen neu gesetzt */
  follow_release: Generated<number>;
  created_by: number;
  created_at: Ms;
}

export interface LtiPlatformsTable {
  id: Generated<number>;
  issuer: string;
  client_id: string;
  deployment_id: string;
  auth_url: string;
  jwks_url: string;
  token_url: string | null;
  title: string;
  created_at: Ms;
}

export interface LtiStatesTable {
  state: string;
  nonce: string;
  platform_id: number;
  expires_at: Ms;
}

export interface LtiNoncesTable {
  nonce: string;
  expires_at: Ms;
}

export interface LtiLinksTable {
  id: Generated<number>;
  platform_id: number;
  resource_link_id: string;
  context_id: number;
  project_id: number | null;
  title: string | null;
  ags_lineitem_url: string | null;
  /** AGS: Sammeladresse der Notenspalten im Kurs (für eigene Spalten je Übung) */
  ags_lineitems_url: string | null;
  created_at: Ms;
}

/** Versuche in Übungen (Prüfen oder Lösung angesehen); Lehrkräfte probieren ohne Eintrag */
export interface UebungAttemptsTable {
  id: Generated<number>;
  project_id: number;
  material_id: number;
  user_id: number;
  task_id: string;
  kind: 'check' | 'solution';
  answer: string | null;
  score: number;
  max: number;
  ok: number;
  /** 1 = nach angesehener Lösung, zählt nicht für das beste Ergebnis */
  helped: number;
  created_at: Ms;
}

/** Notenspalte in Moodle je Übung */
export interface UebungMoodleTable {
  material_id: number;
  link_id: number;
  lineitem_url: string;
  max: number;
  label: string;
  updated_at: Ms;
}

/** zuletzt an Moodle übertragene Punkte (Hundertstel) oder Fehler */
export interface UebungSentTable {
  material_id: number;
  user_id: number;
  score100: number | null;
  error: string | null;
  sent_at: Ms;
}

/** Übung im Stapel „nach einigen Stunden wiederholen“: wann eine Aufgabe für eine Person wieder dran ist */
export interface UebungDueTable {
  material_id: number;
  user_id: number;
  task_id: string;
  due_at: Ms;
}

/**
 * Aufgabenkartei der Lehrkräfte: Aufgaben aus Übungen als einzelne Bausteine (Kopien). Herkunft = Übung und Aufgabe,
 * aus der der Baustein beim Speichern gesammelt wurde; hidden = aus der Kartei genommen (kommt nicht wieder).
 */
export interface UebungBausteineTable {
  id: Generated<number>;
  owner_id: number;
  type: string;
  /** Aufgabe als JSON (cg-uebung/1, eine Aufgabe) */
  task: string;
  /** SHA-256 des Inhalts ohne Kennungen: gleiche Bausteine nur einmal */
  signature: string;
  /** sichtbarer Text zum Suchen */
  words: string;
  /** Schlagworte, durch Komma getrennt */
  tags: Generated<string>;
  media: Generated<number>;
  project_id: number | null;
  material_id: number | null;
  task_id: string | null;
  source_title: Generated<string>;
  /** Fach und Jahrgang oder Lernjahr, wie an den Materialien (z. B. „Spanisch“, „2. Lernjahr“) */
  subject: Generated<string>;
  grade: Generated<string>;
  /** 1 = frei für alle Lehrkräfte dieses Servers (sehen, ausprobieren, als Kopie einsetzen), 0 = nur für mich */
  shared: Generated<number>;
  hidden: Generated<number>;
  /** wie oft in eine Übung eingesetzt */
  uses: Generated<number>;
  created_at: Ms;
  updated_at: Ms;
}

/** Lernkartei der Lernenden: gesammelte Aufgaben mit Fach (Leitner) und nächster Fälligkeit */
export interface UebungCardsTable {
  id: Generated<number>;
  user_id: number;
  project_id: number;
  material_id: number;
  task_id: string;
  /** Kopie der Aufgabe beim Sammeln (JSON), damit die Karte bleibt, auch wenn die Übung sich ändert */
  task: string;
  /** Titel der Übung beim Sammeln */
  title: string;
  /** 1 … 5, 6 = gelernt */
  box: number;
  due_at: Ms;
  added_at: Ms;
  updated_at: Ms;
}

export interface ProjectsTable {
  id: Generated<number>;
  context_id: number;
  title: string;
  mode: 'group' | 'single';
  /** werkstatt = Werkzeuge und Materialien einer Lehrkraft, erscheint in keiner Projektliste */
  kind: Generated<'project' | 'werkstatt'>;
  settings: string;
  created_by: number;
  created_at: Ms;
  archived_at: Ms | null;
}

export interface GroupsTable {
  id: Generated<number>;
  project_id: number;
  title: string;
  position: number;
  color: string | null;
  created_at: Ms;
}

export interface GroupMembersTable {
  project_id: number;
  user_id: number;
  /** null = noch ohne Gruppe (Säule „Noch ohne Gruppe“) */
  group_id: number | null;
  role_label: string | null;
  position: number;
  created_at: Ms;
}

export interface YdocsTable {
  name: string;
  state: Uint8Array;
  updated_at: Ms;
}

export interface MapsTable {
  project_id: number;
  /** g<Gruppen-ID> oder u<Personen-ID> (Einzelprojekt) */
  scope: string;
  data: string;
  version: number;
  updated_at: Ms;
}

export interface DocumentsTable {
  id: Generated<number>;
  project_id: number;
  scope: string;
  /** Cluster der Gliederung, aus dem der Abschnitt stammt */
  section_id: string;
  section_title: string;
  card_id: string | null;
  kind: 'word' | 'slide' | 'cell';
  title: string;
  owner_id: number | null;
  position: number;
  done_at: Ms | null;
  done_by: number | null;
  created_at: Ms;
  /** Text aus dem eigenen Schreibeditor (Markdown wie lib/tufte.ts im Client); null = noch nie geschrieben */
  body: string | null;
  /** zählt jedes Speichern; wer mit altem Stand speichert, bekommt 409 */
  rev: Generated<number>;
  text_at: Ms | null;
  text_by: number | null;
  /** Linie der Gliederung, aus der der Abschnitt stammt: ausarb (führende Linie) oder praes */
  line: Generated<string>;
}

/** Frühere Fassungen eines Abschnitts (Schnappschüsse beim Schreiben, vor dem Wiederherstellen) */
export interface DocRevisionsTable {
  id: Generated<number>;
  doc_id: number;
  rev: number;
  body: string;
  at: Ms;
  by: number | null;
  reason: string;
}

/** Notiz in einen Abschnitt der Ausarbeitung gezogen (Text ausgepackt); snippet = Anfang des eingesetzten Textes */
export interface NoteUsesTable {
  id: Generated<number>;
  doc_id: number;
  note_id: number;
  snippet: string;
  at: Ms;
  by: number | null;
}

/** Kommentar der Lehrkraft an einem Abschnitt der Ausarbeitung (Post-it) */
export interface DocCommentsTable {
  id: Generated<number>;
  doc_id: number;
  by: number;
  body: string;
  at: Ms;
  done_at: Ms | null;
}

/** Folien: Freigabe und Sperre je Präsentation (fehlt eine Zeile: nicht freigegeben, nicht gesperrt) */
export interface DeckAccessTable {
  doc_id: number;
  shared: number;
  locked_by: number | null;
  locked_at: Ms | null;
}

export interface BentoDecksTable {
  doc_id: number;
  data: string;
  version: number;
  updated_at: Ms;
  updated_by: number | null;
}

/** GeoGebra-Konstruktionen je Bereich (Gruppe, Person, Testbereich), Wunsch Jo vom 22. Dezember 2026 */
export interface MmmusikItemsTable {
  id: Generated<number>;
  project_id: number;
  /** song, drum (Schlagzeug-Pattern) oder bass (Basslinie) */
  kind: string;
  title: string;
  /** Eintrag im Format von mmmusik (JSON) */
  data: string;
  /** 1 = Startlied des Projekts */
  preset: number;
  created_by: number;
  created_at: Ms;
  updated_at: Ms;
}

export interface GeogebraItemsTable {
  id: Generated<number>;
  project_id: number;
  scope: string;
  title: string;
  app: string;
  /** Stand als .ggb-Datei in Base64 (leer = noch nie gespeichert) */
  data: string;
  /** Bild der Grafikansicht als PNG in Base64 (Übersicht, Folien, Korrektur) */
  png: string;
  version: number;
  created_by: number;
  created_at: Ms;
  updated_by: number | null;
  updated_at: Ms;
}

export interface DocChangesTable {
  doc_id: string;
  seq: number;
  user_id: string;
  time: Ms;
  /** eine Änderung des Editors, JSON-kodiert wie im Protokoll */
  data: string;
}

export interface AuditLogTable {
  id: Generated<number>;
  time: Ms;
  actor_id: number | null;
  action: string;
  context_id: number | null;
  project_id: number | null;
  data: string;
  prev_hash: string;
  hash: string;
}

/** Bewertung je Person und Projekt (Korrektur wie in Autogra.fi; Noten bleiben je Person, gestaltung.md 4). */
export interface GradingsTable {
  project_id: number;
  user_id: number;
  /** Notenpunkte 0–15, null = noch keine Note */
  points: number | null;
  /** Rückmeldung an die Person (HTML wie im Autogra.fi-Editor, „Ausblenden“ als Kommentar) */
  feedback: string;
  /** Notizen der Lehrkraft, nie für Lernende */
  notes: string;
  final_at: Ms | null;
  graded_by: number;
  updated_at: Ms;
  /** Notenpunkte je Schritt (JSON {steps: {phase: Punkte}, manual}), Wunsch Jo 7. Dezember 2026 */
  steps: string | null;
}

/** Bewertung der ganzen Gruppe: Text und Notenpunkte der Schritte, die als Gruppenleistung zählen */
export interface GroupGradingsTable {
  project_id: number;
  group_id: number;
  /** JSON {phase: Punkte} */
  steps: string | null;
  feedback: string;
  graded_by: number;
  updated_at: Ms;
}

/** Einführendes Material: eigene Lernseite (page), Webseite (link), Video (video, Link oder Datei), Datei (file: PDF, Dokument, Bild). */
/** Bilder der Layouts als eigene Dateien (Jo, 27. Dezember 2026), je Projekt nach Inhalt (sha256) abgelegt */
export interface MaterialAssetsTable {
  id: Generated<number>;
  project_id: number;
  hash: string;
  mime: string;
  size: number;
  data: Buffer;
  created_at: number;
}

export interface MaterialsTable {
  id: Generated<number>;
  project_id: number;
  kind: 'link' | 'video' | 'file' | 'page' | 'blatt' | 'uebung' | 'layout' | 'roh' | 'entwurf';
  title: string;
  url: string | null;
  /** Lernseite: Markdown mit Randnotizen (^[…], ^^[…]); Arbeitsblatt: JSON im Format „ag-blatt/1“ */
  body: string | null;
  note: string;
  file_name: string | null;
  mime: string | null;
  size: number | null;
  data: Buffer | null;
  /** Audioeditor: Einzelspuren (Format „CGSP“, siehe client/lib/audio.ts), die Mischung liegt in data */
  tracks: Buffer | null;
  position: number;
  /** 1 = Lernende sehen es, 0 = nur Lehrkräfte (in Vorbereitung) */
  visible: Generated<number>;
  /** Schlagworte, durch Komma getrennt */
  tags: Generated<string>;
  /** Für wen: null = alle Lernenden des Projekts, sonst JSON {"groups":[…],"users":[…]} */
  audience: string | null;
  /** Herkunft: Material aus den „Materialien“ der Lehrkraft, aus dem dieses kopiert wurde */
  source_id: number | null;
  /** Fach und Jahrgang, frei eingegeben (z. B. „Geschichte“, „11“) */
  subject: Generated<string>;
  grade: Generated<string>;
  created_by: number;
  created_at: Ms;
}

/** Chat: scope 'p' = alle im Projekt, 'g<id>' = eine Gruppe */
export interface ChatMessagesTable {
  id: Generated<number>;
  project_id: number;
  scope: string;
  user_id: number;
  body: string;
  created_at: Ms;
  /** Bild der Nachricht (Bild aufnehmen), relativ zum Chat-Ordner */
  file_path: string | null;
}

/**
 * Pinnwand als Modul (Konzept 8d.5): die Tabellen von mod_pinnwand (photos, threads, thread_items, board_ink,
 * board_names, object_placements, prefs) als JSON-Zeilen je Bereich (Gruppe bzw. Person im Einzelmodus).
 */
export interface PinnwandRowsTable {
  id: Generated<number>;
  project_id: number;
  scope: string;
  tbl: string;
  data: string;
}

/** Dateien der Pinnwand (Moodle-Dateibereiche photo, photoorig, photomask, background, backgroundpdf, slidemedia) */
export interface PinnwandFilesTable {
  id: Generated<number>;
  project_id: number;
  scope: string;
  area: string;
  item_id: number;
  name: string;
  mime: string;
  /** nur noch für den Umzug älterer Installationen; neue Dateien liegen im Ordner (path), data ist dann leer */
  data: Buffer;
  /** relativ zu <DATA_DIR>/pinnwand, null = noch als Blob in data */
  path: string | null;
  size: number | null;
  created_at: Ms;
}

/** Notizen und Quellen (Recherche-Karten) je Gruppe bzw. Person im Einzelmodus */
export interface NotesTable {
  id: Generated<number>;
  project_id: number;
  scope: string;
  user_id: number;
  kind: string;
  title: string;
  body: string;
  /** Fundstelle einer Quelle (Autor, Titel, Seite …) */
  source: string;
  url: string | null;
  /** Urheber, Lizenz, Ursprungsseite (Bilder aus dem Netz) */
  credit: Generated<string>;
  license: Generated<string>;
  origin: string | null;
  /** angehängte Datei unter DATA_DIR/notizen (relativ), Typ und Größe */
  file_path: string | null;
  file_mime: string | null;
  file_size: number | null;
  /** private = nur Erstellerin (und Lehrkraft), group = eigene Gruppe, all = ganzes Projekt (Konzept 8e.2) */
  visibility: Generated<string>;
  /** Art „data“: {rows: string[][]}, erste Zeile = Kopfzeile */
  data_json: string | null;
  /** Text aus einem Scan erkannt: 'hand' = Handschrift, 'print' = Druckschrift */
  scan: string | null;
  created_at: Ms;
  updated_at: Ms;
}

/** Gemeldete Notizen (Konzept 8e.4): sichtbar nur noch für Lehrkraft, Erstellerin und Meldende */
export interface NoteReportsTable {
  id: Generated<number>;
  note_id: number;
  user_id: number;
  reason: string;
  created_at: Ms;
}

/** Einfüge-Protokoll (Konzept 6.1, 8d.3): Einsetzen von außen ab der Schwelle, mit Antwort auf „Woher?“ */
export interface PastesTable {
  id: Generated<number>;
  project_id: number;
  scope: string;
  user_id: number;
  /** wohin eingesetzt wurde, z. B. Karte „Inflation“ */
  place: string;
  chars: number;
  /** Anfang des Texts und Prüfsumme, nicht der ganze Text */
  sample: string;
  hash: string;
  /** quote, draft, ai, other; null = noch offen („später“) */
  answer: string | null;
  note: string;
  created_at: Ms;
  answered_at: Ms | null;
  /** ganzer Text (für die Spur im Text), seit 0018 */
  full_text: string | null;
  /** Ziel: card:<id> oder note:<id>; leer bei älteren Einträgen */
  target: Generated<string>;
  /** paste: eingefügt; print/hand: per Texterkennung aus Druckschrift bzw. Handschrift */
  origin: Generated<string>;
  /** Notiz mit dem Bild (Texterkennung) */
  note_id: number | null;
}

/** Eigene Linie (Konzept 8e.7): Stationen mit Notiz, Abschnitt der Gliederung und angehängten Karten, als JSON */
export interface NoteLinesTable {
  id: Generated<number>;
  project_id: number;
  scope: string;
  user_id: number;
  data: string;
  updated_at: Ms;
}

export interface KeyValueTable {
  k: string;
  v: string;
}

export interface Database {
  contexts: ContextsTable;
  users: UsersTable;
  memberships: MembershipsTable;
  local_accounts: LocalAccountsTable;
  sessions: SessionsTable;
  access_codes: AccessCodesTable;
  lti_platforms: LtiPlatformsTable;
  lti_states: LtiStatesTable;
  lti_nonces: LtiNoncesTable;
  lti_links: LtiLinksTable;
  uebung_attempts: UebungAttemptsTable;
  uebung_moodle: UebungMoodleTable;
  uebung_sent: UebungSentTable;
  uebung_due: UebungDueTable;
  uebung_cards: UebungCardsTable;
  uebung_bausteine: UebungBausteineTable;
  projects: ProjectsTable;
  groups: GroupsTable;
  group_members: GroupMembersTable;
  maps: MapsTable;
  documents: DocumentsTable;
  doc_changes: DocChangesTable;
  doc_revisions: DocRevisionsTable;
  note_uses: NoteUsesTable;
  doc_comments: DocCommentsTable;
  bento_decks: BentoDecksTable;
  geogebra_items: GeogebraItemsTable;
  mmmusik_items: MmmusikItemsTable;
  deck_access: DeckAccessTable;
  ydocs: YdocsTable;
  audit_log: AuditLogTable;
  gradings: GradingsTable;
  group_gradings: GroupGradingsTable;
  materials: MaterialsTable;
  material_assets: MaterialAssetsTable;
  chat_messages: ChatMessagesTable;
  notes: NotesTable;
  note_reports: NoteReportsTable;
  note_lines: NoteLinesTable;
  pinnwand_rows: PinnwandRowsTable;
  pinnwand_files: PinnwandFilesTable;
  pastes: PastesTable;
  kv: KeyValueTable;
}
