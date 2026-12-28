import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkToken, elementAt, fetchMoodle, parseMoodleUrl } from '../src/projects/moodleImport.js';
import { fetchWebPage, fromPasted, mainPart } from '../src/projects/webArticle.js';

// kleinstes PNG (1×1)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const TOKEN = 'a'.repeat(32);

describe('Aus Moodle übernehmen', () => {
  let srv: http.Server;
  let web = '';
  const calls: string[] = [];
  beforeAll(async () => {
    srv = http.createServer((req, res) => {
      const u = new URL(req.url!, 'http://x');
      const json = (v: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(v));
      if (u.pathname === '/moodle/webservice/rest/server.php') {
        if (u.searchParams.get('wstoken') !== TOKEN) return json({ exception: 'moodle_exception', errorcode: 'invalidtoken', message: 'Invalid token' });
        const fn = u.searchParams.get('wsfunction')!;
        calls.push(fn);
        if (fn === 'core_webservice_get_site_info') return json({ sitename: 'Schul-Moodle', username: 'collegare', fullname: 'Collegare Dienst', functions: [{ name: 'core_course_get_contents' }] });
        if (fn === 'core_enrol_get_users_courses') return json(u.searchParams.get('userid') === '7' ? [{ id: 3 }] : [{ id: 99 }]);
        if (fn === 'core_course_get_course_module') {
          const id = Number(u.searchParams.get('cmid'));
          if (id === 10) return json({ cm: { id: 10, course: 3, name: 'Einführung', modname: 'page', instance: 1 } });
          if (id === 11) return json({ cm: { id: 11, course: 3, name: 'Handbuch', modname: 'book', instance: 2 } });
          return json({ exception: 'dml_missing_record_exception', errorcode: 'invalidrecord', message: 'x' });
        }
        if (fn === 'mod_page_get_pages_by_courses')
          return json({ pages: [{ coursemodule: 10, name: 'Einführung', intro: '', content: `<h3>Start</h3><p>Hallo <b>Welt</b></p><img src="${web}/moodle/webservice/pluginfile.php/5/mod_page/content/1/a.png"><img src="${web}/moodle/pluginfile.php/5/mod_page/content/1/b.png">`, contentfiles: [] }] });
        if (fn === 'core_course_get_contents') {
          if (u.searchParams.get('options[0][name]') === 'cmid')
            return json([
              {
                id: 1, section: 1, name: 'Thema 1', summary: '',
                modules: [
                  {
                    id: 11, name: 'Handbuch', modname: 'book',
                    contents: [
                      { type: 'content', filename: 'structure', filepath: '/', content: JSON.stringify([{ title: 'Kapitel A', href: '21/index.html', subitems: [{ title: 'Unterkapitel', href: '22/index.html' }] }]) },
                      { type: 'file', filename: 'index.html', filepath: '/21/', fileurl: `${web}/moodle/webservice/pluginfile.php/6/mod_book/chapter/21/index.html`, content: 'Kapitel A' },
                      { type: 'file', filename: 'a.png', filepath: '/21/', fileurl: `${web}/moodle/webservice/pluginfile.php/6/mod_book/chapter/21/a.png` },
                      { type: 'file', filename: 'index.html', filepath: '/22/', fileurl: `${web}/moodle/webservice/pluginfile.php/6/mod_book/chapter/22/index.html`, content: 'Unterkapitel' },
                    ],
                  },
                ],
              },
            ]);
          return json([
            { id: 1, section: 0, name: '', summary: '', modules: [{ id: 9, name: 'Ankündigungen', modname: 'forum' }] },
            { id: 2, section: 1, name: 'Thema 1', summary: '', modules: [{ id: 10, name: 'Einführung', modname: 'page' }, { id: 11, name: 'Handbuch', modname: 'book' }, { id: 12, name: 'x', modname: 'label', description: '<p>Hinweis zum Kurs</p>' }] },
          ]);
        }
        return json({ exception: 'x', errorcode: 'unknown', message: 'unbekannt ' + fn });
      }
      if (u.pathname.startsWith('/moodle/webservice/pluginfile.php/')) {
        if (u.searchParams.get('token') !== TOKEN) return res.writeHead(403).end();
        if (u.pathname.endsWith('/21/index.html')) return res.writeHead(200, { 'content-type': 'text/html' }).end('<p>Text A</p><img src="@@PLUGINFILE@@/a.png">');
        if (u.pathname.endsWith('/22/index.html')) return res.writeHead(200, { 'content-type': 'text/html' }).end('<p>Text B</p>');
        if (u.pathname.endsWith('.png')) return res.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
      }
      if (u.pathname === '/moodle/mod/page/view.php' && u.searchParams.get('id') === '50')
        return res.writeHead(200, { 'content-type': 'text/html' }).end(`<html><head><title>Gast</title><script>M.cfg = {}</script></head><body id="page-mod-page-view" class="path-mod-page"><div role="main"><h2>Offene Seite</h2><div class="box py-3 generalbox center clearfix"><div class="no-overflow"><p>Für alle</p><div>innen</div></div></div></div></body></html>`);
      if (u.pathname === '/moodle/mod/page/view.php') return res.writeHead(303, { location: `${web}/moodle/login/index.php` }).end();
      if (u.pathname === '/moodle/login/index.php') return res.writeHead(200, { 'content-type': 'text/html' }).end('<title>Anmelden</title>');
      if (u.pathname === '/artikel')
        return res
          .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
          .end(`<html><head><title>Kolonien – Lexikon</title><meta name="author" content="Erika Muster"><link rel="license" href="https://creativecommons.org/licenses/by-sa/4.0/"><meta property="og:site_name" content="Lexikon"></head><body><nav><a href="/">Start</a> Menü Menü</nav><article><h1>Kolonien</h1><p>Die Zeit des Imperialismus reichte etwa von 1870 bis 1914 und veränderte die Welt grundlegend, weil europäische Mächte große Gebiete beanspruchten.</p><figure><img src="/bild.png" width="400" height="300" alt="Karte"><figcaption>Karte der Kolonien</figcaption></figure><img src="/pixel.gif" width="1" height="1"><table><tr><th>Macht</th><th>Gebiet</th></tr><tr><td>A</td><td>B</td></tr></table></article><footer>Impressum</footer></body></html>`);
      if (u.pathname === '/bild.png') return res.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
      res.writeHead(404).end();
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    web = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => srv.close(() => r())));
  const any = () => true;
  const stored: Buffer[] = [];
  const ctx = (p: Partial<Parameters<typeof fetchMoodle>[1]> = {}) => ({
    token: TOKEN,
    trusted: true,
    moodleUser: '7',
    admin: false,
    allowed: any,
    putImage: async (_m: string, d: Buffer) => (stored.push(d), 'f'.repeat(64)),
    ...p,
  });

  it('zerlegt Moodle-Adressen', () => {
    expect(parseMoodleUrl('https://moodle.ca2b.de/mod/page/view.php?id=7902')).toEqual({ base: 'https://moodle.ca2b.de', kind: 'module', mod: 'page', cmid: 7902 });
    expect(parseMoodleUrl('https://schule.de/moodle/mod/book/view.php?id=4&chapterid=12')).toEqual({ base: 'https://schule.de/moodle', kind: 'module', mod: 'book', cmid: 4, chapter: 12 });
    expect(parseMoodleUrl('https://schule.de/course/view.php?id=3#section-2')).toEqual({ base: 'https://schule.de', kind: 'course', course: 3, section: 2 });
    expect(parseMoodleUrl('https://schule.de/irgendwas')).toBeNull();
    expect(elementAt('<div a><div>x</div>y</div>z', /<div a>/)).toBe('<div>x</div>y');
  });

  it('Textseite mit Bildern aus der Ablage', async () => {
    const r = await fetchMoodle(`${web}/moodle/mod/page/view.php?id=10`, ctx());
    expect(r).toMatchObject({ kind: 'doc', title: 'Einführung', images: 2, missing: 0 });
    if (!('sections' in r)) throw new Error();
    expect(r.sections[0].html).toContain('<p>Hallo <b>Welt</b></p>');
    expect(r.sections[0].html).toContain(`src="ag-bild:${'f'.repeat(64)}"`);
    expect(r.sections[0].html).not.toContain('pluginfile');
  });

  it('Buch mit Kapiteln und @@PLUGINFILE@@', async () => {
    const r = await fetchMoodle(`${web}/moodle/mod/book/view.php?id=11`, ctx());
    expect(r).toMatchObject({ kind: 'doc', title: 'Handbuch', images: 1 });
    if (!('sections' in r)) throw new Error();
    expect(r.sections.map((x) => x.title.trim())).toEqual(['Kapitel A', 'Unterkapitel']);
    expect(r.sections[0].html).toContain('ag-bild:');
  });

  it('Kursübersicht: nur Seiten, Bücher, Textfelder', async () => {
    const r = await fetchMoodle(`${web}/moodle/course/view.php?id=3`, ctx());
    expect(r).toMatchObject({ kind: 'course', items: [{ cmid: 10, mod: 'page' }, { cmid: 11, mod: 'book' }, { cmid: 12, mod: 'label', name: 'Hinweis zum Kurs' }] });
  });

  it('nur eingeschrieben, Administration immer', async () => {
    expect(await fetchMoodle(`${web}/moodle/mod/page/view.php?id=10`, ctx({ moodleUser: '8' }))).toMatchObject({ error: 'noaccess' });
    expect(await fetchMoodle(`${web}/moodle/mod/page/view.php?id=10`, ctx({ moodleUser: null }))).toMatchObject({ error: 'noaccess' });
    expect(await fetchMoodle(`${web}/moodle/mod/page/view.php?id=10`, ctx({ moodleUser: null, admin: true }))).toMatchObject({ kind: 'doc' });
    expect(await fetchMoodle(`${web}/moodle/mod/page/view.php?id=77`, ctx())).toMatchObject({ error: 'notfound' });
    expect(await fetchMoodle(`${web}/moodle/mod/page/view.php?id=10`, ctx({ token: 'b'.repeat(32) }))).toMatchObject({ error: 'notoken' });
  });

  it('ohne Schlüssel: Gastseite ja, Anmeldung nein', async () => {
    const r = await fetchMoodle(`${web}/moodle/mod/page/view.php?id=50`, ctx({ token: null }));
    expect(r).toMatchObject({ kind: 'doc', title: 'Offene Seite' });
    if (!('sections' in r)) throw new Error();
    expect(r.sections[0].html).toContain('<p>Für alle</p><div>innen</div>');
    expect(await fetchMoodle(`${web}/moodle/mod/page/view.php?id=51`, ctx({ token: null }))).toEqual({ error: 'login' });
  });

  it('Webseite: Haupttext, Bilder mit Quellennotiz, Quellenzeile', async () => {
    const r = await fetchWebPage(`${web}/artikel`, { putImage: async () => 'e'.repeat(64), allowed: any });
    if ('error' in r) throw new Error(r.error);
    expect(r).toMatchObject({ kind: 'doc', title: 'Kolonien', images: 1, missing: 0 });
    const h = r.sections[0].html;
    expect(h).not.toContain('Menü');
    expect(h).not.toContain('Impressum');
    expect(h).not.toContain('<h1');
    expect(h).toContain(`<img src="ag-bild:${'e'.repeat(64)}"`);
    expect(h).toContain(`<figcaption>Karte der Kolonien · Bild: Erika Muster, CC BY-SA 4.0 · Quelle: ${web}/artikel</figcaption>`);
    expect(h).not.toContain('pixel.gif');
    expect(h).toContain('<table>');
    expect(h).toContain(`Quelle: <a href="${web}/artikel">Kolonien – Lexikon</a>, Lexikon, Erika Muster, CC BY-SA 4.0`);
    // nur öffentliche Adressen, wenn nichts anderes erlaubt ist
    expect(await fetchWebPage(`${web}/artikel`, { putImage: async () => 'x' })).toEqual({ error: 'invalid' });
    expect(mainPart('<body><div><p>kurz</p></div><div><p>' + 'lang '.repeat(80) + '</p></div></body>')).toContain('lang');
  });

  it('kopierter Ausschnitt: Bilder relativ zur angegebenen Seite, ohne Seite „Quelle: bitte ergänzen“', async () => {
    const frag = '<html><body><!--StartFragment--><h2>Ziele</h2><p>Rohstoffe und Absatzmärkte.</p><img src="/bild.png" alt="x"><!--EndFragment--></body></html>';
    const r = await fromPasted(frag, `${web}/artikel`, { putImage: async () => 'd'.repeat(64), allowed: any });
    if ('error' in r) throw new Error(r.error);
    expect(r).toMatchObject({ title: 'Ziele', images: 1, url: `${web}/artikel` });
    expect(r.sections[0].html).toContain('Bild: Erika Muster, CC BY-SA 4.0');
    const n = await fromPasted('<p>Nur Text ohne Herkunft.</p>', null, { putImage: async () => 'd', allowed: any });
    if ('error' in n) throw new Error(n.error);
    expect(n.sections[0].html).toContain('Quelle: bitte ergänzen');
    expect(await fromPasted('<p> </p>', null, { putImage: async () => 'd' })).toEqual({ error: 'empty' });
  });

  it('prüft den Schlüssel', async () => {
    expect(await checkToken(`${web}/moodle/`, TOKEN, any)).toEqual({ site: 'Schul-Moodle', user: 'Collegare Dienst', missing: ['core_course_get_course_module', 'mod_page_get_pages_by_courses', 'core_enrol_get_users_courses'] });
    expect(await checkToken(`${web}/moodle`, 'b'.repeat(32), any)).toMatchObject({ error: 'notoken' });
  });
});
