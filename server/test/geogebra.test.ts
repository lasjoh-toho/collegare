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

/** kleinste „.ggb“: ein ZIP beginnt mit PK */
const GGB = Buffer.from('PK\u0003\u0004 geogebra').toString('base64');
const PNG = Buffer.from('\u0089PNG bild').toString('base64');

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
  const ben = (await call('POST', '/api/access/redeem', undefined, { code: codes[1].code, name: codes[1].name })).json.token as string;
  return { t, project, anna, ben, g1, g2 };
}

describe('GeoGebra als Projektwerkzeug', () => {
  it('ist in laufenden Projekten zunächst rot und erscheint erst, wenn die Lehrkraft es einschaltet', async () => {
    const { project, anna, g1 } = await setup();
    const p = await s.projects.get(project);
    expect(toolLevel(p!.settings, 'geogebra')).toBe('hidden');
    expect((await call('POST', `/api/projects/${project}/geogebra/g${g1}`, anna, { app: 'graphing' })).status).toBe(403);
    await s.projects.updateSettings(project, { tools: { geogebra: true } });
    expect((await call('POST', `/api/projects/${project}/geogebra/g${g1}`, anna, { app: 'graphing' })).status).toBe(200);
  });

  it('speichert je Gruppe mit Version und Bild; andere Gruppen sehen nichts; nach dem Zeitraum nur noch lesen', async () => {
    const { t, project, anna, ben, g1, g2 } = await setup();
    await s.projects.updateSettings(project, { tools: { geogebra: true } });
    const id = (await call('POST', `/api/projects/${project}/geogebra/g${g1}`, anna, { app: 'geometry' })).json.id as number;
    // Ben (andere Gruppe) kommt weder an die Liste noch an die Konstruktion
    expect((await call('GET', `/api/projects/${project}/geogebra/g${g1}/${id}`, ben)).status).toBe(403);
    expect((await call('GET', `/api/projects/${project}/geogebra/g${g2}/${id}`, ben)).status).toBe(404);
    const list = (await call('GET', `/api/projects/${project}/geogebra`, ben)).json;
    expect(list.scopes.map((x: J) => x.scope)).toEqual(['g' + g2]);

    // Speichern mit Version: zweites Gerät mit altem Stand bekommt 409
    expect((await call('PUT', `/api/projects/${project}/geogebra/g${g1}/${id}`, anna, { data: GGB, png: PNG, version: 0 })).json.version).toBe(1);
    expect((await call('PUT', `/api/projects/${project}/geogebra/g${g1}/${id}`, anna, { data: GGB, png: PNG, version: 0 })).status).toBe(409);
    expect((await call('PUT', `/api/projects/${project}/geogebra/g${g1}/${id}`, anna, { data: 'aGFsbG8=', version: 1 })).status).toBe(400);
    const one = (await call('GET', `/api/projects/${project}/geogebra/g${g1}/${id}`, anna)).json;
    expect(one).toMatchObject({ data: GGB, write: true, item: { title: 'Konstruktion 1', app: 'geometry', version: 1, hasImage: true } });
    const img = await fetch(`${base}/api/projects/${project}/geogebra/g${g1}/${id}/bild.png?v=1`, { headers: { authorization: 'Bearer ' + anna } });
    expect(img.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await img.arrayBuffer()).toString('base64')).toBe(PNG);

    // Lehrkraft sieht alle Gruppen und den eigenen Testbereich
    const all = (await call('GET', `/api/projects/${project}/geogebra`, t)).json;
    expect(all.scopes.map((x: J) => x.scope)).toEqual(['g' + g1, 'g' + g2, expect.stringMatching(/^t\d+$/)]);
    expect(all.scopes[0].items[0]).toMatchObject({ id, by: 'Anna' });

    // Zeitraum der Recherche vorbei: Lernende lesen nur noch
    await s.projects.updateSettings(project, { phases: { ...(await s.projects.get(project))!.settings.phases, research: { state: 'scheduled', from: Date.now() - 2e8, comment: null, to: Date.now() - 1e8 } } });
    expect((await call('GET', `/api/projects/${project}/geogebra/g${g1}/${id}`, anna)).json.write).toBe(false);
    expect((await call('PUT', `/api/projects/${project}/geogebra/g${g1}/${id}`, anna, { data: GGB, png: PNG, version: 1 })).status).toBe(403);
    expect((await call('PUT', `/api/projects/${project}/geogebra/g${g1}/${id}`, t, { data: GGB, png: PNG, version: 1 })).json.version).toBe(2);

    // vor dem Zeitraum: unsichtbar
    await s.projects.updateSettings(project, { phases: { ...(await s.projects.get(project))!.settings.phases, research: { state: 'scheduled', from: Date.now() + 1e8, comment: null, to: null } } });
    expect((await call('GET', `/api/projects/${project}/geogebra/g${g1}/${id}`, anna)).status).toBe(403);
  });

  it('benennt um und löscht', async () => {
    const { project, anna, g1 } = await setup();
    await s.projects.updateSettings(project, { tools: { geogebra: true } });
    const id = (await call('POST', `/api/projects/${project}/geogebra/g${g1}`, anna, { title: 'Parabel', app: 'graphing' })).json.id as number;
    expect((await call('PATCH', `/api/projects/${project}/geogebra/g${g1}/${id}`, anna, { title: 'Normalparabel' })).status).toBe(200);
    expect((await call('GET', `/api/projects/${project}/geogebra`, anna)).json.scopes[0].items[0].title).toBe('Normalparabel');
    expect((await call('DELETE', `/api/projects/${project}/geogebra/g${g1}/${id}`, anna)).status).toBe(200);
    expect((await call('GET', `/api/projects/${project}/geogebra`, anna)).json.scopes[0].items).toEqual([]);
  });
});
