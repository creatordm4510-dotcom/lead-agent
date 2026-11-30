// First fill: read the last N days (default 14) from scratch, ignoring the saved offset.
// Usage: node scripts/backfill.js [days]
import 'dotenv/config';
import { collectProzorro } from '../src/collectors/prozorro.js';
import { closeDb } from '../src/db/index.js';

const days = Number(process.argv[2]) || Number(process.env.PROZORRO_BACKFILL_DAYS) || 14;
try {
  const s = await collectProzorro({ sinceDays: days, reset: true });
  console.log(`\nГотово: переглянуто ${s.scanned} змін, нових лідів ${s.inserted}, оновлено ${s.updated}, помилок ${s.errors}.`);
} finally {
  closeDb();
}
