/**
 * GeoGebra als Projektwerkzeug (Wunsch Jo vom 22. Dezember 2026): eingebettet wie die Pinnwand, mit Bereichen je
 * Gruppe, Ampel und Zeitraum aus dem Zeitplan. GeoGebra selbst läuft im iframe (client/public/geogebra/editor.html,
 * vom eigenen Server); hier liegen nur die Stände. Lernende sehen die Konstruktionen ihrer Gruppe, Lehrkräfte alle
 * und ihren Testbereich. Schreiben dürfen Lernende nur bei grüner Ampel (also auch nicht vor oder nach dem Zeitraum).
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Namespace } from 'socket.io';
import { z } from 'zod';
import { requireSession } from '../http/auth.js';
import { GGB_APPS, GgbConflict } from '../projects/geogebra.js';
import { studentMayWrite, toolLevel } from '../projects/settings.js';
import type { Services } from '../services.js';
import { mapScopes } from './maps.js';

/** Eine Konstruktion mit Bild bleibt klein; großzügig für eingebettete Bilder in GeoGebra */
const MAX_BYTES = 30 * 1024 * 1024;
const B64 = /^[A-Za-z0-9+/=\r\n]*$/;

type P = { id: string; scope: string };
type PI = P & { gid: string };

export function geogebraRoutes(app: FastifyInstance, s: Services) {
  /** Bereich prüfen: Lernende ihre Gruppe (bzw. sich selbst), Lehrkräfte alle Gruppen und den eigenen Testbereich */
  async function access(req: FastifyRequest<{ Params: P }>, reply: FastifyReply) {
    const sess = requireSession(req, reply);
    if (!sess) return null;
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId) || (sess.projectId !== null && sess.projectId !== projectId)) return void reply.code(403).send({ error: 'Kein Zugriff auf dieses Projekt' });
    const r = await mapScopes(s, sess.userId, projectId);
    const sc = r?.scopes.find((x) => x.scope === req.params.scope);
    if (!r || !sc) return void reply.code(403).send({ error: 'Kein Zugriff auf diese Konstruktionen' });
    const project = await s.projects.get(projectId);
    // Ampel (Jo, 12. Dezember 2026) mit Zeitplan: gelb oder rot = Lernende schreiben nicht
    const write = studentMayWrite(r.role, project?.settings, 'geogebra');
    // rot: für Lernende gar nicht sichtbar
    if (r.role === 'student' && project && toolLevel(project.settings, 'geogebra') === 'hidden') return void reply.code(403).send({ error: 'GeoGebra ist in diesem Projekt nicht freigegeben' });
    return { userId: sess.userId, projectId, scope: sc.scope, role: r.role, write };
  }

  async function item(req: FastifyRequest<{ Params: PI }>, reply: FastifyReply) {
    const a = await access(req, reply);
    if (!a) return null;
    const it = await s.geogebra.get(a.projectId, Number(req.params.gid));
    if (!it || it.scope !== a.scope) return void reply.code(404).send({ error: 'Konstruktion nicht gefunden' });
    return { ...a, item: it };
  }

  const changed = (projectId: number, scope: string, id: number, by: number, version: number, gone = false) => s.geogebraEvents.emit('changed', { projectId, scope, id, by, version, gone });

  // Übersicht: Bereiche mit ihren Konstruktionen
  app.get<{ Params: { id: string } }>('/api/projects/:id/geogebra', async (req, reply) => {
    const sess = requireSession(req, reply);
    if (!sess) return;
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId) || (sess.projectId !== null && sess.projectId !== projectId)) return reply.code(403).send({ error: 'Kein Zugriff auf dieses Projekt' });
    const r = await mapScopes(s, sess.userId, projectId);
    if (!r) return reply.code(404).send({ error: 'Projekt nicht gefunden' });
    const project = await s.projects.get(projectId);
    const write = studentMayWrite(r.role, project?.settings, 'geogebra');
    const items = await s.geogebra.list(
      projectId,
      r.scopes.map((x) => x.scope),
    );
    const names = new Map<number, string>();
    for (const it of items) {
      const uid = it.updatedBy ?? it.createdBy;
      if (!names.has(uid)) names.set(uid, (await s.users.byId(uid))?.name ?? '');
    }
    return {
      ok: true,
      role: r.role,
      write,
      scopes: r.scopes.map((x) => ({
        scope: x.scope,
        title: x.title,
        test: !!x.test,
        items: items.filter((it) => it.scope === x.scope).map((it) => ({ ...it, by: names.get(it.updatedBy ?? it.createdBy) ?? '' })),
      })),
    };
  });

  const Create = z.object({ title: z.string().trim().max(200).optional(), app: z.enum(GGB_APPS).default('graphing'), data: z.string().max(MAX_BYTES).regex(B64).optional() });
  app.post<{ Params: P }>('/api/projects/:id/geogebra/:scope', { bodyLimit: MAX_BYTES }, async (req, reply) => {
    const a = await access(req, reply);
    if (!a) return;
    if (!a.write) return reply.code(403).send({ error: 'GeoGebra ist gerade nur zum Ansehen freigegeben' });
    const body = Create.safeParse(req.body ?? {});
    if (!body.success) return reply.code(400).send({ error: 'Ungültige Angaben' });
    const n = (await s.geogebra.list(a.projectId, [a.scope])).length;
    const title = body.data.title || `Konstruktion ${n + 1}`;
    const id = await s.geogebra.create(a.projectId, a.scope, title, body.data.app, a.userId, body.data.data ?? '');
    changed(a.projectId, a.scope, id, a.userId, body.data.data ? 1 : 0);
    return { ok: true, id };
  });

  app.get<{ Params: PI }>('/api/projects/:id/geogebra/:scope/:gid', async (req, reply) => {
    const a = await item(req, reply);
    if (!a) return;
    return reply.header('Cache-Control', 'no-store').send({ ok: true, item: a.item, data: await s.geogebra.data(a.item.id), write: a.write });
  });

  // Bild der Grafikansicht (Folien, Übersicht); ?v= hält es im Browser, bis sich die Version ändert
  app.get<{ Params: PI; Querystring: { v?: string } }>('/api/projects/:id/geogebra/:scope/:gid/bild.png', async (req, reply) => {
    const a = await item(req, reply);
    if (!a) return;
    const png = await s.geogebra.image(a.item.id);
    if (!png) return reply.code(404).send({ error: 'Noch kein Bild' });
    return reply
      .header('Cache-Control', req.query.v ? 'private, max-age=31536000, immutable' : 'no-store')
      .type('image/png')
      .send(Buffer.from(png, 'base64'));
  });

  const Save = z.object({ data: z.string().min(1).max(MAX_BYTES).regex(B64), png: z.string().max(MAX_BYTES).regex(B64).default(''), version: z.number().int().min(0) });
  app.put<{ Params: PI }>('/api/projects/:id/geogebra/:scope/:gid', { bodyLimit: 2 * MAX_BYTES }, async (req, reply) => {
    const a = await item(req, reply);
    if (!a) return;
    if (!a.write) return reply.code(403).send({ error: 'GeoGebra ist gerade nur zum Ansehen freigegeben' });
    const body = Save.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Ungültige Daten' });
    // eine .ggb-Datei ist ein ZIP: beginnt mit „PK“
    if (!Buffer.from(body.data.data.slice(0, 8), 'base64').subarray(0, 2).equals(Buffer.from('PK'))) return reply.code(400).send({ error: 'Keine GeoGebra-Datei' });
    try {
      const version = await s.geogebra.save(a.item.id, body.data.data, body.data.png, body.data.version, a.userId);
      changed(a.projectId, a.scope, a.item.id, a.userId, version);
      return { ok: true, version };
    } catch (e) {
      if (e instanceof GgbConflict) return reply.code(409).send({ error: e.message, version: e.current });
      throw e;
    }
  });

  const Patch = z.object({ title: z.string().trim().min(1).max(200) });
  app.patch<{ Params: PI }>('/api/projects/:id/geogebra/:scope/:gid', async (req, reply) => {
    const a = await item(req, reply);
    if (!a) return;
    if (!a.write) return reply.code(403).send({ error: 'GeoGebra ist gerade nur zum Ansehen freigegeben' });
    const body = Patch.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Ungültiger Titel' });
    await s.geogebra.rename(a.item.id, body.data.title);
    changed(a.projectId, a.scope, a.item.id, a.userId, a.item.version);
    return { ok: true };
  });

  app.delete<{ Params: PI }>('/api/projects/:id/geogebra/:scope/:gid', async (req, reply) => {
    const a = await item(req, reply);
    if (!a) return;
    if (!a.write) return reply.code(403).send({ error: 'GeoGebra ist gerade nur zum Ansehen freigegeben' });
    await s.geogebra.remove(a.item.id);
    await s.audit.append({ actorId: a.userId, action: 'geogebra.deleted', projectId: a.projectId, data: { scope: a.scope, id: a.item.id, title: a.item.title } }).catch(() => {});
    changed(a.projectId, a.scope, a.item.id, a.userId, a.item.version, true);
    return { ok: true };
  });
}

/** Echtzeit: wer GeoGebra-Konstruktionen eines Bereichs offen hat, erfährt von Änderungen der anderen */
export function geogebraSocket(nsp: Namespace, s: Services) {
  s.geogebraEvents.on('changed', (e: { projectId: number; scope: string }) => nsp.to(`ggb:${e.projectId}:${e.scope}`).emit('geogebra', e));
  nsp.on('connection', (socket) => {
    socket.on('geogebra:join', async (msg: { projectId?: unknown; scope?: unknown }, ack?: (r: { ok: boolean; error?: string }) => void) => {
      const sess = socket.data.session as { userId: number; projectId: number | null };
      const projectId = Number(msg?.projectId);
      if (!Number.isInteger(projectId) || (sess.projectId !== null && sess.projectId !== projectId)) return ack?.({ ok: false, error: 'Kein Zugriff' });
      const r = await mapScopes(s, sess.userId, projectId);
      const sc = r?.scopes.find((x) => x.scope === msg?.scope);
      if (!sc) return ack?.({ ok: false, error: 'Kein Zugriff' });
      for (const rm of socket.rooms) if (rm.startsWith('ggb:')) void socket.leave(rm);
      await socket.join(`ggb:${projectId}:${sc.scope}`);
      ack?.({ ok: true });
    });
  });
}
