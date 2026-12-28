import { createHash } from 'node:crypto';
/**
 * Einführendes Material je Projekt (Wunsch Jo, 11. November 2026): Lehrkräfte veröffentlichen Webseiten, Videos,
 * PDFs und Dokumente, mit denen sich die Lernenden einarbeiten. Dateien liegen in der Datenbank (wie die Dokumente),
 * damit Sicherung und Umzug nur die Datenbank brauchen; die Größe begrenzt die Projekt-Einstellung maxFileMb.
 */
import type { Db } from '../db/index.js';

export class MaterialError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/** Erlaubte Dateien: Endung → Inhaltstyp. Kein HTML/SVG, damit nichts im Namen der Seite Skripte ausführt. */
export const MATERIAL_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt: 'application/vnd.oasis.opendocument.text',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odp: 'application/vnd.oasis.opendocument.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
};

export interface MaterialView {
  id: number;
  kind: 'link' | 'video' | 'file' | 'page' | 'blatt' | 'uebung' | 'layout' | 'roh' | 'entwurf';
  title: string;
  url: string | null;
  note: string;
  fileName: string | null;
  mime: string | null;
  size: number | null;
  position: number;
  /** Für Lernende freigegeben */
  visible: boolean;
  /** Schlagworte zum Sortieren und Suchen */
  tags: string[];
  /** null = alle Lernenden des Projekts, sonst nur diese Gruppen und Personen */
  audience: Audience | null;
  /** kopiert aus diesem Material der „Materialien“ */
  sourceId: number | null;
  /** Fach und Jahrgang (Materialübersicht, Jo 26. Dezember 2026) */
  subject: string;
  grade: string;
  createdAt: number;
}

export interface Audience {
  groups: number[];
  users: number[];
}

/** Wer liest: Lehrkräfte sehen alles, Lernende nur Freigegebenes für alle, ihre Gruppe oder sich selbst. */
export type Viewer = { teacher: true } | { teacher: false; userId: number; groupId: number | null };

export const parseTags = (raw: string): string[] => [...new Set(raw.split(',').map((t) => t.trim()).filter(Boolean))];
export const joinTags = (tags: string[]): string =>
  [...new Set(tags.map((t) => t.replace(/,/g, ' ').trim().slice(0, 40)).filter(Boolean))].slice(0, 20).join(', ').slice(0, 1000);

export function parseAudience(raw: string | null): Audience | null {
  if (!raw) return null;
  try {
    const a = JSON.parse(raw) as Partial<Audience>;
    const groups = Array.isArray(a.groups) ? a.groups.filter(Number.isInteger) : [];
    const users = Array.isArray(a.users) ? a.users.filter(Number.isInteger) : [];
    return groups.length || users.length ? { groups, users } : null;
  } catch {
    return null;
  }
}

/** Darf diese Person (Lernende) das Material sehen? */
export function reaches(m: { visible: boolean; audience: Audience | null }, v: Viewer): boolean {
  if (v.teacher) return true;
  if (!m.visible) return false;
  if (!m.audience) return true;
  return m.audience.users.includes(v.userId) || (v.groupId !== null && m.audience.groups.includes(v.groupId));
}

const COLS = ['id', 'kind', 'title', 'url', 'note', 'file_name', 'mime', 'size', 'position', 'visible', 'tags', 'audience', 'source_id', 'subject', 'grade', 'created_at'] as const;
type Row = { id: number; kind: MaterialView['kind']; title: string; url: string | null; note: string; file_name: string | null; mime: string | null; size: number | null; position: number; visible: number; tags: string; audience: string | null; source_id: number | null; subject: string; grade: string; created_at: number };
const view = (r: Row): MaterialView => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  url: r.url,
  note: r.note,
  fileName: r.file_name,
  mime: r.mime,
  size: r.size,
  position: r.position,
  visible: !!r.visible,
  tags: parseTags(r.tags ?? ''),
  audience: parseAudience(r.audience),
  sourceId: r.source_id ?? null,
  subject: r.subject ?? '',
  grade: r.grade ?? '',
  createdAt: Number(r.created_at),
});

export class Materials {
  constructor(private db: Db, private now: () => number = Date.now) {}

  /** Material des Projekts, soweit die Person es sehen darf (Lehrkräfte alles) */
  async list(projectId: number, viewer: Viewer = { teacher: true }): Promise<MaterialView[]> {
    const rows = await this.db.selectFrom('materials').select([...COLS]).where('project_id', '=', projectId).orderBy('position').orderBy('id').execute();
    return rows.map((r) => view(r as Row)).filter((m) => reaches(m, viewer) && (viewer.teacher || (m.kind !== 'roh' && m.kind !== 'entwurf')));
  }

  /** Bild eines Layouts ablegen (gleicher Inhalt im selben Projekt nur einmal); Antwort ist der sha256 */
  async putAsset(projectId: number, mime: string, data: Buffer): Promise<string> {
    const hash = createHash('sha256').update(data).digest('hex');
    const has = await this.db.selectFrom('material_assets').select('id').where('project_id', '=', projectId).where('hash', '=', hash).executeTakeFirst();
    if (!has) {
      try {
        await this.db.insertInto('material_assets').values({ project_id: projectId, hash, mime, size: data.length, data, created_at: this.now() }).execute();
      } catch (e) {
        // gleichzeitig hochgeladen: der eindeutige Index hat gegriffen, das Bild ist da
        const again = await this.db.selectFrom('material_assets').select('id').where('project_id', '=', projectId).where('hash', '=', hash).executeTakeFirst();
        if (!again) throw e;
      }
    }
    return hash;
  }
  async asset(projectId: number, hash: string): Promise<{ mime: string; data: Buffer } | null> {
    const r = await this.db.selectFrom('material_assets').select(['mime', 'data']).where('project_id', '=', projectId).where('hash', '=', hash).executeTakeFirst();
    return r ? { mime: r.mime, data: Buffer.from(r.data) } : null;
  }
  /** Bilder, auf die ein Inhalt verweist (ag-bild:<sha256>), in ein anderes Projekt mitnehmen */
  async copyAssets(body: string | null, fromProject: number, toProject: number): Promise<void> {
    if (!body || fromProject === toProject) return;
    const hashes = [...new Set([...body.matchAll(/ag-bild:([0-9a-f]{64})/g)].map((m) => m[1]))];
    for (const h of hashes) {
      const a = await this.asset(fromProject, h);
      if (a) await this.putAsset(toProject, a.mime, a.data);
    }
  }

  async one(id: number): Promise<(MaterialView & { projectId: number }) | null> {
    const r = await this.db.selectFrom('materials').select([...COLS, 'project_id']).where('id', '=', id).executeTakeFirst();
    return r ? { ...view(r as Row), projectId: r.project_id } : null;
  }

  /**
   * Material in ein anderes Projekt übernehmen (aus den „Materialien“ der Lehrkraft als einführendes Material):
   * eine Kopie mit allem Inhalt, damit spätere Änderungen in der Werkstatt laufende Projekte nicht verändern.
   */
  async copy(id: number, toProjectId: number, by: number, opts: { visible: boolean; audience: Audience | null }): Promise<number> {
    const r = await this.db.selectFrom('materials').selectAll().where('id', '=', id).executeTakeFirst();
    if (!r) throw new MaterialError('Material nicht gefunden', 404);
    const res = await this.db
      .insertInto('materials')
      .values({
        project_id: toProjectId,
        kind: r.kind,
        title: r.title,
        url: r.url,
        body: r.body,
        note: r.note,
        file_name: r.file_name,
        mime: r.mime,
        size: r.size,
        data: r.data,
        tracks: r.tracks ?? null,
        position: await this.nextPosition(toProjectId),
        visible: opts.visible ? 1 : 0,
        tags: r.tags ?? '',
        audience: opts.audience ? JSON.stringify(opts.audience) : null,
        source_id: r.id,
        subject: r.subject ?? '',
        grade: r.grade ?? '',
        created_by: by,
        created_at: this.now(),
      })
      .executeTakeFirstOrThrow();
    await this.copyAssets(r.body ?? null, r.project_id, toProjectId);
    return Number(res.insertId);
  }

  /**
   * Übernommene Kopien (Materialübersicht, Jo 25. Dezember 2026, Filter „Meine freigegebenen“): welche Materialien
   * eines Projekts (der Werkstatt) in welchen der angegebenen Projekte als Kopie liegen.
   */
  async copiesOf(projectId: number, intoProjects: number[]): Promise<{ sourceId: number; projectId: number; id: number }[]> {
    if (!intoProjects.length) return [];
    const rows = await this.db
      .selectFrom('materials as c')
      .innerJoin('materials as src', 'src.id', 'c.source_id')
      .select(['c.id as id', 'c.project_id as projectId', 'c.source_id as sourceId'])
      .where('src.project_id', '=', projectId)
      .where('c.project_id', 'in', intoProjects)
      .execute();
    return rows.map((r) => ({ id: r.id, projectId: r.projectId, sourceId: Number(r.sourceId) }));
  }

  /** Kennungen der Materialien in diesen Projekten, die die Person selbst angelegt hat (Filter „Eigene“) */
  async authoredBy(projectIds: number[], userId: number): Promise<Set<number>> {
    if (!projectIds.length) return new Set();
    const rows = await this.db.selectFrom('materials').select('id').where('project_id', 'in', projectIds).where('created_by', '=', userId).execute();
    return new Set(rows.map((r) => r.id));
  }

  /**
   * Volltextsuche in den Materialien eines Projekts (Materialübersicht, „auch im Inhalt suchen“): jedes Wort muss in
   * Titel, Hinweis, Schlagworten, Adresse, Dateiname oder Inhalt (Lernseite, Blatt, Übung, Layout) vorkommen.
   */
  async search(projectId: number, q: string): Promise<number[]> {
    const words = q
      .toLowerCase()
      .replace(/[%_\\]/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 8);
    if (!words.length) return [];
    let qb = this.db.selectFrom('materials').select('id').where('project_id', '=', projectId);
    for (const w of words) {
      const like = `%${w}%`;
      qb = qb.where((eb) =>
        eb.or([
          eb(eb.fn('lower', ['title']), 'like', like),
          eb(eb.fn('lower', ['note']), 'like', like),
          eb(eb.fn('lower', ['tags']), 'like', like),
          eb(eb.fn('lower', ['url']), 'like', like),
          eb(eb.fn('lower', ['file_name']), 'like', like),
          eb(eb.fn('lower', ['body']), 'like', like),
        ]),
      );
    }
    return (await qb.execute()).map((r) => r.id);
  }

  private async nextPosition(projectId: number) {
    const r = await this.db.selectFrom('materials').select((eb) => eb.fn.max('position').as('m')).where('project_id', '=', projectId).executeTakeFirst();
    return Number(r?.m ?? -1) + 1;
  }

  async addLink(projectId: number, by: number, kind: 'link' | 'video', title: string, url: string, note: string): Promise<number> {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      throw new MaterialError('Keine gültige Adresse');
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new MaterialError('Adresse muss mit https:// beginnen');
    const res = await this.db
      .insertInto('materials')
      .values({ project_id: projectId, kind, body: null, title: title.trim() || u.hostname, url: u.toString(), note, file_name: null, mime: null, size: null, data: null, position: await this.nextPosition(projectId), created_by: by, created_at: this.now() })
      .executeTakeFirstOrThrow();
    return Number(res.insertId);
  }

  async addFile(projectId: number, by: number, title: string, fileName: string, data: Buffer, maxMb: number, note = ''): Promise<number> {
    const ext = (fileName.split('.').pop() ?? '').toLowerCase();
    const mime = MATERIAL_TYPES[ext];
    if (!mime) throw new MaterialError(`Dateiart .${ext} ist nicht vorgesehen (erlaubt: ${Object.keys(MATERIAL_TYPES).join(', ')})`);
    if (!data.length) throw new MaterialError('Die Datei ist leer');
    if (data.length > maxMb * 1024 * 1024) throw new MaterialError(`Die Datei ist größer als ${maxMb} MB (Projekt-Einstellung). Größere Videos besser als Link einbinden.`, 413);
    const kind = mime.startsWith('video/') ? 'video' : 'file';
    const name = fileName.replace(/[\\/\0]/g, '_').slice(0, 255);
    const res = await this.db
      .insertInto('materials')
      .values({ project_id: projectId, kind, body: null, title: title.trim() || name, url: null, note, file_name: name, mime, size: data.length, data, position: await this.nextPosition(projectId), created_by: by, created_at: this.now() })
      .executeTakeFirstOrThrow();
    return Number(res.insertId);
  }

  /**
   * Lernseite anlegen (Text als Markdown mit Randnotizen; Bilder als data:-Adressen eingebettet) oder Arbeitsblatt
   * bzw. Klassenarbeit (Art „blatt“, Jo 22. November 2026: JSON „ag-blatt/1“, gesetzt und gedruckt im Browser).
   */
  async addPage(projectId: number, by: number, title: string, body: string, note = '', kind: 'page' | 'blatt' | 'uebung' | 'layout' | 'roh' | 'entwurf' = 'page'): Promise<number> {
    const res = await this.db
      .insertInto('materials')
      .values({ project_id: projectId, kind, title: title.trim().slice(0, 200) || (kind === 'blatt' ? 'Neues Arbeitsblatt' : kind === 'uebung' ? 'Neue Übung' : kind === 'layout' ? 'Neues Layout' : kind === 'roh' ? 'Rohmaterial' : kind === 'entwurf' ? 'Entwurf' : 'Neue Seite'), url: null, body, note, file_name: null, mime: null, size: body.length, data: null, position: await this.nextPosition(projectId), created_by: by, created_at: this.now() })
      .executeTakeFirstOrThrow();
    return Number(res.insertId);
  }

  async page(projectId: number, id: number): Promise<(MaterialView & { body: string }) | null> {
    const r = await this.db.selectFrom('materials').selectAll().where('id', '=', id).where('project_id', '=', projectId).where('kind', 'in', ['page', 'blatt', 'uebung', 'layout', 'roh', 'entwurf']).executeTakeFirst();
    if (!r) return null;
    return { ...view(r as unknown as Row), body: r.body ?? '' };
  }

  /** Rohmaterial ⇄ Entwurf (Jo, 28. Dezember 2026): nur zwischen diesen beiden Arten umklassifizieren */
  async reclassify(projectId: number, id: number, kind: 'roh' | 'entwurf') {
    const r = await this.db.updateTable('materials').set({ kind }).where('id', '=', id).where('project_id', '=', projectId).where('kind', 'in', ['roh', 'entwurf']).executeTakeFirst();
    if (!Number(r.numUpdatedRows)) throw new MaterialError('Nur Rohmaterial und Entwurf lassen sich umklassifizieren', 400);
  }

  async update(projectId: number, id: number, patch: { title?: string; note?: string; position?: number; body?: string; visible?: boolean; tags?: string[]; audience?: Audience | null; subject?: string; grade?: string }) {
    const set: Record<string, unknown> = {};
    if (patch.tags !== undefined) set.tags = joinTags(patch.tags);
    if (patch.audience !== undefined) set.audience = patch.audience && (patch.audience.groups.length || patch.audience.users.length) ? JSON.stringify(patch.audience) : null;
    if (patch.visible !== undefined) set.visible = patch.visible ? 1 : 0;
    if (patch.body !== undefined) {
      set.body = patch.body;
      set.size = patch.body.length;
    }
    if (patch.title !== undefined) set.title = patch.title.trim().slice(0, 200) || 'Ohne Titel';
    if (patch.note !== undefined) set.note = patch.note;
    if (patch.position !== undefined) set.position = patch.position;
    if (patch.subject !== undefined) set.subject = patch.subject.trim().slice(0, 60);
    if (patch.grade !== undefined) set.grade = patch.grade.trim().slice(0, 30);
    if (!Object.keys(set).length) return;
    const r = await this.db.updateTable('materials').set(set).where('id', '=', id).where('project_id', '=', projectId).executeTakeFirst();
    if (!Number(r.numUpdatedRows)) throw new MaterialError('Material nicht gefunden', 404);
  }

  /** Reihenfolge setzen (Liste der IDs von oben nach unten). */
  async reorder(projectId: number, ids: number[]) {
    for (const [i, id] of ids.entries()) await this.db.updateTable('materials').set({ position: i }).where('id', '=', id).where('project_id', '=', projectId).execute();
  }

  async remove(projectId: number, id: number) {
    await this.db.deleteFrom('materials').where('id', '=', id).where('project_id', '=', projectId).execute();
  }

  /**
   * Datei ersetzen (Audioeditor, 7. Dezember 2026): neuer Inhalt unter neuem Namen, z. B. aus einer MP3 wird nach dem
   * Schneiden eine WAV. Art und Freigabe bleiben.
   */
  async replaceFile(projectId: number, id: number, fileName: string, data: Buffer, maxMb: number) {
    const ext = (fileName.split('.').pop() ?? '').toLowerCase();
    const mime = MATERIAL_TYPES[ext];
    if (!mime) throw new MaterialError(`Dateiart .${ext} ist nicht vorgesehen`);
    if (!data.length) throw new MaterialError('Die Datei ist leer');
    if (data.length > maxMb * 1024 * 1024) throw new MaterialError(`Die Datei ist größer als ${maxMb} MB (Projekt-Einstellung).`, 413);
    const r = await this.db.selectFrom('materials').select(['kind', 'mime']).where('id', '=', id).where('project_id', '=', projectId).executeTakeFirst();
    if (!r || r.kind !== 'file' || !r.mime) throw new MaterialError('Datei nicht gefunden', 404);
    const name = fileName.replace(/[\\/\0]/g, '_').slice(0, 255);
    await this.db.updateTable('materials').set({ file_name: name, mime, size: data.length, data }).where('id', '=', id).where('project_id', '=', projectId).execute();
  }

  /** Einzelspuren des Audioeditors speichern (nur bei Dateien, deren Mischung im Material liegt) */
  async setTracks(projectId: number, id: number, data: Buffer, maxMb: number) {
    if (data.length < 8 || data.subarray(0, 4).toString('latin1') !== 'CGSP') throw new MaterialError('Keine Spuren des Audioeditors');
    if (data.length > maxMb * 1024 * 1024 * 4) throw new MaterialError(`Die Spuren sind größer als ${maxMb * 4} MB.`, 413);
    const r = await this.db.selectFrom('materials').select(['kind', 'mime']).where('id', '=', id).where('project_id', '=', projectId).executeTakeFirst();
    if (!r || r.kind !== 'file' || !r.mime?.startsWith('audio/')) throw new MaterialError('Ton nicht gefunden', 404);
    await this.db.updateTable('materials').set({ tracks: data }).where('id', '=', id).where('project_id', '=', projectId).execute();
  }

  async tracks(projectId: number, id: number): Promise<Buffer | null> {
    const r = await this.db.selectFrom('materials').select(['tracks']).where('id', '=', id).where('project_id', '=', projectId).executeTakeFirst();
    return r?.tracks ? Buffer.from(r.tracks) : null;
  }

  async file(id: number): Promise<{ projectId: number; name: string; mime: string; data: Buffer; visible: boolean; audience: Audience | null } | null> {
    const r = await this.db.selectFrom('materials').select(['project_id', 'file_name', 'mime', 'data', 'visible', 'audience']).where('id', '=', id).executeTakeFirst();
    if (!r?.data || !r.mime) return null;
    return { projectId: r.project_id, name: r.file_name ?? 'datei', mime: r.mime, data: Buffer.from(r.data), visible: !!r.visible, audience: parseAudience(r.audience) };
  }
}
