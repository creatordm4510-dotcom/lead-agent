// Show everything known about one lead. Usage: node scripts/show-lead.js UA-2026-...
// Add --review to run (or re-run) the deep document review for it first.
import 'dotenv/config';
import { getDb, closeDb } from '../src/db/index.js';
import { deepReviewLeads } from '../src/analyst/deep-review.js';

const id = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!id) {
  console.log('Usage: npm run show -- UA-2026-...  [--review]');
  process.exit(1);
}
try {
  if (process.argv.includes('--review')) await deepReviewLeads({ only: id });
  const l = getDb().prepare('SELECT * FROM leads WHERE external_id = ?').get(id);
  if (!l) {
    console.log(`Не знайдено: ${id}`);
  } else {
    const money = (v) => (v == null ? '—' : Math.round(v).toLocaleString('uk-UA') + ' грн');
    const date = (v) => (v ? new Date(v).toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv' }) : '—');
    const list = (a) => (a?.length ? a.map((x) => `  • ${x}`).join('\n') : '  —');
    const details = l.score_details ? JSON.parse(l.score_details) : null;
    console.log(`${l.external_id}  ${l.url}`);
    console.log(`${l.title}\n`);
    console.log(`Замовник: ${l.customer_name} (ЄДРПОУ ${l.customer_edrpou ?? '—'})`);
    console.log(`Місце:    ${[l.locality, l.region].filter(Boolean).join(', ')}`);
    console.log(`Сума:     ${money(l.amount_uah)}`);
    console.log(`Подання до: ${date(l.deadline)}   Статус: ${l.status}\n`);
    console.log(`Оцінка: ${l.score ?? '—'}   Тип робіт: ${l.work_type ?? '—'}`);
    if (details) {
      const p = details.points;
      const f = (v) => (v == null ? '?' : v);
      console.log(`  робота ${f(p.work_match)}/30, відстань ${f(p.distance)}/20 (~${details.distance_km ?? '?'} км), сума ${f(p.amount)}/15,` +
        ` вимоги ${f(p.qualification)}/15, термін ${f(p.deadline)}/10, замовник ${f(p.customer)}/10`);
    }
    if (l.summary) console.log(`Резюме: ${l.summary}`);
    if (l.risks) console.log(`Ризики:\n${list(JSON.parse(l.risks))}`);
    if (l.next_step) console.log(`Наступний крок: ${l.next_step}`);
    if (l.analysis_error) console.log(`Помилка аналізу: ${l.analysis_error}`);
    if (l.deep_review) {
      const r = JSON.parse(l.deep_review);
      console.log(`\n=== Розбір документації (${date(l.deep_reviewed_at + 'Z')}) ===`);
      console.log(`Висновок: ${r.feasibility ?? '—'}. ${r.recommendation}`);
      console.log(`Суть: ${r.summary}`);
      console.log(`Обсяг робіт: ${r.scope_of_work ?? '—'}`);
      console.log(`Термін виконання: ${r.work_deadline ?? '—'}`);
      console.log(`Кваліфікаційні вимоги:\n${list(r.qualification_requirements)}`);
      console.log(`Досвід:\n${list(r.experience_requirements)}`);
      console.log(`Техніка і персонал:\n${list(r.equipment_and_staff_requirements)}`);
      console.log(`Документи для подання:\n${list(r.required_documents)}`);
      console.log(`Забезпечення: ${r.bid_guarantee ?? '—'}`);
      console.log(`Оплата: ${r.payment_terms ?? '—'}`);
      console.log(`Штрафи:\n${list(r.penalties)}`);
      console.log(`Підводні камені:\n${list(r.red_flags)}`);
      console.log(`Прочитані документи: ${r.documents_used?.join('; ') || '—'}`);
      if (r.documents_skipped?.length) console.log(`Пропущені: ${r.documents_skipped.join('; ')}`);
    }
  }
} finally {
  closeDb();
}
