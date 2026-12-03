// Send the digest right now (without waiting for 08:00). Usage: npm run digest
import 'dotenv/config';
import { telegramClient } from '../notify/telegram.js';
import { sendDigest, sendUrgent } from '../notify/digest.js';
import { syncSheet } from '../notify/sheets.js';
import { closeDb } from '../db/index.js';
import { log } from '../lib/log.js';

try {
  const { telegram, chatId } = telegramClient();
  await sendUrgent(telegram, chatId);
  await sendDigest(telegram, chatId);
  const s = await syncSheet().catch((err) => {
    log.error(`sheets: ${err.message}`);
    return { error: true };
  });
  console.log(s.skipped ? 'Google Sheets не налаштовано, пропущено.' : s.error ? 'Google Sheets: помилка (див. вище).' : `Google Sheets: записано ${s.rows} рядків.`);
  console.log('Готово: дайджест надіслано.');
} catch (err) {
  log.error(err.message);
  process.exitCode = 1;
} finally {
  closeDb();
}
