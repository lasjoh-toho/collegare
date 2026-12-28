/**
 * Übungen in geschlossenen Formaten (Wunsch Jo, 7. Dezember 2026): Auswahl (eine oder mehrere richtig), Paare
 * zuordnen, Gruppen zuordnen, Reihenfolge, Lückentext und Bild markieren. Aufgebaut wie die Formate der
 * Ausschreibung (PED-FORM-01/02), bedienbar mit Tippen, Maus und Tastatur; Ziehen ist nur eine zusätzliche Abkürzung
 * (WCAG 2.2, 2.5.7). Ohne React, damit Editor, Lernansicht und Tests dieselben Regeln nutzen.
 *
 * Gespeichert als Material der Art „uebung“, Inhalt JSON „cg-uebung/1“; Bilder und Töne als data:-Adressen,
 * damit eine Kopie in ein anderes Projekt alles mitnimmt.
 */

export const UEBUNG_FORMAT = 'cg-uebung/1';

/** Bild und Ton, die an einem Text hängen können */
export interface Media {
  img?: string;
  audio?: string;
}

export interface Item extends Media {
  id: string;
  text: string;
}

export type TaskType = 'choice' | 'pairs' | 'groups' | 'order' | 'timeline' | 'cloze' | 'hotspot';

export interface Spot {
  id: string;
  /** Rechteck in Prozent des Bildes */
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  /** Ton zur Stelle (bei „Begriffe aufs Bild ziehen“ ein Kärtchen mit Ton) */
  audio?: string;
}

/** Kärtchen auf dem Zeit- oder Zahlenstrahl mit seinem richtigen Wert */
/** Art des Strahls: Jahre, Zahlen oder genaue Daten (Wert = Tage seit 1.1.1970) */
export type LineKind = 'year' | 'number' | 'date';
/** Abstände auf dem Strahl: proportional, gleicher Abstand der Ereignisse oder logarithmisch (Jo, 27. Dezember 2026) */
export type LineScale = 'linear' | 'even' | 'log';
export interface LineDef {
  min: number;
  max: number;
  step: number;
  /** Spielraum ohne vorgegebene Stellen; bei logarithmischer Skala in Prozent des Abstands */
  tol: number;
  marks: boolean;
  unit?: string;
  kind?: LineKind;
  scale?: LineScale;
  /** Stärke der logarithmischen Skala, 0 (proportional) bis 1 (ganz logarithmisch) */
  logK?: number;
  /** Anfang und Ende von selbst: 5 % vor dem ersten und hinter dem letzten Ereignis */
  auto?: boolean;
  /** Werte zusätzlich senkrecht zeigen (Größenverhältnisse, „Powers of Ten“): Kärtchen stehen so hoch wie ihr Wert
   *  (lin, log) oder ihre Bilder wachsen mit dem Wert (imgLin, imgLog) */
  vertical?: 'lin' | 'log' | 'imgLin' | 'imgLog';
}

export interface LineItem extends Item {
  /** Wert, bei Zeiträumen der Anfang (dort rastet das Kärtchen ein) */
  value: number;
  /** Zeitraum: Ende (nur Anzeige, geprüft wird der Anfang) */
  until?: number;
}

export interface Task extends Media {
  id: string;
  type: TaskType;
  /** Aufgabenstellung */
  prompt: string;
  /** Auswahl: Antworten mit Haken für richtig */
  options?: (Item & { ok: boolean })[];
  /** Paare: links und rechts */
  pairs?: { id: string; a: Item; b: Item }[];
  /** Gruppen mit ihren Kärtchen */
  groups?: { id: string; title: string; items: Item[] }[];
  /** Reihenfolge: in der richtigen Folge gespeichert */
  items?: Item[];
  /** Lückentext mit [Lösung;andere Lösung|Ablenker|Ablenker] */
  text?: string;
  /** Lücken: eintippen, aus Liste wählen oder Wörter einsetzen */
  gapMode?: 'type' | 'pick' | 'bank';
  /** Groß- und Kleinschreibung beim Eintippen beachten */
  exact?: boolean;
  /** Bild markieren: Bild und gesuchte Stellen */
  image?: string;
  spots?: Spot[];
  /** Stellen antippen (find) oder Begriffe und Töne auf die Stellen ziehen (place) */
  spotMode?: 'find' | 'place';
  /** Begriffe aufs Bild (Jo, 28. Dezember 2026): ziehen (Standard); Marker mit Auswahl; Begriffe nacheinander, Antippen
   *  eines Markers (seq) oder einer Stelle im Bild ohne Marker (seqFree); eine Marke nach der anderen mit Auswahl (step) */
  spotView?: 'drag' | 'pins' | 'seq' | 'seqFree' | 'step';
  /** Marker: so viele Begriffe zur Auswahl (der richtige und andere); 0 = alle */
  pinChoices?: number;
  /** Auf dem Bild sichtbar: Marker (Standard), Zonen oder nichts (nur bei Begriff für Begriff: frei antippen) */
  spotShow?: 'pins' | 'zones' | 'none';
  /** Marker: Größe und Farbe */
  pinSize?: 's' | 'm' | 'l';
  pinColor?: string;
  /** Zeit- oder Zahlenstrahl: Bereich, Teilung, Kärtchen, Toleranz */
  line?: LineDef;
  lineItems?: LineItem[];
  /** Hintergrund des Antwortbereichs (alle Formate, Jo 27. Dezember 2026): Bild deckend eingepasst, Farbe dahinter */
  bg?: { img?: string; color?: string };
  /** Reihenfolge: als Liste (Streifen, Standard) oder als Polaroids nebeneinander (Jo, 28. Dezember 2026) */
  orderView?: 'list' | 'polaroid';
  /** Antworten, Paare, Kärtchen gemischt zeigen (Standard: ja) */
  shuffle?: boolean;
  /** Rückmeldung nach dem Prüfen */
  ok?: string;
  bad?: string;
}

export interface UebungDoc {
  format: typeof UEBUNG_FORMAT;
  intro: string;
  tasks: Task[];
  /** einzeln nacheinander, alle untereinander (Standard seit 26. Dezember 2026, je Aufgabe ein Startknopf) oder als Stapel zum Wiederholen */
  layout?: 'single' | 'list' | 'stack';
  /** Lernende dürfen sich die Lösung zeigen lassen (Standard: ja) */
  solution?: boolean;
  /** Reihenfolge der Aufgaben mischen */
  shuffleTasks?: boolean;
  /** Punkte (bester Versuch) als eigene Spalte an Moodle übertragen */
  moodle?: boolean;
  /**
   * Stapel: wann nicht auf Anhieb gelöste Karten wiederkommen (Wunsch Jo, 25. Dezember 2026): sofort danach, am Ende
   * des Stapels (Standard) oder erst nach einigen Stunden (für jede Person gespeichert)
   */
  repeat?: RepeatMode;
  /** Stunden bis zur Wiederholung bei repeat = 'later' (Standard 24) */
  repeatHours?: number;
  /** Lernende dürfen Aufgaben in ihre Lernkartei legen (Standard: ja) */
  collect?: boolean;
  /**
   * Lernende dürfen die Übung abspielen: Aufgabe, Pause, Lösung, nächste (Wunsch Jo, 26. Dezember 2026). Standard: ja,
   * aber nur, wenn „Lösung zeigen“ erlaubt ist, weil das Abspielen die Lösungen zeigt.
   */
  autoplay?: boolean;
  /** Großes Bild: durch alle Bilder der Übung blättern (Jo, 26. Dezember 2026). Standard: nein, nur das eine Bild */
  gallery?: boolean;
  /** Stempel für die Aufgabenkartei der Lehrkräfte: bekommt jede neue Aufgabe, bis er geändert wird */
  kartei?: KarteiMeta;
}

/**
 * Wunsch Jo, 26. Dezember 2026: beim Anlegen der Übung Schlagworte (worum es geht), Fach und Jahrgang oder
 * Lernjahr (z. B. „Spanisch“, „2. Lernjahr“; dieselben Felder wie an den Materialien) und ob die Aufgaben für alle Lehrkräfte frei sind (voreingestellt: nicht frei). Wie ein Stempel: jede
 * neue Aufgabe bekommt ihn, bis er geändert wird; schon gesammelte behalten ihren.
 */
export interface KarteiMeta {
  tags: string[];
  subject: string;
  grade: string;
  shared: boolean;
}
export function karteiMeta(d: Pick<UebungDoc, 'kartei'>): KarteiMeta {
  const k = d.kartei;
  const tags = Array.isArray(k?.tags) ? [...new Set(k.tags.filter((t): t is string => typeof t === 'string').map((t) => t.replace(/,/g, ' ').trim().slice(0, 40)).filter(Boolean))].slice(0, 20) : [];
  const str = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  return { tags, subject: str(k?.subject, 60), grade: str(k?.grade, 30), shared: k?.shared === true };
}

export type RepeatMode = 'now' | 'end' | 'later';
export const REPEAT_LABEL: Record<RepeatMode, string> = {
  now: 'Sofort danach wiederholen',
  end: 'Am Ende des Stapels wiederholen',
  later: 'Nach einigen Stunden wiederholen',
};
export const repeatHours = (d: UebungDoc) => Math.min(24 * 30, Math.max(1, Math.round(d.repeatHours ?? 24)));

/**
 * Lernkartei nach Leitner: fünf Fächer. Richtig wandert die Karte ein Fach weiter und kommt später wieder,
 * falsch zurück ins erste Fach. Nach dem fünften Fach gilt sie als gelernt (Fach 6).
 */
export const KARTEI_BOXES = 5;
export const KARTEI_DAYS = [0, 1, 2, 4, 8];
export function karteiNext(box: number, ok: boolean, now: number): { box: number; due: number } {
  const b = ok ? Math.min(KARTEI_BOXES + 1, box + 1) : 1;
  // Fach 1 kommt in derselben Runde wieder; die anderen nach ihren Tagen, zwei Stunden früher, damit „morgen“ auch
  // gilt, wenn man morgen etwas früher übt
  const days = b > KARTEI_BOXES ? 0 : KARTEI_DAYS[b - 1];
  return { box: b, due: days ? now + days * 86_400_000 - 2 * 3_600_000 : now };
}

export const TASK_LABEL: Record<TaskType, string> = {
  choice: 'Auswahl',
  pairs: 'Paare zuordnen',
  groups: 'Gruppen zuordnen',
  order: 'Reihenfolge',
  timeline: 'Zeit- und Zahlenstrahl',
  cloze: 'Lückentext',
  hotspot: 'Bild markieren',
};

export const TASK_HINT: Record<TaskType, string> = {
  choice: 'Eine oder mehrere Antworten sind richtig (Single und Multiple Choice, auch Richtig/Falsch).',
  pairs: 'Zu jedem Kärtchen links gehört genau eines rechts: Begriff und Erklärung, Bild und Wort, Ton und Name.',
  groups: 'Kärtchen in zwei oder mehr Gruppen sortieren.',
  order: 'Kärtchen in die richtige Reihenfolge bringen, z. B. Arbeitsschritte.',
  timeline: 'Kärtchen an die richtige Stelle eines Zeitstrahls oder Zahlenstrahls legen, z. B. Jahreszahlen oder Brüche.',
  cloze: 'Wörter in Lücken eintippen, aus einer Liste wählen oder aus einer Wortsammlung einsetzen.',
  hotspot: 'Stellen auf einem Bild finden oder Begriffe und Töne auf die richtigen Stellen ziehen, z. B. Karte, Bauwerk, Zelle.',
};

let counter = 0;
export const uid = () => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const item = (text = ''): Item => ({ id: uid(), text });

export function blankTask(type: TaskType): Task {
  const base = { id: uid(), type, prompt: '' };
  switch (type) {
    case 'choice':
      return { ...base, options: [{ ...item(), ok: true }, { ...item(), ok: false }, { ...item(), ok: false }] };
    case 'pairs':
      return { ...base, pairs: [0, 1, 2].map(() => ({ id: uid(), a: item(), b: item() })) };
    case 'groups':
      return { ...base, groups: [0, 1].map(() => ({ id: uid(), title: '', items: [item(), item()] })) };
    case 'order':
      return { ...base, items: [item(), item(), item()] };
    case 'timeline':
      return { ...base, line: { min: 1900, max: 2000, step: 10, tol: 0, marks: true, kind: 'year', auto: true }, lineItems: [0, 1, 2].map(() => ({ ...item(), value: NaN })) };
    case 'cloze':
      return { ...base, text: '', gapMode: 'type' };
    case 'hotspot':
      return { ...base, spots: [], spotMode: 'find' };
  }
}

/** Neue Übung ohne vorgegebene Aufgabe (Jo, 26. Dezember 2026: keine Musterfrage); das erste Format wählt die Lehrkraft. */
export function blankUebung(): UebungDoc {
  return { format: UEBUNG_FORMAT, intro: '', tasks: [], layout: 'list', solution: true };
}

export function parseUebung(body: string): UebungDoc {
  try {
    const d = JSON.parse(body) as Partial<UebungDoc>;
    if (d && d.format === UEBUNG_FORMAT && Array.isArray(d.tasks)) return { intro: '', ...d } as UebungDoc;
  } catch {}
  return blankUebung();
}

// ---------------------------------------------------------------------------------------------------------------
// Lückentext

export interface Gap {
  /** Stelle im Text */
  start: number;
  end: number;
  /** richtige Antworten (die erste wird als Lösung gezeigt) */
  answers: string[];
  /** falsche Antworten für Liste und Wortsammlung */
  wrong: string[];
}

export type ClozePart = { text: string } | { gap: number };

/** [Lösung;andere Lösung|Ablenker|Ablenker] → Teile und Lücken. Ein \[ bleibt eine Klammer. */
export function parseCloze(text: string): { parts: ClozePart[]; gaps: Gap[] } {
  const parts: ClozePart[] = [];
  const gaps: Gap[] = [];
  const re = /(?<!\\)\[([^\]\n]+)\]/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index).replace(/\\\[/g, '[') });
    const [right, ...wrong] = m[1].split('|');
    const answers = right
      .split(';')
      .map((x) => x.trim())
      .filter(Boolean);
    if (!answers.length) {
      parts.push({ text: m[0] });
    } else {
      gaps.push({ start: m.index, end: m.index + m[0].length, answers, wrong: wrong.map((x) => x.trim()).filter(Boolean) });
      parts.push({ gap: gaps.length - 1 });
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last).replace(/\\\[/g, '[') });
  return { parts, gaps };
}

/** Lücke im Text neu schreiben */
export function gapSource(g: Pick<Gap, 'answers' | 'wrong'>): string {
  const clean = (s: string) => s.replace(/[[\]|;\n]/g, ' ').trim();
  const a = g.answers.map(clean).filter(Boolean);
  const w = g.wrong.map(clean).filter(Boolean);
  return `[${a.join(';')}${w.length ? '|' + w.join('|') : ''}]`;
}

const norm = (s: string, exact: boolean) => {
  const t = s.trim().replace(/\s+/g, ' ');
  return exact ? t : t.toLocaleLowerCase('de');
};

export function gapRight(g: Gap, value: string, exact = false): boolean {
  return g.answers.some((a) => norm(a, exact) === norm(value, exact));
}

/** Wortsammlung: jede Lösung einmal und alle Ablenker; feste Kennungen, damit gleiche Wörter unterscheidbar sind */
export function clozeBank(text: string): { id: string; text: string }[] {
  const { gaps } = parseCloze(text);
  return [...gaps.map((g) => g.answers[0]), ...gaps.flatMap((g) => g.wrong)].map((w, i) => ({ id: `w${i}`, text: w }));
}

/** In der Wortsammlung steht in der Antwort die Kennung des Kärtchens („\u0000w3“); für die Prüfung zählt das Wort */
export const BANK = '\u0000';
export function clozeValue(text: string, value: string): string {
  if (!value.startsWith(BANK)) return value;
  return clozeBank(text).find((w) => w.id === value.slice(1))?.text ?? '';
}

// ---------------------------------------------------------------------------------------------------------------
// Mischen und Prüfen

/** Zufallszahlen aus einem Startwert, damit die Reihenfolge beim Neuzeichnen gleich bleibt */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** gemischte Kopie; nie zufällig schon die richtige Folge, wenn es mehr als ein Element gibt */
/** Auswahl an einem Marker: der richtige Begriff und bis zu n−1 andere (n = 0: alle), feste Folge je Marker */
export function pinOptions(spots: Spot[], zone: Spot, n: number, seed: number): Spot[] {
  const key = (s: Spot) => `${s.label.trim().toLocaleLowerCase('de')}|${s.audio ?? ''}`;
  const seen = new Set<string>();
  const uniq = spots.filter((s) => (seen.has(key(s)) ? false : (seen.add(key(s)), true)));
  if (!n || n >= uniq.length) return shuffled(uniq, seed, false);
  const right = uniq.find((s) => key(s) === key(zone)) ?? zone;
  const h = [...zone.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, seed >>> 0);
  const others = shuffled(uniq.filter((s) => s !== right), h, false).slice(0, n - 1);
  return shuffled([right, ...others], h + 7, false);
}

export function shuffled<T>(list: T[], seed: number, avoidSame = true): T[] {
  const r = rng(seed);
  const out = [...list];
  for (let tries = 0; tries < 6; tries++) {
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    if (!avoidSame || out.length < 2 || out.some((x, i) => x !== list[i])) break;
  }
  return out;
}

/** Antworten der Lernenden je Aufgabenart */
export type Answer =
  | { type: 'choice'; picked: string[] }
  | { type: 'pairs'; to: Record<string, string> }
  | { type: 'groups'; to: Record<string, string> }
  | { type: 'order'; order: string[] }
  | { type: 'timeline'; at: Record<string, number>; prec?: Record<string, DatePrec> }
  | { type: 'cloze'; values: string[] }
  | { type: 'hotspot'; hits: Record<string, { x: number; y: number }> }
  | { type: 'place'; to: Record<string, string> };

export interface Verdict {
  /** alles richtig */
  ok: boolean;
  /** richtig von möglich, für die Anzeige */
  score: number;
  max: number;
  /** je Element: richtig (true), falsch (false), nicht beantwortet (fehlt) */
  marks: Record<string, boolean>;
}

export const isChoiceMulti = (t: Task) => (t.options ?? []).filter((o) => o.ok).length !== 1;

/** Elemente mit Inhalt (leere Zeilen aus dem Editor zählen nicht) */
export const filled = (x: Media & { text: string }) => !!(x.text.trim() || x.img || x.audio);

export function usable(t: Task): Task {
  switch (t.type) {
    case 'choice':
      return { ...t, options: (t.options ?? []).filter(filled) };
    case 'pairs':
      return { ...t, pairs: (t.pairs ?? []).filter((p) => filled(p.a) && filled(p.b)) };
    case 'groups':
      return { ...t, groups: (t.groups ?? []).filter((g) => g.title.trim() || g.items.some(filled)).map((g) => ({ ...g, items: g.items.filter(filled) })) };
    case 'order':
      return { ...t, items: (t.items ?? []).filter(filled) };
    case 'timeline': {
      const u = { ...t, lineItems: (t.lineItems ?? []).filter((x) => filled(x) && Number.isFinite(x.value)) };
      return u.line ? { ...u, line: resolvedLine(u.line, u.lineItems) } : u;
    }
    default:
      return t;
  }
}

/** Fehlt etwas, damit Lernende die Aufgabe lösen können? (für den Editor) */
export function problem(t: Task): string | null {
  const u = usable(t);
  switch (u.type) {
    case 'choice':
      if ((u.options ?? []).length < 2) return 'Mindestens zwei Antworten eintragen.';
      if (!(u.options ?? []).some((o) => o.ok)) return 'Mindestens eine Antwort als richtig markieren.';
      return null;
    case 'pairs':
      return (u.pairs ?? []).length < 2 ? 'Mindestens zwei vollständige Paare eintragen.' : null;
    case 'groups':
      if ((u.groups ?? []).length < 2) return 'Mindestens zwei Gruppen anlegen.';
      if ((u.groups ?? []).some((g) => !g.items.length)) return 'Jede Gruppe braucht mindestens ein Kärtchen.';
      return null;
    case 'order':
      return (u.items ?? []).length < 2 ? 'Mindestens zwei Kärtchen eintragen.' : null;
    case 'timeline': {
      const l = u.line;
      if (!l || !(l.max > l.min)) return 'Anfang und Ende des Strahls eintragen (Ende größer als Anfang).';
      if ((u.lineItems ?? []).length < 2) return 'Mindestens zwei Kärtchen mit Wert eintragen.';
      if ((u.lineItems ?? []).some((x) => x.value < l.min || x.value > l.max)) return 'Ein Wert liegt außerhalb des Strahls.';
      return null;
    }
    case 'cloze':
      return parseCloze(u.text ?? '').gaps.length ? null : 'Mindestens eine Lücke setzen: Wort markieren und „Lücke“ wählen.';
    case 'hotspot':
      if (!u.image) return 'Ein Bild einfügen.';
      if (!(u.spots ?? []).length) return 'Auf dem Bild mindestens eine Stelle aufziehen.';
      if (u.spotMode === 'place' && (u.spots ?? []).some((x) => !x.label.trim() && !x.audio)) return 'Jede Stelle braucht einen Begriff oder einen Ton.';
      return null;
  }
}

export function check(t0: Task, a: Answer): Verdict {
  const t = usable(t0);
  const marks: Record<string, boolean> = {};
  let score = 0;
  let max = 0;
  const mark = (id: string, ok: boolean) => {
    marks[id] = ok;
    max++;
    if (ok) score++;
  };
  if (t.type === 'choice' && a.type === 'choice') {
    for (const o of t.options ?? []) {
      const picked = a.picked.includes(o.id);
      if (picked || o.ok) mark(o.id, picked === !!o.ok);
    }
    const ok = (t.options ?? []).every((o) => a.picked.includes(o.id) === !!o.ok);
    return { ok, score: ok ? 1 : 0, max: 1, marks };
  }
  if (t.type === 'pairs' && a.type === 'pairs') {
    // a.to: Kärtchen rechts → Kärtchen links, an das es gelegt wurde
    for (const p of t.pairs ?? []) mark(p.b.id, a.to[p.b.id] === p.a.id);
  } else if (t.type === 'groups' && a.type === 'groups') {
    for (const g of t.groups ?? []) for (const it of g.items) mark(it.id, a.to[it.id] === g.id);
  } else if (t.type === 'order' && a.type === 'order') {
    (t.items ?? []).forEach((it, i) => mark(it.id, a.order[i] === it.id));
  } else if (t.type === 'timeline' && a.type === 'timeline') {
    const l = t.line ? resolvedLine(t.line, t.lineItems ?? []) : undefined;
    const tol = l?.tol ?? 0;
    const sc = l && l.scale === 'log' && !l.marks ? makeScale(l, (t.lineItems ?? []).map((x) => x.value)) : null;
    for (const it of t.lineItems ?? []) {
      const v = a.at[it.id];
      const p = t.line?.kind === 'date' ? a.prec?.[it.id] : undefined;
      // Daten tolerant: nur das Jahr oder Monat und Jahr eingegeben zählt, wenn es stimmt
      if (v !== undefined && p) {
        const x = ymdOf(v);
        const y = ymdOf(it.value);
        mark(it.id, x.y === y.y && (p === 'y' || x.m === y.m));
      } else if (sc && v !== undefined) mark(it.id, Math.abs(v - it.value) <= (tol / 100) * sc.dist(it.value) + 1e-9);
      else mark(it.id, v !== undefined && Math.abs(v - it.value) <= tol + 1e-9);
    }
  } else if (t.type === 'hotspot' && a.type === 'place') {
    // gleiche Begriffe sind austauschbar
    const spots = t.spots ?? [];
    const key = (s: Spot) => `${s.label.trim().toLocaleLowerCase('de')}|${s.audio ?? ''}`;
    for (const s of spots) {
      const z = spots.find((x) => x.id === a.to[s.id]);
      mark(s.id, !!z && key(z) === key(s));
    }
  } else if (t.type === 'cloze' && a.type === 'cloze') {
    parseCloze(t.text ?? '').gaps.forEach((g, i) => mark(String(i), gapRight(g, clozeValue(t.text ?? '', a.values[i] ?? ''), !!t.exact)));
  } else if (t.type === 'hotspot' && a.type === 'hotspot') {
    for (const s of t.spots ?? []) {
      const h = a.hits[s.id];
      mark(s.id, !!h && h.x >= s.x && h.x <= s.x + s.w && h.y >= s.y && h.y <= s.y + s.h);
    }
  }
  return { ok: max > 0 && score === max, score, max, marks };
}

/** Punkte einer Aufgabe: 1 für ganz richtig, sonst der richtige Anteil (zwei Nachkommastellen) */
export const taskPoints = (v: { ok: boolean; score: number; max: number }) => (v.ok ? 1 : v.max > 0 ? Math.round((v.score / v.max) * 100) / 100 : 0);

/** Passt eine (gespeicherte oder gesendete) Antwort zur Aufgabe? Prüft Art und Form, nicht den Inhalt. */
export function answerFits(t: Task, a: unknown): a is Answer {
  if (!a || typeof a !== 'object') return false;
  const x = a as Record<string, unknown>;
  const rec = (v: unknown, val: (y: unknown) => boolean) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length <= 500 && Object.values(v).every(val);
  const str = (y: unknown) => typeof y === 'string' && y.length <= 2000;
  const strs = (v: unknown) => Array.isArray(v) && v.length <= 500 && v.every(str);
  const num = (y: unknown) => typeof y === 'number' && Number.isFinite(y);
  const expected = t.type === 'hotspot' ? (t.spotMode === 'place' ? 'place' : 'hotspot') : t.type;
  if (x.type !== expected) return false;
  switch (x.type) {
    case 'choice':
      return strs(x.picked);
    case 'pairs':
    case 'groups':
    case 'place':
      return rec(x.to, str);
    case 'order':
      return strs(x.order);
    case 'timeline':
      return rec(x.at, num) && (x.prec === undefined || rec(x.prec, (p) => p === 'y' || p === 'm'));
    case 'cloze':
      return strs(x.values);
    case 'hotspot':
      return rec(x.hits, (h) => !!h && typeof h === 'object' && num((h as { x: unknown }).x) && num((h as { y: unknown }).y));
  }
  return false;
}

/** Musterlösung als Antwort (für „Lösung zeigen“) */
export function solution(t0: Task): Answer {
  const t = usable(t0);
  switch (t.type) {
    case 'choice':
      return { type: 'choice', picked: (t.options ?? []).filter((o) => o.ok).map((o) => o.id) };
    case 'pairs':
      return { type: 'pairs', to: Object.fromEntries((t.pairs ?? []).map((p) => [p.b.id, p.a.id])) };
    case 'groups':
      return { type: 'groups', to: Object.fromEntries((t.groups ?? []).flatMap((g) => g.items.map((it) => [it.id, g.id]))) };
    case 'order':
      return { type: 'order', order: (t.items ?? []).map((it) => it.id) };
    case 'timeline':
      return { type: 'timeline', at: Object.fromEntries((t.lineItems ?? []).map((x) => [x.id, x.value])) };
    case 'cloze': {
      const { gaps } = parseCloze(t.text ?? '');
      // in der Wortsammlung die passenden Kärtchen einsetzen
      return { type: 'cloze', values: gaps.map((g, i) => (t.gapMode === 'bank' ? `${BANK}w${i}` : g.answers[0])) };
    }
    case 'hotspot':
      if (t.spotMode === 'place') return { type: 'place', to: Object.fromEntries((t.spots ?? []).map((s) => [s.id, s.id])) };
      return { type: 'hotspot', hits: Object.fromEntries((t.spots ?? []).map((s) => [s.id, { x: s.x + s.w / 2, y: s.y + s.h / 2 }])) };
  }
}

export function emptyAnswer(t: Task, seed: number): Answer {
  switch (t.type) {
    case 'choice':
      return { type: 'choice', picked: [] };
    case 'pairs':
      return { type: 'pairs', to: {} };
    case 'groups':
      return { type: 'groups', to: {} };
    case 'order': {
      const ids = usable(t).items!.map((x) => x.id);
      return { type: 'order', order: t.shuffle === false ? ids : shuffled(ids, seed) };
    }
    case 'timeline':
      return { type: 'timeline', at: {} };
    case 'cloze':
      return { type: 'cloze', values: parseCloze(t.text ?? '').gaps.map(() => '') };
    case 'hotspot':
      return t.spotMode === 'place' ? { type: 'place', to: {} } : { type: 'hotspot', hits: {} };
  }
}

/** Nur die falschen Antworten zurücknehmen („Nochmal“): richtige bleiben stehen */
export function keepRight(t: Task, a: Answer, v: Verdict): Answer {
  const bad = (id: string) => v.marks[id] === false;
  switch (a.type) {
    case 'choice':
      return { ...a, picked: a.picked.filter((id) => !bad(id)) };
    case 'pairs':
    case 'groups':
    case 'place':
      return { ...a, to: Object.fromEntries(Object.entries(a.to).filter(([k]) => !bad(k))) };
    case 'timeline':
      return { ...a, at: Object.fromEntries(Object.entries(a.at).filter(([k]) => !bad(k))), prec: Object.fromEntries(Object.entries(a.prec ?? {}).filter(([k]) => !bad(k))) };
    case 'cloze':
      return { ...a, values: a.values.map((x, i) => (bad(String(i)) ? '' : x)) };
    case 'hotspot':
      return { ...a, hits: Object.fromEntries(Object.entries(a.hits).filter(([k]) => !bad(k))) };
    case 'order':
      return a;
  }
}

// Datum als Tageszahl (UTC, proleptisch gregorianisch); Jahr 0 = 1 v. Chr.
const DAY = 86_400_000;
export function dayOf(y: number, m: number, d: number): number {
  const dt = new Date(Date.UTC(2000, m - 1, d));
  dt.setUTCFullYear(y);
  return Math.round(dt.getTime() / DAY);
}
export function ymdOf(day: number): { y: number; m: number; d: number } {
  const dt = new Date(Math.round(day) * DAY);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}
const yearText = (y: number) => (y <= 0 ? `${1 - y} v. Chr.` : String(y));

/** Wert auf dem Strahl anzeigen: Jahre ohne Tausenderpunkt, Daten als 9.11.1989, sonst deutsch mit Komma */
export function fmtValue(v: number, kind: LineKind = 'number', unit = ''): string {
  if (!Number.isFinite(v)) return '';
  let t: string;
  if (kind === 'date') {
    const { y, m, d } = ymdOf(v);
    t = `${d}.${m}.${yearText(y)}`;
  } else if (kind !== 'year' && v !== 0 && (Math.abs(v) < 1e-3 || Math.abs(v) >= 1e9)) {
    // sehr kleine und sehr große Zahlen als Zehnerpotenz: 1,7·10⁻⁵
    const e = Math.floor(Math.log10(Math.abs(v)));
    const m = Math.round((v / 10 ** e) * 1000) / 1000;
    t = `${m === 1 ? '' : m.toLocaleString('de-DE') + '·'}${powLabel(e)}`;
  } else t = kind === 'year' ? (v < 0 ? `${-v} v. Chr.` : String(Math.round(v))) : v.toLocaleString('de-DE', { maximumFractionDigits: 4 });
  return unit && kind !== 'date' ? `${t} ${unit}` : t;
}

/** Zeitraum anzeigen: „1914–1918“ */
export const fmtRange = (a: number, b: number | undefined, kind: LineKind = 'number', unit = '') => (b !== undefined && Number.isFinite(b) && b !== a ? `${fmtValue(a, kind)}–${fmtValue(b, kind, unit)}` : fmtValue(a, kind, unit));

/** Eingabe „1.234,5“, „-50“, „50 v. Chr.“ oder bei Daten „9.11.1989“, „11.1989“, „1989“ lesen */
export function parseValue(s: string, kind: LineKind = 'number'): number {
  const t = s.trim();
  if (!t) return NaN;
  const bc = /v\.?\s*chr/i.test(t);
  if (kind === 'date') return parseDate(t)?.v ?? NaN;
  // Zehnerpotenzen: „1,7·10⁻⁵“, „1,7 x 10^-5“, „1,7e-5“
  const sup = t.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]/g, (c) => '0123456789-'['⁰¹²³⁴⁵⁶⁷⁸⁹⁻'.indexOf(c)]);
  const pw = sup.replace(/\s/g, '').match(/^(.*?)(?:[·*×x]10\^?|^10\^?)(-?\d+)$/i);
  if (pw && kind === 'number') {
    const m = pw[1] === '' ? 1 : parseValue(pw[1], kind);
    return Number.isFinite(m) ? Number(`${m}e${pw[2]}`) : NaN;
  }
  const n = Number(t.replace(/v\.?\s*chr\.?/i, '').replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return Number.isFinite(n) ? (bc ? -Math.abs(n) : n) : NaN;
}

/** Genauigkeit einer Datumsangabe: nur Jahr, Monat und Jahr (sonst Tag) */
export type DatePrec = 'y' | 'm';
const MONTHS = ['jan', 'feb', 'mär', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dez'];
const MONTH_NAMES = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

/**
 * Datum tolerant lesen: „9.11.1989“, „09.11.1989“, „9. November 1989“, „9. Nov. 1989“, „November 1989“, „11.1989“,
 * „1989“, „44 v. Chr.“. Liefert Tageszahl und Genauigkeit (nur Jahr oder Monat, wenn nicht mehr angegeben ist).
 */
export function parseDate(s: string): { v: number; prec?: DatePrec } | null {
  let t = s.trim().toLocaleLowerCase('de').replace(/maerz/g, 'märz');
  if (!t) return null;
  const bc = /v\.?\s*chr\.?/.test(t);
  t = t.replace(/v\.?\s*chr\.?/, '').replace(/n\.?\s*chr\.?/, '').trim();
  // Monatsnamen in Zahlen umwandeln: „9. november 1989“ → „9.11.1989“
  t = t.replace(/([a-zäöü]+)\.?/g, (w, name: string) => {
    const i = MONTHS.findIndex((m) => name.startsWith(m) || (m === 'mär' && name.startsWith('mar')));
    return i < 0 ? w : `.${i + 1}.`;
  });
  t = t.replace(/\s+/g, '').replace(/\.{2,}/g, '.').replace(/^\./, '');
  const m = /^(?:(\d{1,2})\.)?(?:(\d{1,2})\.)?(-?\d{1,5})$/.exec(t);
  if (!m) return null;
  let y = Number(m[3]);
  if (bc) y = 1 - Math.abs(y);
  const has2 = m[2] !== undefined;
  const d = has2 ? Number(m[1]) : 1;
  const mo = has2 ? Number(m[2]) : m[1] !== undefined ? Number(m[1]) : 1;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const v = dayOf(y, mo, d);
  // 31.2. gibt es nicht
  if (ymdOf(v).m !== mo) return null;
  return { v, prec: has2 ? undefined : m[1] !== undefined ? 'm' : 'y' };
}

/** Antwort anzeigen: bei Daten so genau, wie sie eingegeben wurde */
export function fmtAnswer(v: number, kind: LineKind = 'number', prec?: DatePrec, unit = ''): string {
  if (kind !== 'date' || !prec || !Number.isFinite(v)) return fmtValue(v, kind, unit);
  const { y, m } = ymdOf(v);
  return prec === 'y' ? yearText(y) : `${MONTH_NAMES[m - 1]} ${yearText(y)}`;
}

/** Striche bei Daten: je nach Spanne Tage, Wochen, Monate oder Jahre (mit Beschriftung) */
export function dateTicks(min: number, max: number): { v: number; label: string }[] {
  const span = max - min;
  if (!(span > 0)) return [];
  const out: { v: number; label: string }[] = [];
  const a = ymdOf(min);
  if (span <= 45) {
    const every = span <= 15 ? 1 : 7;
    for (let v = Math.ceil(min); v <= max; v += every) {
      const { m, d } = ymdOf(v);
      out.push({ v, label: `${d}.${m}.` });
    }
    return out;
  }
  if (span <= 3 * 366) {
    const every = span <= 400 ? 1 : 3;
    for (let k = 0; k < 60; k++) {
      const mo = a.m - 1 + k * every;
      const v = dayOf(a.y + Math.floor(mo / 12), (mo % 12) + 1, 1);
      if (v < min) continue;
      if (v > max) break;
      const { y, m } = ymdOf(v);
      out.push({ v, label: m === 1 || out.length === 0 ? `${m}.${yearText(y)}` : `${m}.` });
    }
    return out;
  }
  const years = span / 365.25;
  const every = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((e) => years / e <= 12) ?? 2000;
  for (let y = Math.ceil(a.y / every) * every; ; y += every) {
    const v = dayOf(y, 1, 1);
    if (v > max) break;
    if (v >= min) out.push({ v, label: yearText(y) });
  }
  return out;
}

/** Striche mit Beschriftung für jede Art (bei Jahren und Zahlen etwa jeder zwölfte beschriftet) */
export function tickMarks(l: { min: number; max: number; step: number; kind?: LineKind }): { v: number; label: string }[] {
  if (l.kind === 'date') return dateTicks(l.min, l.max);
  const list = ticks(l.min, l.max, l.step);
  const every = Math.ceil(list.length / 12);
  return list.map((v, i) => ({ v, label: i % every === 0 ? fmtValue(v, l.kind) : '' }));
}

/** Striche auf dem Strahl (höchstens etwa 60) */
export function ticks(min: number, max: number, step: number): number[] {
  if (!(max > min) || !(step > 0)) return [];
  let st = step;
  while ((max - min) / st > 60) st *= 2;
  const out: number[] = [];
  const first = Math.ceil(min / st - 1e-9) * st;
  for (let v = first; v <= max + 1e-9; v += st) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

/** runder Abstand für Striche: 1, 2 oder 5 mal eine Zehnerpotenz */
export function niceStep(x: number): number {
  if (!(x > 0)) return 1;
  const e = 10 ** Math.floor(Math.log10(x));
  const f = x / e;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * e;
}

const SUP: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
/** Zehnerpotenz lesbar: 1, 10, 100, 1000, dann 10⁴ … und 0,1 … 0,001, dann 10⁻⁴ */
export function powLabel(e: number): string {
  if (e >= 0 && e <= 3) return (10 ** e).toLocaleString('de-DE');
  if (e < 0 && e >= -3) return (10 ** e).toLocaleString('de-DE', { maximumFractionDigits: 3 });
  return '10' + String(e).replace(/./g, (c) => SUP[c] ?? c);
}

/** große Werte kurz: 1,5 Mrd., 66 Mio., bei Jahren mit „v. Chr.“ */
export function fmtCompact(v: number, kind: LineKind = 'number'): string {
  const a = Math.abs(v);
  if (kind === 'date' || a < 1e5) return fmtValue(v, kind);
  const t = a >= 1e9 ? `${(a / 1e9).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Mrd.` : a >= 1e6 ? `${(a / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Mio.` : `${(a / 1e3).toLocaleString('de-DE', { maximumFractionDigits: 0 })} Tsd.`;
  return kind === 'year' ? (v < 0 ? `${t} v. Chr.` : t) : v < 0 ? `−${t}` : t;
}

/** Werte der Kärtchen samt „bis“ */
const lineValues = (items: LineItem[]) => items.flatMap((x) => [x.value, x.until ?? NaN]).filter((v) => Number.isFinite(v));

/** logarithmisch nach oben (alle Werte positiv und weit gespreizt) oder als Abstand zum jüngsten Ereignis (sich beschleunigende Ereignisse) */
function logDir(min: number, values: number[]): 'up' | 'down' {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return min > 0 && lo > 0 && hi / lo >= 20 ? 'up' : 'down';
}
/** kleinster Abstand zwischen zwei verschiedenen Werten (Bezugspunkt der Skala „nach unten“) */
function minGap(values: number[], span: number): number {
  const v = [...new Set(values)].sort((a, b) => a - b);
  let g = Infinity;
  for (let i = 1; i < v.length; i++) g = Math.min(g, v[i] - v[i - 1]);
  return Number.isFinite(g) && g > 0 ? g / 2 : Math.max(span * 1e-3, 1e-9);
}

/** Anfang, Ende und Striche, wenn „Auto“ an ist und die Kärtchen Werte haben */
export function resolvedLine(l: LineDef, items: LineItem[]): LineDef {
  if (!l.auto) return l;
  const vs = lineValues(items);
  if (!vs.length) return l;
  const lo = Math.min(...vs);
  const hi = Math.max(...vs);
  let min: number;
  let max: number;
  if (l.scale === 'log' && logDir(lo, vs) === 'up') {
    const f = 10 ** (0.05 * Math.max(1, Math.log10(hi / lo)));
    min = lo / f;
    max = hi * f;
  } else if (l.scale === 'log') {
    // Jahre: gemessen an heute („vor … Jahren“), sonst am jüngsten Ereignis
    const yearish = l.kind === 'year' || l.kind === 'date';
    const g = yearish ? 1 : minGap(vs, hi - lo);
    max = yearish ? Math.max(hi, new Date().getFullYear()) : hi + g;
    const ref = max + g;
    min = ref - (ref - lo) * 10 ** (0.05 * Math.max(1, Math.log10((ref - lo) / g)));
  } else {
    const span = hi - lo || Math.max(1, Math.abs(hi) * 0.1);
    min = lo - span * 0.05;
    max = hi + span * 0.05;
  }
  if (l.scale === 'log') {
    // auf drei geltende Ziffern, damit die Felder lesbar bleiben
    const r3 = (x: number, up: boolean) => {
      if (x === 0) return 0;
      const e = 10 ** (Math.floor(Math.log10(Math.abs(x))) - 2);
      return (up ? Math.ceil(x / e) : Math.floor(x / e)) * e;
    };
    const yearish = l.kind === 'year' || l.kind === 'date';
    min = yearish ? Math.floor(r3(min, false)) : r3(min, false);
    max = yearish ? Math.ceil(max) : r3(max, true);
  } else if (l.kind === 'year' || l.kind === 'date') {
    min = Math.floor(min);
    max = Math.ceil(max);
    if (max <= min) max = min + 1;
  } else {
    const r = niceStep((max - min) / 1000);
    min = Math.floor(min / r) * r;
    max = Math.ceil(max / r) * r;
  }
  const step = l.kind === 'date' ? l.step : l.kind === 'year' ? Math.max(1, niceStep((max - min) / 10)) : niceStep((max - min) / 10);
  return { ...l, min, max, step };
}

/** Beschriftungen ausdünnen, damit sie sich bei der Breite w (Pixel) nicht überlappen */
export function fitLabels(list: { v: number; label: string }[], pos: (v: number) => number, w: number): { v: number; label: string }[] {
  let right = -Infinity;
  return list.map((t) => {
    if (!t.label) return t;
    const x = pos(t.v) * w;
    const half = (t.label.length * 6.2 + 10) / 2;
    if (x - half < right) return { ...t, label: '' };
    right = x + half;
    return t;
  });
}

export interface LineScaleFn {
  /** Stelle 0…1 eines Werts */
  pos: (v: number) => number;
  /** Wert an der Stelle 0…1 */
  inv: (p: number) => number;
  /** Striche mit Beschriftung (leer = ohne) */
  ticks: { v: number; label: string }[];
  /** Wert sinnvoll runden: auf Einheit oder auf zwei geltende Ziffern */
  snap: (v: number, unit: number) => number;
  /** Bezugsgröße für den Spielraum in Prozent */
  dist: (v: number) => number;
  log?: 'up' | 'down';
}

/** Abbildung Wert ↔ Stelle für die gewählte Skala (auch für die senkrechte Darstellung) */
export function makeScale(l: LineDef, values: number[], scale: LineScale = l.scale ?? 'linear', k = l.logK ?? 1): LineScaleFn {
  const { min, max } = l;
  const span = max - min || 1;
  const vals = values.filter((v) => Number.isFinite(v) && v >= min && v <= max);
  const lin = (v: number) => (v - min) / span;
  const clamp = (p: number) => Math.max(0, Math.min(1, p));
  const thin = (list: { v: number; label: string }[], pos: (v: number) => number) => {
    let last = -1;
    return list.map((t) => {
      if (!t.label) return t;
      const p = pos(t.v);
      if (last >= 0 && p - last < 0.06) return { ...t, label: '' };
      last = p;
      return t;
    });
  };
  const unitSnap = (v: number, unit: number) => Math.max(min, Math.min(max, unit > 0 ? Math.round((v - min) / unit) * unit + min : v));
  if (scale === 'even' && vals.length) {
    const d = [...new Set(vals)].sort((a, b) => a - b);
    const xs = [min, ...d.filter((v) => v > min && v < max), max];
    const n = xs.length - 1;
    const ps = xs.map((_, i) => i / n);
    // Ereignisse gleichmäßig verteilt, Anfang und Ende mit halbem Abstand
    if (d[0] > min) ps[0] = 0;
    const seg = (arr: number[], to: number[], v: number) => {
      if (v <= arr[0]) return to[0];
      for (let i = 1; i < arr.length; i++) if (v <= arr[i]) return to[i - 1] + ((v - arr[i - 1]) / (arr[i] - arr[i - 1] || 1)) * (to[i] - to[i - 1]);
      return to[to.length - 1];
    };
    const pos = (v: number) => seg(xs, ps, v);
    const every = Math.ceil(d.length / 14);
    return {
      pos,
      inv: (p) => seg(ps, xs, clamp(p)),
      ticks: thin(
        d.map((v, i) => ({ v, label: i % every === 0 ? fmtValue(v, l.kind) : '' })),
        pos,
      ),
      snap: unitSnap,
      dist: () => span,
    };
  }
  if (scale === 'log' && vals.length) {
    const dir = logDir(min, vals);
    const g = l.kind === 'year' || l.kind === 'date' ? 1 : minGap(vals, span);
    const ref = dir === 'up' ? 0 : max + g;
    // Stärke k: 1 ganz logarithmisch, 0 nahezu proportional (Verschiebung c vor dem Logarithmus)
    const kk = Math.max(0, Math.min(1, k));
    const pos =
      dir === 'up'
        ? (() => {
            const c = min * ((max / min) ** (1 - kk) - 1);
            const a0 = Math.log10(min + c);
            const a1 = Math.log10(max + c);
            return (v: number) => clamp((Math.log10(Math.max(v, min * 1e-6) + c) - a0) / (a1 - a0 || 1));
          })()
        : (() => {
            const d0 = ref - max;
            const d1 = ref - min;
            const c = d0 * ((d1 / d0) ** (1 - kk) - 1);
            const a0 = Math.log10(d0 + c);
            const a1 = Math.log10(d1 + c);
            return (v: number) => clamp(1 - (Math.log10(Math.max(ref - v, 1e-12) + c) - a0) / (a1 - a0 || 1));
          })();
    // Umkehrung durch Halbieren, auf logarithmischer Achse (sonst reicht die Genauigkeit bei 10⁻¹⁰ nicht)
    const toV = dir === 'up' ? (x: number) => 10 ** x : (x: number) => ref - 10 ** -x;
    const t0 = dir === 'up' ? Math.log10(min) : -Math.log10(ref - min);
    const t1 = dir === 'up' ? Math.log10(max) : -Math.log10(ref - max);
    const inv = (p: number) => {
      let a = t0;
      let b = t1;
      for (let i = 0; i < 60; i++) {
        const m = (a + b) / 2;
        if (pos(toV(m)) < p) a = m;
        else b = m;
      }
      return Math.max(min, Math.min(max, toV((a + b) / 2)));
    };
    /** v auf die Größenordnung e runden (Abstand zum Bezugspunkt bestimmt die Genauigkeit) */
    const near = (v: number, e: number) => Math.round(v / 10 ** e) * 10 ** e;
    const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
    const out: { v: number; label: string }[] = [];
    if (dir === 'up') {
      const e0 = Math.ceil(Math.log10(min) - 1e-9);
      const e1 = Math.floor(Math.log10(max) + 1e-9);
      for (let e = e0 - 1; e <= e1; e++) {
        for (let m = 1; m < 10; m++) {
          const v = m * 10 ** e;
          if (v < min || v > max) continue;
          if (m === 1 || e1 - e0 <= 6) out.push({ v, label: m === 1 ? powLabel(e) + (l.unit ? ` ${l.unit}` : '') : '' });
        }
      }
    } else {
      const e0 = Math.ceil(Math.log10(ref - max) - 1e-9);
      const e1 = Math.floor(Math.log10(ref - min) + 1e-9);
      for (let e = e1; e >= e0; e--) {
        const v = near(ref - 10 ** e, e - 1);
        if (v > min && v < max) out.push({ v, label: fmtCompact(v, l.kind) });
      }
      out.push({ v: max, label: fmtCompact(max, l.kind) });
    }
    return {
      pos,
      inv,
      ticks: thin(out, pos),
      snap: (v) => {
        const d = dir === 'up' ? v : ref - v;
        const x = d > 0 ? r6(near(v, Math.floor(Math.log10(d)) - 2)) : v;
        const r = l.kind === 'year' || l.kind === 'date' ? Math.round(x) : x;
        return Math.max(min, Math.min(max, r));
      },
      dist: (v) => Math.abs(dir === 'up' ? v : ref - v),
      log: dir,
    };
  }
  return { pos: (v) => clamp(lin(v)), inv: (p) => min + clamp(p) * span, ticks: tickMarks(l), snap: unitSnap, dist: () => span };
}

/**
 * Aufgabenkartei der Lehrkräfte (Wunsch Jo, 26. Dezember 2026): jede Aufgabe einer Übung ist zugleich ein eigener
 * Baustein. Diese Helfer sind für Server (Sammeln, Suche) und Editor (Einsetzen) dieselben.
 */
/** Inhalt der Aufgabe ohne ihre Kennung: gleiche Bausteine erkennt man daran, auch wenn sie kopiert wurden */
export function taskSignature(t: Task): string {
  const { id: _id, ...rest } = t;
  return JSON.stringify(rest).replace(/"id":"[^"]*"/g, '"id":""');
}
/** Kopie mit neuen Kennungen (Aufgabe und alle Teile), damit Antworten in der neuen Übung nicht verwechselt werden */
/** Abspielen anbieten? Lehrkräfte immer, Lernende nur mit „Lösung zeigen“ und eingeschaltetem Abspielen */
export const autoplayAllowed = (doc: UebungDoc, teacher: boolean) => teacher || (doc.solution !== false && doc.autoplay !== false);
export function freshTask(t: Task): Task {
  return JSON.parse(JSON.stringify(t).replace(/"id":"[^"]+"/g, () => `"id":"${uid()}"`)) as Task;
}
/** sichtbarer Text einer Aufgabe zum Suchen (ohne Bilder und Töne), höchstens max Zeichen */
export function taskWords(t: Task, max = 2000): string {
  const out: string[] = [t.prompt];
  const it = (x?: { text: string }) => x && out.push(x.text);
  t.options?.forEach(it);
  t.pairs?.forEach((p) => (it(p.a), it(p.b)));
  t.groups?.forEach((g) => (out.push(g.title), g.items.forEach(it)));
  t.items?.forEach(it);
  t.lineItems?.forEach(it);
  t.spots?.forEach((s) => out.push(s.label));
  if (t.text) out.push(t.text.replace(/[[\]|;]/g, ' '));
  if (t.ok) out.push(t.ok);
  if (t.bad) out.push(t.bad);
  return out
    .join(' ')
    .replace(/data:[^\s"]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .trim()
    .slice(0, max);
}
/** Bild oder Ton in der Aufgabe (Liste der Kartei zeigt dann ein Zeichen) */
export const taskHasMedia = (t: Task) => /"(img|audio|image)":"data:/.test(JSON.stringify(t));
