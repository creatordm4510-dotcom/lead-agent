import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import 'dotenv/config';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..', '..');

let db;

// Open (and create if needed) the SQLite database, applying the schema.
export function getDb() {
  if (db) return db;
  const dbPath = path.resolve(projectRoot, process.env.DB_PATH || 'data/leads.db');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(fs.readFileSync(path.join(here, 'schema.sql'), 'utf8'));
  migrate(db);
  return db;
}

export function closeDb() {
  if (db) {
    db.close();
    db = undefined;
  }
}

// Columns added after stage 0. ALTER TABLE ... ADD COLUMN is applied only when missing.
const LEAD_COLUMNS = {
  score_details: 'TEXT',
  scored_at: 'TEXT',
  deep_review: 'TEXT',
  deep_reviewed_at: 'TEXT',
  analysis_error: 'TEXT',
  notified_at: 'TEXT',
  decision_at: 'TEXT',
  remind_at: 'TEXT',
};

function migrate(db) {
  const have = new Set(db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name));
  for (const [name, type] of Object.entries(LEAD_COLUMNS)) {
    if (!have.has(name)) db.exec(`ALTER TABLE leads ADD COLUMN ${name} ${type}`);
  }
}
