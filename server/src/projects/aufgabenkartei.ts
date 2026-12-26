/**
 * Aufgabenkartei der Lehrkräfte (Wunsch Jo, 26. Dezember 2026): Aufgaben gibt es nicht nur verkettet in einer Übung,
 * sondern jede auch als eigenen Baustein. So wächst eine Sammlung, die man durchsucht und aus der man Aufgaben in andere
 * Übungen einsetzt.
 *
 * - Gesammelt wird beim Speichern einer Übung: jede fertige Aufgabe (ohne Hinweis aus U.problem) landet als Kopie in der
 *   Kartei der Lehrkraft, die speichert. Ändert sie die Aufgabe in derselben Übung, wird der Baustein erneuert.
 * - Gleicher Inhalt (Signatur ohne Kennungen) kommt nur einmal hinein, auch wenn die Aufgabe aus der Kartei oder per
 *   Kopie in weitere Übungen gewandert ist.
 * - Die Übungen selbst bleiben unverändert: die Kartei hält Kopien, nichts in den Übungen verweist auf sie.
 * - „Aus der Kartei nehmen“ blendet den Baustein aus (hidden); er kommt beim nächsten Speichern nicht wieder.
 * - Ältere Übungen werden beim ersten Öffnen der Kartei einmal eingesammelt.
 * - Stempel (Jo, 26. Dezember 2026): Schlagworte, Fach, Jahrgang und „frei für alle Lehrkräfte“ stellt man in der Übung ein.
 *   Jede neue Aufgabe bekommt den Stempel, wie er gerade steht, wenn sie in die Kartei kommt. Ändert man ihn
 *   zwischendurch, gilt das für die folgenden Aufgaben; die schon gesammelten behalten ihren und lassen sich einzeln
 *   ändern. Voreingestellt: nicht frei. Freigegeben heißt: alle Lehrkräfte dieses Servers sehen den Baustein, probieren ihn aus und setzen ihn
 *   als Kopie ein; ändern und herausnehmen kann ihn nur, wer ihn angelegt hat. Lernende sehen die Kartei nie.
 *
 * Unterscheidung: „Meine Lernkartei“ (uebung_cards) gehört den Lernenden, diese Kartei den Lehrkräften.
 */
import { createHash } from 'node:crypto';
import type { Db } from '../db/index.js';
import * as U from '../shared/uebung.js';
import { UebungError } from './uebungResults.js';

export interface Baustein {
  id: number;
  type: U.TaskType;
  prompt: string;
  words: string;
  tags: string[];
  subject: string;
  grade: string;
  shared: boolean;
  /** eigener Baustein (sonst von einer anderen Lehrkraft freigegeben) */
  mine: boolean;
  ownerName: string;
  media: boolean;
  projectId: number | null;
  materialId: number | null;
  sourceTitle: string;
  projectTitle: string;
  uses: number;
  createdAt: number;
  updatedAt: number;
}

const MAX_BLOCKS = 5000;
const MAX_TASK = 3_000_000;
const TYPES = new Set<string>(['choice', 'pairs', 'groups', 'order', 'timeline', 'cloze', 'hotspot']);

const sig = (t: U.Task) => createHash('sha256').update(U.taskSignature(t)).digest('hex');
const tagList = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

export class Aufgabenkartei {
  constructor(
    private db: Db,
    private now: () => number = Date.now,
  ) {}

  /** Lehrkraft irgendwo (Kurs, Klasse, Schule); die eigene Werkstatt zählt nicht */
  async isTeacher(userId: number): Promise<boolean> {
    const r = await this.db
      .selectFrom('memberships')
      .innerJoin('contexts', 'contexts.id', 'memberships.context_id')
      .select('contexts.id')
      .where('memberships.user_id', '=', userId)
      .where('memberships.role', 'in', ['teacher', 'admin'])
      .where('contexts.kind', '!=', 'werkstatt')
      .executeTakeFirst();
    return !!r;
  }

  /**
   * Aufgaben einer gespeicherten Übung einsammeln. Fehler hier dürfen das Speichern der Übung nie verhindern; deshalb
   * fängt der Aufrufer sie ab. Antwort: Zahl neuer und erneuerter Bausteine.
   */
  async collect(ownerId: number, projectId: number, materialId: number, title: string, body: string, material: { subject?: string; grade?: string } = {}): Promise<{ added: number; updated: number }> {
    let doc: U.UebungDoc;
    try {
      doc = U.parseUebung(body);
    } catch {
      return { added: 0, updated: 0 };
    }
    let added = 0;
    let updated = 0;
    const now = this.now();
    const src = (title || 'Übung').slice(0, 200);
    // ohne eigenen Stempel gelten Fach und Jahrgang des Materials
    const meta = U.karteiMeta(doc.kartei ? doc : { kartei: { tags: [], subject: material.subject ?? '', grade: material.grade ?? '', shared: false } });
    const stampTags = meta.tags.join(',');
    const shared = meta.shared ? 1 : 0;
    for (const t of doc.tasks) {
      if (!t || typeof t.id !== 'string' || !TYPES.has(t.type) || U.problem(t)) continue;
      const json = JSON.stringify(t);
      if (json.length > MAX_TASK) continue;
      const s = sig(t);
      const words = U.taskWords(t);
      const media = U.taskHasMedia(t) ? 1 : 0;
      const tid = t.id.slice(0, 40);
      const have = await this.db
        .selectFrom('uebung_bausteine')
        .select(['id', 'signature', 'hidden', 'source_title'])
        .where('owner_id', '=', ownerId)
        .where('material_id', '=', materialId)
        .where('task_id', '=', tid)
        .executeTakeFirst();
      if (have) {
        if (have.hidden) continue;
        // der Stempel bleibt, wie er beim Sammeln war; nur der Inhalt wird erneuert
        const changed = have.signature !== s;
        if (!changed && have.source_title === src) continue;
        // geändert und dabei gleich einem anderen Baustein geworden: diesen nicht verdoppeln
        if (changed && (await this.bySig(ownerId, s, have.id))) continue;
        await this.db
          .updateTable('uebung_bausteine')
          .set({ type: t.type, task: json, signature: s, words, media, source_title: src, ...(changed ? { updated_at: now } : {}) })
          .where('id', '=', have.id)
          .execute();
        if (changed) updated++;
        continue;
      }
      // derselbe Inhalt liegt schon in der Kartei (oder wurde herausgenommen) oder ist eine eingesetzte Aufgabe, die eine
      // andere Lehrkraft frei gegeben hat: nicht noch einmal
      if (await this.bySig(ownerId, s)) continue;
      if (await this.db.selectFrom('uebung_bausteine').select('id').where('signature', '=', s).where('shared', '=', 1).where('hidden', '=', 0).executeTakeFirst()) continue;
      if ((await this.count(ownerId)) >= MAX_BLOCKS) break;
      await this.db
        .insertInto('uebung_bausteine')
        .values({ owner_id: ownerId, type: t.type, task: json, signature: s, words, media, tags: stampTags, subject: meta.subject, grade: meta.grade, shared, project_id: projectId, material_id: materialId, task_id: tid, source_title: src, created_at: now, updated_at: now })
        .execute();
      added++;
    }
    return { added, updated };
  }

  private async bySig(ownerId: number, s: string, not?: number) {
    let q = this.db.selectFrom('uebung_bausteine').select('id').where('owner_id', '=', ownerId).where('signature', '=', s);
    if (not !== undefined) q = q.where('id', '!=', not);
    return !!(await q.executeTakeFirst());
  }
  private async count(ownerId: number) {
    const n = await this.db.selectFrom('uebung_bausteine').select((e) => e.fn.countAll<number>().as('n')).where('owner_id', '=', ownerId).executeTakeFirst();
    return Number(n?.n ?? 0);
  }

  /**
   * Alle eigenen Übungen einsammeln (beim ersten Öffnen der Kartei von selbst, sonst mit „Aus meinen Übungen
   * einsammeln“). Eigene = selbst angelegt, in einem Projekt, in dem die Person noch Lehrkraft ist (Werkstatt zählt).
   */
  async collectAll(ownerId: number, teacherProjects: number[]): Promise<{ added: number; updated: number }> {
    const sum = { added: 0, updated: 0 };
    if (!teacherProjects.length) return sum;
    const rows = await this.db
      .selectFrom('materials')
      .select(['id', 'project_id', 'title', 'body', 'subject', 'grade'])
      .where('kind', '=', 'uebung')
      .where('created_by', '=', ownerId)
      .where('project_id', 'in', teacherProjects)
      .orderBy('id')
      .execute();
    for (const r of rows) {
      const x = await this.collect(ownerId, r.project_id, r.id, r.title, r.body ?? '', { subject: r.subject, grade: r.grade });
      sum.added += x.added;
      sum.updated += x.updated;
    }
    await this.db.deleteFrom('kv').where('k', '=', `aufgabenkartei.gesammelt.${ownerId}`).execute();
    await this.db.insertInto('kv').values({ k: `aufgabenkartei.gesammelt.${ownerId}`, v: String(this.now()) }).execute();
    return sum;
  }
  async collectedOnce(ownerId: number): Promise<boolean> {
    return !!(await this.db.selectFrom('kv').select('v').where('k', '=', `aufgabenkartei.gesammelt.${ownerId}`).executeTakeFirst());
  }

  /** eigene Bausteine und die von anderen Lehrkräften freigegebenen (ohne die Aufgaben selbst, die können groß sein) */
  async list(userId: number): Promise<Baustein[]> {
    const rows = await this.db
      .selectFrom('uebung_bausteine as b')
      .leftJoin('projects as p', 'p.id', 'b.project_id')
      .leftJoin('users as u', 'u.id', 'b.owner_id')
      .select(['b.id', 'b.owner_id', 'b.type', 'b.words', 'b.tags', 'b.subject', 'b.grade', 'b.shared', 'b.media', 'b.project_id', 'b.material_id', 'b.source_title', 'b.uses', 'b.created_at', 'b.updated_at', 'b.task', 'p.title as project_title', 'p.kind as project_kind', 'u.name as owner_name'])
      .where('b.hidden', '=', 0)
      .where((e) => e.or([e('b.owner_id', '=', userId), e('b.shared', '=', 1)]))
      .orderBy('b.updated_at', 'desc')
      .orderBy('b.id', 'desc')
      .execute();
    return rows.map((r) => {
      let prompt = '';
      try {
        prompt = (JSON.parse(r.task) as U.Task).prompt ?? '';
      } catch {
        /* leer lassen */
      }
      const mine = r.owner_id === userId;
      return {
        id: r.id,
        type: r.type as U.TaskType,
        prompt: prompt.slice(0, 500),
        words: r.words,
        tags: tagList(r.tags),
        subject: r.subject,
        grade: r.grade,
        shared: !!r.shared,
        mine,
        ownerName: mine ? '' : (r.owner_name ?? ''),
        media: !!r.media,
        // Projekte anderer Lehrkräfte bleiben ungenannt
        projectId: mine ? r.project_id : null,
        materialId: mine ? r.material_id : null,
        sourceTitle: r.source_title,
        projectTitle: !mine ? '' : r.project_kind === 'werkstatt' ? 'Meine Materialien' : (r.project_title ?? ''),
        uses: r.uses,
        createdAt: Number(r.created_at),
        updatedAt: Number(r.updated_at),
      };
    });
  }

  /** Aufgaben zu Bausteinen (Vorschau oder Einsetzen); fremde oder ausgeblendete fehlen einfach */
  async tasks(userId: number, ids: number[]): Promise<{ id: number; task: U.Task }[]> {
    if (!ids.length) return [];
    const rows = await this.db
      .selectFrom('uebung_bausteine')
      .select(['id', 'task'])
      .where('hidden', '=', 0)
      .where('id', 'in', ids)
      .where((e) => e.or([e('owner_id', '=', userId), e('shared', '=', 1)]))
      .execute();
    const byId = new Map(rows.map((r) => [r.id, r.task]));
    const out: { id: number; task: U.Task }[] = [];
    for (const id of ids) {
      const j = byId.get(id);
      if (!j) continue;
      try {
        out.push({ id, task: JSON.parse(j) as U.Task });
      } catch {
        /* kaputte Kopie überspringen */
      }
    }
    return out;
  }

  /** eingesetzt: zählt mit, damit oft genutzte Bausteine zu erkennen sind */
  async used(userId: number, ids: number[]) {
    if (!ids.length) return;
    await this.db
      .updateTable('uebung_bausteine')
      .set((e) => ({ uses: e('uses', '+', 1) }))
      .where('id', 'in', ids)
      .where((e) => e.or([e('owner_id', '=', userId), e('shared', '=', 1)]))
      .execute();
  }

  private async own(ownerId: number, id: number) {
    const r = await this.db.selectFrom('uebung_bausteine').select('id').where('id', '=', id).where('owner_id', '=', ownerId).where('hidden', '=', 0).executeTakeFirst();
    if (!r) throw new UebungError('Baustein nicht gefunden', 404);
  }

  /** Schlagworte, Fach, Jahrgang oder Freigabe an einem einzelnen Baustein ändern */
  async setMeta(ownerId: number, id: number, patch: { tags?: string[]; subject?: string; grade?: string; shared?: boolean }) {
    await this.own(ownerId, id);
    const m = U.karteiMeta({ kartei: { tags: patch.tags ?? [], subject: patch.subject ?? '', grade: patch.grade ?? '', shared: !!patch.shared } });
    await this.db
      .updateTable('uebung_bausteine')
      .set({ ...(patch.tags ? { tags: m.tags.join(',') } : {}), ...(patch.subject !== undefined ? { subject: m.subject } : {}), ...(patch.grade !== undefined ? { grade: m.grade } : {}), ...(patch.shared !== undefined ? { shared: m.shared ? 1 : 0 } : {}) })
      .where('id', '=', id)
      .execute();
  }

  /** aus der Kartei nehmen: nur die Signatur bleibt als ausgeblendeter Eintrag, damit der Baustein beim nächsten Speichern nicht zurückkommt */
  async hide(ownerId: number, id: number) {
    await this.own(ownerId, id);
    await this.db.updateTable('uebung_bausteine').set({ hidden: 1, shared: 0, tags: '', task: '{}', words: '' }).where('id', '=', id).execute();
  }
}
