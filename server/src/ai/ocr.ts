/**
 * Texterkennung für „Bild aufnehmen“ in Notizen und Quellen. Anfrage und Anweisung wie in Autogra.fi
 * (StudentAssist::OCR_SYSTEM, OpenAiCompatibleProvider, OllamaProvider): ein Bild, Antwort als JSON {"text": …};
 * Karten mit „Antwort als reiner Text“ (Nanonets-OCR) bekommen die Anweisung des Modells und antworten frei.
 * Das Bild kommt schon aufbereitet aus dem Browser (Graustufen, Kontrast, verkleinert); gespeichert wird es hier nicht.
 */
import type { ModelCard } from './modelCards.js';

/** Aus Autogra.fi; dazu die Schriftart, damit die Notiz „Scan – Handschrift“ oder „Scan – Druckschrift“ vermerkt
 * (Wunsch Jo, 24. November 2026) */
export const OCR_SYSTEM =
  'Transkribiere den handgeschriebenen oder gedruckten Text auf dem Bild vollständig und exakt, einschließlich aller Fehler. ' +
  'Korrigiere nichts, ergänze nichts, gib keine Kommentare. Unleserliche Stellen markierst du mit [?]. ' +
  'Achte genau auf Umlaute und Akzente (ä, ö, ü, ß, é, è, ç …): Punkte und Striche über einem Buchstaben gehören dazu. ' +
  'Behalte die Zeilenumbrüche des Blattes bei: eine geschriebene Zeile ist eine Zeile im Text. ' +
  'Gib außerdem an, ob der Text überwiegend von Hand geschrieben (hand) oder gedruckt bzw. getippt (druck) ist. ' +
  'Antworte ausschließlich als JSON: {"text": "<Transkription>", "schrift": "hand" | "druck"}';

/**
 * Anweisung für Karten mit „Antwort als reiner Text“: die Anweisung, auf die Nanonets-OCR trainiert ist (aus der
 * Modellbeschreibung bei Hugging Face). Solche Modelle folgen einer eigenen Anweisung schlecht und liefern kein
 * JSON; deshalb keine Systemanweisung, keine JSON-Vorgabe, und der Text kommt so, wie er kommt (Wunsch Jo,
 * 10. Dezember 2026: die in Autogra.fi getestete Nanonets-Karte auch hier für Handschrift nutzen).
 */
export const PLAIN_PROMPT =
  'Extract the text from the above document as if you were reading it naturally. Return the tables in html format. ' +
  'Return the equations in LaTeX representation. If there is an image in the document and image caption is not present, ' +
  'add a small description of the image inside the <img></img> tag; otherwise, add the image caption inside <img></img>. ' +
  'Watermarks should be wrapped in brackets. Ex: <watermark>OFFICIAL COPY</watermark>. ' +
  'Page numbers should be wrapped in brackets. Ex: <page_number>14</page_number> or <page_number>9/14</page_number>. ' +
  'Prefer using ☐ and ☑ for check boxes.';

/** Kontextlänge für Ollama bei ganzen Seiten im Textmodus: ein Bild mit 2000 px Kante sind rund 5000 Bild-Token,
 * mehr als die voreingestellten 4096 von Ollama; sonst schneidet Ollama die Anfrage ab. */
export const PLAIN_NUM_CTX = 16384;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/**
 * Freie Antwort eines Texterkennungsmodells in Notiztext verwandeln: Denkteil und Codezäune weg, Seitenzahlen,
 * Wasserzeichen und Bildbeschreibungen weg (stehen nicht auf dem Blatt geschrieben), HTML-Tabellen als Zeilen mit
 * „ | “ zwischen den Zellen, übrige Tags weg. Markdown (Überschriften, Fettdruck) bleibt, das liest sich als Text.
 */
export function plainText(answer: string): string {
  let t = answer
    .replace(/<think>[\s\S]*?(<\/think>|$)/g, '')
    .replace(/^```[a-z]*\s*$/gim, '')
    .replace(/<(page_number|watermark)>[\s\S]*?<\/\1>/gi, '')
    .replace(/<img\b[^>]*>[\s\S]*?<\/img>/gi, '')
    .replace(/<img\b[^>]*\/?>/gi, '');
  t = t
    .replace(/<\/t[dh]>\s*(?=<t[dh]\b)/gi, ' | ')
    .replace(/<\/tr>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|table|thead|tbody)>/gi, '\n')
    .replace(/<\/?[a-z][a-z0-9]*\b[^>]*>/gi, '')
    .replace(/&(#\d+|[a-z]+);/gi, (m, e: string) => (e[0] === '#' ? String.fromCodePoint(Number(e.slice(1)) || 32) : (ENTITIES[e.toLowerCase()] ?? m)));
  return t
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export type Script = 'hand' | 'print';

export class OcrError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

export interface OcrResult {
  text: string;
  /** Schriftart laut KI; ohne Angabe Handschrift (der häufigere Fall bei „Bild aufnehmen“) */
  script: Script;
  tokensIn: number;
  tokensOut: number;
  ms: number;
}

/** JSON aus der Antwort lösen: Denkteil, Codeblöcke und Text um das Objekt fallen weg (wie Autogra.fi) */
export function answerJson(text: string): Record<string, unknown> | null {
  const t = text
    .replace(/<think>[\s\S]*?(<\/think>|$)/g, '')
    .replace(/^```(?:json)?|```$/gm, '')
    .trim();
  const parse = (s: string) => {
    try {
      const j = JSON.parse(s);
      return j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };
  const direct = parse(t);
  if (direct) return direct;
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  return a >= 0 && b > a ? parse(t.slice(a, b + 1)) : null;
}

export async function recognize(card: ModelCard, image: Buffer, mime: string, fetchFn: typeof fetch = fetch, timeoutMs = 180_000): Promise<OcrResult> {
  const started = Date.now();
  const b64 = image.toString('base64');
  let url: string;
  let body: unknown;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const plain = !!card.plain;
  if (card.type === 'ollama' && plain) {
    url = card.url + '/api/chat';
    body = {
      model: card.model,
      messages: [{ role: 'user', content: PLAIN_PROMPT, images: [b64] }],
      stream: false,
      think: card.think,
      options: { temperature: 0, num_ctx: PLAIN_NUM_CTX, num_predict: 4000 + (card.think ? 8192 : 0) },
    };
  } else if (card.type === 'ollama') {
    url = card.url + '/api/chat';
    body = {
      model: card.model,
      messages: [
        { role: 'system', content: OCR_SYSTEM },
        { role: 'user', content: 'Seite', images: [b64] },
      ],
      stream: false,
      format: 'json',
      think: card.think,
      options: { temperature: 0, num_predict: 4000 + (card.think ? 8192 : 0) },
    };
  } else if (plain) {
    url = card.url + '/chat/completions';
    if (card.apiKey) headers.authorization = 'Bearer ' + card.apiKey;
    body = {
      model: card.model,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } },
            { type: 'text', text: PLAIN_PROMPT },
          ],
        },
      ],
      temperature: 0,
      max_tokens: 4000,
    };
  } else {
    url = card.url + '/chat/completions';
    if (card.apiKey) headers.authorization = 'Bearer ' + card.apiKey;
    body = {
      model: card.model,
      messages: [
        { role: 'system', content: OCR_SYSTEM },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Seite' },
            { type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } },
          ],
        },
      ],
      temperature: 0,
      max_tokens: 4000,
      response_format: { type: 'json_object' },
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
  const tokensIn = Number(card.type === 'ollama' ? r?.prompt_eval_count : r?.usage?.prompt_tokens) || 0;
  const tokensOut = Number(card.type === 'ollama' ? r?.eval_count : r?.usage?.completion_tokens) || 0;
  if (plain) {
    // Schriftart sagt ein solches Modell nicht: Handschrift, der häufigere Fall; im Editor umschaltbar.
    const text = plainText(content);
    if (!text) throw new OcrError('Der KI-Dienst hat keinen Text geliefert. Bitte noch einmal versuchen oder den Text selbst abtippen.');
    return { text, script: 'hand', tokensIn, tokensOut, ms: Date.now() - started };
  }
  const json = answerJson(content);
  const text = json && typeof json.text === 'string' ? json.text : null;
  if (text === null) throw new OcrError('Der KI-Dienst hat keinen Text geliefert. Bitte noch einmal versuchen oder den Text selbst abtippen.');
  return {
    text: text.replace(/\r\n?/g, '\n').trim(),
    script: /^(druck|print)/i.test(String(json?.schrift ?? json?.script ?? '')) ? 'print' : 'hand',
    tokensIn,
    tokensOut,
    ms: Date.now() - started,
  };
}
