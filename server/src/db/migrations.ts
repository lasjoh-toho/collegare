import { type Kysely, sql } from 'kysely';
import { type Migration, type MigrationProvider, Migrator } from 'kysely/migration';

/**
 * Migrationen im Code (kein Dateisystem-Scan), damit das Release-Paket nichts nachladen muss.
 * Typen so gewählt, dass SQLite (Tests) und MariaDB (Betrieb) dasselbe Schema bekommen.
 */
function blobType(db: Kysely<any>) {
  return isMysql(db) ? sql`longblob` : sql`blob`;
}

export function isMysql(db: Kysely<any>): boolean {
  const name = (db.getExecutor().adapter.constructor?.name ?? '').toLowerCase();
  return name.includes('mysql');
}

const ms = 'bigint' as const;

const migrations: Record<string, Migration> = {
  '0001_grundlage': {
    async up(db) {
      await db.schema
        .createTable('contexts')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('kind', 'varchar(16)', (c) => c.notNull())
        .addColumn('parent_id', 'integer')
        .addColumn('title', 'varchar(255)', (c) => c.notNull())
        .addColumn('lti_platform_id', 'integer')
        .addColumn('lti_context_id', 'varchar(255)')
        .addColumn('nrps_url', 'varchar(1024)')
        .addColumn('created_at', ms, (c) => c.notNull())
        .execute();
      await db.schema.createIndex('contexts_lti').on('contexts').columns(['lti_platform_id', 'lti_context_id']).unique().execute();

      await db.schema
        .createTable('users')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('issuer', 'varchar(255)', (c) => c.notNull())
        .addColumn('subject', 'varchar(255)', (c) => c.notNull())
        .addColumn('name', 'varchar(255)', (c) => c.notNull())
        .addColumn('email', 'varchar(255)')
        .addColumn('created_at', ms, (c) => c.notNull())
        .execute();
      await db.schema.createIndex('users_identity').on('users').columns(['issuer', 'subject']).unique().execute();

      await db.schema
        .createTable('memberships')
        .addColumn('user_id', 'integer', (c) => c.notNull())
        .addColumn('context_id', 'integer', (c) => c.notNull())
        .addColumn('role', 'varchar(16)', (c) => c.notNull())
        .addColumn('created_at', ms, (c) => c.notNull())
        .addPrimaryKeyConstraint('memberships_pk', ['user_id', 'context_id', 'role'])
        .execute();

      await db.schema
        .createTable('local_accounts')
        .addColumn('user_id', 'integer', (c) => c.primaryKey())
        .addColumn('login', 'varchar(100)', (c) => c.notNull().unique())
        .addColumn('password_hash', 'varchar(255)', (c) => c.notNull())
        .addColumn('failed_count', 'integer', (c) => c.notNull().defaultTo(0))
        .addColumn('created_at', ms, (c) => c.notNull())
        .execute();

      await db.schema
        .createTable('sessions')
        .addColumn('token_hash', 'varchar(64)', (c) => c.primaryKey())
        .addColumn('user_id', 'integer', (c) => c.notNull())
        .addColumn('project_id', 'integer')
        .addColumn('impersonator_id', 'integer')
        .addColumn('expires_at', ms, (c) => c.notNull())
        .addColumn('created_at', ms, (c) => c.notNull())
        .execute();

      await db.schema
        .createTable('access_codes')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('project_id', 'integer', (c) => c.notNull())
        .addColumn('user_id', 'integer', (c) => c.notNull())
        .addColumn('secret_hash', 'varchar(64)', (c) => c.notNull().unique())
        .addColumn('code_hash', 'varchar(64)', (c) => c.notNull())
        .addColumn('expires_at', ms, (c) => c.notNull())
        .addColumn('revoked_at', ms)
        .addColumn('redeem_count', 'integer', (c) => c.notNull().defaultTo(0))
        .addColumn('created_by', 'integer', (c) => c.notNull())
        .addColumn('created_at', ms, (c) => c.notNull())
        .execute();
      await db.schema.createIndex('access_codes_code').on('access_codes').column('code_hash').execute();

      await db.schema
        .createTable('lti_platforms')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('issuer', 'varchar(255)', (c) => c.notNull())
        .addColumn('client_id', 'varchar(255)', (c) => c.notNull())
        .addColumn('deployment_id', 'varchar(255)', (c) => c.notNull())
        .addColumn('auth_url', 'varchar(1024)', (c) => c.notNull())
        .addColumn('jwks_url', 'varchar(1024)', (c) => c.notNull())
        .addColumn('token_url', 'varchar(1024)')
        .addColumn('title', 'varchar(255)', (c) => c.notNull())
        .addColumn('created_at', ms, (c) => c.notNull())
        .execute();
      await db.schema.createIndex('lti_platforms_client').on('lti_platforms').columns(['issuer', 'client_id', 'deployment_id']).unique().execute();

      await db.schema
        .createTable('lti_states')
        .addColumn('state', 'varchar(64)', (c) => c.primaryKey())
        .addColumn('nonce', 'varchar(64)', (c) => c.notNull())
        .addColumn('platform_id', 'integer', (c) => c.notNull())
        .addColumn('expires_at', ms, (c) => c.notNull())
        .execute();
      await db.schema
        .createTable('lti_nonces')
        .addColumn('nonce', 'varchar(255)', (c) => c.primaryKey())
        .addColumn('expires_at', ms, (c) => c.notNull())
        .execute();

      await db.schema
        .createTable('lti_links')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('platform_id', 'integer', (c) => c.notNull())
        .addColumn('resource_link_id', 'varchar(255)', (c) => c.notNull())
        .addColumn('context_id', 'integer', (c) => c.notNull())
        .addColumn('project_id', 'integer')
        .addColumn('title', 'varchar(255)')
        .addColumn('ags_lineitem_url', 'varchar(1024)')
        .addColumn('created_at', ms, (c) => c.notNull())
        .execute();
      await db.schema.createIndex('lti_links_rl').on('lti_links').columns(['platform_id', 'resource_link_id']).unique().execute();

      await db.schema
        .createTable('projects')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('context_id', 'integer', (c) => c.notNull())
        .addColumn('title', 'varchar(255)', (c) => c.notNull())
        .addColumn('mode', 'varchar(16)', (c) => c.notNull())
        .addColumn('settings', 'text', (c) => c.notNull())
        .addColumn('created_by', 'integer', (c) => c.notNull())
        .addColumn('created_at', ms, (c) => c.notNull())
        .addColumn('archived_at', ms)
        .execute();

      await db.schema
        .createTable('groups')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('project_id', 'integer', (c) => c.notNull())
        .addColumn('title', 'varchar(255)', (c) => c.notNull())
        .addColumn('position', 'integer', (c) => c.notNull())
        .addColumn('color', 'varchar(32)')
        .addColumn('created_at', ms, (c) => c.notNull())
        .execute();

      await db.schema
        .createTable('group_members')
        .addColumn('project_id', 'integer', (c) => c.notNull())
        .addColumn('user_id', 'integer', (c) => c.notNull())
        .addColumn('group_id', 'integer')
        .addColumn('role_label', 'varchar(100)')
        .addColumn('position', 'integer', (c) => c.notNull())
        .addColumn('created_at', ms, (c) => c.notNull())
        .addPrimaryKeyConstraint('group_members_pk', ['project_id', 'user_id'])
        .execute();

      await db.schema
        .createTable('ydocs')
        .addColumn('name', 'varchar(191)', (c) => c.primaryKey())
        .addColumn('state', blobType(db), (c) => c.notNull())
        .addColumn('updated_at', ms, (c) => c.notNull())
        .execute();

      await db.schema
        .createTable('audit_log')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('time', ms, (c) => c.notNull())
        .addColumn('actor_id', 'integer')
        .addColumn('action', 'varchar(100)', (c) => c.notNull())
        .addColumn('context_id', 'integer')
        .addColumn('project_id', 'integer')
        .addColumn('data', 'text', (c) => c.notNull())
        .addColumn('prev_hash', 'varchar(64)', (c) => c.notNull())
        .addColumn('hash', 'varchar(64)', (c) => c.notNull())
        .execute();

      await db.schema
        .createTable('kv')
        .addColumn('k', 'varchar(100)', (c) => c.primaryKey())
        .addColumn('v', 'text', (c) => c.notNull())
        .execute();
    },
  },
};

// Mindmap je Gruppe (oder je Person im Einzelprojekt), als JSON mit Versionszähler
migrations['0002_mindmap'] = {
  async up(db) {
    await db.schema
      .createTable('maps')
      .addColumn('project_id', 'integer', (c) => c.notNull())
      .addColumn('scope', 'varchar(32)', (c) => c.notNull())
      .addColumn('data', isMysql(db) ? sql`longtext` : 'text', (c) => c.notNull())
      .addColumn('version', 'integer', (c) => c.notNull())
      .addColumn('updated_at', ms, (c) => c.notNull())
      .addPrimaryKeyConstraint('maps_pk', ['project_id', 'scope'])
      .execute();
  },
};

// Dokumente der Ausarbeitung (eines je Karte der Gliederung) und ihre Änderungen aus dem Editor
migrations['0003_dokumente'] = {
  async up(db) {
    const long = isMysql(db) ? sql`longtext` : sql`text`;
    await db.schema
      .createTable('documents')
      .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
      .addColumn('project_id', 'integer', (c) => c.notNull())
      .addColumn('scope', 'varchar(32)', (c) => c.notNull())
      .addColumn('section_id', 'varchar(40)', (c) => c.notNull())
      .addColumn('section_title', 'varchar(255)', (c) => c.notNull())
      .addColumn('card_id', 'varchar(40)')
      .addColumn('kind', 'varchar(8)', (c) => c.notNull())
      .addColumn('title', 'varchar(255)', (c) => c.notNull())
      .addColumn('owner_id', 'integer')
      .addColumn('position', 'integer', (c) => c.notNull())
      .addColumn('done_at', ms)
      .addColumn('done_by', 'integer')
      .addColumn('created_at', ms, (c) => c.notNull())
      .execute();
    await db.schema.createIndex('documents_scope').on('documents').columns(['project_id', 'scope']).execute();
    await db.schema
      .createTable('doc_changes')
      .addColumn('doc_id', 'varchar(64)', (c) => c.notNull())
      .addColumn('seq', 'integer', (c) => c.notNull())
      .addColumn('user_id', 'varchar(64)', (c) => c.notNull())
      .addColumn('time', ms, (c) => c.notNull())
      .addColumn('data', long, (c) => c.notNull())
      .addPrimaryKeyConstraint('doc_changes_pk', ['doc_id', 'seq'])
      .execute();
  },
};

// Korrektur: Bewertung je Person und Projekt
migrations['0004_bewertungen'] = {
  async up(db) {
    const long = isMysql(db) ? sql`longtext` : sql`text`;
    await db.schema
      .createTable('gradings')
      .addColumn('project_id', 'integer', (c) => c.notNull())
      .addColumn('user_id', 'integer', (c) => c.notNull())
      .addColumn('points', 'integer')
      .addColumn('feedback', long, (c) => c.notNull())
      .addColumn('notes', long, (c) => c.notNull())
      .addColumn('final_at', ms)
      .addColumn('graded_by', 'integer', (c) => c.notNull())
      .addColumn('updated_at', ms, (c) => c.notNull())
      .addPrimaryKeyConstraint('gradings_pk', ['project_id', 'user_id'])
      .execute();
  },
};

// Einführendes Material je Projekt: Links, Videos, Dateien (Wunsch Jo, 11. November 2026)
migrations['0005_material'] = {
  async up(db) {
    const long = isMysql(db) ? sql`longtext` : sql`text`;
    await db.schema
      .createTable('materials')
      .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
      .addColumn('project_id', 'integer', (c) => c.notNull())
      .addColumn('kind', 'varchar(10)', (c) => c.notNull())
      .addColumn('title', 'varchar(200)', (c) => c.notNull())
      .addColumn('url', 'varchar(2000)')
      .addColumn('note', long, (c) => c.notNull())
      .addColumn('file_name', 'varchar(255)')
      .addColumn('mime', 'varchar(120)')
      .addColumn('size', 'integer')
      .addColumn('data', blobType(db))
      .addColumn('position', 'integer', (c) => c.notNull())
      .addColumn('created_by', 'integer', (c) => c.notNull())
      .addColumn('created_at', ms, (c) => c.notNull())
      .execute();
    await db.schema.createIndex('materials_project').on('materials').column('project_id').execute();
  },
};

// Lernseite im Tufte-Stil: Text (Markdown mit Randnotizen) direkt am Material
migrations['0006_material_seite'] = {
  async up(db) {
    const long = isMysql(db) ? sql`longtext` : sql`text`;
    await db.schema.alterTable('materials').addColumn('body', long).execute();
  },
};

// Chat je Gruppe und für das ganze Projekt (Wunsch Jo, 11. November 2026)
migrations['0007_chat'] = {
  async up(db) {
    const long = isMysql(db) ? sql`text` : sql`text`;
    await db.schema
      .createTable('chat_messages')
      .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
      .addColumn('project_id', 'integer', (c) => c.notNull())
      .addColumn('scope', 'varchar(20)', (c) => c.notNull())
      .addColumn('user_id', 'integer', (c) => c.notNull())
      .addColumn('body', long, (c) => c.notNull())
      .addColumn('created_at', ms, (c) => c.notNull())
      .execute();
    await db.schema.createIndex('chat_project_scope').on('chat_messages').columns(['project_id', 'scope', 'id']).execute();
  },
};

// Notizen und Quellen je Gruppe: Recherche-Karten im Seiten-Thread (Konzept 8d.2, Issue #8)
migrations['0008_notes'] = {
  async up(db) {
    await db.schema
      .createTable('notes')
      .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
      .addColumn('project_id', 'integer', (c) => c.notNull())
      .addColumn('scope', 'varchar(20)', (c) => c.notNull())
      .addColumn('user_id', 'integer', (c) => c.notNull())
      .addColumn('kind', 'varchar(10)', (c) => c.notNull())
      .addColumn('title', 'varchar(200)', (c) => c.notNull())
      .addColumn('body', sql`text`, (c) => c.notNull())
      .addColumn('source', 'varchar(500)', (c) => c.notNull())
      .addColumn('url', 'varchar(2000)')
      .addColumn('created_at', ms, (c) => c.notNull())
      .addColumn('updated_at', ms, (c) => c.notNull())
      .execute();
    await db.schema.createIndex('notes_project_scope').on('notes').columns(['project_id', 'scope', 'id']).execute();
  },
};

migrations['0009_pinnwand'] = {
  async up(db) {
    await db.schema
      .createTable('pinnwand_rows')
      .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
      .addColumn('project_id', 'integer', (c) => c.notNull())
      .addColumn('scope', 'varchar(20)', (c) => c.notNull())
      .addColumn('tbl', 'varchar(20)', (c) => c.notNull())
      .addColumn('data', isMysql(db) ? sql`mediumtext` : sql`text`, (c) => c.notNull())
      .execute();
    await db.schema.createIndex('pinnwand_rows_scope').on('pinnwand_rows').columns(['project_id', 'scope']).execute();
    await db.schema
      .createTable('pinnwand_files')
      .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
      .addColumn('project_id', 'integer', (c) => c.notNull())
      .addColumn('scope', 'varchar(20)', (c) => c.notNull())
      .addColumn('area', 'varchar(20)', (c) => c.notNull())
      .addColumn('item_id', 'integer', (c) => c.notNull())
      .addColumn('name', 'varchar(200)', (c) => c.notNull())
      .addColumn('mime', 'varchar(100)', (c) => c.notNull())
      .addColumn('data', blobType(db), (c) => c.notNull())
      .addColumn('created_at', ms, (c) => c.notNull())
      .execute();
    await db.schema.createIndex('pinnwand_files_item').on('pinnwand_files').columns(['project_id', 'scope', 'area', 'item_id']).execute();
  },
};

migrations['0010_pastes'] = {
  async up(db) {
    await db.schema
      .createTable('pastes')
      .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
      .addColumn('project_id', 'integer', (c) => c.notNull())
      .addColumn('scope', 'varchar(20)', (c) => c.notNull())
      .addColumn('user_id', 'integer', (c) => c.notNull())
      .addColumn('place', 'varchar(300)', (c) => c.notNull())
      .addColumn('chars', 'integer', (c) => c.notNull())
      .addColumn('sample', 'varchar(400)', (c) => c.notNull())
      .addColumn('hash', 'varchar(64)', (c) => c.notNull())
      .addColumn('answer', 'varchar(10)')
      .addColumn('note', 'varchar(1000)', (c) => c.notNull())
      .addColumn('created_at', ms, (c) => c.notNull())
      .addColumn('answered_at', ms)
      .execute();
    await db.schema.createIndex('pastes_project').on('pastes').columns(['project_id', 'scope', 'id']).execute();
  },
};

// Material unsichtbar vorbereiten (Wunsch Jo, 14. November 2026); was es schon gibt, bleibt sichtbar
migrations['0011_material_visible'] = {
  async up(db) {
    await db.schema.alterTable('materials').addColumn('visible', 'integer', (c) => c.notNull().defaultTo(1)).execute();
  },
};

/** Folienpräsentation in Bento (Wunsch Jo, 14. November 2026): das Dokument als JSON je Präsentation, mit Version gegen Überschreiben */
migrations['0012_bento_decks'] = {
  async up(db) {
    await db.schema
      .createTable('bento_decks')
      .addColumn('doc_id', 'integer', (c) => c.primaryKey())
      .addColumn('data', isMysql(db) ? sql`longtext` : sql`text`, (c) => c.notNull())
      .addColumn('version', 'integer', (c) => c.notNull())
      .addColumn('updated_at', 'bigint', (c) => c.notNull())
      .addColumn('updated_by', 'integer')
      .execute();
  },
};

// Pinnwand-Medien als Dateien je Pinnwand statt Blobs (Jo, 15. November 2026); data bleibt für den Umzug, wird danach leer
migrations['0013_pinnwand_files_path'] = {
  async up(db) {
    await db.schema.alterTable('pinnwand_files').addColumn('path', 'varchar(400)').execute();
    await db.schema.alterTable('pinnwand_files').addColumn('size', 'integer').execute();
  },
};

// Bilder in den Notizen und Quellen (Jo, 17. November 2026): Datei, Urheber, Lizenz, Ursprungsseite. Die Datei-Spalten
// sind allgemein gehalten (später Audio, Video, Handschrift).
migrations['0014_note_files'] = {
  async up(db) {
    await db.schema.alterTable('notes').addColumn('credit', 'varchar(300)', (c) => c.notNull().defaultTo('')).execute();
    await db.schema.alterTable('notes').addColumn('license', 'varchar(200)', (c) => c.notNull().defaultTo('')).execute();
    await db.schema.alterTable('notes').addColumn('origin', 'varchar(2000)').execute();
    await db.schema.alterTable('notes').addColumn('file_path', 'varchar(400)').execute();
    await db.schema.alterTable('notes').addColumn('file_mime', 'varchar(100)').execute();
    await db.schema.alterTable('notes').addColumn('file_size', 'integer').execute();
  },
};

// Notizen zweite Fassung (Konzept 8e): Sichtbarkeit privat|group|all, Tabellen-Daten, Meldungen
migrations['0015_notes_visibility'] = {
  async up(db) {
    await db.schema.alterTable('notes').addColumn('visibility', 'varchar(8)', (c) => c.notNull().defaultTo('group')).execute();
    await db.schema.alterTable('notes').addColumn('data_json', sql`text`).execute();
    await db.schema
      .createTable('note_reports')
      .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
      .addColumn('note_id', 'integer', (c) => c.notNull())
      .addColumn('user_id', 'integer', (c) => c.notNull())
      .addColumn('reason', 'varchar(300)', (c) => c.notNull())
      .addColumn('created_at', ms, (c) => c.notNull())
      .execute();
    await db.schema.createIndex('note_reports_note_user').on('note_reports').columns(['note_id', 'user_id']).unique().execute();
  },
};

// Folien: Freigabe für alle im Projekt und „Bearbeitung sperren“ je Präsentation (Jo, 17. November 2026)
migrations['0016_deck_access'] = {
  async up(db) {
    await db.schema
      .createTable('deck_access')
      .addColumn('doc_id', 'integer', (c) => c.primaryKey())
      .addColumn('shared', 'integer', (c) => c.notNull().defaultTo(0))
      .addColumn('locked_by', 'integer')
      .addColumn('locked_at', 'bigint')
      .execute();
  },
};

// Eigene Linie je Person und Bereich: Notizen parallel zur Gliederung (Konzept 8e.7)
migrations['0017_note_lines'] = {
  async up(db) {
    await db.schema
      .createTable('note_lines')
      .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
      .addColumn('project_id', 'integer', (c) => c.notNull())
      .addColumn('scope', 'varchar(20)', (c) => c.notNull())
      .addColumn('user_id', 'integer', (c) => c.notNull())
      .addColumn('data', sql`text`, (c) => c.notNull())
      .addColumn('updated_at', ms, (c) => c.notNull())
      .execute();
    await db.schema.createIndex('note_lines_owner').on('note_lines').columns(['project_id', 'scope', 'user_id']).unique().execute();
  },
};

// Herkunft von Texten (Wunsch Jo, 20. November 2026): ganzer Text für die Spur im Text (Paste and Shake), Ziel (Karte
// oder Notiz), Art des Eintrags (eingefügt oder per Texterkennung aus Druck- bzw. Handschrift) und das Bild dazu
migrations['0018_paste_trace'] = {
  async up(db) {
    await db.schema.alterTable('pastes').addColumn('full_text', isMysql(db) ? sql`mediumtext` : sql`text`).execute();
    await db.schema.alterTable('pastes').addColumn('target', 'varchar(60)', (c) => c.notNull().defaultTo('')).execute();
    await db.schema.alterTable('pastes').addColumn('origin', 'varchar(10)', (c) => c.notNull().defaultTo('paste')).execute();
    await db.schema.alterTable('pastes').addColumn('note_id', 'integer').execute();
  },
};

// Werkzeuge und Materialien in der Übersicht (Jo, 20. November 2026): eigene Werkstatt je Lehrkraft (Projekt der Art
// 'werkstatt' in einem eigenen Kontext), Schlagworte, Freigabe für Gruppen und Einzelne, Herkunft beim Übernehmen
migrations['0019_werkstatt_material'] = {
  async up(db) {
    await db.schema.alterTable('projects').addColumn('kind', 'varchar(16)', (c) => c.notNull().defaultTo('project')).execute();
    await db.schema.alterTable('materials').addColumn('tags', 'varchar(1000)', (c) => c.notNull().defaultTo('')).execute();
    await db.schema.alterTable('materials').addColumn('audience', sql`text`).execute();
    await db.schema.alterTable('materials').addColumn('source_id', 'integer').execute();
  },
};

// Zugangscodes „solange das Projekt freigegeben ist“ (Wunsch Jo, 21. November 2026): Ende folgt den Freigaben der Phasen
migrations['0020_access_codes_release'] = {
  async up(db) {
    await db.schema.alterTable('access_codes').addColumn('follow_release', 'integer', (c) => c.notNull().defaultTo(0)).execute();
  },
};

// Eigener Schreibeditor der Ausarbeitung (Wunsch Jo, 21. November 2026): Text je Abschnitt als Markdown wie die
// Lernseiten (Randnotizen, Hervorhebungen, Begriffe), Stand mit Zähler gegen Überschreiben, frühere Fassungen
migrations['0021_doc_text'] = {
  async up(db) {
    const long = isMysql(db) ? sql`longtext` : sql`text`;
    await db.schema.alterTable('documents').addColumn('body', long).execute();
    await db.schema.alterTable('documents').addColumn('rev', 'integer', (c) => c.notNull().defaultTo(0)).execute();
    await db.schema.alterTable('documents').addColumn('text_at', 'bigint').execute();
    await db.schema.alterTable('documents').addColumn('text_by', 'integer').execute();
    await db.schema
      .createTable('doc_revisions')
      .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
      .addColumn('doc_id', 'integer', (c) => c.notNull())
      .addColumn('rev', 'integer', (c) => c.notNull())
      .addColumn('body', long, (c) => c.notNull())
      .addColumn('at', 'bigint', (c) => c.notNull())
      .addColumn('by', 'integer')
      .addColumn('reason', 'varchar(12)', (c) => c.notNull().defaultTo('auto'))
      .execute();
    await db.schema.createIndex('doc_revisions_doc').on('doc_revisions').columns(['doc_id', 'at']).execute();
  },
};

// Notizen in der Ausarbeitung (Wunsch Jo, 22. November 2026): wo eine Notiz in einen Text gezogen wurde, damit die
// Notiz eine Marke „verbaut“ zeigt und man an die Stelle springen kann
migrations['0022_note_uses'] = {
  async up(db) {
    await db.schema
      .createTable('note_uses')
      .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
      .addColumn('doc_id', 'integer', (c) => c.notNull())
      .addColumn('note_id', 'integer', (c) => c.notNull())
      .addColumn('snippet', 'varchar(200)', (c) => c.notNull())
      .addColumn('at', 'bigint', (c) => c.notNull())
      .addColumn('by', 'integer')
      .execute();
    await db.schema.createIndex('note_uses_doc').on('note_uses').column('doc_id').execute();
    // eigene Abschnitte für die Präsentationslinie (Texte der Präsentation sind kürzer als die der Ausarbeitung)
    await db.schema.alterTable('documents').addColumn('line', 'varchar(6)', (c) => c.notNull().defaultTo('ausarb')).execute();
  },
};

migrations['0023_doc_comments'] = {
  async up(db) {
    // Kommentare der Lehrkraft an einem Abschnitt (Post-it, Wunsch Jo vom 22. November 2026)
    await db.schema
      .createTable('doc_comments')
      .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
      .addColumn('doc_id', 'integer', (c) => c.notNull())
      .addColumn('by', 'integer', (c) => c.notNull())
      .addColumn('body', 'text', (c) => c.notNull())
      .addColumn('at', 'bigint', (c) => c.notNull())
      .addColumn('done_at', 'bigint')
      .execute();
    await db.schema.createIndex('doc_comments_doc').on('doc_comments').column('doc_id').execute();
  },
};

migrations['0024_chat_image'] = {
  async up(db) {
    // Bilder im Chat („Bild aufnehmen“, Wunsch Jo vom 24. November 2026)
    await db.schema.alterTable('chat_messages').addColumn('file_path', 'varchar(300)').execute();
  },
};

migrations['0025_note_scan'] = {
  async up(db) {
    // Notiz vermerkt, dass ihr Text aus einem Scan erkannt wurde, und welche Schrift (Wunsch Jo vom 24. November 2026)
    await db.schema.alterTable('notes').addColumn('scan', 'varchar(5)').execute();
  },
};

migrations['0026_grading_steps'] = {
  async up(db) {
    // Noten je Schritt und Gruppenbewertung über der Einzelbewertung (Wunsch Jo vom 7. Dezember 2026)
    await db.schema.alterTable('gradings').addColumn('steps', 'text').execute();
    await db.schema
      .createTable('group_gradings')
      .addColumn('project_id', 'integer', (c) => c.notNull())
      .addColumn('group_id', 'integer', (c) => c.notNull())
      .addColumn('steps', 'text')
      .addColumn('feedback', 'text', (c) => c.notNull())
      .addColumn('graded_by', 'integer', (c) => c.notNull())
      .addColumn('updated_at', 'bigint', (c) => c.notNull())
      .addPrimaryKeyConstraint('group_gradings_pk', ['project_id', 'group_id'])
      .execute();
  },
};

migrations['0027_material_tracks'] = {
  async up(db) {
    // Einzelspuren des Audioeditors neben der Mischung speichern (Wunsch Jo vom 8. Dezember 2026)
    await db.schema.alterTable('materials').addColumn('tracks', blobType(db)).execute();
  },
};

migrations['0028_uebung_results'] = {
  async up(db) {
    // Ergebnisse der Übungen (Wunsch Jo vom 8. Dezember 2026): jeder Versuch, Spalten in Moodle, Stand der Übertragung
    await db.schema.alterTable('lti_links').addColumn('ags_lineitems_url', 'varchar(1024)').execute();
    await db.schema
      .createTable('uebung_attempts')
      .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
      .addColumn('project_id', 'integer', (c) => c.notNull())
      .addColumn('material_id', 'integer', (c) => c.notNull())
      .addColumn('user_id', 'integer', (c) => c.notNull())
      .addColumn('task_id', 'varchar(40)', (c) => c.notNull())
      .addColumn('kind', 'varchar(10)', (c) => c.notNull())
      .addColumn('answer', 'text')
      .addColumn('score', 'integer', (c) => c.notNull())
      .addColumn('max', 'integer', (c) => c.notNull())
      .addColumn('ok', 'integer', (c) => c.notNull())
      .addColumn('helped', 'integer', (c) => c.notNull())
      .addColumn('created_at', 'bigint', (c) => c.notNull())
      .execute();
    await db.schema.createIndex('uebung_attempts_mu').on('uebung_attempts').columns(['material_id', 'user_id']).execute();
    await db.schema
      .createTable('uebung_moodle')
      .addColumn('material_id', 'integer', (c) => c.primaryKey())
      .addColumn('link_id', 'integer', (c) => c.notNull())
      .addColumn('lineitem_url', 'varchar(1024)', (c) => c.notNull())
      .addColumn('max', 'integer', (c) => c.notNull())
      .addColumn('label', 'varchar(200)', (c) => c.notNull())
      .addColumn('updated_at', 'bigint', (c) => c.notNull())
      .execute();
    await db.schema
      .createTable('uebung_sent')
      .addColumn('material_id', 'integer', (c) => c.notNull())
      .addColumn('user_id', 'integer', (c) => c.notNull())
      .addColumn('score100', 'integer')
      .addColumn('error', 'varchar(500)')
      .addColumn('sent_at', 'bigint', (c) => c.notNull())
      .addPrimaryKeyConstraint('uebung_sent_pk', ['material_id', 'user_id'])
      .execute();
  },
};

migrations['0029_geogebra'] = {
  async up(db) {
    // GeoGebra als Projektwerkzeug wie die Pinnwand (Wunsch Jo vom 22. Dezember 2026): Konstruktionen je Bereich
    const long = isMysql(db) ? sql`longtext` : sql`text`;
    await db.schema
      .createTable('geogebra_items')
      .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
      .addColumn('project_id', 'integer', (c) => c.notNull())
      .addColumn('scope', 'varchar(20)', (c) => c.notNull())
      .addColumn('title', 'varchar(200)', (c) => c.notNull())
      .addColumn('app', 'varchar(12)', (c) => c.notNull())
      .addColumn('data', long, (c) => c.notNull())
      .addColumn('png', long, (c) => c.notNull())
      .addColumn('version', 'integer', (c) => c.notNull())
      .addColumn('created_by', 'integer', (c) => c.notNull())
      .addColumn('created_at', 'bigint', (c) => c.notNull())
      .addColumn('updated_by', 'integer')
      .addColumn('updated_at', 'bigint', (c) => c.notNull())
      .execute();
    await db.schema.createIndex('geogebra_items_ps').on('geogebra_items').columns(['project_id', 'scope']).execute();
  },
};

migrations['0030_uebung_kartei'] = {
  async up(db) {
    // Wiederholmodi im Stapel und Lernkartei der Lernenden (Wunsch Jo, 25. Dezember 2026). Nummer 0030, weil 0029 im
    // GeoGebra-Zweig vergeben ist.
    const long = isMysql(db) ? sql`longtext` : sql`text`;
    await db.schema
      .createTable('uebung_due')
      .addColumn('material_id', 'integer', (c) => c.notNull())
      .addColumn('user_id', 'integer', (c) => c.notNull())
      .addColumn('task_id', 'varchar(40)', (c) => c.notNull())
      .addColumn('due_at', 'bigint', (c) => c.notNull())
      .addPrimaryKeyConstraint('uebung_due_pk', ['material_id', 'user_id', 'task_id'])
      .execute();
    await db.schema
      .createTable('uebung_cards')
      .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
      .addColumn('user_id', 'integer', (c) => c.notNull())
      .addColumn('project_id', 'integer', (c) => c.notNull())
      .addColumn('material_id', 'integer', (c) => c.notNull())
      .addColumn('task_id', 'varchar(40)', (c) => c.notNull())
      .addColumn('task', long, (c) => c.notNull())
      .addColumn('title', 'varchar(200)', (c) => c.notNull())
      .addColumn('box', 'integer', (c) => c.notNull())
      .addColumn('due_at', 'bigint', (c) => c.notNull())
      .addColumn('added_at', 'bigint', (c) => c.notNull())
      .addColumn('updated_at', 'bigint', (c) => c.notNull())
      .execute();
    await db.schema.createIndex('uebung_cards_umt').on('uebung_cards').columns(['user_id', 'material_id', 'task_id']).unique().execute();
  },
};

migrations['0031_aufgabenkartei'] = {
  async up(db) {
    // Aufgabenkartei der Lehrkräfte (Wunsch Jo, 26. Dezember 2026): jede Aufgabe einer Übung auch als eigener Baustein.
    // Die Übungen selbst bleiben, wie sie sind; hier liegen Kopien. shared = 1: frei für alle Lehrkräfte dieses Servers.
    const long = isMysql(db) ? sql`longtext` : sql`text`;
    await db.schema
      .createTable('uebung_bausteine')
      .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
      .addColumn('owner_id', 'integer', (c) => c.notNull())
      .addColumn('type', 'varchar(12)', (c) => c.notNull())
      .addColumn('task', long, (c) => c.notNull())
      .addColumn('signature', 'varchar(64)', (c) => c.notNull())
      .addColumn('words', 'text', (c) => c.notNull())
      .addColumn('tags', 'varchar(500)', (c) => c.notNull().defaultTo(''))
      .addColumn('media', 'integer', (c) => c.notNull().defaultTo(0))
      .addColumn('project_id', 'integer')
      .addColumn('material_id', 'integer')
      .addColumn('task_id', 'varchar(40)')
      .addColumn('source_title', 'varchar(200)', (c) => c.notNull().defaultTo(''))
      .addColumn('subject', 'varchar(60)', (c) => c.notNull().defaultTo(''))
      .addColumn('grade', 'varchar(30)', (c) => c.notNull().defaultTo(''))
      .addColumn('shared', 'integer', (c) => c.notNull().defaultTo(0))
      .addColumn('hidden', 'integer', (c) => c.notNull().defaultTo(0))
      .addColumn('uses', 'integer', (c) => c.notNull().defaultTo(0))
      .addColumn('created_at', 'bigint', (c) => c.notNull())
      .addColumn('updated_at', 'bigint', (c) => c.notNull())
      .execute();
    await db.schema.createIndex('uebung_bausteine_omt').on('uebung_bausteine').columns(['owner_id', 'material_id', 'task_id']).execute();
    await db.schema.createIndex('uebung_bausteine_os').on('uebung_bausteine').columns(['owner_id', 'signature']).execute();
    await db.schema.createIndex('uebung_bausteine_sh').on('uebung_bausteine').columns(['shared', 'hidden']).execute();
  },
};

migrations['0032_material_fach_jahrgang'] = {
  async up(db) {
    // Materialien mit Fach und Jahrgang (Wunsch Jo, 26. Dezember 2026), einstellbar beim Klick auf eine Karte.
    // Nummer 0032, weil 0031 im Zweig der Aufgabenkartei vergeben ist.
    await db.schema.alterTable('materials').addColumn('subject', 'varchar(60)', (c) => c.notNull().defaultTo('')).execute();
    await db.schema.alterTable('materials').addColumn('grade', 'varchar(30)', (c) => c.notNull().defaultTo('')).execute();
  },
};

migrations['0033_material_bilder'] = {
  async up(db) {
    // Bilder der Layouts als eigene Dateien statt eingebettet (Jo, 27. Dezember 2026: 4 MB „äußerst geizig“). Im Layout
    // steht nur noch ag-bild:<sha256>; gleiche Bilder liegen je Projekt nur einmal.
    await db.schema
      .createTable('material_assets')
      .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
      .addColumn('project_id', 'integer', (c) => c.notNull())
      .addColumn('hash', 'varchar(64)', (c) => c.notNull())
      .addColumn('mime', 'varchar(100)', (c) => c.notNull())
      .addColumn('size', 'integer', (c) => c.notNull())
      .addColumn('data', blobType(db), (c) => c.notNull())
      .addColumn('created_at', 'bigint', (c) => c.notNull())
      .execute();
    await db.schema.createIndex('material_assets_ph').on('material_assets').columns(['project_id', 'hash']).unique().execute();
  },
};

migrations['0034_mmmusik'] = {
  async up(db) {
    // Songs und Patterns für mmmusik (Wunsch Jo, 1. Januar 2027): die Lehrkraft legt sie im Projekt ab, ein Song kann
    // als Startlied voreingestellt sein
    const long = isMysql(db) ? sql`longtext` : sql`text`;
    await db.schema
      .createTable('mmmusik_items')
      .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
      .addColumn('project_id', 'integer', (c) => c.notNull())
      .addColumn('kind', 'varchar(8)', (c) => c.notNull())
      .addColumn('title', 'varchar(200)', (c) => c.notNull())
      .addColumn('data', long, (c) => c.notNull())
      .addColumn('preset', 'integer', (c) => c.notNull().defaultTo(0))
      .addColumn('created_by', 'integer', (c) => c.notNull())
      .addColumn('created_at', 'bigint', (c) => c.notNull())
      .addColumn('updated_at', 'bigint', (c) => c.notNull())
      .execute();
    await db.schema.createIndex('mmmusik_items_p').on('mmmusik_items').columns(['project_id']).execute();
  },
};

class InCodeProvider implements MigrationProvider {
  async getMigrations() {
    return migrations;
  }
}

export async function migrate(db: Kysely<any>): Promise<void> {
  // Zweige mit eigenen Nummern (0029 GeoGebra, 0030 Lernkartei) können in beliebiger Folge zusammenkommen
  const migrator = new Migrator({ db, provider: new InCodeProvider(), allowUnorderedMigrations: true });
  const { error, results } = await migrator.migrateToLatest();
  if (error) {
    const failed = results?.find((r) => r.status === 'Error');
    throw new Error(`Migration fehlgeschlagen${failed ? ' (' + failed.migrationName + ')' : ''}: ${String(error)}`);
  }
}
