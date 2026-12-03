import { getDb } from '../db/index.js';
import { readConfig } from '../config/load.js';
import { formatLead, leadKeyboard, esc, money, kyivDate } from './format.js';
import { log } from '../lib/log.js';

const OPEN = "('active.enquiries', 'active.tendering')";
const num = (name, def) => (process.env[name] != null && process.env[name] !== '' ? Number(process.env[name]) : def);

const minAmount = () => readConfig('profile.json').amount_min_uah ?? 0;

const markNotified = (ids) => {
  const stmt = getDb().prepare("UPDATE leads SET notified_at = datetime('now') WHERE id = ?");
  for (const id of ids) stmt.run(id);
};

/** New leads above the digest threshold, plus "later" leads whose reminder is due. */
export function digestLeads() {
  const db = getDb();
  const fresh = db
    .prepare(
      `SELECT * FROM leads WHERE status IN ${OPEN} AND amount_uah >= ? AND score >= ?
       AND notified_at IS NULL AND decision = 'new' AND datetime(deadline) > datetime('now')
       ORDER BY score DESC, deadline`,
    )
    .all(minAmount(), num('DIGEST_MIN_SCORE', 40));
  const reminders = db
    .prepare(
      `SELECT * FROM leads WHERE status IN ${OPEN} AND decision = 'later'
       AND remind_at IS NOT NULL AND remind_at <= datetime('now') AND datetime(deadline) > datetime('now')
       ORDER BY score DESC`,
    )
    .all();
  return { fresh, reminders };
}

/** Leads that cannot wait for the morning digest. */
export function urgentLeads() {
  return getDb()
    .prepare(
      `SELECT * FROM leads WHERE status IN ${OPEN} AND amount_uah >= ? AND score > ?
       AND notified_at IS NULL AND decision = 'new'
       AND datetime(deadline) > datetime('now') AND datetime(deadline) <= datetime('now', ?)
       ORDER BY score DESC, deadline LIMIT ?`,
    )
    // Capped so the very first run does not flood the chat; the rest go to the morning digest.
    .all(minAmount(), num('URGENT_MIN_SCORE', 60), `+${num('URGENT_DAYS', 5)} days`, num('URGENT_MAX_PER_RUN', 5));
}

async function sendLead(telegram, chatId, lead, prefix) {
  await telegram.sendMessage(chatId, formatLead(lead, { prefix }), {
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    reply_markup: leadKeyboard(lead.id),
  });
}

export async function sendUrgent(telegram, chatId) {
  const leads = urgentLeads();
  for (const l of leads) {
    await sendLead(telegram, chatId, l, '🔥 <b>ТЕРМІНОВО</b> · ');
    markNotified([l.id]);
  }
  if (leads.length) log.info(`notify: sent ${leads.length} urgent leads`);
  return leads.length;
}

export async function sendDigest(telegram, chatId) {
  const { fresh, reminders } = digestLeads();
  const maxItems = num('DIGEST_MAX_ITEMS', 15);
  const top = fresh.slice(0, maxItems);
  const rest = fresh.slice(maxItems);
  const today = kyivDate(Date.now(), false);

  if (!fresh.length && !reminders.length) {
    await telegram.sendMessage(chatId, `📋 Дайджест ${today}: нових цікавих тендерів немає.`);
    log.info('notify: empty digest sent');
    return { sent: 0 };
  }

  const head = [`📋 <b>Дайджест ${today}</b>`, `Нових тендерів: ${fresh.length}${reminders.length ? `, нагадувань: ${reminders.length}` : ''}.`];
  if (fresh.length) head.push(`Найкращий: ${fresh[0].score} балів, ${money(fresh[0].amount_uah)}.`);
  await telegram.sendMessage(chatId, head.join('\n'), { parse_mode: 'HTML' });

  for (const l of top) await sendLead(telegram, chatId, l, '');
  for (const l of reminders) {
    await sendLead(telegram, chatId, l, '⏰ <b>Нагадування</b> · ');
    getDb().prepare('UPDATE leads SET remind_at = NULL WHERE id = ?').run(l.id);
  }

  if (rest.length) {
    const lines = [`<b>Ще ${rest.length} з нижчим балом:</b>`];
    for (const l of rest.slice(0, 30)) {
      lines.push(`[${l.score}] <a href="${esc(l.url)}">${esc((l.title || '').slice(0, 90))}</a> · ${money(l.amount_uah)} · до ${kyivDate(l.deadline, false)}`);
    }
    if (rest.length > 30) lines.push(`…повний список: npm run leads`);
    await telegram.sendMessage(chatId, lines.join('\n').slice(0, 4000), { parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
  }

  markNotified(fresh.map((l) => l.id));
  log.info(`notify: digest sent (${top.length} cards, ${rest.length} in list, ${reminders.length} reminders)`);
  return { sent: fresh.length + reminders.length };
}

/** Save the owner's decision from a button. Returns the updated lead or null. */
export function saveDecision(id, decision) {
  const days = num('REMIND_AFTER_DAYS', 3);
  const res = getDb()
    .prepare(
      `UPDATE leads SET decision = @decision, decision_at = datetime('now'),
         remind_at = CASE WHEN @decision = 'later' THEN datetime('now', @offset) ELSE NULL END,
         updated_at = datetime('now')
       WHERE id = @id`,
    )
    .run({ id, decision, offset: `+${days} days` });
  if (!res.changes) return null;
  return getDb().prepare('SELECT * FROM leads WHERE id = ?').get(id);
}

export function statusSummary() {
  const db = getDb();
  const open = db.prepare(`SELECT COUNT(*) n FROM leads WHERE status IN ${OPEN} AND amount_uah >= ?`).get(minAmount()).n;
  const scored = db.prepare(`SELECT COUNT(*) n FROM leads WHERE status IN ${OPEN} AND score IS NOT NULL`).get().n;
  const byDecision = db.prepare(`SELECT decision, COUNT(*) n FROM leads GROUP BY decision`).all();
  return { open, scored, byDecision };
}
