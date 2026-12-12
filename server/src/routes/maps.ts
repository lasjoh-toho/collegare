import type { FastifyInstance } from 'fastify';
import type { Namespace, Socket } from 'socket.io';
import { requireSession } from '../http/auth.js';
import { IMAGE_MAX_BYTES, sniffImage } from '../projects/webImport.js';
import { MapError, MapOp, type MindMap } from '../projects/maps.js';
import { groupOfCard, groupStart, syncGroupLinks } from '../projects/groupLinks.js';
import type { Services } from '../services.js';
import { studentMayWrite } from '../projects/settings.js';

/**
 * Bereich einer Mindmap: je Gruppe (g<ID>), im Einzelprojekt je Person (u<ID>) und vor der Gruppenbildung die
 * gemeinsame Themen-Mindmap des ganzen Projekts (p), z. B. um das Thema zu umreißen.
 */
export interface MapScope {
  scope: string;
  title: string;
  people: { id: number; name: string }[];
  /** Lernende dürfen nur lesen (Themen-Mindmap, wenn nur die Lehrkraft daran arbeitet) */
  readOnly?: boolean;
  /** freigegebene Folien-Demo einer Lehrkraft: Lernende sehen sie nur lesend */
  demo?: boolean;
  /** Testbereich der Lehrkraft: für Lernende unsichtbar, zum Ausprobieren und für Demos */
  test?: boolean;
}

/** Testbereich je Lehrkraft (t<id>): Mindmap, Notizen, Pinnwand und Dokumente ohne Gruppen ausprobieren */
export const testScope = (userId: number) => 't' + userId;

export const TOPIC = 'p';

/** Welche Mindmaps eine Person sehen darf: Lehrkräfte alle des Projekts, Lernende die eigene. */
export async function mapScopes(s: Services, userId: number, projectId: number, withTopic = false): Promise<{ role: 'teacher' | 'student'; scopes: MapScope[] } | null> {
  const role = await s.projects.roleOf(userId, projectId);
  if (!role) return null;
  const board = await s.projects.board(projectId);
  const people = (pred: (m: (typeof board.members)[number]) => boolean) => board.members.filter(pred).map((m) => ({ id: m.userId, name: m.name }));
  let scopes: MapScope[];
  if (board.mode === 'single') {
    scopes = board.members.map((m) => ({ scope: 'u' + m.userId, title: m.name, people: [{ id: m.userId, name: m.name }] }));
  } else {
    scopes = board.groups.map((g, i) => ({ scope: 'g' + g.id, title: g.title || `Gruppe ${i + 1}`, people: people((m) => m.groupId === g.id) }));
  }
  if (role === 'student') {
    const me = board.members.find((m) => m.userId === userId);
    const own = board.mode === 'single' ? 'u' + userId : me?.groupId != null ? 'g' + me.groupId : null;
    scopes = scopes.filter((x) => x.scope === own);
  }
  const project = await s.projects.get(projectId);
  // Werkstatt der Lehrkraft (Werkzeuge im Portal): nur ihr eigener Bereich, keine Themen-Mindmap
  const werkstatt = project?.kind === 'werkstatt';
  if (role === 'teacher') {
    const me = await s.users.byId(userId);
    scopes.push({ scope: testScope(userId), title: werkstatt ? 'Meine Werkstatt' : 'Test / Demo (nur für mich)', people: [{ id: userId, name: me?.name ?? 'Lehrkraft' }], test: true });
  }
  // Ampel (Jo, 12. Dezember 2026): Sind Mindmap, Cluster und Gliederung für Lernende alle gelb, liest die Gruppe nur
  if (role === 'student' && !werkstatt && !studentMayWrite(role, project?.settings, 'map', 'cluster', 'outline')) scopes = scopes.map((x) => ({ ...x, readOnly: true }));
  const settings = withTopic && !werkstatt ? project?.settings : undefined;
  if (settings && settings.phases.topic?.state !== 'off') {
    // Titel des zentralen Knotens, also des Projekts (Wunsch Jo, 7. Dezember 2026)
    scopes.unshift({ scope: TOPIC, title: project?.title || 'Thema (alle)', people: people(() => true), readOnly: role === 'student' && (settings.topicMapEdit === 'teacher' || !studentMayWrite(role, settings, 'map', 'cluster')) });
  }
  return { role, scopes };
}

/**
 * Folien: wie mapScopes, für Lernende dazu alle Präsentationen anderer Gruppen und der Lehrkräfte, die für alle
 * freigeschaltet sind (nur lesend). Früher gab es nur die Demo der Lehrkraft (settings.folienDemo); die wird beim ersten
 * Aufruf in eine Freigabe umgewandelt.
 */
export async function folienScopes(s: Services, userId: number, projectId: number): Promise<{ role: 'teacher' | 'student'; scopes: MapScope[] } | null> {
  const r = await mapScopes(s, userId, projectId);
  if (!r) return r;
  await convertFolienDemo(s, projectId);
  if (r.role !== 'student') return r;
  const own = new Set(r.scopes.map((x) => x.scope));
  for (const d of await s.bentoDecks.sharedDocs(projectId)) {
    if (own.has(d.scope)) continue;
    // nur Bereiche, die es im Projekt (noch) gibt: Gruppen, Einzelpersonen, Testbereiche von Lehrkräften
    const owner = await scopeOwner(s, projectId, d.scope);
    if (owner === null) continue;
    r.scopes.push({ scope: d.scope, title: owner, people: [], demo: true, readOnly: true });
  }
  return r;
}

/** Name hinter einem Bereich: Gruppe, Person oder Lehrkraft (Testbereich); null, wenn es ihn im Projekt nicht gibt */
export async function scopeOwner(s: Services, projectId: number, scope: string): Promise<string | null> {
  const id = Number(scope.slice(1));
  if (!Number.isInteger(id)) return null;
  if (scope[0] === 't') {
    if ((await s.projects.roleOf(id, projectId)) !== 'teacher') return null;
    return (await s.users.byId(id))?.name ?? 'Lehrkraft';
  }
  const board = await s.projects.board(projectId);
  if (scope[0] === 'g') {
    const i = board.groups.findIndex((g) => g.id === id);
    return i < 0 ? null : board.groups[i].title || `Gruppe ${i + 1}`;
  }
  if (scope[0] === 'u') return board.members.find((m) => m.userId === id)?.name ?? null;
  return null;
}

async function convertFolienDemo(s: Services, projectId: number) {
  const p = await s.projects.get(projectId);
  const ids = p?.settings.folienDemo ?? [];
  if (!ids.length) return;
  for (const id of ids) {
    const doc = await s.documents.deck(projectId, testScope(id));
    await s.bentoDecks.setShared(doc.id, true);
  }
  await s.projects.updateSettings(projectId, { folienDemo: [] });
}

type Ack = (r: Record<string, unknown>) => void;
const room = (projectId: number, scope: string) => `map:${projectId}:${scope}`;

/** Echtzeit der Mindmap im Namespace /project. */
export function mapSocket(nsp: Namespace, s: Services) {
  nsp.on('connection', (socket: Socket) => {
    const sess = () => socket.data.session as { userId: number; projectId: number | null };

    async function resolve(projectIdRaw: unknown, scopeRaw: unknown) {
      const projectId = Number(projectIdRaw);
      const { userId, projectId: bound } = sess();
      if (!Number.isInteger(projectId) || (bound !== null && bound !== projectId)) return null;
      const r = await mapScopes(s, userId, projectId, true);
      if (!r) return null;
      // ohne Wunsch: die eigene Gruppe, sonst (vor der Gruppenbildung) die Themen-Mindmap
      const sc = typeof scopeRaw === 'string' ? r.scopes.find((x) => x.scope === scopeRaw) : (r.scopes.find((x) => x.scope !== TOPIC) ?? r.scopes[0]);
      return { projectId, role: r.role, scopes: r.scopes, scope: sc ?? null };
    }

    socket.on('map:join', async (msg: { projectId?: unknown; scope?: unknown }, ack?: Ack) => {
      try {
        const r = await resolve(msg?.projectId, msg?.scope);
        if (!r) return ack?.({ ok: false, error: 'Kein Zugriff auf dieses Projekt' });
        const scopes = r.scopes.map(({ scope, title, readOnly }) => ({ scope, title, readOnly: !!readOnly }));
        if (!r.scope) return ack?.({ ok: true, role: r.role, scopes, scope: null });
        for (const rm of socket.rooms) if (rm.startsWith('map:')) void socket.leave(rm);
        await socket.join(room(r.projectId, r.scope.scope));
        let { map, version } = await s.maps.get(r.projectId, r.scope.scope);
        // leere Gruppen-Mindmap: gleich mit dem Gruppenknoten der Themen-Mindmap und seinen Unterästen beginnen
        if (!Object.keys(map.cards).length && r.scope.scope.startsWith('g') && !r.scope.readOnly && r.scopes.some((x) => x.scope === TOPIC)) {
          const own = groupStart((await s.maps.get(r.projectId, TOPIC)).map, Number(r.scope.scope.slice(1)));
          if (own && Object.keys(own.cards).length) {
            try {
              ({ map, version } = await s.maps.seed(r.projectId, r.scope.scope, own, true));
              await s.audit.append({ actorId: sess().userId, action: 'map.seeded', projectId: r.projectId, data: { scope: r.scope.scope, from: 'group-node' } });
            } catch {
              ({ map, version } = await s.maps.get(r.projectId, r.scope.scope));
            }
          }
        }
        ack?.({ ok: true, role: r.role, scopes, scope: r.scope.scope, people: r.scope.people, map, version, readOnly: !!r.scope.readOnly });
      } catch (e) {
        ack?.({ ok: false, error: e instanceof Error ? e.message : String(e) });
      }
    });

    // Gruppe beginnt mit der Themen-Mindmap
    socket.on('map:seed', async (msg: { projectId?: unknown; scope?: unknown }, ack?: Ack) => {
      try {
        const r = await resolve(msg?.projectId, msg?.scope);
        if (!r?.scope || typeof msg.scope !== 'string' || r.scope.scope === TOPIC || r.scope.readOnly) return ack?.({ ok: false, error: 'Kein Zugriff auf diese Mindmap' });
        if (!r.scopes.some((x) => x.scope === TOPIC)) return ack?.({ ok: false, error: 'Keine Themen-Mindmap' });
        const src = await s.maps.get(r.projectId, TOPIC);
        if (!Object.keys(src.map.cards).length) return ack?.({ ok: false, error: 'Die Themen-Mindmap ist noch leer' });
        // mit dem eigenen Gruppenknoten als Zentrum und seinen Unterästen, sonst die ganze Themen-Mindmap
        const own = r.scope.scope.startsWith('g') ? groupStart(src.map, Number(r.scope.scope.slice(1))) : null;
        const res = await s.maps.seed(r.projectId, r.scope.scope, own && Object.keys(own.cards).length ? own : src.map, !!own);
        await s.audit.append({ actorId: sess().userId, action: 'map.seeded', projectId: r.projectId, data: { scope: r.scope.scope } });
        nsp.to(room(r.projectId, r.scope.scope)).emit('map', { projectId: r.projectId, scope: r.scope.scope, map: res.map, version: res.version, by: sess().userId });
        ack?.({ ok: true, version: res.version });
      } catch (e) {
        if (e instanceof MapError) return ack?.({ ok: false, error: e.message });
        ack?.({ ok: false, error: 'Übernehmen fehlgeschlagen' });
      }
    });

    socket.on('map:op', async (msg: { projectId?: unknown; scope?: unknown; op?: unknown }, ack?: Ack) => {
      try {
        const r = await resolve(msg?.projectId, msg?.scope);
        if (!r?.scope || typeof msg.scope !== 'string') return ack?.({ ok: false, error: 'Kein Zugriff auf diese Mindmap' });
        if (r.scope.readOnly) return ack?.({ ok: false, error: 'Diese Mindmap bearbeitet die Lehrkraft' });
        const op = MapOp.safeParse(msg.op);
        if (!op.success) return ack?.({ ok: false, error: 'Ungültige Änderung' });
        if (r.role === 'student') {
          // Ampel: Gliederungs-Änderungen brauchen eine grüne Gliederung, alles andere eine grüne Mindmap oder Cluster
          const settings = (await s.projects.get(r.projectId))?.settings;
          const lineOp = op.data.type === 'outline' || op.data.type === 'lines';
          if (!(lineOp ? studentMayWrite(r.role, settings, 'outline') : studentMayWrite(r.role, settings, 'map', 'cluster')))
            return ack?.({ ok: false, error: lineOp ? 'Die Gliederung ist für dich nur zum Lesen freigegeben' : 'Die Mindmap ist für dich nur zum Lesen freigegeben' });
        }
        if ((op.data.type === 'outline' || op.data.type === 'lines') && r.scope.scope === TOPIC) return ack?.({ ok: false, error: 'Die Gliederung entsteht in den Mindmaps der Gruppen' });
        if (op.data.type === 'group' && (r.scope.scope !== TOPIC || r.role !== 'teacher')) return ack?.({ ok: false, error: 'Mit Gruppen verbindet die Lehrkraft in der Themen-Mindmap' });
        const people = new Set(r.scope.people.map((p) => p.id));
        const topic = r.scope.scope === TOPIC;
        const before = topic && (op.data.type === 'update' || op.data.type === 'remove') ? (await s.maps.get(r.projectId, TOPIC)).map : null;
        if (topic && op.data.type === 'update' && op.data.patch.title !== undefined && r.role === 'student') {
          const c = before?.cards[op.data.id];
          if (c?.group != null && c.title !== op.data.patch.title) return ack?.({ ok: false, error: 'Den Namen einer Gruppe ändert die Lehrkraft' });
        }
        let res = await s.maps.apply(r.projectId, r.scope.scope, op.data, sess().userId, people);
        let note: string | undefined;
        if (topic) {
          const out = await topicGroups(s, r.projectId, r.role, sess().userId, op.data, before, res.map);
          if (out.map) res = out.map;
          note = out.note;
          if (out.board) nsp.to('project:' + r.projectId).emit('board', await s.projects.board(r.projectId));
        }
        if (op.data.type === 'outline') {
          await s.audit.append({ actorId: sess().userId, action: 'map.outline', projectId: r.projectId, data: { scope: r.scope.scope, sections: res.map.outline?.sections.length } });
        }
        nsp.to(room(r.projectId, r.scope.scope)).emit('map', { projectId: r.projectId, scope: r.scope.scope, map: res.map, version: res.version, by: sess().userId });
        ack?.({ ok: true, version: res.version, ...(note ? { note } : {}) });
      } catch (e) {
        if (e instanceof MapError) return ack?.({ ok: false, error: e.message });
        ack?.({ ok: false, error: 'Änderung fehlgeschlagen' });
      }
    });
  });
}

/**
 * Themen-Mindmap und Gruppen (Wunsch Jo, 7. Dezember 2026): gleich benannte Knoten verbinden, Namensänderung der
 * Lehrkraft an einem Gruppenknoten benennt die Gruppe um, und wer sich in einem Unterast einer Gruppe einträgt (zuständig),
 * kommt in die Gruppe, mit dem Unterast als Thema.
 */
async function topicGroups(
  s: Services,
  projectId: number,
  role: 'teacher' | 'student',
  actor: number,
  op: MapOp,
  before: MindMap | null,
  after: MindMap,
): Promise<{ map?: { map: MindMap; version: number }; board: boolean; note?: string }> {
  const project = await s.projects.get(projectId);
  if (project?.mode !== 'group') return { board: false };
  let board = false;
  let note: string | undefined;
  // Lehrkraft benennt einen Gruppenknoten um: die Gruppe heißt mit
  if (op.type === 'update' && op.patch.title !== undefined && role === 'teacher') {
    const c = after.cards[op.id];
    const old = before?.cards[op.id];
    if (c?.group != null && old && old.title !== c.title && c.title.trim()) {
      await s.projects.renameGroup(projectId, c.group, c.title).catch(() => undefined);
      board = true;
    }
  }
  const groups = (await s.projects.board(projectId)).groups;
  const map = (await s.maps.mutate(projectId, TOPIC, (m) => syncGroupLinks(m, groups))) ?? undefined;
  const m = map?.map ?? after;
  // Eintragen (zuständig) in einem Unterast
  const id = op.type === 'update' ? op.id : op.type === 'add' ? op.card.id : null;
  const c = id ? m.cards[id] : null;
  const prev = id ? (before?.cards[id] ?? null) : null;
  if (c && (op.type === 'add' || (op.type === 'update' && (op.patch.owner !== undefined || op.patch.title !== undefined)))) {
    const members = (await s.projects.board(projectId)).members;
    const gid = groupOfCard(m, c.id);
    if (c.owner != null && gid !== null) {
      const who = members.find((x) => x.userId === c.owner);
      if (who) {
        if (who.groupId !== gid) {
          try {
            if (role === 'teacher') await s.projects.moveMember(projectId, who.userId, gid, Number.MAX_SAFE_INTEGER);
            else if (who.userId === actor) await s.projects.choose(projectId, who.userId, gid);
            else throw new Error('Andere trägt die Lehrkraft in Gruppen ein');
            board = true;
          } catch (e) {
            note = `Nicht in die Gruppe übernommen: ${e instanceof Error ? e.message : String(e)}`;
          }
        }
        if (c.group == null && !note && who.roleLabel !== (c.title.trim() || null)) {
          await s.projects.setRoleLabel(projectId, who.userId, c.title || null);
          board = true;
        }
      }
    }
    // ausgetragen: das Thema verschwindet aus der Gruppe
    if (prev?.owner != null && prev.owner !== c.owner) {
      const who = members.find((x) => x.userId === prev.owner);
      if (who?.roleLabel && who.roleLabel === prev.title.trim()) {
        await s.projects.setRoleLabel(projectId, who.userId, null);
        board = true;
      }
    }
  }
  return { map, board, note };
}

const BG_IMAGE = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

/**
 * Hintergrundbild einer Mindmap (Wunsch Jo, 7. Dezember 2026):
 *   POST /api/projects/:id/mindmap/bild?scope=   rohe Bytes (JPEG, PNG, WebP, GIF) → {file}; danach map:op {type:'bg'}
 *   GET  /api/projects/:id/mindmap/bild?file=    das Bild, für alle mit Zugang zu diesem Bereich (oder zur Themen-Mindmap,
 *                                                aus der eine Gruppe ihre Mindmap übernommen haben kann)
 */
export function mapRoutes(app: FastifyInstance, s: Services) {
  async function access(userId: number, sessProject: number | null, raw: string) {
    const projectId = Number(raw);
    if (!Number.isInteger(projectId) || (sessProject !== null && sessProject !== projectId)) return null;
    const r = await mapScopes(s, userId, projectId, true);
    return r ? { projectId, ...r } : null;
  }

  app.post<{ Params: { id: string }; Querystring: { scope?: string } }>('/api/projects/:id/mindmap/bild', { bodyLimit: IMAGE_MAX_BYTES + 64 * 1024 }, async (req, reply) => {
    const sess = requireSession(req, reply);
    if (!sess) return;
    const a = await access(sess.userId, sess.projectId, req.params.id);
    const sc = a?.scopes.find((x) => x.scope === String(req.query.scope ?? ''));
    if (!a || !sc || sc.readOnly) return reply.code(403).send({ error: 'Kein Zugriff auf diese Mindmap' });
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) return reply.code(400).send({ error: 'Bild fehlt' });
    const mime = sniffImage(req.body);
    if (!mime || !BG_IMAGE.has(mime)) return reply.code(415).send({ error: 'Nur Bilder (JPEG, PNG, WebP, GIF)' });
    const key = 'mapbild:' + sess.userId;
    if (s.webLimiter.blocked(key)) return reply.code(429).send({ error: 'Zu viele Bilder. Bitte in ein paar Minuten noch einmal.' });
    s.webLimiter.fail(key);
    return { file: await s.mapFiles.store(a.projectId, sc.scope, 'hintergrund', req.body) };
  });

  app.get<{ Params: { id: string }; Querystring: { file?: string } }>('/api/projects/:id/mindmap/bild', async (req, reply) => {
    const sess = requireSession(req, reply);
    if (!sess) return;
    const a = await access(sess.userId, sess.projectId, req.params.id);
    const file = String(req.query.file ?? '');
    const scope = file.split('/')[1] ?? '';
    const allowed = !!a && (scope === TOPIC || a.scopes.some((x) => x.scope === scope)) && s.mapFiles.belongs(file, a.projectId, scope);
    if (!allowed) return reply.code(404).send({ error: 'Bild nicht gefunden' });
    const data = await s.mapFiles.read(file);
    const mime = data && sniffImage(data);
    if (!data || !mime || !BG_IMAGE.has(mime)) return reply.code(404).send({ error: 'Bild nicht gefunden' });
    void reply.header('Cache-Control', 'private, max-age=604800, immutable').header('X-Content-Type-Options', 'nosniff').type(mime);
    return reply.send(data);
  });
}
