import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { buildApp, type App } from '../src/app.js';
import { createServices, type Services } from '../src/services.js';
import { toolLevel } from '../src/projects/settings.js';

let app: App;
let s: Services;
let base: string;

beforeEach(async () => {
  s = await createServices({ databaseUrl: 'sqlite::memory:', appUrl: 'http://localhost/collegare', cookieSecure: false, accessCodeDays: 14 });
  app = await buildApp({ services: s });
  await app.http.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${(app.http.server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await app.http.close();
});

type J = Record<string, any>;
async function call(method: string, path: string, token?: string, body?: unknown): Promise<{ status: number; json: J }> {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as J };
}


async function setup() {
  const id = await s.accounts.create('admin', 'Admin', 'geheim-geheim');
  await s.users.grant(id, await s.contexts.system(), 'admin');
  const at = (await call('POST', '/api/auth/login', undefined, { login: 'admin', password: 'geheim-geheim' })).json.token;
  await call('POST', '/api/admin/teachers', at, { login: 'mue', name: 'Frau Müller', password: 'passwort-123' });
  const t = (await call('POST', '/api/auth/login', undefined, { login: 'mue', password: 'passwort-123' })).json.token as string;
  const course = (await call('POST', '/api/courses', t, { title: 'S1 Mathematik' })).json.id as number;
  const project = (await call('POST', '/api/projects', t, { courseId: course, title: 'Funktionen' })).json.id as number;
  const ids = (await call('POST', `/api/projects/${project}/students`, t, { names: ['Anna', 'Ben'] })).json.ids as number[];
  const g1 = (await call('POST', `/api/projects/${project}/groups`, t, { title: 'Parabeln' })).json.id;
  const g2 = (await call('POST', `/api/projects/${project}/groups`, t, { title: 'Sinus' })).json.id;
  await call('POST', `/api/projects/${project}/moves`, t, { userId: ids[0], groupId: g1, position: 0 });
  await call('POST', `/api/projects/${project}/moves`, t, { userId: ids[1], groupId: g2, position: 0 });
  const codes = (await call('POST', `/api/projects/${project}/access-codes`, t, { userIds: ids })).json.codes as J[];
  const anna = (await call('POST', '/api/access/redeem', undefined, { code: codes[0].code, name: codes[0].name })).json.token as string;
  return { t, project, anna };
}

const SONG = { id: 1, name: 'Kanon', notes: [[60, 0, 0.5, 90, 0]], parts: [{ name: 'Klavier', role: 'R', program: 0, drum: false }], bpm: 100, sig: [4, 4] };
const DRUM = { id: 7, name: 'Mein Beat', sig: '4/4', bars: 1, rows: {} };

describe('Songs und Patterns für mmmusik', () => {
  it('legt die Lehrkraft ab, Lernende laden sie erst bei freigegebener Ampel und legen nichts ab', async () => {
    const { t, project, anna } = await setup();
    const song = (await call('POST', `/api/projects/${project}/mmmusik`, t, { kind: 'song', title: 'Kanon', data: SONG })).json.id as number;
    const drum = (await call('POST', `/api/projects/${project}/mmmusik`, t, { kind: 'drum', title: 'Mein Beat', data: DRUM })).json.id as number;
    expect(song).toBeGreaterThan(0);
    // rot: Lernende sehen nichts
    expect((await call('GET', `/api/projects/${project}/mmmusik`, anna)).status).toBe(403);
    await s.projects.updateSettings(project, { tools: { mmmusik: 'view' } });
    const list = (await call('GET', `/api/projects/${project}/mmmusik`, anna)).json;
    expect(list.write).toBe(false);
    expect(list.items.map((x: J) => [x.kind, x.title])).toEqual([['drum', 'Mein Beat'], ['song', 'Kanon']]);
    expect((await call('GET', `/api/projects/${project}/mmmusik/${drum}`, anna)).json.data).toEqual(DRUM);
    expect((await call('POST', `/api/projects/${project}/mmmusik`, anna, { kind: 'song', title: 'X', data: SONG })).status).toBe(403);
    expect((await call('DELETE', `/api/projects/${project}/mmmusik/${song}`, anna)).status).toBe(403);
  });

  it('hat höchstens ein Startlied, nur Songs', async () => {
    const { t, project } = await setup();
    const a = (await call('POST', `/api/projects/${project}/mmmusik`, t, { kind: 'song', title: 'A', data: SONG })).json.id as number;
    const b = (await call('POST', `/api/projects/${project}/mmmusik`, t, { kind: 'song', title: 'B', data: SONG })).json.id as number;
    const d = (await call('POST', `/api/projects/${project}/mmmusik`, t, { kind: 'bass', title: 'Walk', data: DRUM })).json.id as number;
    await call('PATCH', `/api/projects/${project}/mmmusik/${a}`, t, { preset: true });
    await call('PATCH', `/api/projects/${project}/mmmusik/${b}`, t, { preset: true, title: 'B neu' });
    expect((await call('PATCH', `/api/projects/${project}/mmmusik/${d}`, t, { preset: true })).status).toBe(400);
    const items = (await call('GET', `/api/projects/${project}/mmmusik`, t)).json.items as J[];
    expect(items.filter((x) => x.preset).map((x) => x.title)).toEqual(['B neu']);
    await call('PATCH', `/api/projects/${project}/mmmusik/${b}`, t, { preset: false });
    expect(((await call('GET', `/api/projects/${project}/mmmusik`, t)).json.items as J[]).some((x) => x.preset)).toBe(false);
    expect((await call('DELETE', `/api/projects/${project}/mmmusik/${a}`, t)).status).toBe(200);
    expect((await call('GET', `/api/projects/${project}/mmmusik/${a}`, t)).status).toBe(404);
  });
});
