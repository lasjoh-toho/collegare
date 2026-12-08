/**
 * Ergebnisse der Übungen (Wunsch Jo, 8. Dezember 2026):
 * 1. Jeder Versuch der Lernenden wird gespeichert (Prüfen oder „Lösung zeigen“). Der Server prüft selbst mit
 *    derselben Logik wie die Lernansicht (shared/uebung.ts ist eine Kopie von client/lib/uebung.ts).
 * 2. Lehrkräfte sehen je Person und Aufgabe den besten und letzten Versuch und die Zahl der Versuche.
 * 3. Auf Wunsch je Übung gehen die Punkte des besten Versuchs als eigene Spalte an Moodle (LTI AGS).
 *
 * Punkte: je Aufgabe 1 für ganz richtig, sonst der richtige Anteil. Versuche nach angesehener Lösung zählen nicht.
 */
import type { Db } from '../db/index.js';
import type { Lti } from '../lti/lti.js';
import * as U from '../shared/uebung.js';

export class UebungError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export interface TaskStand {
  taskId: string;
  tries: number;
  /** bester Versuch ohne Hilfe (Punkte 0 … 1) oder null */
  best: number | null;
  /** letzter Versuch */
  last: { points: number; ok: boolean; at: number; helped: boolean } | null;
  /** Lösung angesehen */
  helped: boolean;
}

export interface PersonRow {
  userId: number;
  name: string;
  groupId: number | null;
  tasks: Record<string, TaskStand>;
  points: number;
  lastAt: number | null;
  moodle: { score: number | null; error: string | null; at: number } | null;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

export class UebungResults {
  constructor(
    private db: Db,
    private lti: Lti,
    private now: () => number = Date.now,
  ) {}

  /** Übung eines Projekts laden (nur Art „uebung“) */
  async doc(projectId: number, materialId: number): Promise<{ doc: U.UebungDoc; title: string }> {
    const r = await this.db.selectFrom('materials').select(['kind', 'body', 'title']).where('id', '=', materialId).where('project_id', '=', projectId).executeTakeFirst();
    if (!r || r.kind !== 'uebung') throw new UebungError('Übung nicht gefunden', 404);
    return { doc: U.parseUebung(r.body ?? ''), title: r.title };
  }

  /** Aufgaben, die zählen (fertig eingerichtet) */
  private counted(doc: U.UebungDoc) {
    return doc.tasks.filter((t) => !U.problem(t));
  }

  /** Versuch speichern; liefert das Urteil des Servers und ob sich das beste Ergebnis verbessert hat */
  async record(projectId: number, materialId: number, userId: number, input: { taskId: string; kind: 'check' | 'solution'; answer?: unknown }): Promise<{ verdict: U.Verdict | null; improved: boolean }> {
    const { doc } = await this.doc(projectId, materialId);
    const task = this.counted(doc).find((t) => t.id === input.taskId);
    if (!task) throw new UebungError('Aufgabe nicht gefunden', 404);
    const prior = await this.db
      .selectFrom('uebung_attempts')
      .select(['kind', 'score', 'max', 'ok', 'helped'])
      .where('material_id', '=', materialId)
      .where('user_id', '=', userId)
      .where('task_id', '=', task.id)
      .execute();
    const helped = prior.some((p) => p.kind === 'solution');
    const base = { project_id: projectId, material_id: materialId, user_id: userId, task_id: task.id, created_at: this.now() };
    if (input.kind === 'solution') {
      if (doc.solution === false) throw new UebungError('Die Lösung ist für diese Übung ausgeschaltet', 403);
      await this.db.insertInto('uebung_attempts').values({ ...base, kind: 'solution', answer: null, score: 0, max: 0, ok: 0, helped: 1 }).execute();
      return { verdict: null, improved: false };
    }
    if (!U.answerFits(task, input.answer)) throw new UebungError('Antwort passt nicht zur Aufgabe');
    let verdict: U.Verdict;
    try {
      verdict = U.check(task, input.answer);
    } catch {
      throw new UebungError('Antwort passt nicht zur Aufgabe');
    }
    const answer = JSON.stringify(input.answer);
    if (answer.length > 60_000) throw new UebungError('Antwort zu lang');
    await this.db
      .insertInto('uebung_attempts')
      .values({ ...base, kind: 'check', answer, score: verdict.score, max: verdict.max, ok: verdict.ok ? 1 : 0, helped: helped ? 1 : 0 })
      .execute();
    const before = Math.max(-1, ...prior.filter((p) => p.kind === 'check' && !p.helped).map((p) => U.taskPoints({ ok: !!p.ok, score: p.score, max: p.max })));
    const improved = !helped && U.taskPoints(verdict) > before;
    return { verdict, improved };
  }

  /** Stand je Aufgabe aus den Versuchen */
  private stand(rows: { task_id: string; kind: string; score: number; max: number; ok: number; helped: number; created_at: number }[], taskId: string): TaskStand {
    const mine = rows.filter((r) => r.task_id === taskId);
    const checks = mine.filter((r) => r.kind === 'check');
    const clean = checks.filter((r) => !r.helped).map((r) => U.taskPoints({ ok: !!r.ok, score: r.score, max: r.max }));
    const l = checks[checks.length - 1];
    return {
      taskId,
      tries: checks.length,
      best: clean.length ? Math.max(...clean) : null,
      last: l ? { points: U.taskPoints({ ok: !!l.ok, score: l.score, max: l.max }), ok: !!l.ok, at: Number(l.created_at), helped: !!l.helped } : null,
      helped: mine.some((r) => r.kind === 'solution'),
    };
  }

  /** eigener Stand der Lernenden: je Aufgabe Ergebnis und letzte Antwort (zum Wiederöffnen) */
  async mine(projectId: number, materialId: number, userId: number) {
    const { doc } = await this.doc(projectId, materialId);
    const tasks = this.counted(doc);
    const rows = await this.db
      .selectFrom('uebung_attempts')
      .select(['task_id', 'kind', 'answer', 'score', 'max', 'ok', 'helped', 'created_at'])
      .where('material_id', '=', materialId)
      .where('user_id', '=', userId)
      .orderBy('id')
      .execute();
    const out: Record<string, TaskStand & { answer: unknown }> = {};
    for (const t of tasks) {
      const st = this.stand(rows, t.id);
      const lastCheck = rows.filter((r) => r.task_id === t.id && r.kind === 'check').pop();
      let answer: unknown = null;
      try {
        answer = lastCheck?.answer ? JSON.parse(lastCheck.answer) : null;
      } catch {}
      // nur Antworten, die noch zur (vielleicht geänderten) Aufgabe passen
      if (st.tries) out[t.id] = { ...st, answer: U.answerFits(t, answer) ? answer : null };
    }
    const points = round2(tasks.reduce((s, t) => s + (out[t.id]?.best ?? 0), 0));
    return { tasks: out, points, max: tasks.length, moodle: !!doc.moodle };
  }

  /** Ergebnistabelle für Lehrkräfte: alle Lernenden des Projekts mal Aufgaben */
  async table(projectId: number, materialId: number, members: { userId: number; name: string; groupId: number | null }[]) {
    const { doc } = await this.doc(projectId, materialId);
    const tasks = this.counted(doc);
    const rows = await this.db
      .selectFrom('uebung_attempts')
      .select(['user_id', 'task_id', 'kind', 'score', 'max', 'ok', 'helped', 'created_at'])
      .where('material_id', '=', materialId)
      .orderBy('id')
      .execute();
    const sent = await this.db.selectFrom('uebung_sent').selectAll().where('material_id', '=', materialId).execute();
    const people: PersonRow[] = members.map((m) => {
      const mine = rows.filter((r) => r.user_id === m.userId).map((r) => ({ ...r, created_at: Number(r.created_at) }));
      const ts = Object.fromEntries(tasks.map((t) => [t.id, this.stand(mine, t.id)]));
      const s = sent.find((x) => x.user_id === m.userId);
      return {
        userId: m.userId,
        name: m.name,
        groupId: m.groupId,
        tasks: ts,
        points: round2(tasks.reduce((sum, t) => sum + (ts[t.id].best ?? 0), 0)),
        lastAt: mine.length ? Math.max(...mine.map((r) => r.created_at)) : null,
        moodle: s ? { score: s.score100 === null ? null : s.score100 / 100, error: s.error, at: Number(s.sent_at) } : null,
      };
    });
    const target = await this.lti.gradeTarget(projectId);
    const col = await this.db.selectFrom('uebung_moodle').select(['lineitem_url', 'updated_at']).where('material_id', '=', materialId).executeTakeFirst();
    return {
      tasks: tasks.map((t, i) => ({ id: t.id, n: i + 1, type: t.type, prompt: t.prompt })),
      people,
      max: tasks.length,
      moodle: { on: !!doc.moodle, available: !!target, column: !!col },
    };
  }

  /**
   * Punkte an Moodle übertragen: Spalte anlegen oder anpassen, dann je Person den besten Stand senden. Fehler je
   * Person landen in uebung_sent (für die Ergebnisansicht). Ohne force werden unveränderte Punkte nicht erneut gesendet.
   */
  async sync(projectId: number, materialId: number, opts: { userIds?: number[]; force?: boolean } = {}): Promise<{ sent: number; skipped: number; failed: number; error?: string }> {
    const { doc, title } = await this.doc(projectId, materialId);
    if (!doc.moodle) return { sent: 0, skipped: 0, failed: 0, error: 'Übertragung an Moodle ist für diese Übung ausgeschaltet' };
    const target = await this.lti.gradeTarget(projectId);
    if (!target) return { sent: 0, skipped: 0, failed: 0, error: 'Dieses Projekt ist nicht mit einer Moodle-Aktivität mit Notendienst verbunden' };
    const tasks = this.counted(doc);
    if (!tasks.length) return { sent: 0, skipped: 0, failed: 0, error: 'Die Übung hat keine fertige Aufgabe' };
    const members = await this.db
      .selectFrom('group_members')
      .innerJoin('users', 'users.id', 'group_members.user_id')
      .select(['users.id', 'users.issuer', 'users.subject'])
      .where('group_members.project_id', '=', projectId)
      .execute();
    const who = opts.userIds ? members.filter((m) => opts.userIds!.includes(m.id)) : members;
    const label = title.trim() || 'Übung';
    let lineitem: string;
    try {
      const col = await this.db.selectFrom('uebung_moodle').selectAll().where('material_id', '=', materialId).executeTakeFirst();
      if (col && col.link_id === target.linkId && col.max === tasks.length && col.label === label) lineitem = col.lineitem_url;
      else {
        lineitem = await this.lti.ensureLineItem(target, `collegare-uebung-${materialId}`, label, tasks.length, col?.link_id === target.linkId ? col.lineitem_url : null);
        const row = { link_id: target.linkId, lineitem_url: lineitem.slice(0, 1024), max: tasks.length, label: label.slice(0, 200), updated_at: this.now() };
        if (col) await this.db.updateTable('uebung_moodle').set(row).where('material_id', '=', materialId).execute();
        else await this.db.insertInto('uebung_moodle').values({ material_id: materialId, ...row }).execute();
        // neue oder geänderte Spalte: alle Punkte neu senden
        opts = { ...opts, force: true };
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      for (const m of who) await this.note(materialId, m.id, null, msg);
      return { sent: 0, skipped: 0, failed: who.length, error: msg };
    }
    const rows = await this.db.selectFrom('uebung_attempts').select(['user_id', 'task_id', 'kind', 'score', 'max', 'ok', 'helped', 'created_at']).where('material_id', '=', materialId).execute();
    const sent = await this.db.selectFrom('uebung_sent').selectAll().where('material_id', '=', materialId).execute();
    let n = 0;
    let skipped = 0;
    let failed = 0;
    for (const m of who) {
      const mine = rows.filter((r) => r.user_id === m.id).map((r) => ({ ...r, created_at: Number(r.created_at) }));
      if (!mine.length) {
        skipped++;
        continue;
      }
      const points = round2(tasks.reduce((s, t) => s + (this.stand(mine, t.id).best ?? 0), 0));
      const prev = sent.find((x) => x.user_id === m.id);
      if (!opts.force && prev && !prev.error && prev.score100 === Math.round(points * 100)) {
        skipped++;
        continue;
      }
      if (m.issuer !== target.platform.issuer) {
        await this.note(materialId, m.id, null, 'nicht über Moodle angemeldet');
        failed++;
        continue;
      }
      try {
        await this.lti.sendScore(target.platform, lineitem, m.subject, points, tasks.length);
        await this.note(materialId, m.id, points, null);
        n++;
      } catch (e) {
        await this.note(materialId, m.id, null, e instanceof Error ? e.message : String(e));
        failed++;
      }
    }
    return { sent: n, skipped, failed };
  }

  private async note(materialId: number, userId: number, points: number | null, error: string | null) {
    const row = { score100: points === null ? null : Math.round(points * 100), error: error ? error.slice(0, 500) : null, sent_at: this.now() };
    const has = await this.db.selectFrom('uebung_sent').select('user_id').where('material_id', '=', materialId).where('user_id', '=', userId).executeTakeFirst();
    if (has) await this.db.updateTable('uebung_sent').set(row).where('material_id', '=', materialId).where('user_id', '=', userId).execute();
    else await this.db.insertInto('uebung_sent').values({ material_id: materialId, user_id: userId, ...row }).execute();
  }

  /** beim Löschen der Übung */
  async removeAll(materialId: number) {
    await this.db.deleteFrom('uebung_attempts').where('material_id', '=', materialId).execute();
    await this.db.deleteFrom('uebung_sent').where('material_id', '=', materialId).execute();
    await this.db.deleteFrom('uebung_moodle').where('material_id', '=', materialId).execute();
  }

  /** Versuche einer Person zurücksetzen (Lehrkraft, z. B. für einen neuen Durchgang) */
  async reset(materialId: number, userId: number) {
    await this.db.deleteFrom('uebung_attempts').where('material_id', '=', materialId).where('user_id', '=', userId).execute();
  }
}
