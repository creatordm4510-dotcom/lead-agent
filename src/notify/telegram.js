import { Telegraf } from 'telegraf';
import { saveDecision, sendDigest, statusSummary } from './digest.js';
import { DECISION_LABELS, leadKeyboard } from './format.js';
import { log } from '../lib/log.js';

export function telegramConfig() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not set in .env');
  return { token, chatId: process.env.TELEGRAM_CHAT_ID || null };
}

/** Telegram API client for one-off sends (no polling). */
export function telegramClient() {
  const { token, chatId } = telegramConfig();
  if (!chatId) throw new Error('TELEGRAM_CHAT_ID is not set in .env (start the bot and send it /start to learn it)');
  return { telegram: new Telegraf(token).telegram, chatId };
}

const DECISION_NAMES = { new: 'нові', take: 'в роботі', skip: 'не цікаво', later: 'пізніше' };

/**
 * Long-polling bot: decision buttons and a few commands. Answers only the owner's chat.
 * Without TELEGRAM_CHAT_ID it replies to /start with the chat id so the owner can put it into .env.
 */
export function createBot({ onRunNow } = {}) {
  const { token, chatId } = telegramConfig();
  const bot = new Telegraf(token);

  bot.use(async (ctx, next) => {
    const from = String(ctx.chat?.id ?? '');
    if (!chatId) {
      if (ctx.message) await ctx.reply(`Ваш chat id: ${from}\nВпишіть його в .env як TELEGRAM_CHAT_ID і перезапустіть бота.`);
      return;
    }
    if (from !== String(chatId)) return; // ignore everyone else silently
    return next();
  });

  bot.start((ctx) =>
    ctx.reply('Лід-агент на зв\'язку.\n/digest — дайджест зараз\n/run — зібрати й оцінити нові тендери зараз\n/status — стан бази'),
  );

  bot.command('digest', async (ctx) => {
    await sendDigest(ctx.telegram, chatId);
  });

  bot.command('status', async (ctx) => {
    const s = statusSummary();
    const d = s.byDecision.map((r) => `${DECISION_NAMES[r.decision] ?? r.decision}: ${r.n}`).join(', ');
    await ctx.reply(`Відкритих тендерів від порогу суми: ${s.open}\nОцінено: ${s.scored}\nРішення: ${d || '—'}`);
  });

  bot.command('run', async (ctx) => {
    if (!onRunNow) return;
    await ctx.reply('Запускаю збір і оцінку. Це може зайняти кілька хвилин.');
    onRunNow().catch((err) => log.error(`run command failed: ${err.message}`));
  });

  bot.action(/^d:(take|skip|later):(.+)$/, async (ctx) => {
    const [, decision, id] = ctx.match;
    const lead = saveDecision(id, decision);
    if (!lead) return ctx.answerCbQuery('Тендер не знайдено');
    await ctx.answerCbQuery(DECISION_LABELS[decision]);
    const note = decision === 'later' ? `${DECISION_LABELS.later} (нагадаю через ${process.env.REMIND_AFTER_DAYS || 3} дн.)` : DECISION_LABELS[decision];
    // Replace the buttons with the chosen decision, keeping the card text.
    // Tapping the decision again brings the buttons back, so it can be changed.
    await ctx.editMessageReplyMarkup({ inline_keyboard: [[{ text: `Рішення: ${note} · змінити`, callback_data: `r:${id}` }]] }).catch(() => {});
    log.info(`decision: ${lead.external_id} -> ${decision}`);
  });

  bot.action(/^r:(.+)$/, async (ctx) => {
    await ctx.answerCbQuery('Оберіть нове рішення');
    await ctx.editMessageReplyMarkup(leadKeyboard(ctx.match[1])).catch(() => {});
  });

  bot.catch((err) => log.error(`telegram: ${err.message}`));
  return { bot, chatId };
}
