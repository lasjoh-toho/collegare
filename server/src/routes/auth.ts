import type { FastifyInstance } from 'fastify';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { Services } from '../services.js';
import { clearSessionCookie, requireSession, setSessionCookie } from '../http/auth.js';

const LoginBody = z.object({ login: z.string().min(1).max(100), password: z.string().min(1).max(200) });
const SignInBody = z.object({ name: z.string().min(1).max(100), secret: z.string().min(1).max(200) });
const RedeemBody = z.object({ secret: z.string().max(200).optional(), code: z.string().max(20).optional(), name: z.string().max(200).optional() });

export function authRoutes(app: FastifyInstance, s: Services) {
  app.post('/api/auth/login', async (req, reply) => {
    const body = LoginBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Kürzel und Passwort angeben' });
    const keyIp = 'ip:' + req.ip;
    const keyLogin = 'login:' + body.data.login.toLowerCase();
    if (s.loginLimiter.blocked(keyIp) || s.loginLimiter.blocked(keyLogin)) return reply.code(429).send({ error: 'Zu viele Versuche. Bitte in 10 Minuten erneut versuchen.' });
    const userId = await s.accounts.verify(body.data.login, body.data.password);
    if (!userId) {
      s.loginLimiter.fail(keyIp);
      s.loginLimiter.fail(keyLogin);
      return reply.code(401).send({ error: 'Kürzel oder Passwort falsch' });
    }
    s.loginLimiter.reset(keyLogin);
    const { token, expiresAt } = await s.sessions.create(userId);
    setSessionCookie(reply, s, token, expiresAt);
    await s.audit.append({ actorId: userId, action: 'auth.login' });
    return { ok: true, token, expiresAt };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    if (req.sessionToken) await s.sessions.destroy(req.sessionToken);
    clearSessionCookie(reply, s);
    return { ok: true };
  });

  /** Öffentliche Angaben für die Startseite (ohne Anmeldung): ob das offene Office angeboten wird (Konzept 7.10). */
  // laufende Version (aus dem Release-Paket), damit man sieht, ob die Aktualisierung angekommen ist
  let version = 'Entwicklung';
  try {
    version = readFileSync(new URL('../../../VERSION', import.meta.url), 'utf8').trim() || version;
  } catch {
    /* kein Release-Paket */
  }
  app.get('/api/public', async () => ({ openOffice: (await s.frame.get()).openOffice, version }));

  app.get('/api/me', async (req, reply) => {
    const sess = requireSession(req, reply);
    if (!sess) return;
    const user = await s.users.byId(sess.userId);
    if (!user) return reply.code(401).send({ error: 'Bitte anmelden' });
    const sys = await s.contexts.system();
    const roles = await s.users.rolesIn(user.id, sys);
    const teaches = await s.db.selectFrom('memberships').select('context_id').where('user_id', '=', user.id).where('role', 'in', ['teacher', 'admin']).executeTakeFirst();
    return {
      id: user.id,
      name: user.name,
      admin: roles.has('admin'),
      teacher: !!teaches,
      projectId: sess.projectId,
      impersonated: sess.impersonatorId !== null,
    };
  });

  /** Ansicht als Lehrkraft beenden: zurück zum eigenen Admin-Konto. */
  app.post('/api/auth/unimpersonate', async (req, reply) => {
    const sess = requireSession(req, reply);
    if (!sess) return;
    if (sess.impersonatorId === null) return reply.code(400).send({ error: 'Keine fremde Ansicht aktiv' });
    if (req.sessionToken) await s.sessions.destroy(req.sessionToken);
    const { token, expiresAt } = await s.sessions.create(sess.impersonatorId);
    setSessionCookie(reply, s, token, expiresAt);
    await s.audit.append({ actorId: sess.impersonatorId, action: 'admin.impersonate_end', data: { userId: sess.userId } });
    return { ok: true, token, expiresAt };
  });

  /**
   * Ein Anmeldefenster für alle (Jo, 22. Dezember 2026, gleich in Autogra.fi): „Name oder Kürzel“ und „Code oder
   * Passwort“. Gibt es ein Kürzel-Konto mit dem Namen, zählt zuerst das Passwort; passt es nicht und sieht die Eingabe
   * wie ein Code aus, wird sie als Code geprüft, zu dem der Vor- oder Nachname passen muss. Fehlermeldung immer
   * dieselbe, damit niemand erfährt, ob es ein Kürzel gibt.
   */
  app.post('/api/auth/anmelden', async (req, reply) => {
    const body = SignInBody.safeParse(req.body);
    const failed = 'Name und Code oder Kürzel und Passwort passen nicht zusammen. Bitte prüfen oder bei der Lehrkraft einen neuen Code holen.';
    if (!body.success || !body.data.name.trim() || !body.data.secret.trim()) return reply.code(400).send({ error: 'Bitte Name oder Kürzel und Code oder Passwort eingeben.' });
    const name = body.data.name.trim();
    const secret = body.data.secret;
    const code = secret.toUpperCase().replace(/[\s-]+/g, '');
    const codeShaped = /^[A-Z0-9]{6}$/.test(code);
    const keyIp = 'ip:' + req.ip;
    const keyLogin = 'login:' + name.toLowerCase();
    const tooMany = () => reply.code(429).send({ error: 'Zu viele Versuche. Bitte in 10 Minuten erneut versuchen.' });

    const hasAccount = await s.accounts.exists(name);
    if (hasAccount || !codeShaped) {
      if (s.loginLimiter.blocked(keyIp) || s.loginLimiter.blocked(keyLogin)) return tooMany();
      // Auch bei unbekanntem Kürzel prüfen (gleiche Laufzeit), dann als Fehlversuch zählen.
      const userId = await s.accounts.verify(name, secret);
      if (userId) {
        s.loginLimiter.reset(keyLogin);
        const { token, expiresAt } = await s.sessions.create(userId);
        setSessionCookie(reply, s, token, expiresAt);
        await s.audit.append({ actorId: userId, action: 'auth.login' });
        return { ok: true, kind: 'konto', token, expiresAt };
      }
      s.loginLimiter.fail(keyIp);
      s.loginLimiter.fail(keyLogin);
      if (!codeShaped) return reply.code(401).send({ error: failed });
    }
    if (s.codeLimiter.blocked(keyIp)) return tooMany();
    const res = await s.accessCodes.redeem({ code, name });
    if (!res) {
      s.codeLimiter.fail(keyIp);
      return reply.code(401).send({ error: failed });
    }
    const { token, expiresAt } = await s.sessions.create(res.userId, { projectId: res.projectId, ttlMs: 12 * 3600_000 });
    setSessionCookie(reply, s, token, expiresAt);
    await s.audit.append({ actorId: res.userId, action: 'access.redeemed', projectId: res.projectId });
    const user = await s.users.byId(res.userId);
    return { ok: true, kind: 'code', token, expiresAt, projectId: res.projectId, name: user?.name };
  });

  /** Zugang für Lernende per QR-Geheimnis oder Code (Seite /zugang). */
  app.post('/api/access/redeem', async (req, reply) => {
    const body = RedeemBody.safeParse(req.body);
    if (!body.success || (!body.data.secret && !body.data.code)) return reply.code(400).send({ error: 'Code fehlt' });
    // Der Code vom Zettel gilt nur zusammen mit Vor- oder Nachnamen (Jo, 24. Dezember 2026, wie in Autogra.fi); der QR-Code nicht
    if (!body.data.secret && !body.data.name?.trim()) return reply.code(400).send({ error: 'Bitte auch deinen Vor- oder Nachnamen eingeben.' });
    const key = 'ip:' + req.ip;
    if (s.codeLimiter.blocked(key)) return reply.code(429).send({ error: 'Zu viele Versuche. Bitte in 10 Minuten erneut versuchen.' });
    const res = await s.accessCodes.redeem(body.data);
    if (!res) {
      s.codeLimiter.fail(key);
      return reply.code(404).send({ error: 'Der Code stimmt nicht oder ist abgelaufen. Bitte bei der Lehrkraft nachfragen.' });
    }
    const { token, expiresAt } = await s.sessions.create(res.userId, { projectId: res.projectId, ttlMs: 12 * 3600_000 });
    setSessionCookie(reply, s, token, expiresAt);
    await s.audit.append({ actorId: res.userId, action: 'access.redeemed', projectId: res.projectId });
    const user = await s.users.byId(res.userId);
    return { ok: true, token, expiresAt, projectId: res.projectId, name: user?.name };
  });
}
