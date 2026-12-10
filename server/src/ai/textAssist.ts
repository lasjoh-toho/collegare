/**
 * KI-Hilfe beim Schreiben (Wunsch Jo, 10. Dezember 2026):
 *   - Lehrkräfte lassen sich beim Erstellen und Überarbeiten von Inhalten helfen (Verwendung „write“), wenn eine
 *     Karte dafür eingerichtet ist und die Administration es im Rahmen erlaubt.
 *   - Sprachrichtigkeit (Verwendung „spelling“): Rechtschreibung, Zeichensetzung, Grammatik. Für Lernende nur, wenn
 *     Administration und Lehrkraft es zulassen; die Lehrkraft entscheidet, ob Lernende die Verbesserung sehen oder nur
 *     die Fehlerart mit Hinweis (wie in Autogra.fi: Hinweise an Lernende verraten die Lösung nicht).
 * Platzierung der Fehler wie in Autogra.fi (AiSpelling, MarkDraft::place): die KI nennt die Stelle wörtlich mit ein
 * paar Wörtern davor, der Server sucht sie im Text. Nie Zeichenpositionen vom Modell.
 */
import type { ModelCard } from './modelCards.js';
import { answerJson, OcrError } from './ocr.js';

export interface ChatResult {
  content: string;
  tokensIn: number;
  tokensOut: number;
  ms: number;
}

/** Eine Textanfrage an eine Karte (Ollama oder OpenAI-kompatibel/Gemini); Fehler als OcrError mit Wortlaut für die Oberfläche */
export async function chatText(card: ModelCard, system: string, user: string, opts: { json: boolean; maxTokens: number; temperature?: number }, fetchFn: typeof fetch = fetch, timeoutMs = 180_000): Promise<ChatResult> {
  const started = Date.now();
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const temperature = opts.temperature ?? 0.2;
  let url: string;
  let body: unknown;
  if (card.type === 'ollama') {
    url = card.url + '/api/chat';
    body = {
      model: card.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      stream: false,
      ...(opts.json ? { format: 'json' } : {}),
      think: card.think,
      options: { temperature, num_ctx: 8192, num_predict: opts.maxTokens + (card.think ? 8192 : 0) },
    };
  } else {
    url = card.url + '/chat/completions';
    if (card.apiKey) headers.authorization = 'Bearer ' + card.apiKey;
    body = {
      model: card.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      temperature,
      max_tokens: opts.maxTokens,
      ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
    };
  }
  let res: Response;
  try {
    res = await fetchFn(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    const timeout = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    throw new OcrError(timeout ? 'Der KI-Dienst hat nicht rechtzeitig geantwortet.' : `Der KI-Dienst ist nicht erreichbar (${card.name}).`);
  }
  const raw = await res.text();
  if (res.status === 429) throw new OcrError('Der KI-Dienst ist gerade ausgelastet. Bitte in einer Minute noch einmal.', 429);
  if (!res.ok) {
    let msg = raw.slice(0, 200);
    try {
      const j = JSON.parse(raw);
      msg = String(j?.error?.message ?? j?.error ?? msg).slice(0, 200);
    } catch {
      /* Text */
    }
    throw new OcrError(`Der KI-Dienst meldet einen Fehler (${res.status}): ${msg}`);
  }
  let r: any;
  try {
    r = JSON.parse(raw);
  } catch {
    throw new OcrError('Die Antwort des KI-Dienstes ist unverständlich.');
  }
  const content: unknown = card.type === 'ollama' ? r?.message?.content : r?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new OcrError('Leere Antwort des KI-Dienstes.');
  return {
    content: content.replace(/<think>[\s\S]*?(<\/think>|$)/g, ''),
    tokensIn: Number(card.type === 'ollama' ? r?.prompt_eval_count : r?.usage?.prompt_tokens) || 0,
    tokensOut: Number(card.type === 'ollama' ? r?.eval_count : r?.usage?.completion_tokens) || 0,
    ms: Date.now() - started,
  };
}

// ---- Schreiben (Lehrkräfte) ----

export const WRITE_ACTIONS = ['verbessern', 'kuerzen', 'einfacher', 'ausfuehrlicher', 'aufgaben', 'frei'] as const;
export type WriteAction = (typeof WRITE_ACTIONS)[number];

const ACTION_TEXT: Record<Exclude<WriteAction, 'frei'>, string> = {
  verbessern: 'Überarbeite den Text: klarer, verständlicher und sprachlich richtig. Inhalt, Aussage und Länge bleiben ungefähr gleich.',
  kuerzen: 'Kürze den Text auf etwa die Hälfte. Das Wichtigste bleibt erhalten.',
  einfacher: 'Schreibe den Text in einfacherer Sprache für Schülerinnen und Schüler: kurze Sätze, gebräuchliche Wörter; Fachbegriffe bleiben, werden aber kurz erklärt.',
  ausfuehrlicher: 'Schreibe den Text ausführlicher: erkläre genauer, ergänze ein passendes Beispiel. Erfinde keine Fakten, Zahlen oder Zitate.',
  aufgaben: 'Formuliere zu dem Text drei Aufgaben für Schülerinnen und Schüler mit Operatoren aus verschiedenen Anforderungsbereichen (z. B. nennen, erläutern, beurteilen). Eine Aufgabe je Absatz.',
};

export const WRITE_SYSTEM =
  'Du unterstützt eine Lehrkraft beim Erstellen und Überarbeiten von Unterrichtsmaterial (Arbeitsblätter, Lernseiten, Aufgaben, Karten). ' +
  'Antworte ausschließlich mit dem fertigen Text, ohne Einleitung, ohne Erklärung, ohne Anführungszeichen um den Text. ' +
  'Schreibe in der Sprache des Ausgangstextes, ohne Ausgangstext auf Deutsch. Absätze trennst du mit einer Leerzeile. ' +
  'Keine Markdown-Auszeichnung (keine Sternchen, Rauten oder Tabellen); Aufzählungen mit „- “ am Zeilenanfang sind erlaubt. ' +
  'Erfinde keine Quellen und keine Zitate. Wenn du etwas nicht sicher weißt, lass es weg.';

export function writePrompt(action: WriteAction, text: string, instruction: string, ctx: { subject?: string | null; topic?: string }): string {
  const parts: string[] = [];
  if (ctx.subject) parts.push(`Fach: ${ctx.subject}`);
  if (ctx.topic) parts.push(`Thema des Projekts: ${ctx.topic.slice(0, 600)}`);
  const task = action === 'frei' ? instruction.trim() : ACTION_TEXT[action] + (instruction.trim() ? ' Zusätzlich: ' + instruction.trim() : '');
  parts.push(`Auftrag: ${task}`);
  if (text.trim()) parts.push(`Text:\n<<<\n${text}\n>>>`);
  else parts.push('Es gibt noch keinen Text: schreibe ihn neu.');
  return parts.join('\n\n');
}

/** Antwort des Modells säubern: Codezäune, Rahmen <<< >>>, Anführungszeichen um alles, Sternchen-Fettdruck */
export function cleanWrite(answer: string): string {
  let t = answer.replace(/\r\n?/g, '\n').trim();
  t = t.replace(/^```[a-z]*\s*\n?|\n?```$/g, '').trim();
  t = t.replace(/^<<<\s*\n?|\n?>>>$/g, '').trim();
  if (/^[„"»][\s\S]*[“"«]$/.test(t) && !/[„"»“«]/.test(t.slice(1, -1))) t = t.slice(1, -1).trim();
  t = t.replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/^#{1,6}\s+/gm, '');
  return t.replace(/\n{3,}/g, '\n\n');
}

// ---- Sprachrichtigkeit ----

export const SPELL_TYPES = { R: 'Rechtschreibung', Z: 'Zeichensetzung', Gr: 'Grammatik' } as const;
export type SpellType = keyof typeof SPELL_TYPES;

export const SPELL_SYSTEM =
  'Du prüfst einen Text auf Sprachrichtigkeit: Rechtschreibung (R), Zeichensetzung (Z) und Grammatik (Gr). ' +
  'Stil, Ausdruck und Inhalt bewertest du nicht. Melde nur sichere Fehler. ' +
  'Für jeden Fehler: "zitat" = die fehlerhafte Stelle wörtlich und genau so, wie sie im Text steht (ein bis wenige Wörter; bei fehlendem Komma das Wort vor der Stelle), ' +
  '"davor" = bis zu drei Wörter unmittelbar vor dem Zitat (wörtlich, leer am Textanfang), "korrektur" = die richtige Schreibung des Zitats, ' +
  '"art" = R, Z oder Gr, "hinweis" = ein kurzer Satz, welche Regel gilt, ohne die richtige Lösung zu nennen. ' +
  'Antworte ausschließlich als JSON: {"fehler": [{"zitat": "…", "davor": "…", "korrektur": "…", "art": "R", "hinweis": "…"}]}. Ohne Fehler: {"fehler": []}.';

export interface SpellMatch {
  start: number;
  end: number;
  quote: string;
  type: SpellType;
  /** Verbesserung; fehlt, wenn Lernende nur Hinweise sehen sollen */
  fix?: string;
  hint: string;
}

/** Text in Stücke bis etwa max Zeichen an Absatz- oder Satzgrenzen; jedes Stück mit seinem Anfang im Ganzen */
export function chunks(text: string, max = 2500): { at: number; text: string }[] {
  const out: { at: number; text: string }[] = [];
  let at = 0;
  while (at < text.length) {
    let end = Math.min(text.length, at + max);
    if (end < text.length) {
      const slice = text.slice(at, end);
      const cut = Math.max(slice.lastIndexOf('\n'), slice.lastIndexOf('. '));
      if (cut > max / 3) end = at + cut + 1;
    }
    out.push({ at, text: text.slice(at, end) });
    at = end;
  }
  return out;
}

/** Stelle des Zitats im Text finden: erst mit den Wörtern davor, sonst das erste noch freie Vorkommen */
export function place(text: string, quote: string, before: string, taken: [number, number][]): [number, number] | null {
  if (!quote) return null;
  const free = (s: number, e: number) => !taken.some(([a, b]) => s < b && e > a);
  const letter = /[\p{L}\p{N}]/u;
  // ganze Wörter: „das“ nicht mitten in „dass“ (beginnt oder endet das Zitat mit einem Buchstaben, darf davor bzw. danach keiner stehen)
  const whole = (s: number, e: number) => (!letter.test(quote[0]) || !letter.test(text[s - 1] ?? '')) && (!letter.test(quote[quote.length - 1]) || !letter.test(text[e] ?? ''));
  const all: number[] = [];
  for (let j = text.indexOf(quote); j >= 0; j = text.indexOf(quote, j + 1)) if (free(j, j + quote.length)) all.push(j);
  const ok = all.filter((j) => whole(j, j + quote.length));
  const pool = ok;
  const b = before.trim();
  if (b) {
    for (let i = text.indexOf(b); i >= 0; i = text.indexOf(b, i + 1)) {
      const from = i + b.length;
      const j = pool.find((x) => x >= from && x - from <= 3);
      if (j !== undefined) return [j, j + quote.length];
    }
  }
  return pool.length ? [pool[0], pool[0] + quote.length] : null;
}

/** Antwort der KI in Treffer verwandeln (Positionen im ganzen Text) */
export function spellMatches(answer: string, text: string, offset: number, taken: [number, number][], showFix: boolean): SpellMatch[] {
  const json = answerJson(answer);
  const list = json && Array.isArray(json.fehler) ? json.fehler : json && Array.isArray(json.errors) ? json.errors : [];
  const out: SpellMatch[] = [];
  for (const raw of list.slice(0, 80)) {
    if (!raw || typeof raw !== 'object') continue;
    const f = raw as Record<string, unknown>;
    const quote = String(f.zitat ?? f.quote ?? '');
    const fix = String(f.korrektur ?? f.correction ?? '');
    if (!quote || quote === fix) continue;
    const at = place(text, quote, String(f.davor ?? f.before ?? ''), taken.map(([a, b]) => [a - offset, b - offset]));
    if (!at) continue;
    const art = String(f.art ?? f.type ?? 'R');
    const type: SpellType = art === 'Z' || art === 'Gr' ? art : 'R';
    let hint = String(f.hinweis ?? f.hint ?? '').trim().slice(0, 300);
    // Hinweise für Lernende verraten die Lösung nicht (wie Autogra.fi)
    if (!showFix && fix && hint.toLowerCase().includes(fix.toLowerCase())) hint = '';
    const m: SpellMatch = { start: at[0] + offset, end: at[1] + offset, quote, type, hint: hint || SPELL_TYPES[type] };
    if (showFix) m.fix = fix;
    taken.push([m.start, m.end]);
    out.push(m);
  }
  return out;
}
