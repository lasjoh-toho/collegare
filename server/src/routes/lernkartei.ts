import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { requireSession } from '../http/auth.js';
import { UebungError } from '../projects/uebungResults.js';
import type { Services } from '../services.js';

/**
 * Lernkartei der Lernenden (Wunsch Jo, 25. Dezember 2026): eigene Sammlung von Aufgaben aus Übungen, geübt nach
 * Fächern. Jede Person sieht nur ihre Karten; beim Start aus Moodle nur die Karten dieses Projekts.
 */
export function lernkarteiRoutes(app: FastifyInstance, s: Services) {
  const fail = (reply: FastifyReply, e: unknown) => {
    if (e instanceof UebungError) return reply.code(e.status).send({ error: e.message });
    throw e;
  };
  app.get('/api/lernkartei', async (req, reply) => {
    const sess = requireSession(req, reply);
    if (!sess) return;
    return { cards: await s.uebungKartei.list(sess.userId, sess.projectId), now: Date.now() };
  });
  const Answer = z.object({ answer: z.unknown().optional(), helped: z.boolean().optional() });
  app.post<{ Params: { id: string } }>('/api/lernkartei/:id/antwort', { bodyLimit: 256 * 1024 }, async (req, reply) => {
    const sess = requireSession(req, reply);
    if (!sess) return;
    const body = Answer.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Ungültige Antwort' });
    try {
      return await s.uebungKartei.answer(sess.userId, Number(req.params.id), sess.projectId, body.data);
    } catch (e) {
      return fail(reply, e);
    }
  });
  app.patch<{ Params: { id: string } }>('/api/lernkartei/:id', async (req, reply) => {
    const sess = requireSession(req, reply);
    if (!sess) return;
    const body = z.object({ box: z.number().int().min(1).max(6) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Fach angeben' });
    try {
      await s.uebungKartei.move(sess.userId, Number(req.params.id), sess.projectId, body.data.box);
      return { ok: true };
    } catch (e) {
      return fail(reply, e);
    }
  });
  app.delete<{ Params: { id: string } }>('/api/lernkartei/:id', async (req, reply) => {
    const sess = requireSession(req, reply);
    if (!sess) return;
    try {
      await s.uebungKartei.remove(sess.userId, Number(req.params.id), sess.projectId);
      return { ok: true };
    } catch (e) {
      return fail(reply, e);
    }
  });
}
