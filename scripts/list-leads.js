// Print leads as a table, best score first.
// Usage: node scripts/list-leads.js [--all]
//   default: open for bids and amount >= amount_min_uah from profile.json
import 'dotenv/config';
import { getDb, closeDb } from '../src/db/index.js';
import { readConfig } from '../src/config/load.js';

const all = process.argv.includes('--all');
const min = readConfig('profile.json').amount_min_uah ?? 0;
const rows = getDb()
  .prepare(
    `SELECT external_id, customer_name, region, locality, amount_uah, deadline, status, title, url,
            score, work_type, summary, deep_review IS NOT NULL AS reviewed
     FROM leads
     ${all ? '' : "WHERE status IN ('active.enquiries', 'active.tendering') AND amount_uah >= @min"}
     ORDER BY score IS NULL, score DESC, deadline`,
  )
  .all(all ? {} : { min });

const money = (v) => (v == null ? '—' : Math.round(v).toLocaleString('uk-UA') + ' грн');
const date = (v) => (v ? new Date(v).toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv', dateStyle: 'short', timeStyle: 'short' }) : '—');
const cut = (s, n) => (!s ? '—' : s.length > n ? s.slice(0, n - 1) + '…' : s);

for (const r of rows) {
  const score = r.score == null ? '  —' : String(r.score).padStart(3);
  console.log(`[${score}] ${r.external_id} | до ${date(r.deadline)} | ${money(r.amount_uah)} | ${cut(r.locality, 25)}, ${cut((r.region || '').replace(' область', ' обл.'), 20)}${r.reviewed ? ' | розбір ✓' : ''}`);
  console.log(`  ${cut(r.customer_name, 80)}`);
  console.log(`  ${r.work_type ? r.work_type + ': ' : ''}${cut(r.summary || r.title, 140)}`);
  console.log(`  ${r.url}\n`);
}
console.log(`Усього: ${rows.length}${all ? '' : ` (відкриті, від ${money(min)}; --all показує всі)`}`);
closeDb();
