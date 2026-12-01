// Cron entry point: score new leads, then deep-review the best ones.
// Usage: node src/jobs/analyze.js [--rescore] [--no-deep]
import 'dotenv/config';
import { scoreLeads } from '../analyst/score.js';
import { deepReviewLeads } from '../analyst/deep-review.js';
import { FatalAnalysisError } from '../analyst/claude.js';
import { closeDb } from '../db/index.js';
import { log } from '../lib/log.js';

const args = process.argv.slice(2);
try {
  await scoreLeads({ rescore: args.includes('--rescore') });
  if (!args.includes('--no-deep')) await deepReviewLeads();
} catch (err) {
  log.error(err instanceof FatalAnalysisError ? err.message : `analyze failed: ${err.stack || err.message}`);
  process.exitCode = 1;
} finally {
  closeDb();
}
