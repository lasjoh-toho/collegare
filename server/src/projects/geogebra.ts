/**
 * GeoGebra-Konstruktionen (Wunsch Jo vom 22. Dezember 2026): GeoGebra ist ein eingebettetes Modul (Konzept 8a.2), den
 * maßgeblichen Stand hält Collegare (8a.3). Je Bereich (Gruppe, im Einzelmodus Person, Testbereich der Lehrkraft) kann
 * es mehrere Konstruktionen geben. Gespeichert wird die .ggb-Datei als Base64 und ein Bild der Grafikansicht für
 * Übersicht, Korrektur und Folien. Die Version verhindert, dass zwei Geräte sich gegenseitig überschreiben.
 */
import type { Db } from '../db/index.js';

export const GGB_APPS = ['graphing', 'geometry', 'classic', '3d', 'cas'] as const;
export type GgbApp = (typeof GGB_APPS)[number];

export interface GgbItem {
  id: number;
  projectId: number;
  scope: string;
  title: string;
  app: GgbApp;
  version: number;
  createdBy: number;
  createdAt: number;
  updatedBy: number | null;
  updatedAt: number;
  /** gibt es schon ein Bild? */
  hasImage: boolean;
}

export class GgbConflict extends Error {
  constructor(readonly current: number) {
    super('Die Konstruktion wurde inzwischen an anderer Stelle gespeichert.');
  }
}

type Row = {
  id: number;
  project_id: number;
  scope: string;
  title: string;
  app: string;
  version: number;
  created_by: number;
  created_at: number;
  updated_by: number | null;
  updated_at: number;
  has_image: number | string | bigint;
};

const toItem = (r: Row): GgbItem => ({
  id: Number(r.id),
  projectId: Number(r.project_id),
  scope: r.scope,
  title: r.title,
  app: (GGB_APPS as readonly string[]).includes(r.app) ? (r.app as GgbApp) : 'graphing',
  version: Number(r.version),
  createdBy: Number(r.created_by),
  createdAt: Number(r.created_at),
  updatedBy: r.updated_by === null ? null : Number(r.updated_by),
  updatedAt: Number(r.updated_at),
  hasImage: Number(r.has_image) > 0,
});

export class Geogebra {
  constructor(
    private db: Db,
    private now: () => number = Date.now,
  ) {}

  private base() {
    return this.db
      .selectFrom('geogebra_items')
      .select(['id', 'project_id', 'scope', 'title', 'app', 'version', 'created_by', 'created_at', 'updated_by', 'updated_at'])
      .select((eb) => eb.fn<number>('length', ['png']).as('has_image'));
  }

  /** alle Konstruktionen der Bereiche, nach Anlage */
  async list(projectId: number, scopes: string[]): Promise<GgbItem[]> {
    if (!scopes.length) return [];
    const rows = await this.base().where('project_id', '=', projectId).where('scope', 'in', scopes).orderBy('id').execute();
    return rows.map((r) => toItem(r as Row));
  }

  async get(projectId: number, id: number): Promise<GgbItem | null> {
    const r = await this.base().where('project_id', '=', projectId).where('id', '=', id).executeTakeFirst();
    return r ? toItem(r as Row) : null;
  }

  /** Stand (.ggb in Base64) */
  async data(id: number): Promise<string> {
    const r = await this.db.selectFrom('geogebra_items').select('data').where('id', '=', id).executeTakeFirst();
    return r?.data ?? '';
  }

  /** Bild (PNG in Base64) */
  async image(id: number): Promise<string> {
    const r = await this.db.selectFrom('geogebra_items').select('png').where('id', '=', id).executeTakeFirst();
    return r?.png ?? '';
  }

  async create(projectId: number, scope: string, title: string, app: GgbApp, by: number, data = '', png = ''): Promise<number> {
    const now = this.now();
    const r = await this.db
      .insertInto('geogebra_items')
      .values({ project_id: projectId, scope, title, app, data, png, version: data ? 1 : 0, created_by: by, created_at: now, updated_by: data ? by : null, updated_at: now })
      .executeTakeFirst();
    return Number(r.insertId);
  }

  /** Speichert, wenn `expected` die aktuelle Version ist; gibt die neue Version zurück. */
  async save(id: number, data: string, png: string, expected: number, by: number): Promise<number> {
    const cur = await this.db.selectFrom('geogebra_items').select('version').where('id', '=', id).executeTakeFirst();
    if (!cur) throw new Error('Konstruktion nicht gefunden');
    const have = Number(cur.version);
    if (expected !== have) throw new GgbConflict(have);
    const version = have + 1;
    const r = await this.db
      .updateTable('geogebra_items')
      .set({ data, png, version, updated_by: by, updated_at: this.now() })
      .where('id', '=', id)
      .where('version', '=', have)
      .executeTakeFirst();
    if (Number(r.numUpdatedRows) !== 1) {
      const now = await this.db.selectFrom('geogebra_items').select('version').where('id', '=', id).executeTakeFirst();
      throw new GgbConflict(Number(now?.version ?? 0));
    }
    return version;
  }

  async rename(id: number, title: string): Promise<void> {
    await this.db.updateTable('geogebra_items').set({ title }).where('id', '=', id).execute();
  }

  async remove(id: number): Promise<void> {
    await this.db.deleteFrom('geogebra_items').where('id', '=', id).execute();
  }
}
