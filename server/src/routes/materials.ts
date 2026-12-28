import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireSession } from '../http/auth.js';
import { MaterialError, reaches, type Audience, type Viewer } from '../projects/materials.js';
import type { Services } from '../services.js';
import { UebungError } from '../projects/uebungResults.js';
import { mergeTeam, teamRole, TeamError, type LyNote, type Team, type TeamDoc } from '../shared/layoutTeam.js';

/**
 * Einführendes Material (Wunsch Jo): alle Mitglieder lesen, Lehrkräfte pflegen. Läuft auch im Moodle-Start (LTI),
 * weil es Teil von Collegare ist; LTI selbst muss dafür nichts übertragen.
 */
export function materialRoutes(app: FastifyInstance, s: Services) {
  async function member(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply, need: 'member' | 'teacher') {
    const sess = requireSession(req, reply);
    if (!sess) return null;
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId) || (sess.projectId !== null && sess.projectId !== projectId)) return void reply.code(403).send({ error: 'Kein Zugriff auf dieses Projekt' });
    const role = await s.projects.roleOf(sess.userId, projectId);
    if (!role) return void reply.code(404).send({ error: 'Projekt nicht gefunden' });
    if (need === 'teacher' && role !== 'teacher') return void reply.code(403).send({ error: 'Nur für Lehrkräfte' });
    return { userId: sess.userId, projectId, role };
  }
  /** Wer liest: Lehrkräfte alles, Lernende mit ihrer Gruppe (für Material nur für bestimmte Gruppen oder Personen) */
  async function viewer(a: { userId: number; projectId: number; role: string }): Promise<Viewer> {
    if (a.role === 'teacher') return { teacher: true };
    const board = await s.projects.board(a.projectId);
    return { teacher: false, userId: a.userId, groupId: board.members.find((m) => m.userId === a.userId)?.groupId ?? null };
  }
  const AudienceBody = z.object({ groups: z.array(z.number().int()).max(200), users: z.array(z.number().int()).max(500) }).nullable();
  /** nur Gruppen und Personen, die es im Projekt gibt */
  async function cleanAudience(projectId: number, a: Audience | null): Promise<Audience | null> {
    if (!a) return null;
    const board = await s.projects.board(projectId);
    const groups = a.groups.filter((g) => board.groups.some((x) => x.id === g));
    const users = a.users.filter((u) => board.members.some((x) => x.userId === u));
    return groups.length || users.length ? { groups, users } : null;
  }

  /**
   * Aufgabenkartei (26. Dezember 2026): nach dem Speichern einer Übung ihre Aufgaben als Bausteine der Lehrkraft
   * sammeln. Ein Fehler dabei darf das Speichern nicht scheitern lassen.
   */
  async function toKartei(a: { userId: number; projectId: number }, mid: number) {
    try {
      const p = await s.materials.page(a.projectId, mid);
      if (p?.kind === 'uebung') await s.aufgabenkartei.collect(a.userId, a.projectId, mid, p.title, p.body, { subject: p.subject, grade: p.grade });
    } catch (e) {
      app.log.warn({ err: e, material: mid }, 'Aufgabenkartei: Sammeln fehlgeschlagen');
    }
  }

  const fail = (reply: FastifyReply, e: unknown) => {
    if (e instanceof MaterialError || e instanceof UebungError) return reply.code(e.status).send({ error: e.message });
    throw e;
  };

  /** Werkstatt der Lehrkraft (Werkzeuge und Materialien im Portal); wird beim ersten Aufruf angelegt */
  app.get('/api/werkstatt', async (req, reply) => {
    const sess = requireSession(req, reply);
    if (!sess) return;
    if (sess.projectId !== null) return reply.code(403).send({ error: 'Die Werkstatt gibt es nur im Portal, nicht beim Start aus einem Projekt' });
    const teaches = await s.db
      .selectFrom('memberships')
      .innerJoin('contexts', 'contexts.id', 'memberships.context_id')
      .select('contexts.id')
      .where('memberships.user_id', '=', sess.userId)
      .where('memberships.role', 'in', ['teacher', 'admin'])
      .where('contexts.kind', '!=', 'werkstatt')
      .executeTakeFirst();
    if (!teaches) return reply.code(403).send({ error: 'Nur für Lehrkräfte' });
    return { projectId: await s.projects.werkstatt(sess.userId) };
  });

  /**
   * Adresse von Autogra.fi für den Druck von Arbeitsblättern und Klassenarbeiten mit persönlichen QR-Codes (Jo,
   * 22. November 2026): abgeleitet aus der Rücksprung-Adresse der angebundenen App („…/auth/oidc/callback“), sonst
   * aus AUTOGRAFI_URL. Klassenliste und Codes holt der Browser dort selbst mit der Anmeldung in Autogra.fi.
   */
  app.get('/api/autografi', async (req, reply) => {
    const sess = requireSession(req, reply);
    if (!sess) return;
    let url: string | null = null;
    for (const c of await s.oidc.clients()) {
      for (const u of c.redirectUris) {
        const m = /^(https?:\/\/.+?)\/(?:auth\/)?oidc\/callback\/?$/.exec(u);
        if (m && (!url || /autogra/i.test(c.title + u))) url = m[1];
      }
    }
    return { url: url ?? (process.env.AUTOGRAFI_URL?.replace(/\/+$/, '') || null) };
  });

  /** Ziele zum Übernehmen: eigene Projekte als Lehrkraft mit ihren Gruppen und Lernenden */
  app.get('/api/werkstatt/ziele', async (req, reply) => {
    const sess = requireSession(req, reply);
    if (!sess) return;
    const list = (await s.projects.listFor(sess.userId)).filter((p) => p.role === 'teacher' && (sess.projectId === null || p.id === sess.projectId));
    const out = [];
    for (const p of list) {
      const b = await s.projects.board(p.id);
      out.push({
        id: p.id,
        title: p.title,
        mode: p.mode,
        groups: b.groups.map((g, i) => ({ id: g.id, title: g.title || `Gruppe ${i + 1}` })),
        members: b.members.map((m) => ({ id: m.userId, name: m.name, groupId: m.groupId })),
      });
    }
    return { projects: out };
  });

  /** Kopien der eigenen Materialien in eigenen Projekten (Materialübersicht, Filter „Meine freigegebenen“) */
  app.get('/api/werkstatt/uebernommen', async (req, reply) => {
    const sess = requireSession(req, reply);
    if (!sess) return;
    if (sess.projectId !== null) return reply.code(403).send({ error: 'Nur im Portal' });
    const w = await s.projects.werkstatt(sess.userId);
    const mine = (await s.projects.listFor(sess.userId)).filter((p) => p.role === 'teacher' && p.id !== w);
    const copies = await s.materials.copiesOf(w, mine.map((p) => p.id));
    const title = new Map(mine.map((p) => [p.id, p.title]));
    return { copies: copies.map((c) => ({ ...c, title: title.get(c.projectId) ?? '' })) };
  });

  /**
   * Alle Materialien der Lehrkraft für die Materialübersicht (Jo, 26. Dezember 2026): die eigene Sammlung und das
   * Material aller Projekte, in denen sie Lehrkraft ist, mit Projekt und „eigene“ (selbst angelegt).
   */
  app.get('/api/werkstatt/alle', async (req, reply) => {
    const sess = requireSession(req, reply);
    if (!sess) return;
    if (sess.projectId !== null) return reply.code(403).send({ error: 'Nur im Portal' });
    const w = await s.projects.werkstatt(sess.userId);
    const projects = [{ id: w, title: '' }, ...(await s.projects.listFor(sess.userId)).filter((p) => p.role === 'teacher' && p.id !== w)];
    const mine = await s.materials.authoredBy(projects.map((p) => p.id), sess.userId);
    const out = [];
    for (const p of projects) {
      for (const m of await s.materials.list(p.id)) out.push({ ...m, projectId: p.id, project: p.id === w ? null : p.title, mine: p.id === w || mine.has(m.id) });
    }
    return { werkstatt: w, materials: out };
  });

  // Dateien kommen als rohe Bytes (Name und Titel in der Adresse), ohne Multipart-Abhängigkeit
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: 200 * 1024 * 1024 }, (_req, body, done) => done(null, body));

  /**
   * Bilder der Layouts als eigene Dateien (Jo, 27. Dezember 2026): hochladen darf, wer im Projekt ist (auch Gruppen einer
   * gemeinsamen Broschüre), höchstens 12 MB je Bild (Paketgrenze von MariaDB). Abrufen ebenso; der Inhalt ändert sich
   * nie (Name = sha256), Browser behalten ihn.
   */
  const ASSET_MAX = 12 * 1024 * 1024;
  const ASSET_MIME = /^image\/(png|jpeg|webp|gif|avif)$/;
  app.post<{ Params: { id: string }; Querystring: { mime?: string } }>('/api/projects/:id/materials/bild', { bodyLimit: ASSET_MAX + 1024 }, async (req, reply) => {
    const a = await member(req, reply, 'member');
    if (!a) return;
    const mime = String(req.query.mime ?? '');
    if (!ASSET_MIME.test(mime)) return reply.code(400).send({ error: 'Nur Bilder (PNG, JPEG, WebP, GIF, AVIF)' });
    if (!Buffer.isBuffer(req.body) || !req.body.length) return reply.code(400).send({ error: 'Kein Bild' });
    if (req.body.length > ASSET_MAX) return reply.code(400).send({ error: 'Bild zu groß (höchstens 12 MB)' });
    return { hash: await s.materials.putAsset(a.projectId, mime, req.body) };
  });
  app.get<{ Params: { id: string; hash: string } }>('/api/projects/:id/materials/bild/:hash', async (req, reply) => {
    const a = await member(req, reply, 'member');
    if (!a) return;
    if (!/^[0-9a-f]{64}$/.test(req.params.hash)) return reply.code(404).send({ error: 'Bild nicht gefunden' });
    const f = await s.materials.asset(a.projectId, req.params.hash);
    if (!f) return reply.code(404).send({ error: 'Bild nicht gefunden' });
    return reply.header('content-type', f.mime).header('x-content-type-options', 'nosniff').header('cache-control', 'private, max-age=31536000, immutable').send(f.data);
  });

  app.get<{ Params: { id: string } }>('/api/projects/:id/materials', async (req, reply) => {
    const a = await member(req, reply, 'member');
    if (!a) return;
    return { materials: await s.materials.list(a.projectId, await viewer(a)), canEdit: a.role === 'teacher' };
  });

  /** Suche im Inhalt der Materialien (Lehrkräfte): Antwort sind die passenden Kennungen */
  app.get<{ Params: { id: string }; Querystring: { q?: string } }>('/api/projects/:id/materials/suche', async (req, reply) => {
    const a = await member(req, reply, 'teacher');
    if (!a) return;
    return { ids: await s.materials.search(a.projectId, String(req.query.q ?? '').slice(0, 200)) };
  });

  // Lernseite: bis 4 MB Text (eingebettete Bilder als data:-Adressen eingeschlossen). Übungen (Jo, 26. Dezember 2026):
  // Grenze je Aufgabe statt für die ganze Übung, die Übung selbst darf größer werden (Bilder verkleinert der Browser).
  const PAGE_MAX = 4_000_000;
  const TASK_MAX = 2_600_000;
  const UEBUNG_MAX = 12_500_000;
  // Layout (Jo, 27. Dezember 2026: 4 MB „äußerst geizig“): 12 MB samt Bildern, unter der Paketgrenze von MariaDB (16 MB)
  const LAYOUT_MAX = 12_500_000;
  const BODY_LIMIT = 16 * 1024 * 1024;
  function sizeProblem(kind: string, text: string): string | null {
    if (kind === 'layout') return text.length > LAYOUT_MAX ? 'Das Layout ist zu groß (höchstens 12 MB samt Bildern).' : null;
    if (kind !== 'uebung') return text.length > PAGE_MAX ? 'Zu groß (höchstens 4 MB samt Bildern).' : null;
    try {
      const tasks = (JSON.parse(text) as { tasks?: unknown[] }).tasks ?? [];
      const big = tasks.flatMap((t, i) => (JSON.stringify(t).length > TASK_MAX ? [i + 1] : []));
      if (big.length) return `Aufgabe ${big.join(', ')} ist zu groß (höchstens 2,5 MB je Aufgabe samt Bildern und Tönen).`;
    } catch {
      return 'Die Übung ist ungültig.';
    }
    return null;
  }
  const PageBody = z.object({ kind: z.enum(['page', 'blatt', 'uebung', 'layout', 'roh', 'entwurf']).default('page'), visible: z.boolean().default(true), title: z.string().max(200).default(''), body: z.string().max(UEBUNG_MAX).default(''), note: z.string().max(5000).default('') });
  app.post<{ Params: { id: string } }>('/api/projects/:id/materials/page', { bodyLimit: BODY_LIMIT }, async (req, reply) => {
    const a = await member(req, reply, 'teacher');
    if (!a) return;
    const body = PageBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Seite zu groß oder ungültig' });
    const big = sizeProblem(body.data.kind, body.data.body);
    if (big) return reply.code(400).send({ error: big });
    const id = await s.materials.addPage(a.projectId, a.userId, body.data.title, body.data.body, body.data.note, body.data.kind);
    if (!body.data.visible || body.data.kind === 'roh' || body.data.kind === 'entwurf') await s.materials.update(a.projectId, id, { visible: false });
    if (body.data.kind === 'uebung') await toKartei(a, id);
    await s.audit.append({ actorId: a.userId, action: 'material.added', projectId: a.projectId, data: { id, kind: body.data.kind } });
    return { id };
  });

  app.get<{ Params: { id: string; mid: string } }>('/api/projects/:id/materials/:mid', async (req, reply) => {
    const a = await member(req, reply, 'member');
    if (!a) return;
    const p = await s.materials.page(a.projectId, Number(req.params.mid));
    const v = await viewer(a);
    // Rohmaterial und Entwurf (Jo, 28. Dezember 2026) sehen nur Lehrkräfte
    if (!p || !reaches(p, v) || ((p.kind === 'roh' || p.kind === 'entwurf') && a.role !== 'teacher')) return reply.code(404).send({ error: 'Seite nicht gefunden' });
    const team = p.kind === 'layout' ? teamOf(p.body) : undefined;
    if (team || (p.kind === 'layout' && a.role === 'teacher')) {
      const r = teamRole(team, { teacher: a.role === 'teacher', userId: a.userId, groupId: v.teacher ? null : v.groupId });
      const board = await s.projects.board(a.projectId);
      return { page: p, canEdit: !!r.role, locks: locksOut(a.projectId, p.id, a.userId), team: { role: r.role, sections: r.sections, teacher: a.role === 'teacher', groups: board.groups.map((g) => ({ id: g.id, title: g.title, color: g.color })), people: board.members.map((m) => ({ id: m.userId, name: m.name, groupId: m.groupId })) } };
    }
    return { page: p, canEdit: a.role === 'teacher' };
  });

  /** Einteilung einer gemeinsamen Broschüre aus dem gespeicherten Layout */
  function teamOf(body: string): Team | undefined {
    try {
      const t = (JSON.parse(body) as { team?: Team }).team;
      return t && Array.isArray(t.sections) && Array.isArray(t.editors) ? t : undefined;
    } catch {
      return undefined;
    }
  }
  /**
   * Gemeinsame Broschüre speichern (Wunsch Jo, 24. Dezember 2026): Gruppen speichern nur ihren Abschnitt, die Redaktion
   * alles, was sie angefasst hat; die Antwort ist der zusammengeführte Stand.
   */
  const Ids = z.array(z.string().max(40)).max(2000);
  const TeamSave = z.object({
    body: z.string().max(LAYOUT_MAX),
    touched: z.array(z.string().max(40)).max(100).default([]),
    diff: z.object({ pages: Ids, order: z.boolean(), meta: z.boolean(), gone: Ids.optional() }).optional(),
    title: z.string().max(200).optional(),
  });
  app.put<{ Params: { id: string; mid: string } }>('/api/projects/:id/materials/:mid/gemeinsam', { bodyLimit: BODY_LIMIT }, async (req, reply) => {
    const a = await member(req, reply, 'member');
    if (!a) return;
    const body = TeamSave.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Layout zu groß oder ungültig' });
    const mid = Number(req.params.mid);
    const p = await s.materials.page(a.projectId, mid);
    const v = await viewer(a);
    if (!p || p.kind !== 'layout' || !reaches(p, v)) return reply.code(404).send({ error: 'Layout nicht gefunden' });
    let stored: TeamDoc;
    let next: TeamDoc;
    try {
      stored = JSON.parse(p.body) as TeamDoc;
      next = JSON.parse(body.data.body) as TeamDoc;
    } catch {
      return reply.code(400).send({ error: 'Layout ungültig' });
    }
    if (!Array.isArray(next.pages) || typeof next.stories !== 'object') return reply.code(400).send({ error: 'Layout ungültig' });
    const teacher = a.role === 'teacher';
    const r = teamRole(stored.team, { teacher, userId: a.userId, groupId: v.teacher ? null : v.groupId });
    if (!r.role) return reply.code(403).send({ error: 'Du gehörst weder zur Redaktion noch zu einer Gruppe dieser Broschüre' });
    try {
      // Seiten, die gerade jemand anderes bearbeitet, nicht von mir übernehmen
      const held = othersPages(a.projectId, mid, a.userId);
      const diff = body.data.diff ? { ...body.data.diff, pages: body.data.diff.pages.filter((x) => !held.has(x)) } : undefined;
      const merged = mergeTeam(stored, next, { role: r.role, sections: r.sections, teacher, touched: body.data.touched, diff });
      const out = JSON.stringify(merged);
      if (out.length > LAYOUT_MAX) return reply.code(400).send({ error: 'Das Layout ist zu groß (höchstens 12 MB samt Bildern).' });
      await s.materials.update(a.projectId, mid, { body: out, title: r.role === 'redaktion' ? body.data.title : undefined });
      return { body: out };
    } catch (e) {
      if (e instanceof TeamError) return reply.code(e.status).send({ error: e.message });
      return fail(reply, e);
    }
  });
  /**
   * Wer gerade welche Seite bearbeitet (nur im Speicher, verfällt nach 30 Sekunden ohne Lebenszeichen). Solange jemand
   * eine Seite bearbeitet, können andere dort nichts ändern (Wunsch Jo, 24. Dezember 2026).
   */
  const holds = new Map<string, Map<string, { userId: number; name: string; until: number }>>();
  function holdsOf(projectId: number, mid: number) {
    const k = projectId + ':' + mid;
    let m = holds.get(k);
    if (!m) holds.set(k, (m = new Map()));
    const now = Date.now();
    for (const [pg, h] of m) if (h.until < now) m.delete(pg);
    return m;
  }
  function othersPages(projectId: number, mid: number, userId: number): Set<string> {
    return new Set([...holdsOf(projectId, mid)].filter(([, h]) => h.userId !== userId).map(([pg]) => pg));
  }
  const locksOut = (projectId: number, mid: number, userId: number) =>
    [...holdsOf(projectId, mid)].filter(([, h]) => h.userId !== userId).map(([page, h]) => ({ page, userId: h.userId, name: h.name }));
  const Hold = z.object({ page: z.string().max(40).nullable() });
  app.post<{ Params: { id: string; mid: string } }>('/api/projects/:id/materials/:mid/seite', async (req, reply) => {
    const a = await member(req, reply, 'member');
    if (!a) return;
    const body = Hold.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Seite angeben' });
    const mid = Number(req.params.mid);
    const m = holdsOf(a.projectId, mid);
    for (const [pg, h] of m) if (h.userId === a.userId) m.delete(pg);
    let ok = true;
    if (body.data.page) {
      const h = m.get(body.data.page);
      if (h && h.userId !== a.userId) ok = false;
      else {
        const board = await s.projects.board(a.projectId);
        m.set(body.data.page, { userId: a.userId, name: board.members.find((x) => x.userId === a.userId)?.name ?? 'Jemand', until: Date.now() + 30_000 });
      }
    }
    return { ok, locks: locksOut(a.projectId, mid, a.userId) };
  });

  /** Notizen auf den Seiten eines Layouts: jede Person, die mitarbeitet, auch auf fremden Seiten; ändern nur die eigenen */
  const NoteOp = z.object({
    op: z.enum(['add', 'reply', 'edit', 'del', 'done']),
    id: z.string().max(40).optional(),
    page: z.string().max(40).optional(),
    x: z.number().min(-100).max(2000).optional(),
    y: z.number().min(-100).max(2000).optional(),
    text: z.string().max(4000).optional(),
    done: z.boolean().optional(),
  });
  app.post<{ Params: { id: string; mid: string } }>('/api/projects/:id/materials/:mid/notiz', async (req, reply) => {
    const a = await member(req, reply, 'member');
    if (!a) return;
    const body = NoteOp.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Notiz ungültig' });
    const mid = Number(req.params.mid);
    const p = await s.materials.page(a.projectId, mid);
    const v = await viewer(a);
    if (!p || p.kind !== 'layout' || !reaches(p, v)) return reply.code(404).send({ error: 'Layout nicht gefunden' });
    const d = JSON.parse(p.body) as TeamDoc;
    const teacher = a.role === 'teacher';
    const r = teamRole(d.team, { teacher, userId: a.userId, groupId: v.teacher ? null : v.groupId });
    if (!r.role) return reply.code(403).send({ error: 'Notizen schreiben können nur die, die an diesem Layout mitarbeiten' });
    const notes: LyNote[] = Array.isArray(d.notes) ? d.notes : [];
    const op = body.data;
    const n = op.id ? notes.find((x) => x.id === op.id) : undefined;
    const text = (op.text ?? '').trim();
    const board = await s.projects.board(a.projectId);
    const name = board.members.find((x) => x.userId === a.userId)?.name ?? 'Jemand';
    if (op.op === 'add') {
      if (!text || !op.page || !d.pages.some((x) => x.id === op.page)) return reply.code(400).send({ error: 'Text und Seite angeben' });
      if (notes.length >= 500) return reply.code(400).send({ error: 'Zu viele Notizen' });
      notes.push({ id: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), page: op.page, x: op.x ?? 10, y: op.y ?? 10, by: a.userId, name, text, at: Date.now() });
    } else {
      if (!n) return reply.code(404).send({ error: 'Notiz nicht gefunden' });
      const own = n.by === a.userId;
      if (op.op === 'reply') {
        if (!text) return reply.code(400).send({ error: 'Text angeben' });
        n.re = [...(n.re ?? []), { by: a.userId, name, text, at: Date.now() }].slice(-50);
      } else if (op.op === 'edit') {
        if (!own) return reply.code(403).send({ error: 'Nur eigene Notizen ändern' });
        if (text) n.text = text;
        if (op.x !== undefined && op.y !== undefined) ((n.x = op.x), (n.y = op.y));
      } else if (op.op === 'del') {
        if (!own && r.role !== 'redaktion') return reply.code(403).send({ error: 'Nur eigene Notizen löschen' });
        notes.splice(notes.indexOf(n), 1);
      } else {
        // erledigt: wer sie geschrieben hat, die Redaktion oder die Gruppe, der die Seite gehört
        const sec = d.pages.find((x) => x.id === n.page)?.sec;
        if (!own && r.role !== 'redaktion' && !(sec && r.sections.includes(sec))) return reply.code(403).send({ error: 'Erledigt setzen können die Verfasserin, die Redaktion oder die Gruppe der Seite' });
        n.done = !!op.done;
      }
    }
    d.notes = notes;
    await s.materials.update(a.projectId, mid, { body: JSON.stringify(d) });
    return { notes };
  });

  /** Abschnitt fertig melden (Gruppe oder Redaktion) oder wieder öffnen (nur Redaktion) */
  const Done = z.object({ section: z.string().max(40), done: z.boolean() });
  app.post<{ Params: { id: string; mid: string } }>('/api/projects/:id/materials/:mid/abschnitt', async (req, reply) => {
    const a = await member(req, reply, 'member');
    if (!a) return;
    const body = Done.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Abschnitt angeben' });
    const mid = Number(req.params.mid);
    const p = await s.materials.page(a.projectId, mid);
    const v = await viewer(a);
    if (!p || p.kind !== 'layout' || !reaches(p, v)) return reply.code(404).send({ error: 'Layout nicht gefunden' });
    const d = JSON.parse(p.body) as TeamDoc;
    const r = teamRole(d.team, { teacher: a.role === 'teacher', userId: a.userId, groupId: v.teacher ? null : v.groupId });
    const sec = d.team?.sections.find((x) => x.id === body.data.section);
    if (!sec || !r.sections.includes(sec.id)) return reply.code(403).send({ error: 'Nicht euer Abschnitt' });
    if (!body.data.done && r.role !== 'redaktion') return reply.code(403).send({ error: 'Wieder öffnen kann nur die Redaktion' });
    sec.done = body.data.done ? { at: Date.now(), by: a.userId } : undefined;
    const out = JSON.stringify(d);
    await s.materials.update(a.projectId, mid, { body: out });
    await s.audit.append({ actorId: a.userId, action: body.data.done ? 'layout.section.done' : 'layout.section.reopened', projectId: a.projectId, data: { id: mid, section: sec.id } });
    return { body: out };
  });

  const LinkBody = z.object({ visible: z.boolean().default(true), kind: z.enum(['link', 'video']), title: z.string().max(200).default(''), url: z.string().min(4).max(2000), note: z.string().max(5000).default('') });
  app.post<{ Params: { id: string } }>('/api/projects/:id/materials', async (req, reply) => {
    const a = await member(req, reply, 'teacher');
    if (!a) return;
    const body = LinkBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Adresse angeben' });
    try {
      const id = await s.materials.addLink(a.projectId, a.userId, body.data.kind, body.data.title, body.data.url, body.data.note);
      if (!body.data.visible) await s.materials.update(a.projectId, id, { visible: false });
      await s.audit.append({ actorId: a.userId, action: 'material.added', projectId: a.projectId, data: { id, kind: body.data.kind } });
      return { id };
    } catch (e) {
      return fail(reply, e);
    }
  });

  app.post<{ Params: { id: string }; Querystring: { name?: string; title?: string; sichtbar?: string } }>('/api/projects/:id/materials/file', { bodyLimit: 200 * 1024 * 1024 }, async (req, reply) => {
    const a = await member(req, reply, 'teacher');
    if (!a) return;
    if (!Buffer.isBuffer(req.body)) return reply.code(400).send({ error: 'Datei fehlt' });
    const p = await s.projects.get(a.projectId);
    try {
      const id = await s.materials.addFile(a.projectId, a.userId, req.query.title ?? '', req.query.name ?? 'datei', req.body, p!.settings.maxFileMb);
      if (req.query.sichtbar === '0') await s.materials.update(a.projectId, id, { visible: false });
      await s.audit.append({ actorId: a.userId, action: 'material.added', projectId: a.projectId, data: { id, kind: 'file', size: req.body.length } });
      return { id };
    } catch (e) {
      return fail(reply, e);
    }
  });

  // Datei ersetzen (Audioeditor): gleiche Grenze wie beim Hochladen
  app.put<{ Params: { id: string; mid: string }; Querystring: { name?: string } }>('/api/projects/:id/materials/:mid/datei', { bodyLimit: 200 * 1024 * 1024 }, async (req, reply) => {
    const a = await member(req, reply, 'teacher');
    if (!a) return;
    if (!Buffer.isBuffer(req.body)) return reply.code(400).send({ error: 'Datei fehlt' });
    const p = await s.projects.get(a.projectId);
    try {
      await s.materials.replaceFile(a.projectId, Number(req.params.mid), req.query.name ?? 'ton.wav', req.body, p!.settings.maxFileMb);
      await s.audit.append({ actorId: a.userId, action: 'material.replaced', projectId: a.projectId, data: { id: Number(req.params.mid), size: req.body.length } });
      return { ok: true };
    } catch (e) {
      return fail(reply, e);
    }
  });

  // Einzelspuren des Audioeditors (nur Lehrkräfte; Lernende hören die Mischung)
  app.put<{ Params: { id: string; mid: string } }>('/api/projects/:id/materials/:mid/spuren', { bodyLimit: 800 * 1024 * 1024 }, async (req, reply) => {
    const a = await member(req, reply, 'teacher');
    if (!a) return;
    if (!Buffer.isBuffer(req.body)) return reply.code(400).send({ error: 'Spuren fehlen' });
    const p = await s.projects.get(a.projectId);
    try {
      await s.materials.setTracks(a.projectId, Number(req.params.mid), req.body, p!.settings.maxFileMb);
      return { ok: true };
    } catch (e) {
      return fail(reply, e);
    }
  });
  app.get<{ Params: { id: string; mid: string } }>('/api/projects/:id/materials/:mid/spuren', async (req, reply) => {
    const a = await member(req, reply, 'teacher');
    if (!a) return;
    const t = await s.materials.tracks(a.projectId, Number(req.params.mid));
    if (!t) return reply.code(404).send({ error: 'Keine Spuren gespeichert' });
    return reply.header('content-type', 'application/octet-stream').header('cache-control', 'no-store').send(t);
  });

  const Patch = z.object({ visible: z.boolean().optional(), title: z.string().max(200).optional(), note: z.string().max(5000).optional(), body: z.string().max(UEBUNG_MAX).optional(), order: z.array(z.number().int()).max(500).optional(), tags: z.array(z.string().max(60)).max(30).optional(), audience: AudienceBody.optional(), subject: z.string().max(60).optional(), grade: z.string().max(30).optional(), kind: z.enum(['roh', 'entwurf']).optional() });
  app.patch<{ Params: { id: string; mid: string } }>('/api/projects/:id/materials/:mid', { bodyLimit: BODY_LIMIT }, async (req, reply) => {
    const a = await member(req, reply, 'teacher');
    if (!a) return;
    const body = Patch.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Ungültige Änderung' });
    if (body.data.body !== undefined) {
      const cur = await s.materials.one(Number(req.params.mid));
      const big = cur && cur.projectId === a.projectId ? sizeProblem(cur.kind, body.data.body) : null;
      if (big) return reply.code(400).send({ error: big });
    }
    try {
      if (body.data.order) await s.materials.reorder(a.projectId, body.data.order);
      if (body.data.kind) {
        await s.materials.reclassify(a.projectId, Number(req.params.mid), body.data.kind);
        await s.audit.append({ actorId: a.userId, action: 'material.reclassified', projectId: a.projectId, data: { id: Number(req.params.mid), kind: body.data.kind } });
      }
      const audience = body.data.audience === undefined ? undefined : await cleanAudience(a.projectId, body.data.audience);
      await s.materials.update(a.projectId, Number(req.params.mid), { title: body.data.title, note: body.data.note, body: body.data.body, visible: body.data.visible, tags: body.data.tags, audience, subject: body.data.subject, grade: body.data.grade });
      if (body.data.body !== undefined) await toKartei(a, Number(req.params.mid));
      if (body.data.audience !== undefined) await s.audit.append({ actorId: a.userId, action: 'material.audience', projectId: a.projectId, data: { id: Number(req.params.mid), audience: audience ?? 'alle' } });
      if (body.data.visible !== undefined) await s.audit.append({ actorId: a.userId, action: body.data.visible ? 'material.shown' : 'material.hidden', projectId: a.projectId, data: { id: Number(req.params.mid) } });
      return { ok: true };
    } catch (e) {
      return fail(reply, e);
    }
  });

  /**
   * Übernehmen (Jo, 20. November 2026): Material aus den „Materialien“ (Werkstatt) als Kopie in ein Projekt, z. B. als
   * einführendes Material, für alle Lernenden, einzelne Gruppen oder einzelne Personen. Lehrkraft in beiden Projekten.
   */
  const CopyBody = z.object({ to: z.number().int(), visible: z.boolean().default(false), audience: AudienceBody.default(null) });
  app.post<{ Params: { id: string; mid: string } }>('/api/projects/:id/materials/:mid/kopieren', async (req, reply) => {
    const a = await member(req, reply, 'teacher');
    if (!a) return;
    const body = CopyBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Zielprojekt angeben' });
    const src = await s.materials.one(Number(req.params.mid));
    if (!src || src.projectId !== a.projectId) return reply.code(404).send({ error: 'Material nicht gefunden' });
    if ((await s.projects.roleOf(a.userId, body.data.to)) !== 'teacher') return reply.code(403).send({ error: 'Nur in eigene Projekte' });
    try {
      const id = await s.materials.copy(src.id, body.data.to, a.userId, { visible: body.data.visible, audience: await cleanAudience(body.data.to, body.data.audience) });
      await s.audit.append({ actorId: a.userId, action: 'material.copied', projectId: body.data.to, data: { id, from: src.id, fromProject: a.projectId } });
      return { id };
    } catch (e) {
      return fail(reply, e);
    }
  });

  app.delete<{ Params: { id: string; mid: string } }>('/api/projects/:id/materials/:mid', async (req, reply) => {
    const a = await member(req, reply, 'teacher');
    if (!a) return;
    const own = await s.db.selectFrom('materials').select('id').where('id', '=', Number(req.params.mid)).where('project_id', '=', a.projectId).executeTakeFirst();
    await s.materials.remove(a.projectId, Number(req.params.mid));
    if (own) await s.uebungResults.removeAll(own.id);
    if (own) await s.uebungKartei.removeMaterial(own.id);
    await s.audit.append({ actorId: a.userId, action: 'material.removed', projectId: a.projectId, data: { id: Number(req.params.mid) } });
    return { ok: true };
  });

  // ---------------------------------------------------------------- Ergebnisse der Übungen (8. Dezember 2026)
  /** Übung, die die Person sehen darf */
  async function uebungFor(a: { userId: number; projectId: number; role: string }, mid: number) {
    const p = await s.materials.page(a.projectId, mid);
    if (!p || p.kind !== 'uebung' || !reaches(p, await viewer(a))) throw new UebungError('Übung nicht gefunden', 404);
    return p;
  }
  const Attempt = z.object({ taskId: z.string().min(1).max(40), kind: z.enum(['check', 'solution']), answer: z.unknown().optional() });
  // Versuch: Lernende speichern, Lehrkräfte probieren ohne Eintrag
  app.post<{ Params: { id: string; mid: string } }>('/api/projects/:id/materials/:mid/versuche', { bodyLimit: 256 * 1024 }, async (req, reply) => {
    const a = await member(req, reply, 'member');
    if (!a) return;
    const body = Attempt.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Ungültiger Versuch' });
    try {
      const mid = Number(req.params.mid);
      await uebungFor(a, mid);
      if (a.role === 'teacher') return { stored: false };
      const r = await s.uebungResults.record(a.projectId, mid, a.userId, body.data);
      let moodle: string | undefined;
      if (r.improved) {
        // bester Stand gestiegen: an Moodle senden, aber Lernende nicht lange warten lassen
        const job = s.uebungResults.sync(a.projectId, mid, { userIds: [a.userId] }).catch((e) => ({ error: String(e) }) as { error?: string; sent?: number });
        const res = await Promise.race([job, new Promise<null>((ok) => setTimeout(() => ok(null), 4000))]);
        if (res && 'sent' in res && res.sent) moodle = 'gesendet';
      }
      return { stored: true, verdict: r.verdict, moodle };
    } catch (e) {
      return fail(reply, e);
    }
  });
  app.get<{ Params: { id: string; mid: string } }>('/api/projects/:id/materials/:mid/stand', async (req, reply) => {
    const a = await member(req, reply, 'member');
    if (!a) return;
    try {
      const mid = Number(req.params.mid);
      await uebungFor(a, mid);
      if (a.role === 'teacher') return { tasks: {}, points: 0, max: 0, teacher: true, due: {}, cards: [] };
      return { ...(await s.uebungResults.mine(a.projectId, mid, a.userId)), ...(await s.uebungKartei.mine(mid, a.userId)) };
    } catch (e) {
      return fail(reply, e);
    }
  });
  // Stapel „nach einigen Stunden wiederholen“ (25. Dezember 2026): Lernende melden je Karte, ob sie auf Anhieb gelang
  const DueBody = z.object({ taskId: z.string().min(1).max(40), ok: z.boolean() });
  app.post<{ Params: { id: string; mid: string } }>('/api/projects/:id/materials/:mid/faellig', async (req, reply) => {
    const a = await member(req, reply, 'member');
    if (!a) return;
    const body = DueBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Aufgabe angeben' });
    try {
      const mid = Number(req.params.mid);
      await uebungFor(a, mid);
      if (a.role === 'teacher') return { due: null, stored: false };
      return await s.uebungKartei.markDue(a.projectId, mid, a.userId, body.data.taskId, body.data.ok);
    } catch (e) {
      return fail(reply, e);
    }
  });
  app.delete<{ Params: { id: string; mid: string } }>('/api/projects/:id/materials/:mid/faellig', async (req, reply) => {
    const a = await member(req, reply, 'member');
    if (!a) return;
    try {
      const mid = Number(req.params.mid);
      await uebungFor(a, mid);
      await s.uebungKartei.clearDue(mid, a.userId);
      return { ok: true };
    } catch (e) {
      return fail(reply, e);
    }
  });
  // Lernkartei: Aufgabe sammeln oder herausnehmen
  app.post<{ Params: { id: string; mid: string } }>('/api/projects/:id/materials/:mid/kartei', async (req, reply) => {
    const a = await member(req, reply, 'member');
    if (!a) return;
    const body = z.object({ taskId: z.string().min(1).max(40) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Aufgabe angeben' });
    try {
      const mid = Number(req.params.mid);
      await uebungFor(a, mid);
      return await s.uebungKartei.collect(a.projectId, mid, a.userId, body.data.taskId);
    } catch (e) {
      return fail(reply, e);
    }
  });
  app.delete<{ Params: { id: string; mid: string; tid: string } }>('/api/projects/:id/materials/:mid/kartei/:tid', async (req, reply) => {
    const a = await member(req, reply, 'member');
    if (!a) return;
    try {
      const mid = Number(req.params.mid);
      await uebungFor(a, mid);
      await s.uebungKartei.drop(mid, a.userId, req.params.tid);
      return { ok: true };
    } catch (e) {
      return fail(reply, e);
    }
  });
  async function resultTable(projectId: number, mid: number) {
    const board = await s.projects.board(projectId);
    const t = await s.uebungResults.table(projectId, mid, board.members.map((m) => ({ userId: m.userId, name: m.name, groupId: m.groupId })));
    return { ...t, groups: board.groups.map((g) => ({ id: g.id, title: g.title })) };
  }
  app.get<{ Params: { id: string; mid: string } }>('/api/projects/:id/materials/:mid/ergebnisse', async (req, reply) => {
    const a = await member(req, reply, 'teacher');
    if (!a) return;
    try {
      return await resultTable(a.projectId, Number(req.params.mid));
    } catch (e) {
      return fail(reply, e);
    }
  });
  app.get<{ Params: { id: string; mid: string } }>('/api/projects/:id/materials/:mid/ergebnisse.csv', async (req, reply) => {
    const a = await member(req, reply, 'teacher');
    if (!a) return;
    try {
      const mid = Number(req.params.mid);
      const t = await resultTable(a.projectId, mid);
      const { title } = await s.uebungResults.doc(a.projectId, mid);
      const num = (x: number | null) => (x === null ? '' : String(x).replace('.', ','));
      const cell = (v: string) => (/[";\n]/.test(v) || /^[=+\-@]/.test(v) ? `"${v.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : v);
      const lines = [
        ['Name', 'Gruppe', 'Punkte', 'von', ...t.tasks.flatMap((x) => [`A${x.n} beste`, `A${x.n} Versuche`, `A${x.n} Lösung angesehen`]), 'Zuletzt'].map(cell).join(';'),
        ...t.people.map((p) =>
          [
            p.name,
            t.groups.find((g) => g.id === p.groupId)?.title ?? '',
            num(p.points),
            String(t.max),
            ...t.tasks.flatMap((x) => [num(p.tasks[x.id].best), String(p.tasks[x.id].tries), p.tasks[x.id].helped ? 'ja' : '']),
            p.lastAt ? new Date(p.lastAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '',
          ]
            .map(cell)
            .join(';'),
        ),
      ];
      const name = `${(title || 'Übung').replace(/[\\/:*?"<>|]/g, ' ').slice(0, 80)} Ergebnisse.csv`;
      return reply
        .header('content-type', 'text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`)
        .send('\ufeff' + lines.join('\r\n') + '\r\n');
    } catch (e) {
      return fail(reply, e);
    }
  });
  app.post<{ Params: { id: string; mid: string } }>('/api/projects/:id/materials/:mid/ergebnisse/moodle', async (req, reply) => {
    const a = await member(req, reply, 'teacher');
    if (!a) return;
    try {
      const r = await s.uebungResults.sync(a.projectId, Number(req.params.mid), { force: !!(req.body as { force?: boolean } | null)?.force });
      await s.audit.append({ actorId: a.userId, action: 'uebung.moodle', projectId: a.projectId, data: { id: Number(req.params.mid), sent: r.sent, failed: r.failed } });
      return r;
    } catch (e) {
      return fail(reply, e);
    }
  });
  app.delete<{ Params: { id: string; mid: string; uid: string } }>('/api/projects/:id/materials/:mid/ergebnisse/:uid', async (req, reply) => {
    const a = await member(req, reply, 'teacher');
    if (!a) return;
    try {
      await s.uebungResults.doc(a.projectId, Number(req.params.mid));
      await s.uebungResults.reset(Number(req.params.mid), Number(req.params.uid));
      await s.uebungKartei.clearDue(Number(req.params.mid), Number(req.params.uid));
      await s.audit.append({ actorId: a.userId, action: 'uebung.reset', projectId: a.projectId, data: { id: Number(req.params.mid), userId: Number(req.params.uid) } });
      return { ok: true };
    } catch (e) {
      return fail(reply, e);
    }
  });

  // Datei ausliefern: nur für Mitglieder des Projekts; PDF, Bilder und Videos im Browser, Dokumente als Download
  app.get<{ Params: { id: string; mid: string }; Querystring: { laden?: string } }>('/api/projects/:id/materials/:mid/datei', async (req, reply) => {
    const a = await member(req, reply, 'member');
    if (!a) return;
    const f = await s.materials.file(Number(req.params.mid));
    if (!f || f.projectId !== a.projectId || !reaches(f, await viewer(a))) return reply.code(404).send({ error: 'Datei nicht gefunden' });
    const inline = !req.query.laden && /^(application\/pdf|image\/|video\/|audio\/|text\/plain)/.test(f.mime);
    reply
      .header('content-type', f.mime)
      .header('x-content-type-options', 'nosniff')
      .header('accept-ranges', 'bytes')
      .header('cache-control', 'private, max-age=300')
      .header('content-disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`);
    // Teilbereiche für Videos (Spulen, Safari verlangt das)
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (range && (range[1] || range[2])) {
      const total = f.data.length;
      let start = range[1] ? Number(range[1]) : total - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : total - 1;
      start = Math.max(0, start);
      end = Math.min(total - 1, end);
      if (start > end) return reply.code(416).header('content-range', `bytes */${total}`).send();
      return reply.code(206).header('content-range', `bytes ${start}-${end}/${total}`).send(f.data.subarray(start, end + 1));
    }
    return reply.send(f.data);
  });
}
