/**
 * Songs und Patterns für mmmusik im Projekt (Wunsch Jo, 1. Januar 2027). mmmusik läuft im iframe vom eigenen Server
 * (client/public/mmmusik/<stand>/, scripts/mmmusik-holen.sh) und zeigt die Einträge im Reiter „Collegare“ seines
 * Seitenmenüs. Die Lehrkraft legt Songs und Patterns ab, benennt sie um, löscht sie und stellt ein Startlied ein;
 * Lernende sehen und laden sie, sobald die Ampel nicht rot ist.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireSession } from '../http/auth.js';
import { MMM_KINDS } from '../projects/mmmusik.js';
import { toolLevel } from '../projects/settings.js';
import type { Services } from '../services.js';

/** ein Song aus mmmusik ist JSON mit Noten; großzügig, auch lange mehrspurige Stücke passen */
const MAX_BYTES = 8 * 1024 * 1024;

type P = { id: string };
type PI = P & { mid: string };

export function mmmusikRoutes(app: FastifyInstance, s: Services) {
  async function access(req: FastifyRequest<{ Params: P }>, reply: FastifyReply) {
    const sess = requireSession(req, reply);
    if (!sess) return null;
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId) || (sess.projectId !== null && sess.projectId !== projectId)) return void reply.code(403).send({ error: 'Kein Zugriff auf dieses Projekt' });
    const role = await s.projects.roleOf(sess.userId, projectId);
    if (!role) return void reply.code(404).send({ error: 'Projekt nicht gefunden' });
    const project = await s.projects.get(projectId);
    // Ampel: rot = für Lernende unsichtbar; gelb und grün = laden (ablegen darf nur die Lehrkraft)
    if (role === 'student' && project && toolLevel(project.settings, 'mmmusik') === 'hidden') return void reply.code(403).send({ error: 'mmmusik ist in diesem Projekt nicht freigegeben' });
    return { userId: sess.userId, projectId, role, teacher: role === 'teacher', werkstatt: project?.kind === 'werkstatt' };
  }
  async function teacher(req: FastifyRequest<{ Params: P }>, reply: FastifyReply) {
    const a = await access(req, reply);
    if (!a) return null;
    if (!a.teacher) return void reply.code(403).send({ error: 'Songs und Patterns legt die Lehrkraft ab' });
    return a;
  }

  app.get<{ Params: P }>('/api/projects/:id/mmmusik', async (req, reply) => {
    const a = await access(req, reply);
    if (!a) return;
    const items = await s.mmmusik.list(a.projectId);
    return { role: a.role, write: a.teacher, werkstatt: a.werkstatt, items };
  });

  app.get<{ Params: PI }>('/api/projects/:id/mmmusik/:mid', async (req, reply) => {
    const a = await access(req, reply);
    if (!a) return;
    const it = await s.mmmusik.get(a.projectId, Number(req.params.mid));
    if (!it) return reply.code(404).send({ error: 'Nicht gefunden' });
    const raw = await s.mmmusik.data(it.id);
    let data: unknown = null;
    try {
      data = JSON.parse(raw);
    } catch {
      /* kaputter Eintrag: leer zurück */
    }
    return { item: it, data };
  });

  const Create = z.object({ kind: z.enum(MMM_KINDS), title: z.string().trim().min(1).max(200), data: z.record(z.string(), z.unknown()) });
  app.post<{ Params: P }>('/api/projects/:id/mmmusik', async (req, reply) => {
    const a = await teacher(req, reply);
    if (!a) return;
    const body = Create.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Ungültiger Eintrag' });
    const json = JSON.stringify(body.data.data);
    if (json.length > MAX_BYTES) return reply.code(413).send({ error: 'Zu groß (höchstens 8 MB)' });
    const id = await s.mmmusik.create(a.projectId, body.data.kind, body.data.title, json, a.userId);
    await s.audit.append({ actorId: a.userId, action: 'mmmusik.added', projectId: a.projectId, data: { id, kind: body.data.kind } });
    return { id };
  });

  const Patch = z.object({ title: z.string().trim().min(1).max(200).optional(), preset: z.boolean().optional(), data: z.record(z.string(), z.unknown()).optional() });
  app.patch<{ Params: PI }>('/api/projects/:id/mmmusik/:mid', async (req, reply) => {
    const a = await teacher(req, reply);
    if (!a) return;
    const body = Patch.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Ungültige Änderung' });
    const it = await s.mmmusik.get(a.projectId, Number(req.params.mid));
    if (!it) return reply.code(404).send({ error: 'Nicht gefunden' });
    if (body.data.preset !== undefined && it.kind !== 'song') return reply.code(400).send({ error: 'Nur ein Song kann Startlied sein' });
    const json = body.data.data ? JSON.stringify(body.data.data) : undefined;
    if (json && json.length > MAX_BYTES) return reply.code(413).send({ error: 'Zu groß (höchstens 8 MB)' });
    if (body.data.title !== undefined || json) await s.mmmusik.update(it.id, { title: body.data.title, data: json });
    if (body.data.preset !== undefined) await s.mmmusik.setPreset(a.projectId, it.id, body.data.preset);
    return { ok: true };
  });

  app.delete<{ Params: PI }>('/api/projects/:id/mmmusik/:mid', async (req, reply) => {
    const a = await teacher(req, reply);
    if (!a) return;
    const it = await s.mmmusik.get(a.projectId, Number(req.params.mid));
    if (!it) return reply.code(404).send({ error: 'Nicht gefunden' });
    await s.mmmusik.remove(it.id);
    await s.audit.append({ actorId: a.userId, action: 'mmmusik.removed', projectId: a.projectId, data: { id: it.id } });
    return { ok: true };
  });
}
