/**
 * Übungen importieren (Wunsch Jo, 25. Dezember 2026): Aufgaben aus anderen Werkzeugen in eine Übung übernehmen und
 * dabei sagen, was ganz, was nur zum Teil und was gar nicht geht.
 *
 * Formate: Moodle GIFT, Moodle-XML, H5P (Datei .h5p oder Inhalt einer Seite, die H5P zeigt), Tabellen (CSV, Quizlet-
 * Export mit Tab), eigene Übungen (cg-uebung/1). LearningApps kommt über den Server (Abruf der Adresse).
 * Ohne React und ohne Browser-Dateizugriff, damit es sich testen lässt; nur Moodle-XML braucht einen DOMParser.
 */
import { gapSource, uid, UEBUNG_FORMAT, type Item, type Spot, type Task, type UebungDoc } from './uebung';

/** ganz übernommen, mit Abstrichen, nicht übernommen */
export type NoteLevel = 'ok' | 'part' | 'skip';
export interface ImportNote {
  level: NoteLevel;
  /** z. B. „Frage 3 (Auswahl)“ */
  what: string;
  /** was fehlt oder warum es nicht geht */
  why?: string;
}
export interface ImportResult {
  /** Name des erkannten Formats, z. B. „Moodle GIFT“ */
  source: string;
  title?: string;
  intro?: string;
  tasks: Task[];
  notes: ImportNote[];
}

/** Bilder in H5P: Pfad im Paket → Adresse (data: oder http) */
export type FileUrl = (path: string) => string | undefined;

// ---------------------------------------------------------------------------------------------------------------
// Hilfen

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', bdquo: '„', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', sbquo: '‚', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', deg: '°', times: '×', divide: '÷', euro: '€', middot: '·', bull: '•' };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENT[e] ?? ENT[e.toLowerCase()] ?? m;
  });
}

/** HTML → schlichter Text mit Zeilenumbrüchen */
export function plain(html: string | undefined | null): string {
  if (!html) return '';
  return decodeEntities(
    String(html)
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '• ')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const it = (text: string, img?: string): Item => (img ? { id: uid(), text, img } : { id: uid(), text });
const short = (s: string, n = 48) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};
/** Zeichen, die im Lückentext eine Bedeutung haben, aus einer Antwort herausnehmen */
const gapText = (s: string) => s.replace(/[[\]|;\n]/g, ' ').replace(/\s+/g, ' ').trim();
/** Text außerhalb von Lücken: eckige Klammern schützen */
const clozeText = (s: string) => s.replace(/\[/g, '\\[');
/** Text vor und nach einer Lücke zusammensetzen (kein Leerzeichen vor Satzzeichen) */
const around = (before: string, gap: string, after: string) => `${clozeText(before)} ${gap}${/^[.,;:!?)]/.test(after) ? '' : ' '}${clozeText(after)}`.trim();

function choiceTask(prompt: string, options: { text: string; ok: boolean; img?: string }[], extra: Partial<Task> = {}): Task {
  return { id: uid(), type: 'choice', prompt, options: options.map((o) => ({ ...it(o.text, o.img), ok: o.ok })), ...extra };
}
function trueFalse(prompt: string, right: boolean, t = 'Richtig', f = 'Falsch', extra: Partial<Task> = {}): Task {
  return choiceTask(prompt, [{ text: t, ok: right }, { text: f, ok: !right }], { shuffle: false, ...extra });
}

// ---------------------------------------------------------------------------------------------------------------
// Erkennen

export function detectText(name: string, text: string): 'gift' | 'moodlexml' | 'h5pjson' | 'cg' | 'table' | null {
  const t = text.replace(/^\uFEFF/, '').trimStart();
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  if (t.startsWith('{')) {
    try {
      const j = JSON.parse(t);
      if (j && j.format === UEBUNG_FORMAT) return 'cg';
      return 'h5pjson';
    } catch {
      /* weiter */
    }
  }
  if (/^<\?xml/.test(t) || /^<quiz[\s>]/.test(t)) return 'moodlexml';
  if (ext === 'gift' || /(^|\n)\s*::[^:]+::/.test(t) || /\{\s*(T|F|TRUE|FALSE)\s*\}/.test(t) || /\{[^}]*[=~][^}]*\}/.test(t)) return 'gift';
  if (ext === 'csv' || ext === 'tsv' || /[\t;,]/.test(t.split('\n')[0] ?? '')) return 'table';
  return null;
}

/** Text einer Datei oder eines Abrufs übernehmen; null, wenn das Format unbekannt ist */
export function importText(name: string, text: string): ImportResult | null {
  const kind = detectText(name, text);
  if (kind === 'gift') return fromGift(text);
  if (kind === 'moodlexml') return fromMoodleXml(text);
  if (kind === 'table') return fromTable(text);
  if (kind === 'cg') {
    const d = JSON.parse(text) as UebungDoc;
    return { source: 'Übung aus Collegare', intro: d.intro, tasks: d.tasks, notes: d.tasks.map((t, i) => ({ level: 'ok' as const, what: `Aufgabe ${i + 1}` })) };
  }
  if (kind === 'h5pjson') {
    const j = JSON.parse(text);
    // content.json allein: die Bibliothek ist unbekannt, aus den Feldern raten
    const lib = guessH5pLibrary(j);
    return lib ? fromH5p(lib, j, () => undefined) : null;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Moodle GIFT (docs.moodle.org/de/GIFT-Format)

/** Text mit GIFT-Maskierung lesen: \~ \= \# \{ \} \: \n */
function giftUnescape(s: string): string {
  return s.replace(/\\([~=#{}:\\n])/g, (_, c: string) => (c === 'n' ? '\n' : c)).trim();
}

/** Bei nicht maskierten Zeichen trennen; das Trennzeichen bleibt am Anfang des Teils */
function giftSplit(s: string, seps: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && i + 1 < s.length) {
      cur += c + s[i + 1];
      i++;
      continue;
    }
    if (seps.includes(c)) {
      if (cur.trim()) out.push(cur);
      cur = c;
      continue;
    }
    cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out;
}
/** erstes nicht maskiertes Zeichen */
function giftIndex(s: string, ch: string, from = 0): number {
  for (let i = from; i < s.length; i++) {
    if (s[i] === '\\') {
      i++;
      continue;
    }
    if (s[i] === ch) return i;
  }
  return -1;
}
/** Rückmeldung (#…) abschneiden */
const giftNoFeedback = (s: string) => {
  const i = giftIndex(s, '#');
  return i < 0 ? s : s.slice(0, i);
};
function giftText(s: string, html: boolean): string {
  const t = giftUnescape(s);
  return html ? plain(t) : t;
}

export function fromGift(src: string): ImportResult {
  const tasks: Task[] = [];
  const notes: ImportNote[] = [];
  const lines = src.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const blocks: string[] = [];
  let cur: string[] = [];
  for (const l of lines) {
    if (/^\s*\/\//.test(l)) continue;
    if (!l.trim()) {
      if (cur.length) blocks.push(cur.join('\n'));
      cur = [];
    } else cur.push(l);
  }
  if (cur.length) blocks.push(cur.join('\n'));
  let n = 0;
  for (let raw of blocks) {
    raw = raw.trim();
    if (/^\$CATEGORY:/i.test(raw)) continue;
    n++;
    let title = '';
    const tm = /^::((?:\\.|[^:])*)::/.exec(raw);
    if (tm) {
      title = giftUnescape(tm[1]);
      raw = raw.slice(tm[0].length).trim();
    }
    let html = false;
    const fm = /^\[(html|moodle|plain|markdown)\]/i.exec(raw);
    if (fm) {
      html = fm[1].toLowerCase() === 'html';
      raw = raw.slice(fm[0].length).trim();
    }
    const what = `Frage ${n}${title ? ` „${short(title, 30)}“` : ''}`;
    const open = giftIndex(raw, '{');
    const close = open < 0 ? -1 : giftIndex(raw, '}', open);
    if (open < 0 || close < 0) {
      notes.push({ level: 'skip', what, why: 'Beschreibung ohne Antworten' });
      continue;
    }
    const before = giftText(raw.slice(0, open), html);
    const after = giftText(raw.slice(close + 1), html);
    const body = raw.slice(open + 1, close).trim();
    const missingWord = !!after;
    const prompt = missingWord ? title || 'Ergänze die Lücke.' : before;
    let fb = false;

    if (!body) {
      notes.push({ level: 'skip', what, why: 'Freitext (Aufsatz) ist kein geschlossenes Format' });
      continue;
    }
    const tf = /^(T|F|TRUE|FALSE)\b/i.exec(body);
    if (tf) {
      if (giftIndex(body, '#') >= 0) fb = true;
      tasks.push(trueFalse(prompt, tf[1][0].toUpperCase() === 'T'));
      notes.push(fb ? { level: 'part', what: `${what} (Richtig/Falsch)`, why: 'Rückmeldungen weggelassen' } : { level: 'ok', what: `${what} (Richtig/Falsch)` });
      continue;
    }
    if (body.startsWith('#')) {
      // Zahl: #5, #5:0,5, #1..5, oder mehrere =#…
      const first = giftNoFeedback(body.slice(1).split(/(?<!\\)=/)[0] ?? '').trim();
      const m = /^(-?[\d.,]+)(?::([\d.,]+))?$/.exec(first) ?? /^(-?[\d.,]+)\.\.(-?[\d.,]+)$/.exec(first);
      if (!m) {
        notes.push({ level: 'skip', what: `${what} (Zahl)`, why: 'Zahlenangabe nicht lesbar' });
        continue;
      }
      const value = m[1].replace(',', '.');
      const tol = first.includes('..') || (m[2] && Number(m[2].replace(',', '.')) > 0);
      tasks.push({ id: uid(), type: 'cloze', prompt: before, text: gapSource({ answers: [...new Set([value, value.replace('.', ',')])], wrong: [] }), gapMode: 'type' });
      notes.push(tol ? { level: 'part', what: `${what} (Zahl)`, why: 'Spielraum fällt weg, nur der genaue Wert zählt' } : { level: 'ok', what: `${what} (Zahl, als Lücke)` });
      continue;
    }
    const parts = giftSplit(body, '=~');
    if (parts.some((p) => p.includes('->'))) {
      const pairs = parts
        .filter((p) => p.startsWith('='))
        .map((p) => {
          const [a, b] = giftNoFeedback(p.slice(1)).split('->');
          return { id: uid(), a: it(giftText(a ?? '', html)), b: it(giftText(b ?? '', html)) };
        });
      const extra = pairs.filter((p) => !p.a.text).length;
      tasks.push({ id: uid(), type: 'pairs', prompt: before, pairs: pairs.filter((p) => p.a.text) });
      notes.push(extra ? { level: 'part', what: `${what} (Zuordnung)`, why: `${extra} Ablenker ohne Partner weggelassen` } : { level: 'ok', what: `${what} (Zuordnung → Paare)` });
      continue;
    }
    const answers = parts.map((p) => {
      if (giftIndex(p, '#') >= 0) fb = true;
      const ok0 = p[0] === '=';
      let t = giftNoFeedback(p.slice(1)).trim();
      let weight = ok0 ? 100 : 0;
      const w = /^%(-?[\d.]+)%/.exec(t);
      if (w) {
        weight = Number(w[1]);
        t = t.slice(w[0].length);
      }
      return { text: giftText(t, html), ok: weight > 0, partial: !!w && weight > 0 && weight < 100 };
    });
    const hasWrong = parts.some((p) => p[0] === '~');
    const why: string[] = [];
    if (fb) why.push('Rückmeldungen weggelassen');
    if (answers.some((a) => a.partial)) why.push('Teilpunkte werden zu „richtig“');
    if (!hasWrong) {
      // Kurzantwort: alle = sind richtige Lösungen
      const g = gapSource({ answers: answers.map((a) => gapText(a.text)), wrong: [] });
      const text = missingWord ? around(before, g, after) : g;
      tasks.push({ id: uid(), type: 'cloze', prompt, text, gapMode: 'type' });
      notes.push(why.length ? { level: 'part', what: `${what} (Kurzantwort)`, why: why.join(', ') } : { level: 'ok', what: `${what} (Kurzantwort, als Lücke)` });
      continue;
    }
    if (missingWord && answers.filter((a) => a.ok).length <= 1) {
      const g = gapSource({ answers: answers.filter((a) => a.ok).map((a) => gapText(a.text)), wrong: answers.filter((a) => !a.ok).map((a) => gapText(a.text)) });
      tasks.push({ id: uid(), type: 'cloze', prompt, text: around(before, g, after), gapMode: 'pick' });
      notes.push(why.length ? { level: 'part', what: `${what} (Lückenwort)`, why: why.join(', ') } : { level: 'ok', what: `${what} (Lückenwort, Auswahl in der Lücke)` });
      continue;
    }
    tasks.push(choiceTask(missingWord ? `${before} ___ ${after}` : before, answers));
    notes.push(why.length ? { level: 'part', what: `${what} (Auswahl)`, why: why.join(', ') } : { level: 'ok', what: `${what} (Auswahl)` });
  }
  return { source: 'Moodle GIFT', tasks, notes };
}

// ---------------------------------------------------------------------------------------------------------------
// Moodle-XML (docs.moodle.org/de/Moodle_XML-Format)

type El = Element;
const kids = (e: El | null | undefined, tag: string): El[] => (e ? Array.from(e.childNodes).filter((n): n is El => n.nodeType === 1 && (n as El).nodeName === tag) : []);
const kid = (e: El | null | undefined, tag: string): El | null => kids(e, tag)[0] ?? null;
const txt = (e: El | null | undefined): string => (e?.textContent ?? '').trim();
/** <x><text>…</text></x> */
const textOf = (e: El | null | undefined) => txt(kid(e, 'text'));

function mimeOf(name: string): string {
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  return ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4' } as Record<string, string>)[ext] ?? 'application/octet-stream';
}

/** Text mit Bildern: das erste Bild (@@PLUGINFILE@@ aus <file>) wird zum Bild der Aufgabe */
function xmlText(e: El | null | undefined): { text: string; img?: string } {
  const raw = textOf(e);
  const files = new Map(kids(e, 'file').map((f) => [f.getAttribute('name') ?? '', `data:${mimeOf(f.getAttribute('name') ?? '')};base64,${txt(f).replace(/\s+/g, '')}`]));
  let img: string | undefined;
  const m = /<img[^>]+src="([^"]+)"/i.exec(raw);
  if (m) {
    const src = decodeEntities(m[1]);
    const name = decodeURIComponent(src.replace(/^@@PLUGINFILE@@\//, ''));
    img = files.get(name) ?? (/^https?:\/\//.test(src) || src.startsWith('data:image/') ? src : undefined);
  }
  return { text: plain(raw), img };
}

/** Lücken eines Cloze-Textes {1:MC:=a~b} → [a|b] */
function multianswer(raw: string): { text: string; pick: boolean; mixed: boolean; dropped: string[] } {
  let pick = false;
  let typed = false;
  const dropped = new Set<string>();
  const re = /\{(\d*):([A-Z_]+):((?:\\.|[^}])*)\}/g;
  const out = plain(
    raw.replace(re, (_m, _w: string, kind: string, body: string) => {
      const parts = giftSplit(body, '=~');
      const right: string[] = [];
      const wrong: string[] = [];
      for (const p of parts) {
        let t = giftNoFeedback(p.slice(1));
        const w = /^%(-?[\d.]+)%/.exec(t);
        let weight = p[0] === '=' ? 100 : 0;
        if (w) {
          weight = Number(w[1]);
          t = t.slice(w[0].length);
          if (weight > 0 && weight < 100) dropped.add('Teilpunkte werden zu „richtig“');
        }
        if (body.includes('#')) dropped.add('Rückmeldungen weggelassen');
        const v = gapText(giftUnescape(t.replace(/^\*$/, '')));
        if (!v) continue;
        (weight > 0 ? right : wrong).push(v);
      }
      const k = kind.toUpperCase();
      if (/^(NUMERICAL|NM)$/.test(k)) {
        typed = true;
        if (/:/.test(body)) dropped.add('Spielraum bei Zahlen fällt weg');
        right.splice(0, right.length, ...right.map((r) => r.split(':')[0]));
        wrong.length = 0;
      } else if (/^(MULTICHOICE|MC|MCV|MCH|MCS|MCVS|MCHS|MULTIRESPONSE|MR|MRS|MRH|MRHS)/.test(k)) pick = true;
      else {
        typed = true;
        wrong.length = 0;
      }
      if (!right.length) return '___';
      return '\u0001' + gapSource({ answers: right, wrong }) + '\u0002';
    }),
  );
  // Klammern außerhalb der Lücken schützen, dann Lücken einsetzen
  const text = out.replace(/[^\u0001\u0002]+(?=\u0001|$)|(?<=\u0002)[^\u0001\u0002]+/g, (s) => clozeText(s)).replace(/[\u0001\u0002]/g, '');
  if (pick && typed) dropped.add('Auswahl-Lücken werden zum Eintippen');
  return { text, pick: pick && !typed, mixed: pick && typed, dropped: [...dropped] };
}

export function fromMoodleXml(xml: string): ImportResult {
  const P = (globalThis as { DOMParser?: typeof DOMParser }).DOMParser;
  if (!P) throw new Error('Moodle-XML lässt sich hier nicht lesen');
  const d = new P().parseFromString(xml, 'text/xml');
  const tasks: Task[] = [];
  const notes: ImportNote[] = [];
  const quiz = d.documentElement;
  if (!quiz || quiz.nodeName !== 'quiz') return { source: 'Moodle-XML', tasks, notes: [{ level: 'skip', what: 'Datei', why: 'kein <quiz> gefunden' }] };
  let n = 0;
  for (const q of kids(quiz, 'question')) {
    const type = q.getAttribute('type') ?? '';
    if (type === 'category') continue;
    n++;
    const name = textOf(kid(q, 'name'));
    const what = `Frage ${n}${name ? ` „${short(name, 30)}“` : ''}`;
    const qt = xmlText(kid(q, 'questiontext'));
    const base: Partial<Task> = qt.img ? { img: qt.img } : {};
    const answers = kids(q, 'answer').map((a) => ({ ...xmlText(a), fraction: Number(a.getAttribute('fraction') ?? 0), fb: !!textOf(kid(a, 'feedback')), tol: Number(txt(kid(a, 'tolerance'))) || 0 }));
    const fbNote = answers.some((a) => a.fb) ? ['Rückmeldungen weggelassen'] : [];
    const note = (label: string, why: string[]) => notes.push(why.length ? { level: 'part', what: `${what} (${label})`, why: why.join(', ') } : { level: 'ok', what: `${what} (${label})` });
    switch (type) {
      case 'multichoice': {
        const why = [...fbNote];
        if (answers.some((a) => a.fraction > 0 && a.fraction < 100)) why.push('Teilpunkte werden zu „richtig“');
        tasks.push(choiceTask(qt.text, answers.map((a) => ({ text: a.text, ok: a.fraction > 0, img: a.img })), { ...base, shuffle: txt(kid(q, 'shuffleanswers')) !== '0' && txt(kid(q, 'shuffleanswers')) !== 'false' }));
        note('Auswahl', why);
        break;
      }
      case 'truefalse': {
        const right = answers.find((a) => a.fraction > 0);
        tasks.push(trueFalse(qt.text, !right || /^(true|wahr|richtig)$/i.test(right.text), 'Richtig', 'Falsch', base));
        note('Richtig/Falsch', fbNote);
        break;
      }
      case 'matching': {
        const subs = kids(q, 'subquestion').map((s) => ({ a: xmlText(s), b: textOf(kid(s, 'answer')) }));
        const real = subs.filter((s) => s.a.text || s.a.img);
        tasks.push({ id: uid(), type: 'pairs', prompt: qt.text, ...base, pairs: real.map((s) => ({ id: uid(), a: it(s.a.text, s.a.img), b: it(plain(s.b)) })) });
        note('Zuordnung → Paare', real.length < subs.length ? [`${subs.length - real.length} Ablenker ohne Partner weggelassen`] : []);
        break;
      }
      case 'shortanswer':
      case 'numerical': {
        const right = answers.filter((a) => a.fraction > 0);
        const why = [...fbNote];
        if (right.some((a) => a.fraction < 100)) why.push('Teilpunkte werden zu „richtig“');
        const tol = type === 'numerical' && right.some((a) => a.tol > 0);
        if (tol) why.push('Spielraum fällt weg, nur der genaue Wert zählt');
        const vals = right.flatMap((a) => (type === 'numerical' ? [a.text, a.text.replace('.', ',')] : [a.text])).map(gapText).filter((v, i, l) => v && v !== '*' && l.indexOf(v) === i);
        if (!vals.length) {
          notes.push({ level: 'skip', what, why: 'keine richtige Antwort angegeben' });
          n--;
          break;
        }
        tasks.push({ id: uid(), type: 'cloze', prompt: qt.text, ...base, text: gapSource({ answers: vals, wrong: [] }), gapMode: 'type', exact: txt(kid(q, 'usecase')) === '1' });
        note(type === 'numerical' ? 'Zahl, als Lücke' : 'Kurzantwort, als Lücke', why);
        break;
      }
      case 'multianswer': {
        const m = multianswer(textOf(kid(q, 'questiontext')));
        tasks.push({ id: uid(), type: 'cloze', prompt: '', ...base, text: m.text, gapMode: m.pick ? 'pick' : 'type' });
        note('Lückentext', m.dropped);
        break;
      }
      case 'gapselect':
      case 'ddwtos': {
        const key = type === 'gapselect' ? 'selectoption' : 'dragbox';
        const opts = kids(q, key).map((o) => ({ text: gapText(plain(textOf(o))), group: txt(kid(o, 'group')) || '1' }));
        const used = new Set<number>();
        const raw = textOf(kid(q, 'questiontext'));
        const filled = raw.replace(/\[\[(\d+)\]\]/g, (_m, k: string) => {
          const i = Number(k) - 1;
          const o = opts[i];
          if (!o) return '___';
          used.add(i);
          const wrong = type === 'gapselect' ? opts.filter((x, j) => j !== i && x.group === o.group && x.text !== o.text).map((x) => x.text) : [];
          return '\u0001' + gapSource({ answers: [o.text], wrong }) + '\u0002';
        });
        let text = plain(filled)
          .replace(/[^\u0001\u0002]+(?=\u0001|$)|(?<=\u0002)[^\u0001\u0002]+/g, (s) => clozeText(s))
          .replace(/[\u0001\u0002]/g, '');
        const extra = opts.filter((_, i) => !used.has(i)).map((o) => o.text);
        if (type === 'ddwtos' && extra.length) {
          // übrige Kärtchen als Ablenker an die erste Lücke hängen: die Wortsammlung zeigt sie mit
          text = text.replace(/(?<!\\)\[([^\]|]+)\]/, (_m, a: string) => `[${a}|${extra.join('|')}]`);
        }
        tasks.push({ id: uid(), type: 'cloze', prompt: '', ...base, text, gapMode: type === 'gapselect' ? 'pick' : 'bank' });
        note(type === 'gapselect' ? 'Lückentext mit Auswahl' : 'Wörter in Lücken ziehen', opts.some((o) => o.group !== '1') && type === 'ddwtos' ? ['Gruppen der Kärtchen fallen weg'] : []);
        break;
      }
      case 'ordering': {
        const items = answers
          .slice()
          .sort((a, b) => a.fraction - b.fraction)
          .map((a) => it(a.text, a.img));
        tasks.push({ id: uid(), type: 'order', prompt: qt.text, ...base, items });
        note('Reihenfolge', []);
        break;
      }
      case 'description':
        notes.push({ level: 'skip', what, why: 'nur Text, keine Frage' });
        n--;
        break;
      case 'essay':
        notes.push({ level: 'skip', what: `${what} (Freitext)`, why: 'Freitext ist kein geschlossenes Format' });
        break;
      case 'ddimageortext':
      case 'ddmarker':
        notes.push({ level: 'skip', what: `${what} (Drag and Drop auf Bild)`, why: 'noch nicht übernehmbar; mit „Bild markieren“ nachbauen' });
        break;
      default:
        notes.push({ level: 'skip', what: `${what} (${type || 'unbekannt'})`, why: 'Fragetyp unbekannt' });
    }
  }
  return { source: 'Moodle-XML', tasks, notes };
}

// ---------------------------------------------------------------------------------------------------------------
// Tabellen: zwei Spalten = Paare (Quizlet: Begriff Tab Definition), mehr Spalten = Auswahl (Frage, richtig, falsch …)

function splitRow(line: string, sep: string): string[] {
  if (sep === '\t') return line.split('\t').map((c) => c.trim());
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"' && !cur.trim()) q = true;
    else if (c === sep) {
      out.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  out.push(cur.trim());
  return out;
}

const HEADER = /^(begriff|wort|term|frage|question|vorderseite|front|links|a|nr\.?)$/i;

export function fromTable(src: string): ImportResult {
  const lines = src.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim());
  const first = lines[0] ?? '';
  const sep = first.includes('\t') ? '\t' : first.includes(';') ? ';' : first.includes(',') ? ',' : ' - ';
  let rows = lines.map((l) => (sep === ' - ' ? l.split(' - ').map((c) => c.trim()) : splitRow(l, sep))).filter((r) => r.filter(Boolean).length >= 2);
  const notes: ImportNote[] = [];
  if (rows.length && HEADER.test(rows[0][0])) {
    rows = rows.slice(1);
    notes.push({ level: 'part', what: 'Erste Zeile', why: 'als Überschrift erkannt und weggelassen' });
  }
  const tasks: Task[] = [];
  const two = rows.filter((r) => r.filter(Boolean).length === 2);
  if (two.length >= rows.length / 2) {
    // in Häppchen zu höchstens 10 Paaren, damit es auf eine Seite passt
    for (let i = 0; i < two.length; i += 10) {
      const chunk = two.slice(i, i + 10);
      tasks.push({ id: uid(), type: 'pairs', prompt: 'Ordne zu, was zusammengehört.', pairs: chunk.map((r) => ({ id: uid(), a: it(r[0]), b: it(r[1]) })) });
    }
    notes.push({ level: 'ok', what: `${two.length} Zeilen mit zwei Spalten`, why: tasks.length > 1 ? `als ${tasks.length} Aufgaben „Paare zuordnen“ zu je höchstens 10` : 'als „Paare zuordnen“' });
    if (rows.length > two.length) notes.push({ level: 'skip', what: `${rows.length - two.length} Zeilen mit mehr Spalten`, why: 'passen nicht zu den Paaren' });
  } else {
    for (const r of rows) {
      const [q, right, ...wrong] = r.filter(Boolean);
      tasks.push(choiceTask(q, [{ text: right, ok: true }, ...wrong.map((w) => ({ text: w, ok: false }))]));
    }
    notes.push({ level: 'ok', what: `${rows.length} Zeilen`, why: 'als „Auswahl“: erste Spalte Frage, zweite richtig, weitere falsch' });
  }
  if (!rows.length) notes.push({ level: 'skip', what: 'Tabelle', why: 'keine Zeile mit mindestens zwei Spalten' });
  return { source: sep === '\t' ? 'Tabelle (Tab, z. B. Quizlet)' : 'Tabelle (CSV)', tasks, notes };
}

// ---------------------------------------------------------------------------------------------------------------
// H5P (h5p.org/content-types-and-applications); Inhalte: content/content.json, Bibliothek in h5p.json „mainLibrary“

type J = Record<string, any>;

function guessH5pLibrary(j: J): string | null {
  if (Array.isArray(j.answers) && j.question !== undefined) return 'H5P.MultiChoice';
  if (Array.isArray(j.questions) && typeof j.questions[0] === 'string') return 'H5P.Blanks';
  if (Array.isArray(j.questions)) return 'H5P.QuestionSet';
  if (typeof j.textField === 'string') return 'H5P.DragText';
  if (j.correct !== undefined && j.question !== undefined) return 'H5P.TrueFalse';
  if (Array.isArray(j.choices)) return 'H5P.SingleChoiceSet';
  if (Array.isArray(j.summaries)) return 'H5P.Summary';
  if (Array.isArray(j.dialogs)) return 'H5P.Dialogcards';
  if (Array.isArray(j.paragraphs)) return 'H5P.SortParagraphs';
  return null;
}

/** H5P-Lücken *Antwort/andere:Tipp* → [Antwort;andere] */
function h5pGaps(html: string, wrongFirst: string[] = []): { text: string; tips: boolean } {
  let tips = false;
  let first = true;
  const marked = html.replace(/\*([^*]+)\*/g, (_m, inner: string) => {
    const [ans, tip] = inner.split(/(?<!\\):/);
    if (tip) tips = true;
    const answers = decodeEntities(ans.replace(/<[^>]+>/g, ''))
      .split('/')
      .map((a) => gapText(a.replace(/\\(.)/g, '$1')))
      .filter(Boolean);
    const g = gapSource({ answers, wrong: first ? wrongFirst : [] });
    first = false;
    return '\u0001' + g + '\u0002';
  });
  const text = plain(marked)
    .replace(/[^\u0001\u0002]+(?=\u0001|$)|(?<=\u0002)[^\u0001\u0002]+/g, (s) => clozeText(s))
    .replace(/[\u0001\u0002]/g, '');
  return { text, tips };
}

const imgOf = (f: J | undefined, file: FileUrl): string | undefined => (f && typeof f.path === 'string' ? (/^(https?:|data:)/.test(f.path) ? f.path : file(f.path)) : undefined);

/** Ein H5P-Inhalt (auch verschachtelt in Fragensammlung, Spalte, Präsentation, Buch) */
export function fromH5p(library: string, params: J, file: FileUrl, title?: string): ImportResult {
  const tasks: Task[] = [];
  const notes: ImportNote[] = [];
  let intro = '';
  let n = 0;
  const walk = (lib: string, p: J, label?: string) => {
    const name = lib.split(' ')[0];
    if (!p || typeof p !== 'object') return;
    n++;
    const what = (k: string) => `${label ?? `Teil ${n}`} (${k})`;
    const add = (t: Task, k: string, why: string[] = [], own?: string) => {
      tasks.push(t);
      const w = own ? `${own} (${k})` : what(k);
      notes.push(why.length ? { level: 'part', what: w, why: why.join(', ') } : { level: 'ok', what: w });
    };
    const media = imgOf(p.media?.type?.params?.file, file);
    const mediaExtra: Partial<Task> = media ? { img: media } : {};
    const fb = (x: J) => !!(x?.tipsAndFeedback?.tip || x?.tipsAndFeedback?.chosenFeedback || x?.tip);
    switch (name) {
      case 'H5P.MultiChoice': {
        const ans = (p.answers ?? []) as J[];
        add(
          choiceTask(plain(p.question), ans.map((a) => ({ text: plain(a.text), ok: !!a.correct }))),
          'Auswahl',
          ans.some(fb) ? ['Tipps und Rückmeldungen weggelassen'] : [],
        );
        Object.assign(tasks[tasks.length - 1], mediaExtra);
        break;
      }
      case 'H5P.TrueFalse':
        add(trueFalse(plain(p.question), String(p.correct) === 'true', plain(p.l10n?.trueText) || 'Richtig', plain(p.l10n?.falseText) || 'Falsch', mediaExtra), 'Richtig/Falsch');
        break;
      case 'H5P.SingleChoiceSet':
        ((p.choices ?? []) as J[]).forEach((c, ci) => {
          const a = ((c.answers ?? []) as string[]).map((x, i) => ({ text: plain(x), ok: i === 0 }));
          add(choiceTask(plain(c.question), a), 'Auswahl', [], `${label ? label + ', ' : ''}Frage ${ci + 1}`);
        });
        break;
      case 'H5P.Summary':
        ((p.summaries ?? []) as J[]).forEach((s, si) => {
          const a = ((s.summary ?? []) as string[]).map((x, i) => ({ text: plain(x), ok: i === 0 }));
          add(choiceTask(plain(p.intro) || 'Welche Aussage stimmt?', a), 'Zusammenfassung → Auswahl', s.tip ? ['Tipps weggelassen'] : [], `${label ? label + ', ' : ''}Aussage ${si + 1}`);
        });
        break;
      case 'H5P.Blanks': {
        const qs = ((p.questions ?? []) as string[]).map((q) => h5pGaps(q));
        add(
          { id: uid(), type: 'cloze', prompt: plain(p.text), ...mediaExtra, text: qs.map((q) => q.text).join('\n'), gapMode: 'type', exact: !!p.behaviour?.caseSensitive },
          'Lückentext',
          qs.some((q) => q.tips) ? ['Tipps weggelassen'] : [],
        );
        break;
      }
      case 'H5P.DragText': {
        const distractors = String(p.distractors ?? '')
          .match(/\*([^*]+)\*/g)
          ?.map((d) => gapText(plain(d.slice(1, -1)))) ?? [];
        const g = h5pGaps(String(p.textField ?? '').replace(/\n/g, '<br>'), distractors);
        add({ id: uid(), type: 'cloze', prompt: plain(p.taskDescription), ...mediaExtra, text: g.text, gapMode: 'bank' }, 'Wörter in Lücken ziehen', g.tips ? ['Tipps weggelassen'] : []);
        break;
      }
      case 'H5P.SortParagraphs':
        add({ id: uid(), type: 'order', prompt: plain(p.taskDescription), ...mediaExtra, items: ((p.paragraphs ?? []) as string[]).map((x) => it(plain(x))) }, 'Reihenfolge');
        break;
      case 'H5P.ImageSequencing':
        add({ id: uid(), type: 'order', prompt: plain(p.taskDescription), orderView: 'polaroid', items: ((p.sequenceImages ?? []) as J[]).map((x) => it(plain(x.imageDescription), imgOf(x.image, file))) }, 'Bilder ordnen → Reihenfolge');
        break;
      case 'H5P.Dialogcards':
      case 'H5P.Flashcards': {
        const cards = ((name === 'H5P.Dialogcards' ? p.dialogs : p.cards) ?? []) as J[];
        add(
          { id: uid(), type: 'pairs', prompt: plain(p.description ?? p.title) || 'Ordne zu, was zusammengehört.', pairs: cards.map((c) => ({ id: uid(), a: it(plain(c.text), imgOf(c.image, file)), b: it(plain(c.answer)) })) },
          name === 'H5P.Dialogcards' ? 'Dialogkarten → Paare' : 'Karteikarten → Paare',
          cards.some((c) => c.tips && (c.tips.front || c.tips.back)) || cards.some((c) => c.tip) ? ['Tipps weggelassen'] : [],
        );
        break;
      }
      case 'H5P.MemoryGame':
      case 'H5P.ImagePair': {
        const cards = (p.cards ?? []) as J[];
        add(
          {
            id: uid(),
            type: 'pairs',
            prompt: plain(p.taskDescription) || 'Ordne zu, was zusammengehört.',
            pairs: cards.map((c) => {
              const a = imgOf(c.image, file);
              const b = imgOf(c.match, file);
              return { id: uid(), a: it(a ? '' : plain(c.imageAlt), a), b: b ? it('', b) : it(plain(c.description) || plain(c.imageAlt)) };
            }),
          },
          name === 'H5P.MemoryGame' ? 'Memory → Paare' : 'Bildpaare → Paare',
          name === 'H5P.MemoryGame' && cards.some((c) => !imgOf(c.match, file) && !plain(c.description) && !plain(c.imageAlt)) ? ['Karten ohne zweites Bild und ohne Text: rechts bitte ergänzen'] : [],
        );
        break;
      }
      case 'H5P.ImageHotspotQuestion':
      case 'H5P.ImageMultipleHotspotQuestion': {
        // Die Felder stehen in einer Gruppe imageHotspotQuestion bzw. imageMultipleHotspotQuestion
        const q = (p.imageHotspotQuestion ?? p.imageMultipleHotspotQuestion ?? p) as J;
        const bg = imgOf(q.backgroundImageSettings?.backgroundImage ?? q.backgroundImageSettings, file);
        const all = (q.hotspotSettings?.hotspot ?? []) as J[];
        const hs = all.filter((h) => h.userSettings?.correct);
        const spots: Spot[] = hs.map((h, i) => {
          const c = h.computedSettings ?? {};
          return { id: uid(), x: Number(c.x) || 0, y: Number(c.y) || 0, w: Number(c.width) || 10, h: Number(c.height) || 10, label: plain(h.userSettings?.feedbackText) || `Stelle ${i + 1}` };
        });
        if (!bg) {
          notes.push({ level: 'skip', what: what('Bild markieren'), why: 'Bild fehlt' });
          break;
        }
        if (!spots.length) {
          notes.push({ level: 'skip', what: what('Bild markieren'), why: 'keine richtige Stelle angegeben' });
          break;
        }
        const want = Number(q.hotspotSettings?.numberHotspots) || 0;
        add({ id: uid(), type: 'hotspot', prompt: plain(q.hotspotSettings?.taskDescription ?? q.taskDescription), image: bg, spots, spotMode: 'find' }, 'Bild markieren', [
          ...(all.length > hs.length ? ['falsche Stellen und ihre Rückmeldungen fallen weg'] : []),
          ...(want && want < spots.length ? [`statt ${want} sind alle ${spots.length} richtigen Stellen zu finden`] : []),
          ...(hs.some((h) => h.computedSettings?.figure === 'ellipse' || h.computedSettings?.figure === 'circle') ? ['runde Stellen werden zu Rechtecken'] : []),
        ]);
        break;
      }
      case 'H5P.DragQuestion': {
        // Felder auf einem Bild; x/y in % der Fläche, Breite/Höhe in em bei 16 px Schrift auf settings.size
        const q = (p.question ?? {}) as J;
        const size = q.settings?.size ?? {};
        const sw = Number(size.width) || 620;
        const sh = Number(size.height) || 310;
        const bg = imgOf(q.settings?.background, file);
        const els = (q.task?.elements ?? []) as J[];
        const zones = (q.task?.dropZones ?? []) as J[];
        const elText = (e: J) => plain(e.type?.params?.text ?? e.type?.params?.alt ?? '');
        const elImg = (e: J) => imgOf(e.type?.params?.file, file);
        const elLib = (e: J) => String(e.type?.library ?? '').split(' ')[0];
        const drag = els.map((e, i) => ({ e, i })).filter((x) => ((x.e.dropZones ?? []) as unknown[]).length > 0);
        const fixedText = els.filter((e) => !((e.dropZones ?? []) as unknown[]).length && /Text$/.test(elLib(e))).map(elText).filter(Boolean);
        // richtige Felder je Element
        const goal = new Map<number, number[]>();
        zones.forEach((z, zi) => ((z.correctElements ?? []) as unknown[]).forEach((c) => goal.set(Number(c), [...(goal.get(Number(c)) ?? []), zi])));
        const extra = drag.filter((x) => !goal.get(x.i)?.length);
        const used = drag.filter((x) => goal.get(x.i)?.length);
        if (!used.length) {
          notes.push({ level: 'skip', what: what('Drag and Drop'), why: 'keine richtigen Zuordnungen angegeben' });
          break;
        }
        const zoneName = (z: J, zi: number) => plain(z.label) || `Feld ${zi + 1}`;
        const prompt = fixedText.join(' ') || plain(p.taskDescription ?? '') || 'Ziehe die Kärtchen auf die richtigen Felder.';
        const why: string[] = [];
        if (extra.length) why.push(`${extra.length} Kärtchen ohne richtiges Feld fallen weg`);
        if (used.some((x) => (goal.get(x.i) ?? []).length > 1)) why.push('Kärtchen mit mehreren richtigen Feldern zählen nur beim ersten');
        if (els.some((e) => !((e.dropZones ?? []) as unknown[]).length && !/Text$/.test(elLib(e)))) why.push('feste Bilder auf der Fläche fallen weg');
        // Mit Hintergrund und nur Text-Kärtchen, höchstens eins je Feld: Begriffe aufs Bild ziehen
        const perZone = new Map<number, number>();
        for (const x of used) perZone.set(goal.get(x.i)![0], (perZone.get(goal.get(x.i)![0]) ?? 0) + 1);
        const onImage = !!bg && used.every((x) => !elImg(x.e) && elText(x.e)) && [...perZone.values()].every((c) => c === 1);
        if (onImage) {
          const pc = (v: unknown, of: number) => Math.max(0, Math.min(100, ((Number(v) || 0) * 16 * 100) / of));
          const spots: Spot[] = used.map((x) => {
            const z = zones[goal.get(x.i)![0]];
            return { id: uid(), x: Number(z.x) || 0, y: Number(z.y) || 0, w: pc(z.width, sw) || 10, h: pc(z.height, sh) || 10, label: elText(x.e) };
          });
          add({ id: uid(), type: 'hotspot', prompt, image: bg, spots, spotMode: 'place' }, 'Begriffe aufs Bild ziehen', [...why, ...(zones.length > used.length ? ['leere Felder fallen weg'] : [])]);
          break;
        }
        // sonst: Felder werden Gruppen, Kärtchen mit Text oder Bild
        const groups = zones
          .map((z, zi) => ({
            id: uid(),
            title: zoneName(z, zi),
            items: used.filter((x) => goal.get(x.i)![0] === zi).map((x) => ({ id: uid(), text: elText(x.e), ...(elImg(x.e) ? { img: elImg(x.e) } : {}) })),
          }))
          .filter((g) => g.items.length);
        add({ id: uid(), type: 'groups', prompt, ...(bg ? { img: bg } : {}), groups }, 'Gruppen zuordnen', [
          'Felder auf dem Bild werden Gruppen',
          ...why,
          ...(bg ? ['das Hintergrundbild steht über der Aufgabe'] : []),
        ]);
        break;
      }
      case 'H5P.QuestionSet':
        if (p.introPage?.showIntroPage !== false && (p.introPage?.introduction || p.introPage?.title)) intro = intro || plain(p.introPage.introduction || p.introPage.title);
        ((p.questions ?? []) as J[]).forEach((q, i) => walk(String(q.library ?? ''), q.params, `Frage ${i + 1}`));
        n = 0;
        break;
      case 'H5P.Column':
        ((p.content ?? []) as J[]).forEach((c) => walk(String(c.content?.library ?? ''), c.content?.params));
        break;
      case 'H5P.CoursePresentation':
        ((p.presentation?.slides ?? []) as J[]).forEach((s, si) => ((s.elements ?? []) as J[]).forEach((e) => e.action && walk(String(e.action.library ?? ''), e.action.params, `Folie ${si + 1}`)));
        break;
      case 'H5P.InteractiveBook':
        ((p.chapters ?? []) as J[]).forEach((c, ci) => ((c.params?.content ?? []) as J[]).forEach((x) => walk(String(x.content?.library ?? ''), x.content?.params, `Kapitel ${ci + 1}`)));
        break;
      case 'H5P.AdvancedText':
      case 'H5P.Text':
      case 'H5P.Image':
      case 'H5P.Link':
      case 'H5P.Table':
      case 'H5P.Video':
      case 'H5P.Audio':
      case 'H5P.Agamotto':
      case 'H5P.Accordion':
        n--;
        if (name === 'H5P.AdvancedText' || name === 'H5P.Text') notes.push({ level: 'skip', what: `${label ?? 'Text'} (Text)`, why: 'nur Text ohne Aufgabe' });
        break;
      case 'H5P.Essay':
        notes.push({ level: 'skip', what: what('Freitext'), why: 'Freitext ist kein geschlossenes Format' });
        break;
      case 'H5P.MarkTheWords':
        notes.push({ level: 'skip', what: what('Wörter markieren'), why: 'dieses Format gibt es in Übungen noch nicht' });
        break;
      case 'H5P.InteractiveVideo':
        notes.push({ level: 'skip', what: what('Interaktives Video'), why: 'Videos mit Fragen gibt es in Übungen nicht' });
        break;
      default:
        notes.push({ level: 'skip', what: what(name.replace(/^H5P\./, '') || 'unbekannt'), why: 'H5P-Inhaltstyp wird nicht übernommen' });
    }
  };
  walk(library, params, 'Aufgabe');
  return { source: 'H5P', title, intro, tasks, notes };
}

/** .h5p-Datei (bereits entpackt) */
export function fromH5pPackage(files: Map<string, Uint8Array>, dataUrl: (bytes: Uint8Array, mime: string) => string): ImportResult {
  const dec = new TextDecoder();
  const h5p = files.get('h5p.json');
  const content = files.get('content/content.json');
  if (!h5p || !content) throw new Error('Das ist keine H5P-Datei (h5p.json oder content/content.json fehlt).');
  const meta = JSON.parse(dec.decode(h5p)) as J;
  const main = String(meta.mainLibrary ?? '');
  const params = JSON.parse(dec.decode(content)) as J;
  const r = fromH5p(main, params, (path) => {
    const b = files.get('content/' + path.replace(/^\.?\//, '').replace(/#tmp$/, ''));
    return b ? dataUrl(b, mimeOf(path)) : undefined;
  }, plain(meta.title));
  return r;
}

/** Ergebnis als Übung (ganz neue Übung, z. B. für Tests) */
export function asDoc(r: ImportResult): UebungDoc {
  return { format: UEBUNG_FORMAT, intro: r.intro ?? '', tasks: r.tasks, layout: 'single', solution: true };
}

// ---------------------------------------------------------------------------------------------------------------
// LearningApps (learningapps.org): Vorlage („tool“) und Felder, siehe server/src/projects/learningapps.ts

export interface LearningAppData {
  tool: string;
  title: string;
  tasktext: string;
  fields: Record<string, string>;
}

/** Name der Vorlagen, wie LearningApps sie nennt */
export const LA_TOOLS: Record<string, string> = {
  '1': 'Kollektion', '5': 'Gruppen-Puzzle', '38': 'Wortgitter', '40': 'Kreuzworträtsel', '45': 'Wörterraten', '70': 'Einfache Reihenfolge', '71': 'Paare zuordnen', '72': 'Zahlenstrahl', '74': 'Freie Textantwort', '77': 'Multiple-Choice-Quiz', '83': 'Zuordnung auf Bild', '86': 'Gruppenzuordnung', '92': 'Einordnungsspiel', '93': 'Wo liegt was?', '100': 'Audio/Video mit Einblendungen', '108': 'Schätzen', '111': 'App-Matrix', '119': 'Sequenz bzw. Ordnung', '124': 'Zuordnungsgitter', '140': 'Lückentext', '143': 'Quiz mit Eingabe', '148': 'Markieren im Text', '270': 'Zuordnungstabelle', '301': 'Millionenspiel', '375': 'Gruppeneinordnung', '551': 'Tabelle ausfüllen', '888': 'Pferderennen', '904': 'Paare-Spiel', '1010': 'Abstimmung',
};

/** Quellenangaben der Bilder einer App (während fromLearningApp läuft) */
let laCredits: Set<string> | null = null;

/** Feldwert „art|inhalt|…“: text, image (Adresse|Unterschrift), speech (Text|Sprache), audio, video */
function laMedia(v: string | undefined, lost: Set<string>): { text: string; img?: string } {
  if (!v) return { text: '' };
  const parts = v.split('|');
  const kind = parts[0];
  switch (kind) {
    case 'text':
      return { text: plain(parts[1]) };
    case 'image': {
      // Bildunterschrift; Quellen- und Lizenzangaben (Adressen, „CC BY“, „GFDL“) gehören nicht aufs Kärtchen
      const cap = plain(parts[2]);
      const credit = /https?:\/\/|www\.|\b(CC[ -]?BY|CC0|GFDL|Public Domain|Wikimedia|Lizenz|License|Quelle:|Foto:|©)/i.test(cap);
      if (credit) {
        lost.add('Bildquellen stehen in der Einleitung');
        laCredits?.add(cap);
      }
      return { text: credit ? '' : cap, img: /^https?:\/\//.test(parts[1] ?? '') ? parts[1] : undefined };
    }
    case 'speech':
      lost.add('Vorlesen fällt weg, der Text bleibt');
      return { text: plain(parts[1]) };
    case 'audio':
      lost.add('Töne fehlen, bitte neu einfügen');
      return { text: plain(parts[2]) };
    case 'video':
      lost.add('Videos fehlen');
      return { text: 'Video' };
    default:
      return { text: plain(v) };
  }
}
const laItem = (v: string | undefined, lost: Set<string>): Item => {
  const m = laMedia(v, lost);
  return it(m.text, m.img);
};
const laFilled = (x: Item) => !!(x.text || x.img);
/** Nummern n, für die es ein Feld prefix+n(+suffix) gibt, aufsteigend */
function laNums(f: Record<string, string>, re: RegExp): number[] {
  const out = new Set<number>();
  for (const k of Object.keys(f)) {
    const m = re.exec(k);
    if (m && f[k]) out.add(Number(m[1]));
  }
  return [...out].sort((a, b) => a - b);
}
/** sinnvolle Teilung für einen Strahl: etwa zehn Striche */
function niceStep(span: number): number {
  const raw = span / 10;
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw) ?? p * 10;
}

export function fromLearningApp(app: LearningAppData): ImportResult {
  const f = app.fields;
  const name = LA_TOOLS[app.tool] ?? `Vorlage ${app.tool}`;
  const task = plain(app.tasktext);
  const tasks: Task[] = [];
  const notes: ImportNote[] = [];
  const lost = new Set<string>();
  laCredits = new Set<string>();
  const done = (what: string, extra: string[] = []) => {
    const why = [...extra, ...lost];
    notes.push(why.length ? { level: 'part', what, why: why.join(', ') } : { level: 'ok', what });
    lost.clear();
  };
  const skip = (why: string) => notes.push({ level: 'skip', what: name, why });
  let intro = '';

  switch (app.tool) {
    case '71':
    case '124':
    case '904': {
      const [a, b, re] = app.tool === '71' ? ['v1_', 'v2_', /^v1_(\d+)$/] : app.tool === '124' ? ['content_u', 'content_d', /^content_u(\d+)$/] : ['media', '', /^media(\d+)_1$/];
      const pairs = laNums(f, re as RegExp)
        .map((n) => (app.tool === '904' ? { id: uid(), a: laItem(f[`media${n}_1`], lost), b: laItem(f[`media${n}_2`], lost) } : { id: uid(), a: laItem(f[`${a}${n}`], lost), b: laItem(f[`${b}${n}`], lost) }))
        .filter((p) => laFilled(p.a) && laFilled(p.b));
      tasks.push({ id: uid(), type: 'pairs', prompt: task || 'Ordne zu, was zusammengehört.', pairs });
      done(`${name} → Paare zuordnen (${pairs.length} Paare)`, app.tool === '904' ? ['Memory-Spiel wird zum Zuordnen'] : []);
      break;
    }
    case '86':
    case '5':
    case '375': {
      const tool375 = app.tool === '375';
      const nums = laNums(f, tool375 ? /^kategorie(\d+)$/ : /^cluster(\d+)$/);
      const groups = nums
        .map((n) => ({
          id: uid(),
          title: laMedia(f[tool375 ? `kategorie${n}` : `cluster${n}`], lost).text,
          items: laNums(f, new RegExp(`^${tool375 ? `kat${n}_` : `v${n}_`}(\\d+)$`))
            .map((m) => laItem(f[tool375 ? `kat${n}_${m}` : `v${n}_${m}`], lost))
            .filter(laFilled),
        }))
        .filter((g) => g.title || g.items.length);
      tasks.push({ id: uid(), type: 'groups', prompt: task || 'Ordne die Kärtchen den Gruppen zu.', groups });
      done(`${name} → Gruppen zuordnen (${groups.length} Gruppen)`, app.tool === '5' && f.mediaurl ? ['Bild oder Video im Hintergrund fällt weg'] : []);
      break;
    }
    case '70':
    case '119': {
      const tool70 = app.tool === '70';
      const nums = laNums(f, tool70 ? /^c_(\d+)$/ : /^content(\d+)$/);
      const items = nums.map((n) => laItem(f[tool70 ? `c_${n}` : `content${n}`], lost)).filter(laFilled);
      const fixed = !tool70 && nums.some((n) => f[`defined${n}`] === 'true');
      const ends = !tool70 && (f.textLeft || f.textRight) ? `${plain(f.textLeft)} … ${plain(f.textRight)}`.trim() : '';
      tasks.push({ id: uid(), type: 'order', prompt: [task || 'Bringe die Kärtchen in die richtige Reihenfolge.', ends].filter(Boolean).join('\n'), items, shuffle: true });
      done(`${name} → Reihenfolge (${items.length} Kärtchen)`, fixed ? ['vorgegebene Kärtchen werden mitsortiert'] : []);
      break;
    }
    case '92': {
      for (const n of laNums(f, /^answers(\d+)$/)) {
        const items = laMedia(f[`answers${n}`], lost)
          .text.split(';')
          .map((x) => x.trim())
          .filter(Boolean)
          .map((x) => it(x));
        if (items.length < 2) continue;
        const topic = laMedia(f[`topic${n}`], lost).text;
        const from = laMedia(f[`from${n}`], lost).text;
        const to = laMedia(f[`to${n}`], lost).text;
        tasks.push({ id: uid(), type: 'order', prompt: [topic, from || to ? `Von „${from}“ bis „${to}“` : ''].filter(Boolean).join('\n'), items });
      }
      if (task) intro = task;
      done(`${name} → ${tasks.length} × Reihenfolge`);
      break;
    }
    case '77':
    case '888':
    case '301': {
      const qs: { q: string; a: string[]; right: (m: number) => boolean }[] = [];
      if (app.tool === '77') {
        for (const n of laNums(f, /^question(\d+)$/)) qs.push({ q: `question${n}`, a: laNums(f, new RegExp(`^answer${n}_(\\d+)$`)).map((m) => `answer${n}_${m}`), right: (m) => f[`right${n}_${m}`] === 'true' });
      } else if (app.tool === '888') {
        for (const n of laNums(f, /^q(\d+)$/)) qs.push({ q: `q${n}`, a: laNums(f, new RegExp(`^a${n}_(\\d+)$`)).map((m) => `a${n}_${m}`), right: (m) => m === 1 });
      } else {
        for (const k of Object.keys(f).filter((x) => /^level\d+_q\d+$/.test(x) && laMedia(f[x], lost).text)) {
          const [, L, n] = /^level(\d+)_q(\d+)$/.exec(k)!;
          qs.push({ q: k, a: laNums(f, new RegExp(`^level${L}_a${n}_(\\d+)$`)).map((m) => `level${L}_a${n}_${m}`), right: (m) => m === 1 });
        }
      }
      for (const x of qs) {
        const qm = laMedia(f[x.q], lost);
        const options = x.a
          .map((k) => ({ k, m: laMedia(f[k], lost), n: Number(k.split('_').pop()) }))
          .filter((o) => o.m.text || o.m.img)
          .map((o) => ({ text: o.m.text, img: o.m.img, ok: x.right(o.n) }));
        if (!qm.text && !qm.img) continue;
        if (!options.some((o) => o.ok)) continue;
        tasks.push(choiceTask(qm.text, options, qm.img ? { img: qm.img } : {}));
      }
      if (task) intro = task;
      done(`${name} → ${tasks.length} × Auswahl`, app.tool === '301' ? ['Stufen des Spiels fallen weg'] : app.tool === '888' ? ['Wettrennen fällt weg'] : []);
      break;
    }
    case '140': {
      const mode = /auswahl|liste/i.test(f.type ?? '') ? 'list' : /zieh|drag/i.test(f.type ?? '') ? 'bank' : 'type';
      let anyAlt = false;
      const text = clozeText(plain(f.clozetext ?? '')).replace(/-(\d+)-/g, (m, n: string) => {
        const vals = (f[`cloze${n}`] ?? '')
          .split(';')
          .map((x) => gapText(x))
          .filter(Boolean);
        if (!vals.length) return m;
        if (mode === 'list' && vals.length > 1) {
          anyAlt = true;
          return gapSource({ answers: [vals[0]], wrong: vals.slice(1) });
        }
        return gapSource({ answers: mode === 'type' ? vals : [vals[0]], wrong: [] });
      });
      const title = laMedia(f.titel, lost);
      const sub = laMedia(f.untertitel, lost);
      tasks.push({ id: uid(), type: 'cloze', prompt: [task, title.text, sub.text].filter(Boolean).join('\n'), img: title.img ?? sub.img, text, gapMode: mode === 'list' ? (anyAlt ? 'pick' : 'bank') : mode, exact: f.casesense === 'true' });
      if (!tasks[0].img) delete tasks[0].img;
      done(`${name}${mode === 'list' && !anyAlt ? ' (Auswahl aus Liste → Wörter einsetzen)' : ''}`);
      break;
    }
    case '143':
    case '74':
    case '45': {
      const [q, a, re] = app.tool === '143' ? ['question', 'answer', /^question(\d+)$/] : app.tool === '74' ? ['content', 'solution', /^content(\d+)$/] : ['h', 'b', /^h(\d+)$/];
      for (const n of laNums(f, re as RegExp)) {
        const qm = laMedia(f[`${q}${n}`], lost);
        const answers = (f[`${a}${n}`] ?? '')
          .split(';')
          .map((x) => gapText(plain(x)))
          .filter(Boolean);
        if (!answers.length) continue;
        tasks.push({ id: uid(), type: 'cloze', prompt: qm.text, ...(qm.img ? { img: qm.img } : {}), text: gapSource({ answers, wrong: [] }), gapMode: 'type' });
      }
      if (task) intro = task;
      done(`${name} → ${tasks.length} × Lücke zum Eintippen`, [...(app.tool === '45' ? ['Buchstabenraten wird zum Eintippen'] : []), ...(Object.keys(f).some((k) => /^feedback\d+bad$/.test(k) && f[k]) ? ['Rückmeldungen je Frage weggelassen'] : [])]);
      break;
    }
    case '40': {
      const lines = laNums(f, /^word(\d+)$/)
        .map((n) => ({ hint: laMedia(f[`hint${n}`], lost), word: gapText(laMedia(f[`word${n}`], lost).text) }))
        .filter((x) => x.word);
      tasks.push({ id: uid(), type: 'cloze', prompt: task || 'Finde die Wörter.', text: lines.map((x) => `${clozeText(x.hint.text || '…')}: ${gapSource({ answers: [x.word], wrong: [] })}`).join('\n'), gapMode: 'type' });
      done(`${name} → Lückentext (${lines.length} Wörter)`, ['das Rätselgitter fällt weg, Hinweis und Wort stehen untereinander', ...(lines.some((x) => x.hint.img) ? ['Bilder als Hinweis fehlen'] : [])]);
      break;
    }
    case '72': {
      const min = Number(f.min);
      const max = Number(f.max);
      const items = laNums(f, /^v(\d+)$/)
        .map((n) => ({ ...laItem(f[`v${n}`], lost), value: Number(f[`v${n}_w`]) }))
        .filter((x) => laFilled(x) && Number.isFinite(x.value));
      if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min || !items.length) {
        skip('Bereich oder Werte des Strahls fehlen');
        break;
      }
      const ints = items.every((x) => Number.isInteger(x.value)) && Number.isInteger(min) && Number.isInteger(max);
      const year = ints && min >= -5000 && max <= 2200 && max - min >= 50;
      tasks.push({ id: uid(), type: 'timeline', prompt: task, line: { min, max, step: ints ? Math.max(1, niceStep(max - min)) : niceStep(max - min), tol: 0, marks: true, kind: year ? 'year' : 'number' }, lineItems: items });
      done(`${name} → Zeit- und Zahlenstrahl (${items.length} Kärtchen)`);
      break;
    }
    case '83':
    case '93': {
      const img = laMedia(f[app.tool === '83' ? 'baseimage' : 'mapimage'], lost).img;
      if (!img) {
        skip('Bild fehlt');
        break;
      }
      const spots: Spot[] = laNums(f, /^m(\d+)pos$/)
        .map((n) => {
          const [x, y] = (f[`m${n}pos`] ?? '').split(';').map(Number);
          const label = laMedia(f[app.tool === '83' ? `m${n}lsg` : `m${n}txt`], lost).text;
          return { id: uid(), x: Math.max(0, Math.min(94, x - 3)), y: Math.max(0, Math.min(94, y - 3)), w: 6, h: 6, label };
        })
        .filter((s) => Number.isFinite(s.x) && Number.isFinite(s.y) && s.label);
      // LearningApps zeigt bei „Zuordnung auf Bild“ Ortsmarken mit einer Auswahl: als Marker übernehmen
      const pins: Partial<Task> = app.tool === '83' ? { spotView: 'pins', ...(/alle/i.test(f.splitMode ?? '') ? { pinChoices: 0 } : {}) } : {};
      tasks.push({ id: uid(), type: 'hotspot', prompt: task || (app.tool === '83' ? 'Wähle an jeder Marke den passenden Begriff.' : 'Finde die Stellen auf dem Bild.'), image: img, spots, spotMode: app.tool === '83' ? 'place' : 'find', ...pins });
      done(`${name} → Bild markieren (${spots.length} Stellen)`, ['Punkte werden zu kleinen Rahmen, bitte Größe prüfen']);
      break;
    }
    case '551': {
      // Tabelle ausfüllen: Kopfzeile und erste Spalte vorgegeben, die übrigen Zellen werden Lücken
      const rows = laNums(f, /^content_(\d+)_1$/);
      const cols = (r: number) => laNums(f, new RegExp(`^content_${r}_(\\d+)$`));
      const head = f.fixedRow1 !== 'false' && rows.length ? rows[0] : null;
      const lines = rows
        .filter((r) => r !== head)
        .map((r) => cols(r).map((c, i) => (i === 0 && f.fixedColumn1 !== 'false' ? clozeText(plain(f[`content_${r}_${c}`])) : gapSource({ answers: [gapText(plain(f[`content_${r}_${c}`]))], wrong: [] }))).join('   '));
      const headLine = head !== null ? cols(head).map((c) => plain(f[`content_${head}_${c}`])).join(' | ') : '';
      tasks.push({ id: uid(), type: 'cloze', prompt: [task, headLine].filter(Boolean).join('\n'), text: lines.join('\n'), gapMode: 'type' });
      done(`${name} → Lückentext (eine Zeile je Tabellenzeile)`, ['die Tabelle wird zu Zeilen mit Lücken']);
      break;
    }
    case '270':
      skip('Tabellen zum Zuordnen gibt es in Übungen nicht; mit „Gruppen zuordnen“ oder „Paare zuordnen“ nachbauen');
      break;
    case '148':
      skip('Wörter markieren gibt es in Übungen noch nicht');
      break;
    case '108':
      skip('Schätzen mit Spielraum gibt es in Übungen nicht; mit dem Zahlenstrahl nachbauen');
      break;
    case '111':
    case '1':
      skip('Sammlung mehrerer Apps: bitte die einzelnen Apps importieren');
      break;
    case '38':
      skip('Wortgitter gibt es in Übungen nicht');
      break;
    case '100':
      skip('Videos mit Einblendungen gibt es in Übungen nicht');
      break;
    case '1010':
      skip('Abstimmungen gibt es in Übungen nicht');
      break;
    default:
      skip('diese Vorlage kennt der Import noch nicht');
  }
  // Hintergrund der App (backgroundImage „image|Adresse|…“, ggf. Farbe) gilt für jede übernommene Aufgabe
  const bgImg = f.backgroundImage ? laMedia(f.backgroundImage, new Set()).img : undefined;
  const bgCol = [f.backgroundColor, f.bgcolor, f.backgroundcolor].map((c) => (c ?? '').trim()).find((c) => /^#?[0-9a-f]{6}$/i.test(c));
  if (bgImg || bgCol) for (const t of tasks) t.bg = { ...(bgImg ? { img: bgImg } : {}), ...(bgCol ? { color: bgCol.startsWith('#') ? bgCol : `#${bgCol}` } : {}) };
  // leere Aufgaben (z. B. ohne Kärtchen) nicht einfügen
  const keep = tasks.filter((t) => (t.pairs?.length ?? 1) && (t.groups?.length ?? 1) && (t.items?.length ?? 1) && (t.options?.length ?? 1) && (t.spots?.length ?? 1));
  if (keep.length < tasks.length && notes.at(-1)) notes.push({ level: 'skip', what: `${tasks.length - keep.length} leere Aufgaben`, why: 'ohne Inhalt weggelassen' });
  const credits = [...laCredits];
  laCredits = null;
  if (credits.length) intro = [intro, `Bildquellen: ${credits.join('; ')}`].filter(Boolean).join('\n\n');
  return { source: 'LearningApps', title: app.title, intro, tasks: keep, notes };
}
