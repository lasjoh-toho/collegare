/**
 * Bilder aus dem Netz (Wunsch Jo, 17. November 2026), siehe projects/webImport.ts:
 *   GET  /api/bild-holen?url=…                 Bild über den Server (CORS-Umweg) für Bento und die Vorschau
 *   GET  /api/bild-info?url=…&seite=…          Urheber, Lizenz, Ursprungsseite
 *   GET  /api/seite-lesen?url=…                Titel, Autor, Lizenz und Bilder einer Seite (Auswahl „Von einer Seite“)
 *   GET  /api/uebung-holen?url=…               Übung von einer Adresse (H5P, LearningApps, GIFT …) für den Import
 *   POST /api/projects/:id/notizen/datei       Datei für eine Notiz: rohe Bytes (application/octet-stream, ?scope=&name=)
 *                                              oder JSON {scope, url} (der Server holt das Bild selbst)
 *   GET  /api/projects/:id/notizen/:nid/datei  Datei einer Notiz
 * Alles nur angemeldet und mit Begrenzung je Person; fremde Adressen nur öffentlich (fetchMedia).
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireSession } from '../http/auth.js';
import { MEDIA_MAX_BYTES } from '../projects/noteFiles.js';
import { clampToFrame, DEFAULT_SETTINGS } from '../projects/settings.js';
import { Notes, serveMime, sniffNoteFile } from '../projects/notes.js';
import { SHARED, sharedTarget } from './notes.js';
import { fetchImage, IMAGE_MAX_BYTES, imageInfo, readPage, type Allowed } from '../projects/webImport.js';
import { isPublicAddress } from '../pinnwand/fetchMedia.js';
import { fetchUebung } from '../projects/uebungFetch.js';
import type { Services } from '../services.js';
import { mapScopes } from './maps.js';

const ERR: Record<string, [number, string]> = {
  invalid: [400, 'Diese Adresse lässt sich nicht abrufen (nur öffentliche http- und https-Adressen).'],
  download: [502, 'Die Seite hat das Bild nicht herausgegeben. Speichere es und lade die Datei hoch.'],
  toolarge: [413, 'Das Bild ist größer als 15 MB.'],
  notimage: [415, 'Unter dieser Adresse liegt kein Bild.'],
  notpage: [415, 'Unter dieser Adresse liegt keine Webseite.'],
};

/** SVG kann Skript enthalten: nur in der Sandbox und nie als Dokument dieser Seite ausführen */
function sendImage(reply: FastifyReply, data: Buffer, mime: string, cache: string) {
  void reply
    .header('Cache-Control', cache)
    .header('X-Content-Type-Options', 'nosniff')
    .header('Content-Security-Policy', "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox")
    .type(mime);
  return reply.send(data);
}

export function webImageRoutes(app: FastifyInstance, s: Services, allowed: Allowed = isPublicAddress) {
  function limited(req: FastifyRequest, reply: FastifyReply) {
    const sess = requireSession(req, reply);
    if (!sess) return null;
    const key = 'web:' + sess.userId;
    if (s.webLimiter.blocked(key)) return void reply.code(429).send({ error: 'Zu viele Abrufe. Bitte in ein paar Minuten noch einmal.' });
    s.webLimiter.fail(key);
    return sess;
  }
  const fail = (reply: FastifyReply, e: string, extra: Record<string, unknown> = {}) => {
    const [code, msg] = ERR[e] ?? [502, 'Abruf fehlgeschlagen'];
    return reply.code(code).send({ error: msg, code: e, ...extra });
  };

  app.get<{ Querystring: { url?: string } }>('/api/bild-holen', async (req, reply) => {
    if (!limited(req, reply)) return;
    const r = await fetchImage(String(req.query.url ?? ''), allowed);
    if ('error' in r) return fail(reply, r.error, r.page ? { page: true } : {});
    return sendImage(reply, r.data, r.mime, 'private, max-age=3600');
  });

  app.get<{ Querystring: { url?: string; seite?: string } }>('/api/bild-info', async (req, reply) => {
    if (!limited(req, reply)) return;
    const url = String(req.query.url ?? '');
    const page = req.query.seite && /^https?:\/\//i.test(req.query.seite) ? req.query.seite : null;
    if (!/^https?:\/\//i.test(url)) return fail(reply, 'invalid');
    return imageInfo(url, page, allowed);
  });

  app.get<{ Querystring: { url?: string } }>('/api/seite-lesen', async (req, reply) => {
    if (!limited(req, reply)) return;
    const r = await readPage(String(req.query.url ?? ''), allowed);
    if ('error' in r) return fail(reply, r.error);
    return r;
  });

  app.get<{ Querystring: { url?: string } }>('/api/uebung-holen', async (req, reply) => {
    if (!limited(req, reply)) return;
    const url = String(req.query.url ?? '').trim();
    if (!/^https?:\/\//i.test(url)) return fail(reply, 'invalid');
    const r = await fetchUebung(url, allowed);
    if ('error' in r) return r.error === 'toolarge' ? reply.code(413).send({ error: 'Unter dieser Adresse liegt mehr als 20 MB.', code: 'toolarge' }) : fail(reply, r.error);
    return r;
  });

  /** Zugriff auf die Notizen eines Bereichs (wie notes:join); „Allgemein“ (*) wird zum Bereich, in dem die Notiz landet */
  async function scopeOf(userId: number, projectId: number, scope: string): Promise<string | null> {
    const r = await mapScopes(s, userId, projectId);
    if (!r) return null;
    if (scope === SHARED) return sharedTarget(r.role, r.scopes.map((x) => x.scope));
    return r.scopes.some((x) => x.scope === scope) ? scope : null;
  }
  async function project(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const sess = requireSession(req, reply);
    if (!sess) return null;
    const projectId = Number(req.params.id);
    if (!Number.isInteger(projectId) || (sess.projectId !== null && sess.projectId !== projectId)) return void reply.code(403).send({ error: 'Kein Zugriff auf dieses Projekt' });
    return { userId: sess.userId, projectId };
  }

  const FORMAT_NAME = { foto: 'Fotos', bild: 'Bilder', ton: 'Tonaufnahmen', video: 'Videos' } as const;
  /** Format einer Notiz-Datei: Foto (Dokumentenscanner), Vorschaubild eines Links, Bild, Ton oder Video */
  function formatOf(mime: string, art: string): keyof typeof FORMAT_NAME | 'vorschau' {
    if (mime.startsWith('image/')) return art === 'foto' ? 'foto' : art === 'vorschau' ? 'vorschau' : 'bild';
    return mime.startsWith('audio/') || (art === 'audio' && (mime === 'video/webm' || mime === 'video/mp4')) ? 'ton' : 'video';
  }
  /** [Status, Meldung, Code] oder null, wenn die Datei hochgeladen werden darf */
  async function mediaCheck(userId: number, projectId: number, mime: string, art: string, size: number): Promise<[number, string, string] | null> {
    const p = await s.projects.get(projectId);
    const frame = await s.frame.get();
    const set = clampToFrame(p?.settings ?? DEFAULT_SETTINGS, frame);
    const teacher = (await s.projects.roleOf(userId, projectId)) === 'teacher';
    const fmt = formatOf(mime, art);
    // Video braucht auch für Lehrkräfte die Freigabe von Administration und Lehrkraft (Wunsch Jo, 27. Dezember 2026);
    // Ton dürfen Lehrkräfte immer, Lernende nur mit Freigabe (Jo, 1. Januar 2027)
    if (teacher && fmt === 'video' && !set.notesVideo)
      return [403, `${FORMAT_NAME[fmt]} sind in diesem Projekt nicht freigegeben. In den Einstellungen einschalten (die Administration muss sie im Rahmen erlauben).`, 'off'];
    if (!teacher) {
      const on = { foto: set.notesPhoto, bild: set.notesImages, ton: set.notesAudio, video: set.notesVideo, vorschau: true }[fmt];
      if (!on)
        return [
          403,
          fmt === 'video' ? 'Videos sind in diesem Projekt ausgeschaltet. Ein Link auf ein Video geht trotzdem.' : fmt === 'bild' ? 'Bilder vom Gerät oder aus dem Netz sind in diesem Projekt ausgeschaltet. Fotos gehen mit „Foto aufnehmen“.' : `${FORMAT_NAME[fmt as "foto" | "ton"]} sind in diesem Projekt ausgeschaltet.`,
          'off',
        ];
    }
    const key = fmt === 'vorschau' ? 'bild' : fmt;
    // Größe je Format legt seit 0.7.53 die Administration fest (notesMediaMb der Lehrkraft gilt nicht mehr)
    const mb = frame.mediaMb[key];
    if (size > Math.min(mb * 1024 * 1024, MEDIA_MAX_BYTES)) return [413, `Die Datei ist größer als ${mb} MB (Grenze für ${FORMAT_NAME[key]}).`, 'toolarge'];
    if (!teacher && frame.quotaMb > 0) {
      const used = await s.notes.usedBytes(projectId, userId);
      if (used + size > frame.quotaMb * 1024 * 1024) return [413, `Dein Speicher in diesem Projekt ist voll (${frame.quotaMb} MB). Lösche ältere Aufnahmen oder frage deine Lehrkraft.`, 'quota'];
    }
    return null;
  }

  /** Was die Notizen in diesem Projekt an Medien dürfen und wie viel Speicher die Person schon belegt */
  app.get<{ Params: { id: string } }>('/api/projects/:id/notizen/speicher', async (req, reply) => {
    const a = await project(req, reply);
    if (!a) return;
    const role = await s.projects.roleOf(a.userId, a.projectId);
    if (!role) return reply.code(403).send({ error: 'Kein Zugriff auf dieses Projekt' });
    const frame = await s.frame.get();
    const p = await s.projects.get(a.projectId);
    const set = clampToFrame(p?.settings ?? DEFAULT_SETTINGS, frame);
    const t = role === 'teacher';
    return {
      formats: { foto: t || set.notesPhoto, bild: t || set.notesImages, ton: t || set.notesAudio, video: set.notesVideo },
      mb: frame.mediaMb,
      quotaMb: t ? 0 : frame.quotaMb,
      used: await s.notes.usedBytes(a.projectId, a.userId),
    };
  });

  /** Tonaufnahmen aus den Notizen, die die Person sehen darf (für den Tonschnitt, Wunsch Jo, 9. Dezember 2026) */
  app.get<{ Params: { id: string } }>('/api/projects/:id/notizen/ton', async (req, reply) => {
    const a = await project(req, reply);
    if (!a) return;
    const r = await mapScopes(s, a.userId, a.projectId);
    if (!r) return reply.code(403).send({ error: 'Kein Zugriff auf dieses Projekt' });
    const viewer = { userId: a.userId, role: r.role };
    const out: { id: number; title: string; scope: string; scopeTitle: string; author: string; mime: string; size: number; updatedAt: number }[] = [];
    for (const sc of r.scopes) {
      for (const n of await s.notes.list(a.projectId, sc.scope, viewer)) {
        if (!n.file || !(n.kind === 'audio' || n.file.mime.startsWith('audio/'))) continue;
        out.push({ id: n.id, title: n.title || n.body.slice(0, 60) || 'Tonaufnahme', scope: sc.scope, scopeTitle: sc.title, author: n.name, mime: n.file.mime, size: n.file.size, updatedAt: n.updatedAt });
      }
    }
    return { sounds: out.sort((x, y) => y.updatedAt - x.updatedAt) };
  });

  const FromUrl = z.object({ scope: z.string().max(20), url: z.string().max(2000) });
  app.post<{ Params: { id: string }; Querystring: { scope?: string; name?: string; art?: string } }>('/api/projects/:id/notizen/datei', { bodyLimit: MEDIA_MAX_BYTES + 64 * 1024 }, async (req, reply) => {
    const a = await project(req, reply);
    if (!a || !s.notes.files) return a && reply.code(503).send({ error: 'Kein Ablageordner' });
    let scope: string, name: string, data: Buffer;
    if (Buffer.isBuffer(req.body)) {
      scope = String(req.query.scope ?? '');
      name = String(req.query.name ?? 'bild');
      data = req.body;
    } else {
      const body = FromUrl.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: 'Datei oder Adresse fehlt' });
      const target = await scopeOf(a.userId, a.projectId, body.data.scope);
      if (!target) return reply.code(403).send({ error: 'Kein Zugriff auf diese Notizen' });
      if (!limited(req, reply)) return;
      const r = await fetchImage(body.data.url, allowed);
      if ('error' in r) return fail(reply, r.error, r.page ? { page: true } : {});
      ({ name, data } = r);
      scope = target;
    }
    const target = await scopeOf(a.userId, a.projectId, scope);
    if (!target) return reply.code(403).send({ error: 'Kein Zugriff auf diese Notizen' });
    scope = target;
    const mime = sniffNoteFile(data);
    if (!mime) return reply.code(415).send({ error: 'Nur Bilder (PNG, JPEG, GIF, WebP, AVIF, SVG), Ton (MP3, M4A, OGG, WAV, FLAC, WebM) und Video (MP4, WebM, MOV)', code: 'type' });
    // Medienformate (Wunsch Jo, 9. Dezember 2026): die Lehrkraft gibt frei, die Administration begrenzt die Größe je
    // Format und die Datenmenge je Person und Projekt. Lehrkräfte dürfen jedes Format und zählen nicht mit.
    const check = await mediaCheck(a.userId, a.projectId, mime, req.query.art ?? (Buffer.isBuffer(req.body) ? '' : 'bild'), data.length);
    if (check) return reply.code(check[0]).send({ error: check[1], code: check[2] });
    const file = await s.notes.files.store(a.projectId, scope, name, data);
    return { file, mime, size: data.length };
  });

  app.get<{ Params: { id: string; nid: string } }>('/api/projects/:id/notizen/:nid/datei', async (req, reply) => {
    const a = await project(req, reply);
    if (!a) return;
    const n = await s.notes.get(Number(req.params.nid));
    // Sichtbarkeit und Meldungen wie in den Notizen (Konzept 8e): Privat, Gruppe, Allgemein
    const r = n && (await mapScopes(s, a.userId, a.projectId));
    const visible = !!(n && r && Notes.canSee(n, { userId: a.userId, role: r.role }, r.scopes.some((x) => x.scope === n.scope)));
    if (!n || !visible || n.projectId !== a.projectId || !n.filePath || !n.file) return reply.code(404).send({ error: 'Datei nicht gefunden' });
    const data = await s.notes.files?.read(n.filePath);
    if (!data) return reply.code(404).send({ error: 'Datei nicht gefunden' });
    const mime = serveMime(n.kind, n.file.mime);
    if (mime.startsWith('image/')) return sendImage(reply, data, mime, 'private, max-age=86400');
    // Audio und Video mit Range, damit Spulen (und Safari überhaupt) funktioniert
    void reply.header('Cache-Control', 'private, max-age=86400').header('X-Content-Type-Options', 'nosniff').header('Accept-Ranges', 'bytes').type(mime);
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
    if (!m || (!m[1] && !m[2])) return reply.send(data);
    let start = m[1] ? Number(m[1]) : data.length - Number(m[2]);
    let end = m[1] && m[2] ? Number(m[2]) : data.length - 1;
    start = Math.max(0, start);
    end = Math.min(end, data.length - 1);
    if (start > end) return reply.code(416).header('Content-Range', `bytes */${data.length}`).send();
    return reply.code(206).header('Content-Range', `bytes ${start}-${end}/${data.length}`).send(data.subarray(start, end + 1));
  });
}
