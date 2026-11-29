// Stage 0 check: create the database and print basic info.
import { getDb, closeDb } from '../src/db/index.js';

const db = getDb();
const columns = db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name);
const { n } = db.prepare('SELECT COUNT(*) AS n FROM leads').get();
console.log(`DB file: ${db.name}`);
console.log(`Table leads: ${columns.length} columns, ${n} rows`);
console.log(`Columns: ${columns.join(', ')}`);
console.log('OK: база створена');
closeDb();
