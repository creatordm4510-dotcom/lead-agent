// Cron entry point: collect new Prozorro changes since the last run.
import 'dotenv/config';
import { collectProzorro } from '../collectors/prozorro.js';
import { closeDb } from '../db/index.js';
import { log } from '../lib/log.js';

try {
  await collectProzorro();
} catch (err) {
  log.error(`collect-prozorro failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  closeDb();
}
