import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app.js';

// Auslieferung der gebauten Oberflächen wie im Release-Paket
let app: App;
beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cg-static-'));
  const office = join(dir, 'office');
  const client = join(dir, 'client');
  mkdirSync(join(office, 'editor'), { recursive: true });
  mkdirSync(join(office, 'x2t'), { recursive: true });
  mkdirSync(join(client, 'projekt'), { recursive: true });
  writeFileSync(join(office, 'index.html'), 'office-start');
  writeFileSync(join(office, 'editor.html'), 'editor-seite');
  writeFileSync(join(office, 'editor', 'x.txt'), 'rsc');
  writeFileSync(join(office, 'x2t', 'x2t.wasm'), 'wasm');
  writeFileSync(join(client, 'index.html'), 'start');
  writeFileSync(join(client, 'projekt', 'index.html'), 'projekt');
  mkdirSync(join(client, 'geogebra', 'app', '5-4-940-0'), { recursive: true });
  writeFileSync(join(client, 'geogebra', 'app', 'STAND'), '5-4-940-0\n');
  writeFileSync(join(client, 'geogebra', 'app', '5-4-940-0', 'deployggb.js'), 'ggb');
  writeFileSync(join(client, 'eingebettet.txt'), 'geogebra geogebra/app 5-4-940-0\nkaputt ../x 1\n');
  mkdirSync(join(client, '_next', 'static', 'chunks'), { recursive: true });
  mkdirSync(join(client, 'karten'), { recursive: true });
  writeFileSync(join(client, '_next', 'static', 'chunks', 'abc123.js'), 'js');
  writeFileSync(join(client, 'karten', 'europa.json'), '{}');
  app = await buildApp({ officeDir: office, clientDir: client });
});
afterAll(() => app.http.close());

describe('statische Dateien', () => {
  it('lässt Bausteine und Daten mit Stand ein Jahr im Browser, Seiten nicht', async () => {
    const cc = async (url: string) => (await app.http.inject({ url })).headers['cache-control'];
    expect(await cc('/_next/static/chunks/abc123.js')).toContain('immutable');
    expect(await cc('/karten/europa.json?v=7168bdf8b874')).toContain('immutable');
    expect(await cc('/karten/europa.json')).not.toContain('immutable');
    expect(await cc('/projekt/')).not.toContain('immutable');
  });
  it('liefert Seiten der Office-Editoren ohne .html', async () => {
    for (const url of ['/office/editor', '/office/editor/', '/office/editor?file=a.docx']) {
      const r = await app.http.inject({ url });
      expect(r.statusCode, url).toBe(200);
      expect(r.body).toBe('editor-seite');
    }
    expect((await app.http.inject({ url: '/office/' })).body).toBe('office-start');
  });

  it('setzt Content-Encoding br für x2t', async () => {
    const r = await app.http.inject({ url: '/office/x2t/x2t.wasm' });
    expect(r.headers['content-encoding']).toBe('br');
  });

  it('liefert die Projektoberfläche', async () => {
    expect((await app.http.inject({ url: '/' })).body).toBe('start');
    expect((await app.http.inject({ url: '/projekt/?id=1' })).body).toBe('projekt');
  });

  it('lässt eingebettete Apps unter ihrem Stand ein Jahr im Browser, alles andere nicht', async () => {
    const r = await app.http.inject({ url: '/geogebra/app/5-4-940-0/deployggb.js' });
    expect(r.body).toBe('ggb');
    expect(r.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    for (const url of ['/geogebra/app/STAND', '/', '/projekt/']) {
      const o = await app.http.inject({ url });
      expect(o.statusCode, url).toBe(200);
      expect(String(o.headers['cache-control'] ?? ''), url).not.toContain('immutable');
    }
  });
});

describe('offenes Office nach Rahmen', () => {
  it('leitet ohne Anmeldung zur Startseite, solange der Rahmen es nicht erlaubt', async () => {
    const { createServices } = await import('../src/services.js');
    const { DEFAULT_FRAME } = await import('../src/projects/settings.js');
    const dir = mkdtempSync(join(tmpdir(), 'cg-oo-'));
    writeFileSync(join(dir, 'index.html'), 'office-start');
    writeFileSync(join(dir, 'editor.html'), 'editor-seite');
    const s = await createServices({ databaseUrl: 'sqlite::memory:', appUrl: 'http://localhost/collegare', cookieSecure: false, accessCodeDays: 14 });
    const a = await buildApp({ services: s, officeDir: dir });
    try {
      const r = await a.http.inject({ url: '/office/' });
      expect(r.statusCode).toBe(302);
      expect(r.headers.location).toBe('http://localhost/collegare/');
      // angemeldet geht es auch ohne Freigabe
      await s.accounts.create('lk', 'Lehrkraft', 'passwort-123');
      const t = (await a.http.inject({ method: 'POST', url: '/api/auth/login', payload: { login: 'lk', password: 'passwort-123' } })).json().token;
      expect((await a.http.inject({ url: '/office/', headers: { authorization: 'Bearer ' + t } })).body).toBe('office-start');
      // der Editor selbst bleibt erreichbar (Einbettung in Projekte)
      expect((await a.http.inject({ url: '/office/editor' })).statusCode).toBe(200);
      await s.frame.set({ ...DEFAULT_FRAME, openOffice: true });
      expect((await a.http.inject({ url: '/office/' })).body).toBe('office-start');
    } finally {
      await a.http.close();
    }
  });
});
