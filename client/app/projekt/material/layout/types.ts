import type { BrushParams } from '@/lib/brush';
import type { Frame, LayoutDoc, Story } from '@/lib/layout';
import type { FlowOut } from '@/lib/layoutFlow';

export type Tool = 'select' | 'text' | 'image' | 'rect' | 'ellipse' | 'triangle' | 'star' | 'line' | 'arrow' | 'pen' | 'pencil' | 'eraser' | 'preset' | 'cutRect' | 'lasso' | 'cutEllipse' | 'cutPath' | 'wand' | 'colorSel' | 'bucket' | 'clone';
export type Tab = 'file' | 'start' | 'insert' | 'draw' | 'frame' | 'arrange' | 'image' | 'pages' | 'grid' | 'view' | 'print' | 'textframe' | 'shape' | 'chart' | 'red';
export type ViewOpts = { nav: boolean; rulers: boolean; edges: boolean; preview: boolean; side: boolean; /** Seitenleiste Navigator und Ebenen */ panel: 'left' | 'right' | 'off' };
export type DrawStyle = { stroke?: string; sw: number; fill?: string; dash?: 'dash' | 'dot'; smooth: boolean; brush?: string; /** Einstellungen des gewählten Pinsels (Vorlage oder angepasst) */ bp?: BrushParams; /** Radierer: ganze Striche oder wie ein Pinsel */ erase?: 'object' | 'brush'; /** Breite des Radierers in mm */ eraseW?: number;
  /** Auswahl: Art, Verknüpfung, Wirkung, Toleranz 0–255 (Zauberstab, Farbbereich) */
  selMode?: import('@/lib/layoutSelect').SelMode;
  selOp?: import('@/lib/layoutSelect').SelOp;
  selScope?: import('@/lib/layoutSelect').SelScope;
  selTol?: number;
  /** Klonstempel: Durchmesser mm, Härte 0–1, Abstand zur Quelle bleibt von Strich zu Strich (ausgerichtet) */
  cloneW?: number;
  cloneHard?: number;
  cloneFree?: boolean;
};

/** Schnittstelle zwischen Editor und Menüband */
export type Ed = {
  doc: LayoutDoc;
  flow: FlowOut | null;
  sel: Frame[];
  cur: number;
  tool: Tool;
  setTool: (t: Tool) => void;
  /** Im Bild malen: Striche landen im Bild unter dem Strichanfang statt als eigener Rahmen */
  paintIn: boolean;
  setPaintIn: (on: boolean) => void;
  /** Punkte eines Pfads bearbeiten: Rahmen und gewählter Punkt */
  nodeEdit: { fid: string; sel: string[] } | null;
  editNodes: () => void;
  /** Form aus der Galerie (Pfeile, Blasen, Bänder …) */
  preset: string;
  setPreset: (id: string) => void;
  /** Fenster Vorlagen, Inhaltsverzeichnis auf neuer Seite, Verzeichnisse aktualisieren */
  openTemplates: () => void;
  /** Fenster „Dokument einrichten“ (Art, Format, Seiten, Druck) */
  openSetup: () => void;
  /** Raster als Seitenleiste von „Entwurf“ */
  openGrid: () => void;
  /** Typografie-Seitenleiste ein/aus */
  openType: () => void;
  typeOpen: boolean;
  /** Text der Ausarbeitung verbunden einsetzen */
  openAus: () => void;
  /** Textseite, Buch oder Kursabschnitt aus Moodle einsetzen */
  openMoodle: () => void;
  /** Anordnung der Elemente auf der aktuellen Seite aufheben */
  toggleFree: () => void;
  pageFree: boolean;
  /** Fenster „Gemeinsame Broschüre“ (Gruppen, Redaktion, Seiten) */
  openTeam: () => void;
  canTeam: boolean;
  /** Notiz setzen: nächster Klick auf eine Seite heftet eine Notiz an (auch auf fremden Seiten) */
  noteMode: boolean;
  toggleNote: (() => void) | null;
  /** Text, WordArt oder SVG-Bild der Auswahl in Formen umwandeln (null: nichts Passendes gewählt) */
  outline: (() => void) | null;
  /** SVG-Datei als Formen einsetzen / aktuelle Seite als SVG speichern */
  importSvg: () => void;
  exportSvg: (textAsShapes: boolean, onlySel?: boolean) => void;
  /** Gruppieren / Gruppe auflösen (Strg+G, Strg+Umschalt+G) */
  group: () => void;
  ungroup: () => void;
  canGroup: boolean;
  canUngroup: boolean;
  /** Reiter Redaktion (gemeinsame Broschüre, Wunsch Jo, 24. Dezember 2026); null: kein Reiter */
  red: RedInfo | null;
  /** Fenster „Schriften verwalten“ */
  openFonts: () => void;
  gridOpen: boolean;
  /** Fenster Infografik (Bausteine); ohne fid neuer Rahmen */
  openInfo: (fid?: string) => void;
  /** Seitenleiste Bildbearbeitung; mit true gleich Vektorisieren einschalten */
  fxOpen: boolean;
  openFx: (trace?: boolean) => void;
  /** Infografik einfügen (mit Beispieldaten) und Tabelle in der Seitenleiste zeigen */
  addChart: () => void;
  insertToc: () => void;
  refreshToc: () => void;
  nodeCmd: (c: 'corner' | 'curve' | 'delete' | 'done' | 'all') => void;
  /** Anzahl gewählter Punkte im Punktmodus */
  nodeCount: number;
  /** gewählte Formen für Pfad-Werkzeuge: wie viele, offen oder geschlossen, mit Löchern/Teilen, mit Kontur */
  pathInfo: { shapes: number; open: number; closed: number; parts: boolean; stroked: number };
  pathOp: (op: PathOp) => void;
  /** gewählte Punkte als neue Form auf eine Ebene: kopieren oder herauslösen */
  extractNodes: (copy: boolean, layer: string) => void;
  /** aktive Ebene (Vorgabe für „Auswahl als neue Form“) */
  nodeLayer: string;
  /** Umfluss: aus, Rahmen, Umriss der Form, Transparenz oder Helligkeit des Bildes */
  setWrap: (by: 'none' | 'frame' | 'shape' | 'alpha' | 'luma') => void;
  setWrapLuma: (t: number, light: boolean) => void;
  /** Umriss als eigene Kontur zum Nachziehen anlegen */
  wrapGuide: () => void;
  /** Auswahl einer Fläche (Rechteck, Lasso) liegt vor; anwenden */
  region: boolean;
  regionCmd: (c: 'cut' | 'copy' | 'delete' | 'crop' | 'clear' | 'invert') => void;
  hasCloneSrc: boolean;
  /** gewählter Punkt ist Ecke (true), Kurve (false) oder keiner gewählt (null) */
  nodeCorner: boolean | null;
  tab: Tab;
  setTab: (t: Tab) => void;
  view: ViewOpts;
  setView: (p: Partial<ViewOpts>) => void;
  zoom: number;
  setZoom: (z: number) => void;
  fit: (mode: 'page' | 'width') => void;
  drawStyle: DrawStyle;
  setDrawStyle: (p: Partial<DrawStyle>) => void;
  /** Dokument ändern (mit Rückgängig) */
  change: (f: (d: LayoutDoc) => LayoutDoc) => void;
  setFrames: (p: Partial<Frame> | ((f: Frame) => Partial<Frame>)) => void;
  /** Geschichte des gewählten Textrahmens (oder der bearbeiteten) */
  story: Story | null;
  setStory: (p: Partial<Story>) => void;
  editing: boolean;
  /** Befehl auf die Markierung im Textfeld */
  exec: (cmd: string, val?: string) => void;
  styleSel: (css: Partial<CSSStyleDeclaration>) => void;
  blockClass: (tag: string, cls?: string) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  copy: () => void;
  cut: () => void;
  paste: () => void;
  duplicate: () => void;
  remove: () => void;
  align: (how: 'l' | 'c' | 'r' | 't' | 'm' | 'b', rel: 'sel' | 'margin' | 'page') => void;
  distribute: (axis: 'h' | 'v') => void;
  order: (how: 'front' | 'fwd' | 'back' | 'bottom') => void;
  startLink: () => void;
  unlink: () => void;
  linkAllPages: () => void;
  addImage: (file?: Blob) => void;
  /** Fenster „Bild ersetzen“ für den gewählten Bildrahmen */
  replaceImage: () => void;
  insertShape: (k: 'rect' | 'ellipse' | 'triangle' | 'star' | 'folio') => void;
  addPage: (after: number, dup?: boolean) => void;
  /** Fenster „Aus Pinnwand übernehmen“ */
  openPinImport: () => void;
  /** Import: Folien aus Bento, Mindmap als Infografik */
  openSlides: () => void;
  openMindmap: () => void;
  /** Editoren der Pinnwand: WordArt, Formen, Formel */
  openPw: (kind: 'wordart' | 'shape' | 'formula') => void;
  delPage: (i: number) => void;
  movePage: (i: number, dir: -1 | 1) => void;
  toPage: (pi: number) => void;
  /** gewählte Rahmen auf eine Ebene (bg = hinter den Text, base = Textebene, fg = vor den Text) */
  toLayer: (layer: string) => void;
  goPage: (pi: number) => void;
  openCutout: () => void;
  pan: string | null;
  setPan: (fid: string | null) => void;
  print: () => void;
  exportJson: () => void;
  importJson: (f: File) => void;
  onError: (m: string) => void;
  saved: 'ok' | 'dirty' | 'saving';
};

export type NoteFilter = 'all' | 'open' | 'mine';
export type RedInfo = {
  role: 'redaktion' | 'group';
  teacher: boolean;
  /** Layout ist schon gemeinsam (Einteilung vorhanden) */
  team: boolean;
  sections: { id: string; title: string; color: string; first: number; last: number; done: boolean; over: boolean; mine: boolean }[];
  notesOpen: number;
  notesDone: number;
  noteFilter: NoteFilter;
  setNoteFilter: (f: NoteFilter) => void;
  gotoNote: (dir: 1 | -1) => void;
  setDone: (sec: string, done: boolean) => void;
  gotoPage: (pi: number) => void;
  locks: { pi: number; name: string }[];
};

export type PathOp = 'union' | 'subtract' | 'intersect' | 'exclude' | 'combine' | 'split' | 'join' | 'close' | 'cut' | 'stroke';
