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
  return db;
}

export function closeDb() {
  if (db) {
    db.close();
    db = undefined;
  }
}
