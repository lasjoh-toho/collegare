import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireSession } from '../http/auth.js';
import { UebungError } from '../projects/uebungResults.js';
import type { Services } from '../services.js';

/**
 * Aufgabenkartei der Lehrkräfte (Wunsch Jo, 26. Dezember 2026): Aufgaben aus allen eigenen Übungen als einzelne
 * Bausteine, zum Durchsuchen und Einsetzen in andere Übungen. Jede Lehrkraft sieht ihre eigenen und die, die andere
 * Lehrkräfte frei gegeben haben; Lernende sehen nichts davon.
 *
 *   GET    /api/aufgabenkartei                 eigene Bausteine (beim ersten Aufruf werden alte Übungen eingesammelt)
 *   POST   /api/aufgabenkartei/sammeln         alle eigenen Übungen noch einmal einsammeln
 *   POST   /api/aufgabenkartei/aufgaben        {ids, einsetzen?} Aufgaben zu Bausteinen (Vorschau oder Einsetzen)
 *   PATCH  /api/aufgabenkartei/:id             {tags?, subject?, grade?, shared?} nur eigene
 *   DELETE /api/aufgabenkartei/:id             aus der Kartei nehmen
 */
export function aufgabenkarteiRoutes(app: FastifyInstance, s: Services) {
  const fail = (reply: FastifyReply, e: unknown) => {
    if (e instanceof UebungError) return reply.code(e.status).send({ error: e.message });
    throw e;
  };
  async function teacher(req: FastifyRequest, reply: FastifyReply) {
    const sess = requireSession(req, reply);
    if (!sess) return null;
    const ok = sess.projectId !== null ? (await s.projects.roleOf(sess.userId, sess.projectId)) === 'teacher' : await s.aufgabenkartei.isTeacher(sess.userId);
    if (!ok) return void reply.code(403).send({ error: 'Die Aufgabenkartei gibt es nur für Lehrkräfte' });
    return sess;
  }
  /** Projekte, in denen die Person Lehrkraft ist, samt eigener Werkstatt (Materialien im Portal) */
  async function teacherProjects(userId: number, projectId: number | null) {
    const ids = (await s.projects.listFor(userId)).filter((p) => p.role === 'teacher').map((p) => p.id);
    if (projectId === null) ids.push(await s.projects.werkstatt(userId));
    return ids;
  }

  app.get('/api/aufgabenkartei', async (req, reply) => {
    const sess = await teacher(req, reply);
    if (!sess) return;
    let collected: { added: number; updated: number } | null = null;
    if (sess.projectId === null && !(await s.aufgabenkartei.collectedOnce(sess.userId))) collected = await s.aufgabenkartei.collectAll(sess.userId, await teacherProjects(sess.userId, null));
    return { bausteine: await s.aufgabenkartei.list(sess.userId), collected };
  });

  app.post('/api/aufgabenkartei/sammeln', async (req, reply) => {
    const sess = await teacher(req, reply);
    if (!sess) return;
    const r = await s.aufgabenkartei.collectAll(sess.userId, await teacherProjects(sess.userId, sess.projectId));
    await s.audit.append({ actorId: sess.userId, action: 'aufgabenkartei.gesammelt', data: r });
    return r;
  });

  const Ids = z.object({ ids: z.array(z.number().int()).min(1).max(200), einsetzen: z.boolean().optional() });
  app.post('/api/aufgabenkartei/aufgaben', async (req, reply) => {
    const sess = await teacher(req, reply);
    if (!sess) return;
    const body = Ids.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Bausteine angeben' });
    const tasks = await s.aufgabenkartei.tasks(sess.userId, body.data.ids);
    if (body.data.einsetzen) await s.aufgabenkartei.used(sess.userId, tasks.map((t) => t.id));
    return { tasks };
  });

  const Meta = z.object({ tags: z.array(z.string().max(60)).max(30).optional(), subject: z.string().max(200).optional(), grade: z.string().max(200).optional(), shared: z.boolean().optional() });
  app.patch<{ Params: { id: string } }>('/api/aufgabenkartei/:id', async (req, reply) => {
    const sess = await teacher(req, reply);
    if (!sess) return;
    const body = Meta.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Ungültige Angaben' });
    try {
      await s.aufgabenkartei.setMeta(sess.userId, Number(req.params.id), body.data);
      if (body.data.shared !== undefined) await s.audit.append({ actorId: sess.userId, action: body.data.shared ? 'aufgabenkartei.frei' : 'aufgabenkartei.privat', data: { id: Number(req.params.id) } });
      return { ok: true };
    } catch (e) {
      return fail(reply, e);
    }
  });

  app.delete<{ Params: { id: string } }>('/api/aufgabenkartei/:id', async (req, reply) => {
    const sess = await teacher(req, reply);
    if (!sess) return;
    try {
      await s.aufgabenkartei.hide(sess.userId, Number(req.params.id));
      return { ok: true };
    } catch (e) {
      return fail(reply, e);
    }
  });
}
