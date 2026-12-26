/**
 * Wiederholen und Lernkartei (Wunsch Jo, 25. Dezember 2026):
 * - Stapel „nach einigen Stunden wiederholen“: Aufgaben, die nicht auf Anhieb gelingen, verschwinden aus dem Stapel und
 *   sind erst nach der eingestellten Zeit wieder dran. Der Zeitpunkt steht je Person in uebung_due.
 * - Lernkartei: Lernende sammeln Aufgaben aus Übungen in ihre eigene Kartei mit fünf Fächern (Leitner). Die Karte ist
 *   eine Kopie der Aufgabe, damit sie bleibt, wenn die Lehrkraft die Übung ändert oder löscht.
 */
import type { Db } from '../db/index.js';
import * as U from '../shared/uebung.js';
import { UebungError, type UebungResults } from './uebungResults.js';

export interface KarteiCard {
  id: number;
  projectId: number;
  materialId: number;
  taskId: string;
  task: U.Task;
  title: string;
  projectTitle: string;
  box: number;
  due: number;
  addedAt: number;
}

const MAX_CARDS = 2000;
const MAX_TASK = 3_000_000;

export class UebungKartei {
  constructor(
    private db: Db,
    private results: UebungResults,
    private now: () => number = Date.now,
  ) {}

  /** Fälligkeiten einer Person in einer Übung und welche Aufgaben schon in ihrer Lernkartei liegen */
  async mine(materialId: number, userId: number): Promise<{ due: Record<string, number>; cards: string[] }> {
    const due = await this.db.selectFrom('uebung_due').select(['task_id', 'due_at']).where('material_id', '=', materialId).where('user_id', '=', userId).execute();
    const cards = await this.db.selectFrom('uebung_cards').select('task_id').where('material_id', '=', materialId).where('user_id', '=', userId).execute();
    return { due: Object.fromEntries(due.map((d) => [d.task_id, Number(d.due_at)])), cards: cards.map((c) => c.task_id) };
  }

  /** Stapel mit Wiederholung nach Stunden: ok = auf Anhieb gelöst (Eintrag weg), sonst wieder dran nach repeatHours */
  async markDue(projectId: number, materialId: number, userId: number, taskId: string, ok: boolean): Promise<{ due: number | null }> {
    const { doc } = await this.results.doc(projectId, materialId);
    if (!doc.tasks.some((t) => t.id === taskId)) throw new UebungError('Aufgabe nicht gefunden', 404);
    const where = this.db.deleteFrom('uebung_due').where('material_id', '=', materialId).where('user_id', '=', userId).where('task_id', '=', taskId);
    await where.execute();
    if (ok) return { due: null };
    const due = this.now() + U.repeatHours(doc) * 3_600_000;
    await this.db.insertInto('uebung_due').values({ material_id: materialId, user_id: userId, task_id: taskId, due_at: due }).execute();
    return { due };
  }

  /** alle Fälligkeiten der Übung für eine Person löschen („Alle jetzt üben“ oder Lehrkraft setzt zurück) */
  async clearDue(materialId: number, userId: number) {
    await this.db.deleteFrom('uebung_due').where('material_id', '=', materialId).where('user_id', '=', userId).execute();
  }

  /** Aufgabe in die Lernkartei legen (Kopie); liegt sie schon dort, wird die Kopie erneuert und das Fach bleibt */
  async collect(projectId: number, materialId: number, userId: number, taskId: string): Promise<{ id: number }> {
    const { doc, title } = await this.results.doc(projectId, materialId);
    if (doc.collect === false) throw new UebungError('In dieser Übung ist die Lernkartei ausgeschaltet', 403);
    const task = doc.tasks.find((t) => t.id === taskId);
    if (!task || U.problem(task)) throw new UebungError('Aufgabe nicht gefunden', 404);
    const copy = JSON.stringify(task);
    if (copy.length > MAX_TASK) throw new UebungError('Die Aufgabe ist zu groß für die Lernkartei');
    const now = this.now();
    const has = await this.db.selectFrom('uebung_cards').select('id').where('user_id', '=', userId).where('material_id', '=', materialId).where('task_id', '=', taskId).executeTakeFirst();
    if (has) {
      await this.db.updateTable('uebung_cards').set({ task: copy, title: (title || 'Übung').slice(0, 200), updated_at: now }).where('id', '=', has.id).execute();
      return { id: has.id };
    }
    const n = await this.db.selectFrom('uebung_cards').select((e) => e.fn.countAll<number>().as('n')).where('user_id', '=', userId).executeTakeFirst();
    if (Number(n?.n ?? 0) >= MAX_CARDS) throw new UebungError(`Die Lernkartei ist voll (höchstens ${MAX_CARDS} Karten)`);
    const r = await this.db
      .insertInto('uebung_cards')
      .values({ user_id: userId, project_id: projectId, material_id: materialId, task_id: taskId, task: copy, title: (title || 'Übung').slice(0, 200), box: 1, due_at: now, added_at: now, updated_at: now })
      .executeTakeFirstOrThrow();
    return { id: Number(r.insertId) };
  }

  /** Aufgabe aus der Lernkartei nehmen (aus der Übung heraus) */
  async drop(materialId: number, userId: number, taskId: string) {
    await this.db.deleteFrom('uebung_cards').where('user_id', '=', userId).where('material_id', '=', materialId).where('task_id', '=', taskId).execute();
  }

  /** ganze Lernkartei einer Person; projectId begrenzt auf ein Projekt (Start aus Moodle) */
  async list(userId: number, projectId: number | null): Promise<KarteiCard[]> {
    let q = this.db
      .selectFrom('uebung_cards')
      .leftJoin('projects', 'projects.id', 'uebung_cards.project_id')
      .select(['uebung_cards.id', 'uebung_cards.project_id', 'uebung_cards.material_id', 'uebung_cards.task_id', 'uebung_cards.task', 'uebung_cards.title', 'uebung_cards.box', 'uebung_cards.due_at', 'uebung_cards.added_at', 'projects.title as project_title'])
      .where('uebung_cards.user_id', '=', userId);
    if (projectId !== null) q = q.where('uebung_cards.project_id', '=', projectId);
    const rows = await q.orderBy('uebung_cards.id').execute();
    const out: KarteiCard[] = [];
    for (const r of rows) {
      let task: U.Task;
      try {
        task = JSON.parse(r.task) as U.Task;
      } catch {
        continue;
      }
      out.push({ id: r.id, projectId: r.project_id, materialId: r.material_id, taskId: r.task_id, task, title: r.title, projectTitle: r.project_title ?? '', box: r.box, due: Number(r.due_at), addedAt: Number(r.added_at) });
    }
    return out;
  }

  private async own(userId: number, id: number, projectId: number | null) {
    const r = await this.db.selectFrom('uebung_cards').select(['id', 'box', 'task', 'project_id']).where('id', '=', id).where('user_id', '=', userId).executeTakeFirst();
    if (!r || (projectId !== null && r.project_id !== projectId)) throw new UebungError('Karte nicht gefunden', 404);
    return r;
  }

  /**
   * Antwort in der Lernkartei: der Server prüft selbst. „Lösung angesehen“ zählt wie falsch. Zurück kommt das neue Fach.
   */
  async answer(userId: number, id: number, projectId: number | null, input: { answer?: unknown; helped?: boolean }): Promise<{ ok: boolean; box: number; due: number; verdict: U.Verdict | null }> {
    const r = await this.own(userId, id, projectId);
    const task = JSON.parse(r.task) as U.Task;
    let verdict: U.Verdict | null = null;
    if (!input.helped) {
      if (!U.answerFits(task, input.answer)) throw new UebungError('Antwort passt nicht zur Aufgabe');
      try {
        verdict = U.check(task, input.answer);
      } catch {
        throw new UebungError('Antwort passt nicht zur Aufgabe');
      }
    }
    const ok = !!verdict?.ok;
    const next = U.karteiNext(r.box, ok, this.now());
    await this.db.updateTable('uebung_cards').set({ box: next.box, due_at: next.due, updated_at: this.now() }).where('id', '=', id).execute();
    return { ok, box: next.box, due: next.due, verdict };
  }

  /** Karte in ein Fach legen (z. B. „gelernt“ zurück nach Fach 1) */
  async move(userId: number, id: number, projectId: number | null, box: number) {
    await this.own(userId, id, projectId);
    const b = Math.max(1, Math.min(U.KARTEI_BOXES + 1, Math.round(box)));
    await this.db.updateTable('uebung_cards').set({ box: b, due_at: this.now(), updated_at: this.now() }).where('id', '=', id).execute();
  }

  async remove(userId: number, id: number, projectId: number | null) {
    await this.own(userId, id, projectId);
    await this.db.deleteFrom('uebung_cards').where('id', '=', id).execute();
  }

  /** beim Löschen der Übung: Fälligkeiten weg, gesammelte Karten bleiben (sie sind Kopien) */
  async removeMaterial(materialId: number) {
    await this.db.deleteFrom('uebung_due').where('material_id', '=', materialId).execute();
  }
}
