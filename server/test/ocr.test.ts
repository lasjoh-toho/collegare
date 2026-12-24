import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { answerJson, PLAIN_NUM_CTX, PLAIN_PROMPT, plainText } from '../src/ai/ocr.js';
import { buildApp, type App } from '../src/app.js';
import { createServices, type Services } from '../src/services.js';

type J = Record<string, any>;
const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');

describe('Antwort der KI lesen', () => {
  it('JSON aus Denkteil und Codeblock lösen', () => {
    expect(answerJson('<think>hm</think>\n```json\n{"text":"Hallo"}\n```')).toEqual({ text: 'Hallo' });
    expect(answerJson('Hier: {"text":"a\\nb"} fertig')).toEqual({ text: 'a\nb' });
    expect(answerJson('kein json')).toBeNull();
  });
  it('freie Antwort (Nanonets) als Notiztext: Seitenzahl, Bildbeschreibung und Tags weg, Tabelle als Zeilen', () => {
    const a =
      '<page_number>3</page_number>\nLiebe Tante,\n<img>Eine Zeichnung eines Hauses</img>\nwie geht es dir?\n\n\n\n' +
      '<table><tr><th>Jahr</th><th>Preis</th></tr><tr><td>1923</td><td>1 Bio. &amp; mehr</td></tr></table>\n<watermark>KOPIE</watermark>';
    expect(plainText(a)).toBe('Liebe Tante,\n\nwie geht es dir?\n\nJahr | Preis\n1923 | 1 Bio. & mehr');
    expect(plainText('```markdown\nHallo\n```')).toBe('Hallo');
  });
});

describe('KI-Modellkarten und Texterkennung', () => {
  let app: App;
  let s: Services;
  let base: string;
  const calls: { url: string; body: J; auth?: string }[] = [];
  let answer: () => Response = () => new Response(JSON.stringify({ choices: [{ message: { content: '{"text":"Liebe Tante,\\nwie geht es dir?"}' } }], usage: { prompt_tokens: 900, completion_tokens: 12 } }));
  const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith('http://127.0.0.1')) return fetch(url, init);
    calls.push({ url: u, body: JSON.parse(String(init?.body)), auth: (init?.headers as Record<string, string>)?.authorization });
    return answer();
  }) as typeof fetch;

  beforeEach(async () => {
    calls.length = 0;
    s = await createServices({ databaseUrl: 'sqlite::memory:', appUrl: 'http://localhost/collegare', cookieSecure: false, accessCodeDays: 14 }, Date.now, fakeFetch);
    app = await buildApp({ services: s });
    await app.http.listen({ port: 0, host: '127.0.0.1' });
    base = `http://127.0.0.1:${(app.http.server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    await app.http.close();
  });

  async function call(method: string, path: string, token?: string, body?: unknown, raw?: Buffer) {
    const res = await fetch(base + path, {
      method,
      headers: { ...(raw ? { 'content-type': 'application/octet-stream' } : body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as J };
  }

  async function setup() {
    const aid = await s.accounts.create('admin', 'Admin', 'geheim-geheim');
    await s.users.grant(aid, await s.contexts.system(), 'admin');
    const at = (await call('POST', '/api/auth/login', undefined, { login: 'admin', password: 'geheim-geheim' })).json.token as string;
    await call('POST', '/api/admin/teachers', at, { login: 'mue', name: 'Frau Müller', password: 'passwort-123' });
    const t = (await call('POST', '/api/auth/login', undefined, { login: 'mue', password: 'passwort-123' })).json.token as string;
    const course = (await call('POST', '/api/courses', t, { title: 'S1' })).json.id as number;
    const project = (await call('POST', '/api/projects', t, { courseId: course, title: 'Weimar' })).json.id as number;
    const ids = (await call('POST', `/api/projects/${project}/students`, t, { names: ['Anna'] })).json.ids as number[];
    const g = (await call('POST', `/api/projects/${project}/groups`, t, { title: 'Inflation' })).json.id;
    await call('POST', `/api/projects/${project}/moves`, t, { userId: ids[0], groupId: g, position: 0 });
    const codes = (await call('POST', `/api/projects/${project}/access-codes`, t, { userIds: ids })).json.codes as J[];
    const anna = (await call('POST', '/api/access/redeem', undefined, { code: codes[0].code, name: codes[0].name })).json.token as string;
    return { at, t, project, anna, scope: 'g' + g };
  }

  it('Karten anlegen, Schlüssel bleibt geheim, Export und Import wie Autogra.fi', async () => {
    const { at, t } = await setup();
    expect((await call('GET', '/api/admin/ki-karten', t)).status).toBe(403);
    expect((await call('POST', '/api/admin/ki-karten', at, { name: 'Gemini', type: 'gemini', model: 'gemini-2.5-flash' })).json.error).toMatch(/Schlüssel/);
    expect((await call('POST', '/api/admin/ki-karten', at, { name: 'X', type: 'openai', url: 'http://mistral.example/v1', model: 'm' })).json.error).toMatch(/Verschlüsselung/);
    const g = await call('POST', '/api/admin/ki-karten', at, { name: 'Gemini', type: 'gemini', model: 'gemini-2.5-flash', apiKey: 'geheim123', uses: ['ocr'] });
    expect(g.json.card).toMatchObject({ hasKey: true, region: 'other', url: 'https://generativelanguage.googleapis.com/v1beta/openai' });
    expect(JSON.stringify(g.json)).not.toContain('geheim123');
    // Ändern ohne Schlüssel lässt ihn stehen
    const u = await call('PUT', `/api/admin/ki-karten/${g.json.card.id}`, at, { name: 'Gemini Flash', type: 'gemini', model: 'gemini-2.5-flash', uses: ['ocr'] });
    expect(u.json.card).toMatchObject({ name: 'Gemini Flash', hasKey: true });

    const exp = (await call('GET', '/api/admin/ki-karten/export', at)).json;
    expect(exp).toMatchObject({ format: 'autografi-modellkarten', version: 1, assigned: { ocr: 0 } });
    expect(JSON.stringify(exp)).not.toContain('geheim123');

    // Datei aus Autogra.fi: LanguageTool fällt weg, Ollama kommt mit, Zuordnung ocr über den Index
    const file = {
      format: 'autografi-modellkarten',
      version: 1,
      cards: [
        { name: 'LT', type: 'languagetool', url: 'http://lt:8010', model: 'LanguageTool', uses: ['languagetool'] },
        { name: 'Qwen', type: 'ollama', url: 'http://ollama.schule:11434', model: 'qwen2.5vl:7b', region: 'self-hosted', uses: ['ocr', 'grading'] },
        { name: 'Gemini Flash', type: 'gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash', uses: [] },
      ],
      assigned: { ocr: 1 },
    };
    const imp = (await call('POST', '/api/admin/ki-karten/import', at, { file })).json;
    expect(imp).toMatchObject({ created: 1, skipped: 2 });
    expect(imp.cards.map((c: J) => [c.name, c.uses])).toEqual([
      ['Gemini Flash', ['ocr']],
      ['Qwen', ['ocr']],
    ]);
    // Vorrang: Qwen nach oben
    const up = (await call('POST', `/api/admin/ki-karten/${imp.cards[1].id}/hoch`, at)).json;
    expect(up.cards[0].name).toBe('Qwen');
    expect((await s.aiCards.forUse('ocr'))?.name).toBe('Qwen');

    // Nanonets aus Autogra.fi: „eine Zeile je Aufruf“ (single_line) wird hier „Antwort als reiner Text“; der Name
    // allein reicht auch. Export trägt beides, damit Autogra.fi die Karte ebenso übernimmt.
    const nano = {
      format: 'autografi-modellkarten',
      cards: [
        { name: 'Nanonets', type: 'ollama', url: 'http://ollama.schule:11434', model: 'yasserrmd/Nanonets-OCR2-3B', single_line: true, uses: ['ocr'] },
        { name: 'Nanonets ohne Angabe', type: 'ollama', url: 'http://ollama.schule:11434', model: 'yasserrmd/Nanonets-OCR2-3B' },
        { name: 'Qwen2', type: 'ollama', url: 'http://ollama.schule:11434', model: 'qwen2.5vl:7b', single_line: null },
      ],
    };
    const ni = (await call('POST', '/api/admin/ki-karten/import', at, { file: nano })).json;
    expect(ni.cards.filter((c: J) => /Nano|Qwen2/.test(c.name)).map((c: J) => [c.name, c.plain])).toEqual([
      ['Nanonets', true],
      ['Nanonets ohne Angabe', true],
      ['Qwen2', false],
    ]);
    const ex2 = (await call('GET', '/api/admin/ki-karten/export', at)).json;
    expect(ex2.cards.find((c: J) => c.name === 'Nanonets')).toMatchObject({ plain: true, single_line: true });
    const sw = await call('PUT', `/api/admin/ki-karten/${ni.cards.find((c: J) => c.name === 'Qwen2').id}`, at, { name: 'Qwen2', type: 'ollama', url: 'http://ollama.schule:11434', model: 'qwen2.5vl:7b', plain: true });
    expect(sw.json.card.plain).toBe(true);
  });

  it('Karte mit „Antwort als reiner Text“ (Nanonets): Anweisung des Modells, kein JSON, ganze Seite', async () => {
    const { at, project, anna } = await setup();
    const prev = answer;
    await call('POST', '/api/admin/ki-karten', at, { name: 'Nanonets', type: 'ollama', url: 'http://ollama.schule:11434', model: 'yasserrmd/Nanonets-OCR2-3B', plain: true, uses: ['ocr'] });
    answer = () => new Response(JSON.stringify({ message: { content: '<page_number>1</page_number>\nLiebe Tante,\nwie geht es dir?' }, prompt_eval_count: 5000, eval_count: 20 }));
    const r = await call('POST', `/api/projects/${project}/notizen/erkennen`, anna, undefined, JPEG);
    expect(r).toMatchObject({ status: 200, json: { text: 'Liebe Tante,\nwie geht es dir?', script: 'hand' } });
    expect(calls[0].url).toBe('http://ollama.schule:11434/api/chat');
    expect(calls[0].body.messages).toHaveLength(1);
    expect(calls[0].body.messages[0]).toMatchObject({ role: 'user', content: PLAIN_PROMPT });
    expect(calls[0].body.messages[0].images).toHaveLength(1);
    expect(calls[0].body.format).toBeUndefined();
    expect(calls[0].body.options.num_ctx).toBe(PLAIN_NUM_CTX);
    // OpenAI-kompatibel (z. B. vLLM): ebenso ohne Systemanweisung und ohne JSON-Vorgabe
    await call('POST', '/api/admin/ki-karten', at, { name: 'vLLM', type: 'openai', url: 'https://vllm.schule.de/v1', model: 'nanonets/Nanonets-OCR2-3B', plain: true, uses: ['ocr'] });
    const list = (await call('GET', '/api/admin/ki-karten', at)).json.cards as J[];
    await call('POST', `/api/admin/ki-karten/${list[1].id}/hoch`, at);
    answer = () => new Response(JSON.stringify({ choices: [{ message: { content: 'Reichsbank' } }] }));
    expect((await call('POST', `/api/projects/${project}/notizen/erkennen`, anna, undefined, JPEG)).json).toEqual({ text: 'Reichsbank', script: 'hand' });
    expect(calls[1].body.messages).toHaveLength(1);
    expect(calls[1].body.response_format).toBeUndefined();
    expect(calls[1].body.messages[0].content[1]).toEqual({ type: 'text', text: PLAIN_PROMPT });
    // leere Antwort bleibt ein Fehler
    answer = () => new Response(JSON.stringify({ choices: [{ message: { content: '<page_number>2</page_number>' } }] }));
    expect((await call('POST', `/api/projects/${project}/notizen/erkennen`, anna, undefined, JPEG)).json.error).toMatch(/keinen Text/);
    answer = prev;
  });

  it('erkennt Text eines Bildes, Lehrkraft kann abschalten, Herkunft im Einfüge-Protokoll', async () => {
    const { at, t, project, anna, scope } = await setup();
    expect((await call('GET', `/api/projects/${project}/texterkennung`, anna)).json).toMatchObject({ available: false, reason: expect.stringMatching(/KI-Dienst/) });
    expect((await call('POST', `/api/projects/${project}/notizen/erkennen`, anna, undefined, JPEG)).status).toBe(403);

    await call('POST', '/api/admin/ki-karten', at, { name: 'Mistral', type: 'openai', url: 'https://api.mistral.ai/v1/chat/completions', model: 'pixtral', apiKey: 'k1', uses: ['ocr'] });
    expect((await call('GET', `/api/projects/${project}/texterkennung`, anna)).json).toEqual({ available: true });
    const r = await call('POST', `/api/projects/${project}/notizen/erkennen`, anna, undefined, JPEG);
    expect(r).toMatchObject({ status: 200, json: { text: 'Liebe Tante,\nwie geht es dir?', script: 'hand' } });
    expect(calls[0].url).toBe('https://api.mistral.ai/v1/chat/completions');
    expect(calls[0].auth).toBe('Bearer k1');
    expect(calls[0].body.messages[1].content[1].image_url.url).toMatch(/^data:image\/jpeg;base64,/);
    // Schriftart aus der Antwort: Druckschrift
    const prev = answer;
    answer = () => new Response(JSON.stringify({ choices: [{ message: { content: '{"text":"Reichsbank","schrift":"druck"}' } }] }));
    expect((await call('POST', `/api/projects/${project}/notizen/erkennen`, anna, undefined, JPEG)).json).toEqual({ text: 'Reichsbank', script: 'print' });
    answer = prev;
    // kein Bild
    expect((await call('POST', `/api/projects/${project}/notizen/erkennen`, anna, undefined, Buffer.from('hallo'))).status).toBe(415);

    // Fehler des Dienstes kommen lesbar an
    answer = () => new Response(JSON.stringify({ error: { message: 'quota exceeded' } }), { status: 429 });
    expect((await call('POST', `/api/projects/${project}/notizen/erkennen`, anna, undefined, JPEG)).json.error).toMatch(/ausgelastet/);
    answer = () => new Response(JSON.stringify({ choices: [{ message: { content: 'Ich kann das nicht lesen.' } }] }));
    expect((await call('POST', `/api/projects/${project}/notizen/erkennen`, anna, undefined, JPEG)).json.error).toMatch(/keinen Text/);

    // Notiz speichern und Erkennung als Herkunft protokollieren
    const note = await s.notes.add(project, scope, (await s.sessions.resolve(anna))!.userId, { kind: 'note', title: 'Brief', body: 'Liebe Tante', source: '', url: null, credit: '', license: '', origin: null } as any);
    expect((await call('POST', `/api/projects/${project}/notizen/${note.id}/erkannt`, anna, { text: 'Liebe Tante,\nwie geht es dir?' })).status).toBe(200);
    const spur = (await call('GET', `/api/projects/${project}/einfuegen/spur?ziel=note:${note.id}`, t)).json;
    expect(spur.pastes).toMatchObject([{ origin: 'hand', text: 'Liebe Tante,\nwie geht es dir?' }]);
    // Notiz mit Bild vermerkt „Scan – Druckschrift“; ohne Bild kein Vermerk; weglassen beim Ändern = bleibt
    const uid = (await s.sessions.resolve(anna))!.userId;
    const file = await s.notes.files!.store(project, scope, 'scan.jpg', JPEG);
    const base0 = { title: 'Zeitung', body: 'Reichsbank', source: '', url: null, credit: '', license: '', origin: null };
    const scanned = await s.notes.add(project, scope, uid, { ...base0, kind: 'hand', file, scan: 'print' } as any);
    expect(scanned.scan).toBe('print');
    expect((await s.notes.update(scanned.id, { ...base0, kind: 'hand', body: 'Reichsbank 1923' } as any, 'group')).scan).toBe('print');
    expect((await s.notes.update(scanned.id, { ...base0, kind: 'hand', scan: 'hand' } as any, 'group')).scan).toBe('hand');
    expect((await s.notes.add(project, scope, uid, { ...base0, kind: 'note', scan: 'hand' } as any)).scan).toBeNull();
    // fremde Notiz: nein
    expect((await call('POST', `/api/projects/${project}/notizen/${note.id}/erkannt`, t, { text: 'x' })).status).toBe(404);

    // Lehrkraft schaltet ab
    const put = await call('PATCH', `/api/projects/${project}`, t, { settings: { notesOcr: false } });
    expect(put.status).toBe(200);
    expect((await call('GET', `/api/projects/${project}/texterkennung`, anna)).json).toMatchObject({ available: false, reason: expect.stringMatching(/Lehrkraft/) });
  });
});
