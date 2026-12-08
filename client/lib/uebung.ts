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
export interface LineItem extends Item {
  value: number;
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
  /** Zeit- oder Zahlenstrahl: Bereich, Teilung, Kärtchen, Toleranz */
  line?: { min: number; max: number; step: number; tol: number; marks: boolean; unit?: string; kind?: 'year' | 'number' };
  lineItems?: LineItem[];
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
  /** einzeln nacheinander (Standard) oder alle untereinander */
  layout?: 'single' | 'list';
  /** Lernende dürfen sich die Lösung zeigen lassen (Standard: ja) */
  solution?: boolean;
  /** Reihenfolge der Aufgaben mischen */
  shuffleTasks?: boolean;
  /** Punkte (bester Versuch) als eigene Spalte an Moodle übertragen */
  moodle?: boolean;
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
      return { ...base, line: { min: 1900, max: 2000, step: 10, tol: 0, marks: true, kind: 'year' }, lineItems: [0, 1, 2].map(() => ({ ...item(), value: NaN })) };
    case 'cloze':
      return { ...base, text: '', gapMode: 'type' };
    case 'hotspot':
      return { ...base, spots: [], spotMode: 'find' };
  }
}

export function blankUebung(): UebungDoc {
  return { format: UEBUNG_FORMAT, intro: '', tasks: [blankTask('choice')], layout: 'single', solution: true };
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
  | { type: 'timeline'; at: Record<string, number> }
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
    case 'timeline':
      return { ...t, lineItems: (t.lineItems ?? []).filter((x) => filled(x) && Number.isFinite(x.value)) };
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
    const tol = t.line?.tol ?? 0;
    for (const it of t.lineItems ?? []) mark(it.id, a.at[it.id] !== undefined && Math.abs(a.at[it.id] - it.value) <= tol + 1e-9);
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
      return rec(x.at, num);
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
      return { ...a, at: Object.fromEntries(Object.entries(a.at).filter(([k]) => !bad(k))) };
    case 'cloze':
      return { ...a, values: a.values.map((x, i) => (bad(String(i)) ? '' : x)) };
    case 'hotspot':
      return { ...a, hits: Object.fromEntries(Object.entries(a.hits).filter(([k]) => !bad(k))) };
    case 'order':
      return a;
  }
}

/** Wert auf dem Strahl anzeigen: Jahre ohne Tausenderpunkt, sonst deutsch mit Komma */
export function fmtValue(v: number, kind: 'year' | 'number' = 'number', unit = ''): string {
  if (!Number.isFinite(v)) return '';
  const t = kind === 'year' ? (v < 0 ? `${-v} v. Chr.` : String(Math.round(v))) : v.toLocaleString('de-DE', { maximumFractionDigits: 4 });
  return unit ? `${t} ${unit}` : t;
}

/** Eingabe „1.234,5“, „-50“ oder „50 v. Chr.“ lesen */
export function parseValue(s: string): number {
  const t = s.trim();
  if (!t) return NaN;
  const bc = /v\.?\s*chr/i.test(t);
  const n = Number(t.replace(/v\.?\s*chr\.?/i, '').replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return Number.isFinite(n) ? (bc ? -Math.abs(n) : n) : NaN;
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
