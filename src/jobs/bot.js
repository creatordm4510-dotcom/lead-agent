// Long-running process for PM2 (name: lead-agent): Telegram bot + schedule.
//   every 2 hours: collect, score, review, urgent alerts, sheet
//   08:00 Kyiv:    morning digest
import 'dotenv/config';
import cron from 'node-cron';
import { createBot } from '../notify/telegram.js';
import { sendDigest } from '../notify/digest.js';
import { syncSheet } from '../notify/sheets.js';
import { runPipeline } from './pipeline.js';
import { closeDb } from '../db/index.js';
import { log } from '../lib/log.js';

const TZ = 'Europe/Kyiv';
const PIPELINE_CRON = process.env.PIPELINE_CRON || '30 */2 * * *';
const DIGEST_CRON = process.env.DIGEST_CRON || '0 8 * * *';

const { bot, chatId } = createBot({ onRunNow: () => pipelineOnce('за командою') });

let running = false;
async function pipelineOnce(reason) {
  if (running) {
    log.warn(`pipeline: already running, skipped (${reason})`);
    return;
  }
  running = true;
  const started = Date.now();
  log.info(`pipeline: start (${reason})`);
  try {
    const problems = await runPipeline({ telegram: bot.telegram, chatId });
    log.info(`pipeline: finished in ${Math.round((Date.now() - started) / 1000)} s`);
    if (problems.length && chatId) {
      await bot.telegram.sendMessage(chatId, `⚠️ Лід-агент: проблеми під час оновлення\n${problems.map((p) => `• ${p}`).join('\n')}`.slice(0, 4000));
    }
  } finally {
    running = false;
  }
}

if (chatId) {
  cron.schedule(PIPELINE_CRON, () => pipelineOnce('розклад'), { timezone: TZ });
  cron.schedule(
    DIGEST_CRON,
    async () => {
      try {
        await sendDigest(bot.telegram, chatId);
        await syncSheet();
      } catch (err) {
        log.error(`digest failed: ${err.message}`);
      }
    },
    { timezone: TZ },
  );
  log.info(`schedule: pipeline "${PIPELINE_CRON}", digest "${DIGEST_CRON}" (${TZ})`);
} else {
  log.warn('TELEGRAM_CHAT_ID is empty: schedule is off. Send /start to the bot to get your chat id.');
}

const stop = (signal) => {
  log.info(`stopping (${signal})`);
  bot.stop(signal);
  closeDb();
  process.exit(0);
};
process.once('SIGINT', () => stop('SIGINT'));
process.once('SIGTERM', () => stop('SIGTERM'));

bot.launch(() => log.info('telegram: bot started')).catch((err) => {
  log.error(`telegram: cannot start bot: ${err.message}`);
  process.exit(1);
});
