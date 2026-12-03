// Run one full cycle by hand (without Telegram alerts unless configured). Usage: npm run pipeline
import 'dotenv/config';
import { runPipeline } from './pipeline.js';
import { telegramClient } from '../notify/telegram.js';
import { closeDb } from '../db/index.js';

let tg = {};
try {
  tg = telegramClient();
} catch {
  // Telegram not configured: urgent alerts are skipped.
}
try {
  const problems = await runPipeline(tg);
  console.log(problems.length ? `Завершено з проблемами:\n- ${problems.join('\n- ')}` : 'Готово.');
  if (problems.length) process.exitCode = 1;
} finally {
  closeDb();
}
