import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chunks, cleanWrite, place, spellMatches } from '../src/ai/textAssist.js';
import { buildApp, type App } from '../src/app.js';
import { createServices, type Services } from '../src/services.js';

type J = Record<string, any>;

describe('Sprachrichtigkeit: Stellen finden', () => {
  it('Zitat mit den Wörtern davor, sonst erstes freies Vorkommen', () => {
    const text = 'Ich weis das. Er weis es nicht.';
    expect(place(text, 'weis', 'Er', [])).toEqual([17, 21]);
    expect(place(text, 'weis', '', [[4, 8]])).toEqual([17, 21]);
    expect(place(text, 'fehlt', '', [])).toBeNull();
    // ganzes Wort vor dem Wortteil
    expect(place('Ich weiß, dass das stimmt.', 'das', '', [])).toEqual([15, 18]);
  });
  it('Hinweis für Lernende ohne Lösung, Lehrkraft mit Verbesserung', () => {
    const answer = '{"fehler":[{"zitat":"weis","davor":"Ich","korrektur":"weiß","art":"R","hinweis":"Richtig ist weiß."},{"zitat":"das","davor":"weis","korrektur":"dass","art":"R","hinweis":"Konjunktion oder Artikel?"},{"zitat":"gibts","korrektur":"gibts","art":"R"}]}';
    const text = 'Ich weis das du kommst.';
    const st = spellMatches(answer, text, 100, [], false);
    expect(st).toEqual([
      { start: 104, end: 108, quote: 'weis', type: 'R', hint: 'Rechtschreibung' },
      { start: 109, end: 112, quote: 'das', type: 'R', hint: 'Konjunktion oder Artikel?' },
    ]);
    expect(spellMatches(answer, text, 0, [], true)[0]).toMatchObject({ fix: 'weiß', hint: 'Richtig ist weiß.' });
  });
  it('lange Texte in Stücken an Absatzgrenzen', () => {
    const t = ('a'.repeat(1000) + '\n').repeat(6);
    const c = chunks(t, 2500);
    expect(c.map((x) => x.text).join('')).toBe(t);
    expect(c.every((x) => x.text.length <= 2500)).toBe(true);
    expect(c[1].at).toBe(c[0].text.length);
  });
  it('Antwort der KI säubern', () => {
    expect(cleanWrite('```\n„Hallo **Welt**“\n```')).toBe('Hallo Welt');
    expect(cleanWrite('## Titel\n\n\n\nText')).toBe('Titel\n\nText');
  });
});

describe('KI-Hilfe beim Schreiben und Sprachrichtigkeit', () => {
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

  it('Lehrkraft schreibt mit KI, Lernende prüfen Sprache nur mit Erlaubnis', async () => {
    const { at, t, project, anna } = await setup();
    // ohne Karte und ohne Rahmen: nichts
    let h = (await call('GET', `/api/projects/${project}/ki-hilfe`, t)).json;
    expect(h.write).toMatchObject({ available: false, reason: expect.stringMatching(/Administration/) });
    expect((await call('POST', `/api/projects/${project}/ki/schreiben`, t, { action: 'verbessern', text: 'Hallo' })).status).toBe(403);

    const frame = (await call('GET', '/api/admin/frame', at)).json.frame;
    expect(frame).toMatchObject({ aiWrite: false, aiSpelling: false });
    expect((await call('PUT', '/api/admin/frame', at, { ...frame, aiWrite: true })).status).toBe(200);
    h = (await call('GET', `/api/projects/${project}/ki-hilfe`, t)).json;
    expect(h.write.reason).toMatch(/KI-Konfiguration/);
    await call('POST', '/api/admin/ki-karten', at, { name: 'Mistral', type: 'openai', url: 'https://api.mistral.ai/v1', model: 'mistral-small', apiKey: 'k', uses: ['write'] });
    h = (await call('GET', `/api/projects/${project}/ki-hilfe`, t)).json;
    expect(h.write.available).toBe(true);
    expect(h.spelling).toMatchObject({ available: true, fix: true });

    answer = () => new Response(JSON.stringify({ choices: [{ message: { content: '```\nDie Inflation von 1923 traf vor allem Sparer.\n```' } }], usage: { prompt_tokens: 50, completion_tokens: 10 } }));
    const w = await call('POST', `/api/projects/${project}/ki/schreiben`, t, { action: 'einfacher', text: 'Die Hyperinflation 1923 …', instruction: 'für Klasse 9' });
    expect(w.json).toEqual({ text: 'Die Inflation von 1923 traf vor allem Sparer.' });
    expect(calls[0].body.messages[1].content).toMatch(/einfacherer Sprache[\s\S]*für Klasse 9[\s\S]*Hyperinflation/);
    expect(calls[0].body.messages[1].content).toContain('Thema des Projekts: Weimar');
    // Lernende dürfen nicht schreiben lassen
    expect((await call('POST', `/api/projects/${project}/ki/schreiben`, anna, { action: 'verbessern', text: 'x' })).status).toBe(403);
    // protokolliert wird ohne Text
    const log = await s.db.selectFrom('audit_log').selectAll().where('action', '=', 'ai.write').execute();
    expect(log.length).toBe(1);
    expect(JSON.stringify(log)).not.toContain('Hyperinflation');

    // Lernende: Administration und Lehrkraft müssen zustimmen
    expect((await call('GET', `/api/projects/${project}/ki-hilfe`, anna)).json.spelling.reason).toMatch(/Administration/);
    await call('PUT', '/api/admin/frame', at, { ...frame, aiWrite: true, aiSpelling: true });
    expect((await call('GET', `/api/projects/${project}/ki-hilfe`, anna)).json.spelling.reason).toMatch(/Lehrkraft/);
    await call('PATCH', `/api/projects/${project}`, t, { settings: { aiSpelling: true, aiSpellingDaily: 2 } });
    expect((await call('GET', `/api/projects/${project}/ki-hilfe`, anna)).json.spelling).toMatchObject({ available: true, fix: false });

    answer = () => new Response(JSON.stringify({ choices: [{ message: { content: '{"fehler":[{"zitat":"weis","davor":"Ich","korrektur":"weiß","art":"R","hinweis":"Schreibt man weiß."}]}' } }] }));
    const sp = await call('POST', `/api/projects/${project}/ki/sprache`, anna, { text: 'Ich weis es.' });
    expect(sp.json).toEqual({ matches: [{ start: 4, end: 8, quote: 'weis', type: 'R', hint: 'Rechtschreibung' }], fix: false });
    await call('POST', `/api/projects/${project}/ki/sprache`, anna, { text: 'Ich weis es.' });
    expect((await call('POST', `/api/projects/${project}/ki/sprache`, anna, { text: 'Ich weis es.' })).json.error).toMatch(/2 Prüfungen/);
    // Lehrkraft sieht die Verbesserung
    expect((await call('POST', `/api/projects/${project}/ki/sprache`, t, { text: 'Ich weis es.' })).json.matches[0]).toMatchObject({ fix: 'weiß' });
  });

  it('Verwendung Sprachrichtigkeit aus Autogra.fi (spelling_ki) übernehmen und zurückgeben', async () => {
    const { at } = await setup();
    const file = { format: 'autografi-modellkarten', cards: [{ name: 'Gemma', type: 'ollama', url: 'http://ollama.schule:11434', model: 'gemma3:12b', uses: ['spelling_ki'] }] };
    const imp = (await call('POST', '/api/admin/ki-karten/import', at, { file })).json;
    expect(imp.cards[0].uses).toEqual(['spelling']);
    const exp = (await call('GET', '/api/admin/ki-karten/export', at)).json;
    expect(exp.cards[0].uses).toEqual(['spelling_ki']);
    expect(exp.assigned).toEqual({ spelling_ki: 0 });
  });
});
