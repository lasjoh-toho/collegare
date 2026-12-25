import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { balancedJson, fetchUebung, h5pFromHtml } from '../src/projects/uebungFetch.js';
import { learningAppsId, readLearningApp } from '../src/projects/learningapps.js';

const content = { question: '<p>2+2?</p>', answers: [{ text: '4', correct: true }, { text: '5', correct: false }] };
const integration = { url: '/wp-content/uploads/h5p', contents: { 'cid-7': { library: 'H5P.MultiChoice 1.16', jsonContent: JSON.stringify(content), title: 'Rechnen {klein}' } } };
const h5pPage = `<html><head><title>Rechnen</title><script>var H5PIntegration = ${JSON.stringify(integration)};</script></head><body></body></html>`;

describe('Übung von einer Adresse', () => {
  let srv: http.Server;
  let web = '';
  beforeAll(async () => {
    srv = http.createServer((req, res) => {
      if (req.url === '/h5p.html') return res.writeHead(200, { 'content-type': 'text/html' }).end(h5pPage);
      if (req.url === '/blog.html') return res.writeHead(200, { 'content-type': 'text/html' }).end(`<title>Blog</title><iframe src="/h5p/embed/7"></iframe>`);
      if (req.url === '/h5p/embed/7') return res.writeHead(200, { 'content-type': 'text/html' }).end(h5pPage);
      if (req.url === '/andere.html') return res.writeHead(200, { 'content-type': 'text/html' }).end(`<title>Andere</title><iframe src="https://wordwall.net/embed/abc"></iframe>`);
      if (req.url === '/1513165') return res.writeHead(200, { 'content-type': 'text/html' }).end(`<title>Frühstück</title><iframe src="https://learningapps.org/watch.php?v=p9abc&allowFullscreen=1"></iframe>`);
      if (req.url === '/data?id=p9abc&version=3') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ result: 'SUCCESS', title: 'Das Frühstück', tool: '86', tasktext: 'Ordne zu', initparameters: 'cluster1=text%7CDer%7C%7C0&v1_1=text%7CK%C3%A4se%7C%7C0&cardtype=a+b' }));
      if (req.url === '/data?id=pgone&version=3') return res.writeHead(200, { 'content-type': 'application/json' }).end('{"result":"FAILED"}');
      if (req.url === '/fragen.gift') return res.writeHead(200, { 'content-type': 'text/plain' }).end('Frage {=a ~b}');
      if (req.url === '/paket.h5p') return res.writeHead(200, { 'content-type': 'application/octet-stream' }).end(Buffer.from('PK\x03\x04rest'));
      res.writeHead(404).end();
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    web = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => srv.close(() => r())));
  const any = () => true;

  it('liest H5PIntegration mit Klammern in Zeichenketten', () => {
    expect(balancedJson('x = {"a":"}{","b":{"c":1}}; y', 0)).toBe('{"a":"}{","b":{"c":1}}');
    const items = h5pFromHtml(h5pPage, 'https://schule.example/seite/');
    expect(items).toEqual([{ library: 'H5P.MultiChoice 1.16', params: content, title: 'Rechnen {klein}', base: 'https://schule.example/wp-content/uploads/h5p/content/7/' }]);
  });

  it('H5P direkt, im iframe, Dateien und unbekannte Seiten', async () => {
    expect(await fetchUebung(`${web}/h5p.html`, any)).toMatchObject({ kind: 'h5p', title: 'Rechnen', items: [{ library: 'H5P.MultiChoice 1.16' }] });
    expect(await fetchUebung(`${web}/blog.html`, any)).toMatchObject({ kind: 'h5p', items: [{ base: `${web}/wp-content/uploads/h5p/content/7/` }] });
    expect(await fetchUebung(`${web}/fragen.gift`, any)).toMatchObject({ kind: 'text', name: 'fragen.gift', text: 'Frage {=a ~b}' });
    expect(await fetchUebung(`${web}/paket.h5p`, any)).toMatchObject({ kind: 'zip', name: 'paket.h5p' });
    expect(await fetchUebung(`${web}/andere.html`, any)).toMatchObject({ kind: 'none', title: 'Andere', found: ['Wordwall'] });
    expect(await fetchUebung(`${web}/fehlt`, any)).toEqual({ error: 'download' });
  });

  it('liest LearningApps über Nummer und Schlüssel', async () => {
    expect(await readLearningApp('1513165', any, web)).toEqual({
      title: 'Das Frühstück',
      app: { tool: '86', title: 'Das Frühstück', tasktext: 'Ordne zu', fields: { cluster1: 'text|Der||0', v1_1: 'text|Käse||0', cardtype: 'a b' } },
    });
    expect(await readLearningApp('pgone', any, web)).toEqual({ title: '', app: null });
  });

  it('erkennt LearningApps-Adressen', () => {
    expect(learningAppsId('https://learningapps.org/1234567')).toBe('1234567');
    expect(learningAppsId('https://learningapps.org/view1234567')).toBe('1234567');
    expect(learningAppsId('https://learningapps.org/watch?v=pa1b2c3d420')).toBe('pa1b2c3d420');
    expect(learningAppsId('https://www.learningapps.org/display?v=p9x')).toBe('p9x');
    expect(learningAppsId('https://example.org/1234567')).toBeNull();
  });
});
