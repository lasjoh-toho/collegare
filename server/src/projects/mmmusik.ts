/**
 * Songs und Patterns für mmmusik (Wunsch Jo, 1. Januar 2027): Wird mmmusik aus Collegare geöffnet, zeigt es im rechten
 * Seitenmenü einen Reiter „Collegare“ mit den Songs und Patterns des Projekts. Sie legt die Lehrkraft aus mmmusik heraus
 * ab (im Format von mmmusik, JSON wie „Meine Songs“ und die eigenen Pattern); ein Song kann als Startlied voreingestellt
 * sein, das mmmusik beim Öffnen gleich lädt. Lernende laden nur.
 */
import type { Db } from '../db/index.js';

export const MMM_KINDS = ['song', 'drum', 'bass'] as const;
export type MmmKind = (typeof MMM_KINDS)[number];

export interface MmmItem {
  id: number;
  projectId: number;
  kind: MmmKind;
  title: string;
  preset: boolean;
  createdBy: number;
  createdAt: number;
  updatedAt: number;
  size: number;
}

type Row = { id: number; project_id: number; kind: string; title: string; preset: number | boolean; created_by: number; created_at: number; updated_at: number; size: number | string | bigint };

const toItem = (r: Row): MmmItem => ({
  id: Number(r.id),
  projectId: Number(r.project_id),
  kind: (MMM_KINDS as readonly string[]).includes(r.kind) ? (r.kind as MmmKind) : 'song',
  title: r.title,
  preset: !!Number(r.preset),
  createdBy: Number(r.created_by),
  createdAt: Number(r.created_at),
  updatedAt: Number(r.updated_at),
  size: Number(r.size),
});

export class Mmmusik {
  constructor(
    private db: Db,
    private now: () => number = Date.now,
  ) {}

  private base() {
    return this.db
      .selectFrom('mmmusik_items')
      .select(['id', 'project_id', 'kind', 'title', 'preset', 'created_by', 'created_at', 'updated_at'])
      .select((eb) => eb.fn<number>('length', ['data']).as('size'));
  }

  /** Songs und Patterns eines Projekts, nach Art und Titel */
  async list(projectId: number): Promise<MmmItem[]> {
    const rows = await this.base().where('project_id', '=', projectId).orderBy('kind').orderBy('title').orderBy('id').execute();
    return rows.map((r) => toItem(r as Row));
  }

  async get(projectId: number, id: number): Promise<MmmItem | null> {
    const r = await this.base().where('project_id', '=', projectId).where('id', '=', id).executeTakeFirst();
    return r ? toItem(r as Row) : null;
  }

  async data(id: number): Promise<string> {
    const r = await this.db.selectFrom('mmmusik_items').select('data').where('id', '=', id).executeTakeFirst();
    return r?.data ?? '';
  }

  async create(projectId: number, kind: MmmKind, title: string, data: string, by: number): Promise<number> {
    const now = this.now();
    const r = await this.db
      .insertInto('mmmusik_items')
      .values({ project_id: projectId, kind, title, data, preset: 0, created_by: by, created_at: now, updated_at: now })
      .executeTakeFirst();
    return Number(r.insertId);
  }

  async update(id: number, ch: { title?: string; data?: string }): Promise<void> {
    await this.db
      .updateTable('mmmusik_items')
      .set({ ...ch, updated_at: this.now() })
      .where('id', '=', id)
      .execute();
  }

  /** Startlied setzen (höchstens eins je Projekt) oder wegnehmen */
  async setPreset(projectId: number, id: number, on: boolean): Promise<void> {
    await this.db.updateTable('mmmusik_items').set({ preset: 0 }).where('project_id', '=', projectId).execute();
    if (on) await this.db.updateTable('mmmusik_items').set({ preset: 1 }).where('project_id', '=', projectId).where('id', '=', id).execute();
  }

  async remove(id: number): Promise<void> {
    await this.db.deleteFrom('mmmusik_items').where('id', '=', id).execute();
  }
}
