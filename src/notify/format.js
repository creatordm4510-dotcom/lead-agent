// Telegram HTML formatting for leads.
export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const cut = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s);

export const money = (v) => (v == null ? '—' : Math.round(v).toLocaleString('uk-UA') + ' грн');
export const kyivDate = (v, withTime = true) =>
  v
    ? new Date(v).toLocaleString('uk-UA', {
        timeZone: 'Europe/Kyiv',
        dateStyle: 'short',
        ...(withTime ? { timeStyle: 'short' } : {}),
      })
    : '—';

export function daysLeft(deadline, now = Date.now()) {
  if (!deadline) return null;
  return Math.floor((new Date(deadline).getTime() - now) / 86400000);
}

export const DECISION_LABELS = { take: '✅ В роботу', skip: '❌ Не цікаво', later: '⏰ Пізніше' };

export function leadKeyboard(id) {
  return {
    inline_keyboard: [
      [
        { text: DECISION_LABELS.take, callback_data: `d:take:${id}` },
        { text: DECISION_LABELS.skip, callback_data: `d:skip:${id}` },
        { text: DECISION_LABELS.later, callback_data: `d:later:${id}` },
      ],
    ],
  };
}

export function formatLead(l, { prefix = '' } = {}) {
  const risks = l.risks ? JSON.parse(l.risks) : [];
  const review = l.deep_review ? JSON.parse(l.deep_review) : null;
  const left = daysLeft(l.deadline);
  const lines = [
    `${prefix}<b>${l.score ?? '—'} балів</b> · ${esc(l.work_type || 'тип не визначено')}`,
    `<b>${esc(cut(l.title, 220))}</b>`,
    `📍 ${esc([l.locality, l.region].filter(Boolean).join(', ') || '—')}`,
    `💰 ${money(l.amount_uah)}`,
    `⏳ подання до ${kyivDate(l.deadline)}${left != null ? ` (${left < 0 ? 'минуло' : `${left} дн.`})` : ''}`,
    `🏛 ${esc(cut(l.customer_name, 150))}`,
  ];
  if (l.summary) lines.push('', esc(l.summary));
  if (risks.length) lines.push('', '<b>Ризики:</b>', ...risks.slice(0, 5).map((r) => `• ${esc(r)}`));
  if (review) {
    lines.push('', `<b>Розбір документації:</b> ${esc(review.feasibility ?? '—')}. ${esc(cut(review.recommendation, 500))}`);
    if (review.red_flags?.length) lines.push(...review.red_flags.slice(0, 4).map((r) => `⚠️ ${esc(cut(r, 200))}`));
  }
  if (l.next_step) lines.push('', `➡️ ${esc(l.next_step)}`);
  lines.push('', `<a href="${esc(l.url)}">Відкрити в Prozorro</a> · <code>${esc(l.external_id)}</code>`);
  return lines.join('\n').slice(0, 4000);
}
