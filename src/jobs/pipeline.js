// One full cycle: collect Prozorro changes, score and review, send urgent alerts, refresh the sheet.
import { collectProzorro } from '../collectors/prozorro.js';
import { scoreLeads } from '../analyst/score.js';
import { deepReviewLeads } from '../analyst/deep-review.js';
import { FatalAnalysisError } from '../analyst/claude.js';
import { sendUrgent } from '../notify/digest.js';
import { syncSheet } from '../notify/sheets.js';
import { log } from '../lib/log.js';

export async function runPipeline({ telegram, chatId } = {}) {
  const problems = [];
  const step = async (name, fn) => {
    try {
      return await fn();
    } catch (err) {
      const msg = err instanceof FatalAnalysisError ? err.message : `${err.name}: ${err.message}`;
      log.error(`pipeline: ${name} failed: ${msg}`);
      problems.push(`${name}: ${msg}`);
      return null;
    }
  };

  await step('збір Prozorro', () => collectProzorro());
  await step('оцінка', () => scoreLeads());
  await step('розбір документації', () => deepReviewLeads());
  if (telegram && chatId) await step('термінові сповіщення', () => sendUrgent(telegram, chatId));
  await step('Google Sheets', () => syncSheet());
  return problems;
}
