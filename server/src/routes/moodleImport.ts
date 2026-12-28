/**
 * Aus Moodle übernehmen (Wunsch Jo, 28. Dezember 2026), siehe projects/moodleImport.ts.
 *
 *   POST /api/projects/:id/moodle-holen {url}        Lehrkräfte: Inhalt einer Moodle-Adresse, Bilder in der Ablage;
 *                                                    andere Adressen: Haupttext der Webseite mit Quellen (webArticle)
 *   POST /api/projects/:id/web-einfuegen {html, page} Lehrkräfte: kopierter Ausschnitt einer Webseite, Bilder mit Quellen
 *   GET  /api/admin/lti/schluessel                   Administration: welche Moodle-Verbindung einen Schlüssel hat
 *   PUT  /api/admin/lti/platforms/:id/schluessel     Administration: Schlüssel prüfen und speichern (leer = löschen)
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireSession } from '../http/auth.js';
import { checkToken, fetchMoodle, MOODLE_TOKEN_KEY, parseMoodleUrl, type MoodleError } from '../projects/moodleImport.js';
import { fetchWebPage, fromPasted, type WebError } from '../projects/webArticle.js';
import type { Services } from '../services.js';

type Stored = { token: string; site: string; user: string; at: number };

const WEB_MSG: Record<WebError['error'], [number, string]> = {
  invalid: [400, 'Diese Adresse lässt sich nicht abrufen (nur öffentliche http- und https-Adressen).'],
  download: [502, 'Die Seite hat nicht geantwortet oder gibt ihren Inhalt nicht heraus.'],
  notpage: [415, 'Unter dieser Adresse liegt keine Webseite.'],
  empty: [422, 'Auf der Seite war kein Text zu finden. Kopiere den Teil, den du brauchst, und setze ihn hier ein.'],
};

const MSG: Record<MoodleError['error'], [number, string]> = {
  nomoodle: [400, 'Das ist keine Adresse einer Moodle-Seite. Kopiere die Adresse aus der Adresszeile, während die Seite, das Buch oder der Kurs in Moodle offen ist.'],
  notoken: [400, 'Diese Seite ist nur mit Anmeldung lesbar. Damit Collegare sie holen kann, trägt die Administration unter „Moodle-Verbindung“ einen Schlüssel für den Moodle-Webdienst ein.'],
  login: [400, 'Diese Seite ist nur mit Anmeldung lesbar. Damit Collegare sie holen kann, trägt die Administration unter „Moodle-Verbindung“ einen Schlüssel für den Moodle-Webdienst ein.'],
  noaccess: [403, 'Moodle gibt diese Seite nicht heraus.'],
  notfound: [404, 'Moodle kennt diese Seite nicht (mehr).'],
  unsupported: [415, 'Diese Art von Moodle-Inhalt lässt sich nicht übernehmen.'],
  download: [502, 'Moodle hat nicht geantwortet.'],
  ws: [502, 'Moodle hat einen Fehler gemeldet.'],
};

export function moodleImportRoutes(app: FastifyInstance, s: Services, allowed?: (ip: string) => boolean) {
  async function stored(platformId: number): Promise<Stored | null> {
    const r = await s.db.selectFrom('kv').select('v').where('k', '=', MOODLE_TOKEN_KEY(platformId)).executeTakeFirst();
    try {
      return r ? (JSON.parse(r.v) as Stored) : null;
    } catch {
      return null;
    }
  }
  const norm = (u: string) => u.trim().replace(/\/+$/, '').toLowerCase();

  // Projekt-Lehrkraft
  async function teacher(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const sess = requireSession(req, reply);
    if (!sess) return null;
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId) || (sess.projectId !== null && sess.projectId !== projectId)) return void reply.code(403).send({ error: 'Kein Zugriff auf dieses Projekt' });
    if ((await s.projects.roleOf(sess.userId, projectId)) !== 'teacher') return void reply.code(403).send({ error: 'Nur für Lehrkräfte' });
    return { userId: sess.userId, projectId };
  }

  const Body = z.object({ url: z.string().min(8).max(2000) });
  const perUser = new Map<number, number[]>();
  /** höchstens 30 Abrufe in 10 Minuten je Person (Moodle und Netz zusammen) */
  function limited(userId: number, reply: FastifyReply): boolean {
    const now = Date.now();
    const recent = (perUser.get(userId) ?? []).filter((t) => now - t < 600_000);
    if (recent.length >= 30) return void reply.code(429).send({ error: 'Zu viele Abrufe in kurzer Zeit. Bitte in ein paar Minuten noch einmal.' }), false;
    perUser.set(userId, [...recent, now]);
    return true;
  }
  app.post<{ Params: { id: string } }>('/api/projects/:id/moodle-holen', async (req, reply) => {
    const a = await teacher(req, reply);
    if (!a) return;
    const body = Body.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Bitte eine Adresse eingeben.' });
    if (!limited(a.userId, reply)) return;
    const put = (mime: string, data: Buffer) => s.materials.putAsset(a.projectId, mime, data);

    const link = parseMoodleUrl(body.data.url);
    if (!link) {
      // keine Moodle-Adresse: Webseite (Jo, 28. Dezember 2026); nur öffentliche Adressen
      const w = await fetchWebPage(body.data.url.trim(), { putImage: put, allowed });
      if ('error' in w) return reply.code(WEB_MSG[w.error][0]).send({ error: WEB_MSG[w.error][1], code: w.error });
      await s.audit.append({ actorId: a.userId, action: 'material.web_fetch', projectId: a.projectId, data: { url: w.url } });
      return w;
    }
    const platform = (await s.lti.platforms()).find((p) => norm(p.issuer) === norm(link.base)) ?? null;
    const key = platform ? await stored(platform.id) : null;
    const user = await s.db.selectFrom('users').select(['issuer', 'subject']).where('id', '=', a.userId).executeTakeFirst();
    const r = await fetchMoodle(body.data.url, {
      token: key?.token ?? null,
      trusted: !!platform,
      moodleUser: platform && user && norm(user.issuer) === norm(platform.issuer) ? user.subject : null,
      admin: await s.users.isSystemAdmin(a.userId),
      putImage: put,
      allowed,
    });
    if ('error' in r) {
      const [code, text] = MSG[r.error];
      return reply.code(code).send({ error: r.message && r.error !== 'login' ? r.message : text, code: r.error });
    }
    await s.audit.append({ actorId: a.userId, action: 'material.moodle_fetch', projectId: a.projectId, data: { url: body.data.url, kind: r.kind } });
    return r;
  });

  const Paste = z.object({ html: z.string().min(1).max(3_000_000), page: z.string().max(2000).nullable().default(null) });
  app.post<{ Params: { id: string } }>('/api/projects/:id/web-einfuegen', { bodyLimit: 4 * 1024 * 1024 }, async (req, reply) => {
    const a = await teacher(req, reply);
    if (!a) return;
    const body = Paste.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Der eingefügte Ausschnitt ist zu groß oder leer.' });
    if (!limited(a.userId, reply)) return;
    const page = body.data.page?.trim() || null;
    const w = await fromPasted(body.data.html, page && /^https?:\/\//i.test(page) ? page : null, { putImage: (mime, data) => s.materials.putAsset(a.projectId, mime, data), allowed });
    if ('error' in w) return reply.code(WEB_MSG[w.error][0]).send({ error: WEB_MSG[w.error][1], code: w.error });
    await s.audit.append({ actorId: a.userId, action: 'material.web_paste', projectId: a.projectId, data: { page } });
    return w;
  });

  async function admin(req: FastifyRequest, reply: FastifyReply) {
    const sess = requireSession(req, reply);
    if (!sess) return null;
    if (sess.projectId !== null || !(await s.users.isSystemAdmin(sess.userId))) return void reply.code(403).send({ error: 'Nur für die Administration' });
    return sess.userId;
  }

  app.get('/api/admin/lti/schluessel', async (req, reply) => {
    if (!(await admin(req, reply))) return;
    const out: Record<number, { site: string; user: string; at: number }> = {};
    for (const p of await s.lti.platforms()) {
      const k = await stored(p.id);
      if (k) out[p.id] = { site: k.site, user: k.user, at: k.at };
    }
    return out;
  });

  const KeyBody = z.object({ token: z.string().max(200) });
  app.put<{ Params: { id: string } }>('/api/admin/lti/platforms/:id/schluessel', async (req, reply) => {
    const actor = await admin(req, reply);
    if (!actor) return;
    const body = KeyBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Ungültiger Schlüssel' });
    const p = (await s.lti.platforms()).find((x) => x.id === Number(req.params.id));
    if (!p) return reply.code(404).send({ error: 'Moodle-Verbindung nicht gefunden' });
    const k = MOODLE_TOKEN_KEY(p.id);
    const token = body.data.token.trim();
    if (!token) {
      await s.db.deleteFrom('kv').where('k', '=', k).execute();
      await s.audit.append({ actorId: actor, action: 'admin.moodle_token_removed', data: { id: p.id } });
      return { ok: true };
    }
    if (!/^[A-Za-z0-9]{16,100}$/.test(token)) return reply.code(400).send({ error: 'Ein Moodle-Schlüssel besteht aus 32 Buchstaben und Ziffern.' });
    const c = await checkToken(p.issuer, token, allowed);
    if ('error' in c) return reply.code(400).send({ error: c.error === 'notoken' ? 'Moodle kennt diesen Schlüssel nicht.' : c.error === 'download' ? 'Moodle hat nicht geantwortet.' : (c.message ?? 'Moodle hat einen Fehler gemeldet.') });
    const v: Stored = { token, site: c.site, user: c.user, at: Date.now() };
    await s.db.deleteFrom('kv').where('k', '=', k).execute();
    await s.db.insertInto('kv').values({ k, v: JSON.stringify(v) }).execute();
    await s.audit.append({ actorId: actor, action: 'admin.moodle_token_set', data: { id: p.id, user: c.user } });
    return { ok: true, site: c.site, user: c.user, missing: c.missing };
  });
}
